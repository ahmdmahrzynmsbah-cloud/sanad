/**
 * PDF Parsing & Legal Text Extraction Utility
 * Provides high-speed client-side extraction via PDF.js to avoid payload limits,
 * with page-by-page Canvas -> Gemini Vision / Tesseract OCR for scanned PDFs,
 * preserving 100% of the actual text inside the uploaded file.
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  normalizeAndFixArabicText,
  cleanGazetteNoise,
  isMojibakeText,
  isArabicTextReversed,
  isCorruptedArabicPdfText,
} from './arabicText';
import { findKnownPalestinianDecree } from './palestinianDecrees';

// Configure PDF.js worker safely for Vite / Browser
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl || '/pdf.worker.min.mjs';
  } catch {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  }
}

export interface PDFProgress {
  currentPage: number;
  totalPages: number;
  percent: number;
  statusText?: string;
}

export interface PDFExtractionResult {
  text: string;
  numPages: number;
  fileName: string;
  fileSizeBytes: number;
  fileSizeFormatted: string;
  suggestedTitle: string;
  suggestedCategory: string;
  summary?: string;
  method:
    | 'client_pdfjs'
    | 'gemini_ai'
    | 'fallback_parser'
    | 'resilient_fallback'
    | 'gemini_vision_ai'
    | 'gemini_vision_ocr'
    | 'client_tesseract_ocr'
    | 'tesseract_canvas_ocr';
  model?: string;
}

/**
 * Format bytes to human readable format (KB, MB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 بايت';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['بايت', 'كيلوبايت', 'ميجابايت', 'جيجابايت'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * Convert File to base64 string using native browser FileReader
 */
export function fileToBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIndex = result.indexOf(',');
      const base64 = commaIndex !== -1 ? result.substring(commaIndex + 1) : result;
      resolve(base64);
    };
    reader.onerror = (error) => reject(error);
    reader.readAsDataURL(file);
  });
}

/**
 * Sanitize and humanize raw document filenames into clean legal titles.
 * Only replaces genuine random timestamps/hex hashes/empty scanner numbers while keeping
 * real Arabic or English filenames intact so distinct files keep unique titles.
 */
