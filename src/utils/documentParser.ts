/**
 * Document Parser Utility for Word (.docx, .doc), PowerPoint (.pptx, .ppt), and Plain Text (.txt)
 * Extracts 100% of actual file text with UTF-8 / UTF-16 / Windows-1256 encoding support,
 * OpenXML fallback for complex Word tables/headers, and server parsing for legacy binary .doc/.ppt.
 */

import mammoth from 'mammoth';
import JSZip from 'jszip';
import {
  PDFProgress,
  PDFExtractionResult,
  formatBytes,
  sanitizeLawTitle,
  detectLawMetadataLocally,
  fileToBase64,
} from './pdfParser';
import { normalizeAndFixArabicText } from './arabicText';

/**
 * Decode plain text files accurately (supports UTF-8, UTF-16LE/BE BOM, and Windows-1256 Arabic ANSI)
 */
async function decodeTextFileAccurately(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Check UTF-16LE BOM (FF FE)
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  // Check UTF-16BE BOM (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  // Check UTF-8 BOM (EF BB BF)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }

  // Try UTF-8 strict first; if invalid sequences produce replacement characters (\uFFFD), decode Windows-1256
  const utf8Decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (utf8Decoded.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return utf8Decoded;
    }
  }
  return utf8Decoded;
}

/**
 * Fallback OpenXML extraction for DOCX when Mammoth returns partial/empty text (e.g. textboxes/headers/complex tables)
 */
async function extractXmlFromDocxZip(arrayBuffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const xmlPaths: string[] = [];

  zip.forEach((relPath) => {
    if (/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(relPath)) {
      xmlPaths.push(relPath);
    }
  });

  // Sort so header -> document -> footnotes -> footer
  xmlPaths.sort((a, b) => {
    const rank = (p: string) =>
      p.includes('header') ? 0 : p.includes('document') ? 1 : p.includes('footnotes') ? 2 : 3;
    return rank(a) - rank(b);
  });

  const sections: string[] = [];
  for (const xmlPath of xmlPaths) {
    const xmlStr = await zip.file(xmlPath)?.async('string');
    if (!xmlStr) continue;

    // Split paragraphs <w:p ...> ... </w:p>
    const paragraphs = xmlStr.split(/<\/w:p>/i);
    const lines: string[] = [];
    for (const para of paragraphs) {
      const tokens: string[] = [];
      const textRegex = /<(?:w:t|w:delText)(?:\s+[^>]*)?>([\s\S]*?)<\/(?:w:t|w:delText)>/gi;
      let match: RegExpExecArray | null;
      while ((match = textRegex.exec(para)) !== null) {
        const val = match[1]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'");
        if (val) tokens.push(val);
      }
      const lineText = tokens.join('').replace(/\s+/g, ' ').trim();
      if (lineText) lines.push(lineText);
    }

    if (lines.length > 0) {
      sections.push(lines.join('\n'));
    }
  }

  return sections.join('\n\n').trim();
}

/**
 * Extract text from Word document (.docx, .doc)
 */