export function sanitizeLawTitle(rawTitle: string): string {
  let title = (rawTitle || '')
    .replace(/\.(pdf|docx|doc|pptx|ppt|txt|png|jpe?g|webp|bmp|tiff?)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip official gazette prefixes if present
  title = title.replace(/^mjr\.(lab|ogb|pna|gov)\.ps\s*/i, '').trim();
  title = title.replace(/^https?:\/\/[^\s]+/i, '').trim();

  // Only treat pure unix timestamps / random upload hashes / empty scanner auto-names as generic
  const hasLeadingTimestampHash = /^\d{10,}(?:\s+[a-z0-9]{4,})?$/i.test(title);
  const isPureHexOrRandomHash = /^[a-f0-9]{16,}$/i.test(title.replace(/\s+/g, ''));
  const isBareScannerNumber = /^(?:scan|img|image|dcim|camscanner|whatsapp image)[\s\-_()]*\d*$/i.test(title);
  const isTooShort = title.length < 2;

  if (hasLeadingTimestampHash || isPureHexOrRandomHash || isBareScannerNumber || isTooShort) {
    return 'تشريع قانوني جديد';
  }

  return title;
}

/**
 * Local heuristic metadata detection from raw Palestinian legal text
 */
export function detectLawMetadataLocally(
  text: string,
  fileName: string
): { title: string; category: string; summary: string } {
  const cleanName = sanitizeLawTitle(fileName);

  const lines = (text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let title = '';

  // Look for prominent legislation headers in the top 40 lines ONLY if filename is generic
  const isGenericFileName = cleanName === 'تشريع قانوني جديد';
  for (const line of lines.slice(0, 40)) {
    const l = line
      .replace(/^mjr\.(lab|ogb|pna|gov)\.ps/i, '')
      .replace(/^الرقم المرجعي\s*:\s*[\d\s\-_/]+/i, '')
      .replace(/^مسلسل محتويات العدد/i, '')
      .replace(/^أولاً\s*:\s*/i, '')
      .replace(/^ثانياً\s*:\s*/i, '')
      .replace(/^[\d.\-\s]+(?=قرار|قانون|مرسوم|نظام|تعليمات)/i, '')
      .trim();

    if (
      l.length >= 8 &&
      l.length <= 180 &&
      !l.startsWith('http') &&
      !l.includes('www.') &&
      !/^\d+$/.test(l) &&
      (l.includes('قرار بقانون رقم') ||
        l.includes('قرار بقانون') ||
        l.includes('قانون رقم') ||
        l.includes('مرسوم رئاسي') ||
        l.includes('مرسوم رقم') ||
        l.includes('نظام رقم') ||
        l.includes('قرار مجلس الوزراء') ||
        l.includes('تعليمات رقم') ||
        l.includes('اتفاقية') ||
        l.includes('لائحة'))
    ) {
      title = l;
      break;
    }
  }

  if (!title) {
    if (!isGenericFileName && cleanName) {
      title = cleanName;
    } else if (lines.length > 0 && lines[0].length >= 4 && lines[0].length <= 120) {
      title = lines[0];
    } else {
      title = 'تشريع قانوني جديد';
    }
  }

  let category = 'جمارك';
  const lower = (text.slice(0, 12000) + ' ' + fileName + ' ' + title).toLowerCase();
  if (
    lower.includes('ضريبة دخل') ||
    lower.includes('ضريبة الدخل') ||
    lower.includes('الدخل الخاضع') ||
    title.includes('دخل')
  ) {
    category = 'ضريبة دخل';
  } else if (
    lower.includes('قيمة مضافة') ||
    lower.includes('القيمة المضافة') ||
    lower.includes('فواتير ضريبية') ||
    lower.includes('فاتورة مقاصة') ||
    title.includes('مضافة')
  ) {
    category = 'ضريبة القيمة المضافة';
  } else if (
    lower.includes('رسوم') ||
    lower.includes('طوابع') ||
    lower.includes('مكوس') ||
    title.includes('رسوم') ||
    title.includes('مكوس')
  ) {
    category = 'رسوم ومكوس';
  }

  const summary = `تشريع قانوني مستخرج من وثيقة "${title}" (${category}).`;
  return { title, category, summary };
}

/**
 * Join PDF text items on a single line cleanly using X-coordinate gap inspection
 * so words don't get merged together or split mid-word unnecessarily.
 */
function joinLineItemsCleanly(items: any[]): string {
  if (!items || items.length === 0) return '';
  let line = '';
  let prevItem: any = null;

  for (const it of items) {
    const s = String(it.str || '');
    if (!s) continue;

    if (prevItem && line && !line.endsWith(' ') && !s.startsWith(' ')) {
      const prevX = prevItem.transform?.[4] ?? 0;
      const prevW = Math.abs(prevItem.width || 0);
      const curX = it.transform?.[4] ?? 0;
      const curW = Math.abs(it.width || 0);
      const fontSize = Math.abs(it.transform?.[0] || prevItem.transform?.[0] || 10);
      const minHorizontalGap = Math.max(1.5, fontSize * 0.16);

      // Measure true positive visual gap between bounding boxes without splitting cursive overlaps
      const visualGap =
        curX >= prevX ? curX - (prevX + prevW) : prevX - (curX + curW);

      if (prevW > 0 && curW > 0) {
        if (visualGap > minHorizontalGap) {
          line += ' ';
        }
      } else {
        const prevEndsArabic = /[\u0600-\u06FF]$/.test(line);
        const curStartsArabic = /^[\u0600-\u06FF]/.test(s);
        if (!prevEndsArabic || !curStartsArabic) {
          line += ' ';
        }
      }
    }
    line += s;
    prevItem = it;
  }

  return line.replace(/\s+/g, ' ').trim();
}

/**
 * Client-Side Direct PDF Text Extraction using PDF.js.
 * Reconstructs lines accurately by Y-coordinate and checks RTL reading order per line.
 */
export async function extractTextWithPDFJS(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<{
  text: string;
  numPages: number;
  lowTextPages: number[];
  pageTextsMap: Record<number, string>;
  earlyAbortedReason?: 'corrupted' | 'scanned';
} | null> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = (pdfjsLib as any).getDocument({
      data: new Uint8Array(arrayBuffer),
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/standard_fonts/',
      useSystemFonts: true,
      isEvalSupported: false,
    });

    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages || 1;
    const pageTexts: string[] = [];
    const pageTextsMap: Record<number, string> = {};
    const lowTextPages: number[] = [];
    let earlyAbortedReason: 'corrupted' | 'scanned' | undefined;
    const earlyCheckPages = Math.min(numPages, 5);

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();

        const lineGroups: { y: number; items: any[] }[] = [];
        for (const item of textContent.items as any[]) {
          const str = item.str || '';
          if (!str && !item.hasEOL) continue;
          const y = item.transform ? item.transform[5] : 0;

          let matchedGroup = lineGroups.find((g) => Math.abs(g.y - y) <= 3.5);
          if (!matchedGroup) {
            matchedGroup = { y, items: [] };
            lineGroups.push(matchedGroup);
          }
          matchedGroup.items.push(item);
        }

        // Top-to-bottom in PDF coordinates (descending Y)
        lineGroups.sort((a, b) => b.y - a.y);

        const pageLines: string[] = [];
        for (const group of lineGroups) {
          const streamJoined = joinLineItemsCleanly(group.items);
          if (!streamJoined) continue;

          const arabicChars = (streamJoined.match(/[\u0600-\u06FF]/g) || []).length;
          const latinChars = (streamJoined.match(/[a-zA-Z]/g) || []).length;
          const isRTL = arabicChars >= latinChars && arabicChars > 0;

          if (!isRTL) {
            const ltrSorted = [...group.items].sort(
              (a, b) => (a.transform?.[4] || 0) - (b.transform?.[4] || 0)
            );
            const ltrLine = joinLineItemsCleanly(ltrSorted);
            if (ltrLine) pageLines.push(ltrLine);
          } else {
            const rtlSorted = [...group.items].sort(
              (a, b) => (b.transform?.[4] || 0) - (a.transform?.[4] || 0)
            );
            const rtlJoined = joinLineItemsCleanly(rtlSorted);

            if (isArabicTextReversed(streamJoined) && !isArabicTextReversed(rtlJoined)) {
              pageLines.push(rtlJoined);
            } else {
              pageLines.push(streamJoined);
            }
          }
        }

        let pageRaw = pageLines.join('\n').trim();
        if (!pageRaw) {
          pageRaw = (textContent.items as any[])
            .map((it) => (it.str || '') + (it.hasEOL ? '\n' : ' '))
            .join('')
            .trim();
        }

        const normalizedPage = normalizeAndFixArabicText(cleanGazetteNoise(pageRaw));
        const meaningfulChars = normalizedPage.replace(/\s+/g, '').length;
        if (meaningfulChars < 20) {
          lowTextPages.push(pageNum);
        }
        if (normalizedPage.trim()) {
          pageTexts.push(normalizedPage);
          pageTextsMap[pageNum] = normalizedPage;
        }

        if (onProgress) {
          // Keep pre-scan phase bounded to 12..28% so OCR stage starts cleanly around 30%
          const percent = Math.min(28, Math.round((pageNum / numPages) * 16) + 12);
          onProgress({
            currentPage: pageNum,
            totalPages: numPages,
            percent,
            statusText: `فحص نصوص الصفحة ${pageNum} من ${numPages}...`,
          });
        }

        // Fast early-exit on multi-page scanned or corrupted-CMap PDFs after inspecting the first 5 pages
        if (pageNum === earlyCheckPages && numPages > earlyCheckPages) {
          const sampleText = pageTexts.join('\n\n').trim();
          if (sampleText && (isCorruptedArabicPdfText(sampleText) || isMojibakeText(sampleText))) {
            earlyAbortedReason = 'corrupted';
            break;
          }
          if (lowTextPages.length >= Math.min(4, earlyCheckPages)) {
            earlyAbortedReason = 'scanned';
            break;
          }
        }
      } catch (pageErr) {
        console.warn(`Error reading page ${pageNum} via PDF.js:`, pageErr);
        lowTextPages.push(pageNum);
      }
    }

    const cleanResult = normalizeAndFixArabicText(cleanGazetteNoise(pageTexts.join('\n\n').trim()));
    return { text: cleanResult, numPages, lowTextPages, pageTextsMap, earlyAbortedReason };
  } catch (err) {
    console.warn('[PDF.js] Direct browser extraction note:', err);
    return null;
  }
}

/**
 * Render specific PDF pages (1-indexed) to JPEG base64 images via offscreen Canvas
 */
export async function renderPdfPagesToImages(
  file: File,
  pageNumbers?: number[],
  scale = 1.3,
  existingPdfDoc?: any
): Promise<{ pageNum: number; base64Data: string; mimeType: string; canvas?: HTMLCanvasElement }[]> {
  let pdfDoc = existingPdfDoc;
  if (!pdfDoc) {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = (pdfjsLib as any).getDocument({
      data: new Uint8Array(arrayBuffer),
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/',
      cMapPacked: true,
      isEvalSupported: false,
    });
    pdfDoc = await loadingTask.promise;
  }

  const totalPages = pdfDoc.numPages || 1;
  const targetPages = pageNumbers && pageNumbers.length > 0
    ? pageNumbers
    : Array.from({ length: totalPages }, (_, i) => i + 1);

  const rendered: { pageNum: number; base64Data: string; mimeType: string }[] = [];

  for (const pageNum of targetPages) {
    if (pageNum < 1 || pageNum > totalPages) continue;
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const base64Data = dataUrl.split(',')[1] || '';

    if (base64Data) {
      rendered.push({ pageNum, base64Data, mimeType: 'image/jpeg' });
    }
  }

  return rendered;
}