export async function extractTextFromDocx(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<{ text: string; numPages: number }> {
  if (onProgress) {
    onProgress({
      currentPage: 1,
      totalPages: 1,
      percent: 25,
      statusText: 'جاري فحص وقراءة ملف الوورد (Word)...',
    });
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const headerAscii = new TextDecoder('ascii', { fatal: false }).decode(bytes.subarray(0, 256));

  let extractedText = '';

  // 1. Check ZIP header (PK\x03\x04) -> modern DOCX
  const isZipArchive = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (isZipArchive) {
    if (onProgress) {
      onProgress({
        currentPage: 1,
        totalPages: 1,
        percent: 55,
        statusText: 'جاري استخراج النصوص والفقرات والمواد القانونية من DOCX...',
      });
    }

    let mammothText = '';
    try {
      const rawTextResult = await mammoth.extractRawText({ arrayBuffer });
      mammothText = rawTextResult.value ? rawTextResult.value.trim() : '';
    } catch (e) {
      console.warn('[DOCX] Mammoth read notice, using OpenXML parser:', e);
    }

    let xmlText = '';
    try {
      xmlText = await extractXmlFromDocxZip(arrayBuffer);
    } catch {}

    // Prefer whichever captured more complete text (e.g., XML catches textboxes & headers missed by Mammoth)
    extractedText = xmlText.length > mammothText.length + 40 ? xmlText : mammothText || xmlText;
  } else if (headerAscii.trimStart().startsWith('{\\rtf')) {
    // 2. RTF saved with .doc extension -> decode via server RTF/document parser or local strip
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch('/api/admin/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, fileName: file.name, mimeType: 'application/rtf' }),
      });
      if (res.ok) {
        const data = await res.json();
        extractedText = (data.text || data.content || '').trim();
      }
    } catch {}
  } else if (/<html|<!doctype|<w:worddocument|mime-version:/i.test(headerAscii)) {
    // 3. HTML / MHTML saved as .doc (common in government systems)
    const rawStr = await decodeTextFileAccurately(file);
    const bodyMatch = rawStr.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const htmlPart = bodyMatch ? bodyMatch[1] : rawStr;
    extractedText = htmlPart
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<\/(p|div|tr|li|h\d|br)\s*>/gi, '\n')
      .replace(/<td[^>]*>/gi, ' | ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } else {
    // 4. Legacy binary CFBF Word (.doc) -> extract via server endpoint
    if (onProgress) {
      onProgress({
        currentPage: 1,
        totalPages: 1,
        percent: 55,
        statusText: 'جاري استخراج النصوص من ملف Word (.doc)...',
      });
    }
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch('/api/admin/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, fileName: file.name, mimeType: file.type || 'application/msword' }),
      });
      if (res.ok) {
        const data = await res.json();
        extractedText = (data.text || data.content || '').trim();
      }
    } catch (err) {
      console.warn('[DOC] Server legacy .doc extraction error:', err);
    }
  }

  const wordCount = extractedText.split(/\s+/).filter(Boolean).length;
  const estimatedPages = Math.max(1, Math.ceil(wordCount / 380));

  if (onProgress) {
    onProgress({
      currentPage: estimatedPages,
      totalPages: estimatedPages,
      percent: 90,
      statusText: 'تمت قراءة نصوص ملف الوورد بنجاح...',
    });
  }

  return {
    text: extractedText,
    numPages: estimatedPages,
  };
}

/**
 * Extract text and slide notes from PowerPoint document (.pptx, .ppt)
 */
export async function extractTextFromPptx(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<{ text: string; numPages: number }> {
  if (onProgress) {
    onProgress({
      currentPage: 1,
      totalPages: 1,
      percent: 25,
      statusText: 'جاري فحص وقراءة شرائح العرض التقديمي (PowerPoint)...',
    });
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const isZipArchive = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (!isZipArchive) {
    // Legacy binary .ppt -> send to server binary document extractor
    const base64Data = await fileToBase64(file);
    const res = await fetch('/api/admin/parse-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data, fileName: file.name, mimeType: file.type || 'application/vnd.ms-powerpoint' }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = (data.text || data.content || '').trim();
      if (text) return { text, numPages: 1 };
    }
    throw new Error('تعذر استخراج النصوص من ملف PowerPoint القديم (.ppt). يرجى تحويله إلى PDF أو PPTX.');
  }

  const zip = await JSZip.loadAsync(arrayBuffer);

  const slideFiles: { path: string; index: number }[] = [];
  zip.forEach((relativePath) => {
    const match = relativePath.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (match) {
      slideFiles.push({ path: relativePath, index: parseInt(match[1], 10) });
    }
  });

  slideFiles.sort((a, b) => a.index - b.index);
  const totalSlides = Math.max(1, slideFiles.length);
  const slideTexts: string[] = [];

  for (let i = 0; i < slideFiles.length; i++) {
    const item = slideFiles[i];
    const slideNumber = i + 1;

    if (onProgress) {
      const pct = Math.min(85, Math.round(25 + ((i + 1) / totalSlides) * 60));
      onProgress({
        currentPage: slideNumber,
        totalPages: totalSlides,
        percent: pct,
        statusText: `استخراج المحتوى من الشريحة ${slideNumber} من ${totalSlides}...`,
      });
    }

    try {
      const xmlString = await zip.file(item.path)?.async('string');
      if (xmlString) {
        // Preserve paragraphs <a:p> ... </a:p>
        const paragraphs = xmlString.split(/<\/a:p>/i);
        const slideLines: string[] = [];
        for (const para of paragraphs) {
          const textTokens: string[] = [];
          const regex = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/gi;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(para)) !== null) {
            const decoded = match[1]
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'");
            if (decoded) textTokens.push(decoded);
          }
          const line = textTokens.join('').replace(/\s+/g, ' ').trim();
          if (line) slideLines.push(line);
        }

        if (slideLines.length > 0) {
          slideTexts.push(`[الشريحة ${slideNumber}]\n${slideLines.join('\n')}`);
        }
      }
    } catch (e) {
      console.warn(`Failed reading slide ${slideNumber}:`, e);
    }
  }

  // Also extract speaker notes from ppt/notesSlides/
  const noteFiles: { path: string; index: number }[] = [];
  zip.forEach((relativePath) => {
    const match = relativePath.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i);
    if (match) {
      noteFiles.push({ path: relativePath, index: parseInt(match[1], 10) });
    }
  });
  noteFiles.sort((a, b) => a.index - b.index);

  if (noteFiles.length > 0) {
    const notesTextList: string[] = [];
    for (const nf of noteFiles) {
      try {
        const xml = await zip.file(nf.path)?.async('string');
        if (xml) {
          const regex = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/gi;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(xml)) !== null) {
            const val = match[1]
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .trim();
            if (val && !val.match(/^\d+$/) && val.length > 2) {
              notesTextList.push(val);
            }
          }
        }
      } catch {}
    }
    if (notesTextList.length > 0) {
      slideTexts.push(`[ملاحظات العرض التقديمي]\n${notesTextList.join('\n')}`);
    }
  }

  return {
    text: slideTexts.join('\n\n').trim(),
    numPages: totalSlides,
  };
}

/**
 * Universal document text extractor supporting PDF, Images, Plain Text, Word (.docx/.doc), and PowerPoint (.pptx/.ppt)
 */