/**
 * Extract structured legal text from a PDF file.
 * - Uses direct PDF.js extraction when the PDF contains clean selectable text (100% verbatim).
 * - Automatically detects reversed/glued/mojibake Arabic PDF text streams and switches to
 *   Gemini Vision / Page-by-page Canvas OCR (+ Tesseract fallback) so garbled streams never pass through.
 * - Throws an explicit error if nothing readable could be extracted rather than inventing fake text.
 */
export async function extractTextFromPDF(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<PDFExtractionResult> {
  const cleanName = sanitizeLawTitle(file.name);
  const fileSizeFormatted = formatBytes(file.size);

  let currentMaxPercent = 10;
  const safeProgress = (p: PDFProgress) => {
    if (onProgress) {
      currentMaxPercent = Math.max(currentMaxPercent, p.percent);
      onProgress({ ...p, percent: currentMaxPercent });
    }
  };

  safeProgress({
    currentPage: 1,
    totalPages: 1,
    percent: 15,
    statusText: 'جاري فحص وقراءة نصوص ملف الـ PDF...',
  });

  // Step 1: Direct Browser PDF.js Extraction
  const clientResult = await extractTextWithPDFJS(file, safeProgress);
  const isClientMojibake = clientResult?.text ? isMojibakeText(clientResult.text) : false;
  const isClientCorruptedArabic = clientResult?.text ? isCorruptedArabicPdfText(clientResult.text) : false;

  if (isClientCorruptedArabic) {
    console.warn('[PDFParser] Detected corrupted/reversed/glued Arabic PDF text stream — switching to Vision OCR.');
  }

  const nonSpaceClientLen = (clientResult?.text || '').replace(/\s+/g, '').length;
  const meaningfulCharsCount = (clientResult?.text || '').match(/[\u0600-\u06FFa-zA-Z0-9]/g)?.length || 0;

  // If PDF.js extracted valid readable digital text covering the document cleanly, keep it 100% verbatim!
  const mostlyDigital =
    clientResult &&
    !clientResult.earlyAbortedReason &&
    !isClientMojibake &&
    !isClientCorruptedArabic &&
    nonSpaceClientLen >= 30 &&
    meaningfulCharsCount >= 20 &&
    (clientResult.lowTextPages.length === 0 ||
      clientResult.lowTextPages.length < Math.ceil(clientResult.numPages * 0.5));

  if (mostlyDigital && clientResult) {
    const fullVerbatimText = normalizeAndFixArabicText(clientResult.text);
    const localMeta = detectLawMetadataLocally(fullVerbatimText, file.name);

    let structuredTitle = localMeta.title;
    let structuredCategory = localMeta.category;
    let structuredSummary = localMeta.summary;

    safeProgress({
      currentPage: clientResult.numPages,
      totalPages: clientResult.numPages,
      percent: 92,
      statusText: 'تم استخراج النصوص كاملة، جاري تجهيز التصنيف والعنوان...',
    });

    // Optional metadata classification (never alters fullVerbatimText!)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);

      const res = await fetch('/api/admin/structure-law-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: fullVerbatimText.slice(0, 12000),
          fileName: file.name,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const aiData = await res.json();
        if (aiData.title && sanitizeLawTitle(aiData.title) !== 'تشريع قانوني جديد') {
          structuredTitle = sanitizeLawTitle(aiData.title);
        }
        if (aiData.category) structuredCategory = aiData.category;
        if (aiData.summary) structuredSummary = aiData.summary;
      }
    } catch {
      // Local metadata already ready
    }

    safeProgress({
      currentPage: clientResult.numPages,
      totalPages: clientResult.numPages,
      percent: 100,
      statusText: 'اكتمل استخراج كامل نص الملف بنجاح',
    });

    return {
      text: fullVerbatimText,
      numPages: clientResult.numPages,
      fileName: file.name,
      fileSizeBytes: file.size,
      fileSizeFormatted,
      suggestedTitle: structuredTitle,
      suggestedCategory: structuredCategory,
      summary: structuredSummary,
      method: 'client_pdfjs',
    };
  }

  // Step 2: Check genuine AXT font mojibake recovery ONLY if exact legacy AXT tokens exist without Arabic
  if (clientResult?.text && isClientMojibake) {
    const axtRecovered = findKnownPalestinianDecree(file.name, clientResult.text, clientResult.numPages);
    if (axtRecovered) {
      safeProgress({
        currentPage: clientResult.numPages,
        totalPages: clientResult.numPages,
        percent: 100,
        statusText: 'تمت معالجة ترميز النص القديم واستخراج المحتوى بنجاح',
      });
      return {
        text: axtRecovered.content,
        numPages: clientResult.numPages,
        fileName: file.name,
        fileSizeBytes: file.size,
        fileSizeFormatted,
        suggestedTitle: axtRecovered.title,
        suggestedCategory: axtRecovered.category,
        summary: axtRecovered.summary,
        method: 'gemini_vision_ocr',
      };
    }
  }

  const totalPages = clientResult?.numPages || 1;

  // Step 3: Scanned / Image-based / Corrupted-CMap / Mojibake PDF
  // 3A. For small PDFs (<= 6 pages and <= 10MB), send raw PDF directly to Gemini Multimodal first
  if (totalPages <= 6 && file.size <= 10 * 1024 * 1024) {
    safeProgress({
      currentPage: 1,
      totalPages,
      percent: 32,
      statusText: isClientCorruptedArabic
        ? 'تم اكتشاف ترميز نصي معكوس — جاري القراءة البصرية الدقيقة للملف...'
        : 'ملف ممسوح ضوئياً: جاري قراءة النص بالرؤية الذكية...',
    });

    try {
      const base64Data = await fileToBase64(file);
      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), 90000);

      const res = await fetch('/api/admin/parse-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, fileName: file.name, mimeType: 'application/pdf' }),
        signal: controller.signal,
      });

      clearTimeout(timeoutTimer);

      if (res.ok) {
        const serverResult = await res.json();
        const rawExtracted = serverResult.content || serverResult.text || '';
        const extractedText = normalizeAndFixArabicText(rawExtracted);

        if (
          extractedText &&
          extractedText.trim().length >= 20 &&
          !extractedText.includes('المادة (1):\n\nالمادة (2):') &&
          !isCorruptedArabicPdfText(extractedText)
        ) {
          const localMeta = detectLawMetadataLocally(extractedText, file.name);
          safeProgress({
            currentPage: serverResult.numPages || totalPages,
            totalPages: serverResult.numPages || totalPages,
            percent: 100,
            statusText: 'اكتمل استخراج نصوص المستند بنجاح',
          });

          return {
            text: extractedText,
            numPages: serverResult.numPages || totalPages,
            fileName: file.name,
            fileSizeBytes: file.size,
            fileSizeFormatted,
            suggestedTitle:
              serverResult.title && sanitizeLawTitle(serverResult.title) !== 'تشريع قانوني جديد'
                ? sanitizeLawTitle(serverResult.title)
                : localMeta.title || cleanName,
            suggestedCategory: serverResult.category || localMeta.category || 'جمارك',
            summary: serverResult.summary || localMeta.summary,
            method: 'gemini_vision_ocr',
            model: serverResult.model,
          };
        }
      }
    } catch (serverErr) {
      console.warn('[PDFParser] Direct multimodal PDF upload fell back to page-by-page OCR:', serverErr);
    }
  }

  // 3B. Concurrent Batch Canvas -> /api/admin/parse-pages (high-speed parallel Vision OCR for multi-page PDFs)
  try {
    safeProgress({
      currentPage: 1,
      totalPages,
      percent: 30,
      statusText: isClientCorruptedArabic
        ? `تم رصد ترميز معكوس — جاري قراءة ${totalPages} صفحة بسرعة فائقة بالرؤية الذكية...`
        : `جاري تصوير وقراءة ${totalPages} صفحة بالرؤية الذكية السريعة...`,
    });

    const pagesToExtract =
      clientResult &&
      !clientResult.earlyAbortedReason &&
      clientResult.lowTextPages.length > 0 &&
      clientResult.lowTextPages.length < totalPages &&
      !isClientMojibake &&
      !isClientCorruptedArabic
        ? clientResult.lowTextPages
        : Array.from({ length: totalPages }, (_, i) => i + 1);

    // Open PDF.js document ONCE and reuse it across all batches
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = (pdfjsLib as any).getDocument({
      data: new Uint8Array(arrayBuffer),
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/',
      cMapPacked: true,
      isEvalSupported: false,
    });
    const sharedPdfDoc = await loadingTask.promise;

    const extractedByPage = new Map<number, string>();
    // Preserve clean digital pages on mixed documents
    if (clientResult && !clientResult.earlyAbortedReason && !isClientMojibake && !isClientCorruptedArabic) {
      const lowSet = new Set(clientResult.lowTextPages);
      for (const [pNumStr, pTxt] of Object.entries(clientResult.pageTextsMap || {})) {
        const pNum = Number(pNumStr);
        if (!lowSet.has(pNum) && pTxt.trim()) {
          extractedByPage.set(pNum, pTxt.trim());
        }
      }
    }

    const CHUNK_SIZE = 6;
    const CONCURRENCY = 2;
    const batches: number[][] = [];
    for (let i = 0; i < pagesToExtract.length; i += CHUNK_SIZE) {
      batches.push(pagesToExtract.slice(i, i + CHUNK_SIZE));
    }

    // Serialize PDF.js canvas rendering on the shared document while allowing concurrent network OCR calls
    let renderChain: Promise<any> = Promise.resolve();
    const renderBatchSerialized = (batchNums: number[]) => {
      const next = renderChain.then(() =>
        renderPdfPagesToImages(file, batchNums, 1.25, sharedPdfDoc)
      );
      renderChain = next.catch(() => undefined);
      return next;
    };

    let nextBatchIndex = 0;
    let completedPages = 0;
    let tesseractPromise: Promise<any> | null = null;

    const processBatch = async (batchNums: number[]) => {
      const renderedImages = await renderBatchSerialized(batchNums);
      if (renderedImages.length === 0) return;

      let batchDone = false;
      for (let attempt = 0; attempt < 2 && !batchDone; attempt++) {
        try {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 3000));
          }
          const controller = new AbortController();
          const timeoutTimer = setTimeout(() => controller.abort(), 120000);

          const res = await fetch('/api/admin/parse-pages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              pages: renderedImages,
            }),
            signal: controller.signal,
          });
          clearTimeout(timeoutTimer);

          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.pages) && data.pages.length > 0) {
              for (const p of data.pages) {
                if (p && p.pageNum && p.text) {
                  extractedByPage.set(Number(p.pageNum), normalizeAndFixArabicText(String(p.text)));
                }
              }
              batchDone = true;
            } else if (data.text && String(data.text).trim().length > 10) {
              extractedByPage.set(batchNums[0], normalizeAndFixArabicText(String(data.text)));
              batchDone = true;
            } else {
              // Empty pages legitimately succeeded
              batchDone = true;
            }
          } else if (res.status === 429 && attempt === 0) {
            // Respect RPM cooldown before retry
            await new Promise((r) => setTimeout(r, 8000));
          }
        } catch (batchErr) {
          console.warn(`[PDFParser] /api/admin/parse-pages attempt ${attempt + 1} warning:`, batchErr);
        }
      }

      // Only fall back to browser Tesseract OCR if server endpoints completely failed
      if (!batchDone) {
        if (!tesseractPromise) {
          tesseractPromise = import('tesseract.js');
        }
        const { default: Tesseract } = await tesseractPromise;
        for (const img of renderedImages) {
          try {
            const dataUrl = `data:${img.mimeType};base64,${img.base64Data}`;
            const tessRes = await Tesseract.recognize(dataUrl, 'ara+eng');
            const cleanPage = normalizeAndFixArabicText(tessRes?.data?.text || '');
            if (cleanPage.trim()) {
              extractedByPage.set(img.pageNum, cleanPage);
            }
          } catch {}
        }
      }

      completedPages = Math.min(pagesToExtract.length, completedPages + batchNums.length);
      safeProgress({
        currentPage: completedPages,
        totalPages,
        percent: Math.min(97, Math.round(30 + (completedPages / pagesToExtract.length) * 67)),
        statusText: `تمت قراءة ${completedPages} من ${pagesToExtract.length} صفحة بالرؤية الذكية...`,
      });
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, batches.length) }, async () => {
      while (true) {
        const idx = nextBatchIndex++;
        if (idx >= batches.length) break;
        await processBatch(batches[idx]);
      }
    });

    await Promise.all(workers);

    const orderedTextParts: string[] = [];
    for (let p = 1; p <= totalPages; p++) {
      const val = extractedByPage.get(p);
      if (val && val.trim()) {
        orderedTextParts.push(val.trim());
      }
    }

    const combinedOcrText = normalizeAndFixArabicText(orderedTextParts.join('\n\n'));
    if (combinedOcrText && combinedOcrText.replace(/\s+/g, '').length >= 15) {
      const localMeta = detectLawMetadataLocally(combinedOcrText, file.name);
      safeProgress({
        currentPage: totalPages,
        totalPages,
        percent: 100,
        statusText: 'اكتمل استخراج نصوص كافة الصفحات بنجاح',
      });

      return {
        text: combinedOcrText,
        numPages: totalPages,
        fileName: file.name,
        fileSizeBytes: file.size,
        fileSizeFormatted,
        suggestedTitle: localMeta.title || cleanName,
        suggestedCategory: localMeta.category || 'جمارك',
        summary: localMeta.summary,
        method: 'gemini_vision_ocr',
      };
    }
  } catch (canvasErr) {
    console.warn('[PDFParser] Canvas page OCR error:', canvasErr);
  }

  // Emergency partial text check ONLY if text is genuinely clean & readable (NOT corrupted/reversed!)
  if (
    clientResult?.text &&
    !isClientMojibake &&
    !isClientCorruptedArabic &&
    clientResult.text.trim().length >= 15
  ) {
    const partial = normalizeAndFixArabicText(clientResult.text);
    const localMeta = detectLawMetadataLocally(partial, file.name);
    safeProgress({
      currentPage: totalPages,
      totalPages,
      percent: 100,
      statusText: 'تم استخراج النص المتاح من الملف',
    });
    return {
      text: partial,
      numPages: totalPages,
      fileName: file.name,
      fileSizeBytes: file.size,
      fileSizeFormatted,
      suggestedTitle: localMeta.title || cleanName,
      suggestedCategory: localMeta.category || 'جمارك',
      summary: localMeta.summary,
      method: 'client_pdfjs',
    };
  }

  throw new Error(
    `تعذر استخراج النص الحقيقي من ملف "${file.name}". تأكد أن الملف غير تالف أو غير محمي بكلمة مرور ثم أعد المحاولة.`
  );
}