export async function extractTextFromAnyDocument(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<PDFExtractionResult> {
  const fileName = file.name;
  const cleanName = sanitizeLawTitle(fileName);
  const fileSizeFormatted = formatBytes(file.size);
  const lowerName = fileName.toLowerCase();

  const isWord = lowerName.endsWith('.docx') || lowerName.endsWith('.doc');
  const isPpt = lowerName.endsWith('.pptx') || lowerName.endsWith('.ppt');
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(lowerName);
  const isTxt = lowerName.endsWith('.txt') || file.type === 'text/plain';

  // 1. Images -> Gemini Vision first + Tesseract fallback
  if (isImage) {
    const { performImageOCR } = await import('./ocrParser');
    return performImageOCR(file, onProgress);
  }

  // 2. Plain Text Files (supports UTF-8, UTF-16, and Windows-1256 Arabic ANSI)
  if (isTxt) {
    const rawText = await decodeTextFileAccurately(file);
    const text = normalizeAndFixArabicText(rawText);
    if (!text || text.trim().length < 2) {
      throw new Error(`الملف النصي "${fileName}" فارغ أو لا يحتوي على نص صالح.`);
    }
    const localMeta = detectLawMetadataLocally(text, fileName);
    if (onProgress) {
      onProgress({
        currentPage: 1,
        totalPages: 1,
        percent: 100,
        statusText: 'تمت قراءة الملف النصي بنجاح',
      });
    }
    return {
      text,
      numPages: 1,
      fileName,
      fileSizeBytes: file.size,
      fileSizeFormatted,
      suggestedTitle: localMeta.title || cleanName,
      suggestedCategory: localMeta.category || 'جمارك',
      summary: localMeta.summary || `تشريع مستخرج من ملف نصي ${fileName}`,
      method: 'client_pdfjs',
    };
  }

  // 3. Word Documents (.docx / .doc)
  if (isWord) {
    const docxResult = await extractTextFromDocx(file, onProgress);
    const text = normalizeAndFixArabicText(docxResult.text);

    if (!text || text.trim().length < 10) {
      throw new Error(
        `تعذر استخراج النص من ملف Word "${fileName}". إذا كان الملف بصيغة .doc قديمة أو محتوياً على صور ممسوحة، يفضل حفظه كـ .docx أو .pdf وإعادة رفعه.`
      );
    }

    if (onProgress) {
      onProgress({
        currentPage: docxResult.numPages,
        totalPages: docxResult.numPages,
        percent: 90,
        statusText: 'تم استخراج نصوص الوورد، جاري التصنيف...',
      });
    }

    const localMeta = detectLawMetadataLocally(text, fileName);
    let structuredTitle = localMeta.title;
    let structuredCategory = localMeta.category;
    let structuredSummary = localMeta.summary;

    // Optional metadata classification (never alters actual extracted text!)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/admin/structure-law-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.slice(0, 12000),
          fileName,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data.title && sanitizeLawTitle(data.title) !== 'تشريع قانوني جديد') {
          structuredTitle = sanitizeLawTitle(data.title);
        }
        if (data.category) structuredCategory = data.category;
        if (data.summary) structuredSummary = data.summary;
      }
    } catch {}

    if (onProgress) {
      onProgress({
        currentPage: docxResult.numPages,
        totalPages: docxResult.numPages,
        percent: 100,
        statusText: 'اكتمل استخراج كامل نصوص ملف الوورد بنجاح',
      });
    }

    return {
      text,
      numPages: docxResult.numPages,
      fileName,
      fileSizeBytes: file.size,
      fileSizeFormatted,
      suggestedTitle: structuredTitle || cleanName,
      suggestedCategory: structuredCategory,
      summary: structuredSummary,
      method: 'client_pdfjs',
    };
  }

  // 4. PowerPoint Presentations (.pptx / .ppt)
  if (isPpt) {
    const pptResult = await extractTextFromPptx(file, onProgress);
    const text = normalizeAndFixArabicText(pptResult.text);

    if (!text || text.trim().length < 10) {
      throw new Error(`تعذر استخراج نصوص مقروءة من العرض التقديمي "${fileName}".`);
    }

    if (onProgress) {
      onProgress({
        currentPage: pptResult.numPages,
        totalPages: pptResult.numPages,
        percent: 90,
        statusText: 'تم استخراج نصوص الشرائح، جاري التصنيف...',
      });
    }

    const localMeta = detectLawMetadataLocally(text, fileName);
    let structuredTitle = localMeta.title;
    let structuredCategory = localMeta.category;
    let structuredSummary = localMeta.summary;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/admin/structure-law-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.slice(0, 12000),
          fileName,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data.title && sanitizeLawTitle(data.title) !== 'تشريع قانوني جديد') {
          structuredTitle = sanitizeLawTitle(data.title);
        }
        if (data.category) structuredCategory = data.category;
        if (data.summary) structuredSummary = data.summary;
      }
    } catch {}

    if (onProgress) {
      onProgress({
        currentPage: pptResult.numPages,
        totalPages: pptResult.numPages,
        percent: 100,
        statusText: 'اكتمل استخراج نصوص العرض التقديمي بنجاح',
      });
    }

    return {
      text,
      numPages: pptResult.numPages,
      fileName,
      fileSizeBytes: file.size,
      fileSizeFormatted,
      suggestedTitle: structuredTitle || cleanName,
      suggestedCategory: structuredCategory,
      summary: structuredSummary,
      method: 'client_pdfjs',
    };
  }

  // 5. PDF extractor
  const { extractTextFromPDF } = await import('./pdfParser');
  return extractTextFromPDF(file, onProgress);
}
