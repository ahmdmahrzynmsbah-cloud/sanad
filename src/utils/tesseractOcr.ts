/**
 * Tesseract.js OCR and Multi-Format Document Extraction Engine for ChatPortal
 *
 * Supports:
 * - Scanned & Digital PDF files (using unified digital + page-by-page Vision/Tesseract extraction)
 * - Document images (Gemini Vision first + Tesseract.js Arabic+English fallback)
 * - Word DOCX/DOC & Plain Text (UTF-8, UTF-16, Windows-1256)
 */

import Tesseract from 'tesseract.js';
import { normalizeAndFixArabicText } from './arabicText';
import { formatBytes, extractTextFromPDF } from './pdfParser';
import { extractTextFromAnyDocument } from './documentParser';

export interface OcrProgressUpdate {
  statusText: string;
  percent: number;
  currentPage?: number;
  totalPages?: number;
}

export interface ChatDocumentExtractionResult {
  text: string;
  fileName: string;
  fileSizeBytes: number;
  fileSizeFormatted: string;
  numPages: number;
  isOcr: boolean;
  method: 'tesseract_ocr' | 'pdf_digital' | 'word_docx' | 'server_vision_fallback' | 'plain_text';
  wordCount: number;
}

/**
 * Fast Base64 converter for files/blobs
 */
async function fileToBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const comma = res.indexOf(',');
      resolve(comma > -1 ? res.substring(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Extract text from an image (File, Blob, or Canvas):
 * Tries Gemini Vision (/api/admin/parse-image) first for accurate Arabic OCR,
 * falling back to Tesseract.js ('ara+eng') if offline/unavailable.
 */
export async function performTesseractOcrOnImage(
  imageSource: File | Blob | HTMLCanvasElement | string,
  fileName = 'document_image.jpg',
  onProgress?: (progress: OcrProgressUpdate) => void
): Promise<string> {
  const updateProgress = (pct: number, status: string) => {
    if (onProgress) {
      onProgress({
        percent: Math.min(100, Math.max(0, Math.round(pct))),
        statusText: status,
      });
    }
  };

  updateProgress(20, 'جاري قراءة واستخراج نصوص الصورة بالرؤية الذكية...');

  // 1. Try server Gemini Vision OCR first
  try {
    let base64Data = '';
    let mimeType = 'image/jpeg';

    if (typeof imageSource === 'string') {
      base64Data = imageSource.includes(',') ? imageSource.split(',')[1] : imageSource;
    } else if (imageSource instanceof HTMLCanvasElement) {
      const dataUrl = imageSource.toDataURL('image/jpeg', 0.9);
      base64Data = dataUrl.split(',')[1];
    } else {
      base64Data = await fileToBase64(imageSource);
      mimeType = (imageSource as File).type || 'image/jpeg';
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    const res = await fetch('/api/admin/parse-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Data,
        fileName,
        mimeType,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const serverText = data.content || data.text || '';
      const fixedServerText = normalizeAndFixArabicText(serverText);
      if (fixedServerText.trim().length >= 10 && !fixedServerText.includes('المادة (1):\n\nالمادة (2):')) {
        updateProgress(100, 'تم استخراج كافة نصوص الصورة بدقة عالية');
        return fixedServerText;
      }
    }
  } catch (serverErr) {
    console.warn('[Image OCR] Server vision fallback note:', serverErr);
  }

  // 2. Fallback: Client Tesseract.js
  updateProgress(55, 'جاري تشغيل محرك Tesseract للتعرف الضوئي على الحروف (عربي/إنجليزي)...');
  try {
    const ocrPromise = Tesseract.recognize(imageSource, 'ara+eng', {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          const p = 60 + Math.round((m.progress || 0) * 35);
          updateProgress(p, `جاري استخراج النصوص (${Math.round((m.progress || 0) * 100)}%)...`);
        }
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Tesseract OCR timeout')), 30000)
    );

    const result = await Promise.race([ocrPromise, timeoutPromise]);
    const cleanText = normalizeAndFixArabicText(result.data?.text || '');
    if (cleanText && cleanText.trim().length >= 10) {
      updateProgress(100, 'اكتمل استخراج النصوص بواسطة Tesseract بنجاح');
      return cleanText;
    }
  } catch (tessErr) {
    console.warn('[Tesseract OCR] Engine error:', tessErr);
  }

  return '';
}

/**
 * Extract text from a scanned or digital PDF file reliably via the unified PDF pipeline
 */
export async function performTesseractOcrOnPdf(
  file: File,
  onProgress?: (progress: OcrProgressUpdate) => void
): Promise<{ text: string; numPages: number; isOcr: boolean }> {
  const result = await extractTextFromPDF(file, (p) => {
    if (onProgress) {
      onProgress({
        percent: p.percent,
        statusText: p.statusText || 'جاري استخراج نصوص الـ PDF...',
        currentPage: p.currentPage,
        totalPages: p.totalPages,
      });
    }
  });

  return {
    text: result.text,
    numPages: result.numPages,
    isOcr: result.method !== 'client_pdfjs',
  };
}

/**
 * Universal Unified File Processor for ChatPortal
 * Converts any uploaded document (PDF, Image, Word DOCX/DOC, PPTX, TXT)
 * into clean, actual extracted text before sending to Gemini AI.
 */
export async function processChatUploadedDocument(
  file: File,
  onProgress?: (progress: OcrProgressUpdate) => void
): Promise<ChatDocumentExtractionResult> {
  const fileName = file.name;
  const lowerName = fileName.toLowerCase();
  const fileSizeBytes = file.size;
  const fileSizeFormatted = formatBytes(fileSizeBytes);

  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|tiff?|gif)$/i.test(lowerName);
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isWord =
    file.type.includes('word') ||
    file.type.includes('officedocument') ||
    /\.(docx|doc|pptx|ppt)$/i.test(lowerName);

  const result = await extractTextFromAnyDocument(file, (p) => {
    if (onProgress) {
      onProgress({
        percent: p.percent,
        statusText: p.statusText || 'جاري قراءة واستخراج محتوى الملف...',
        currentPage: p.currentPage,
        totalPages: p.totalPages,
      });
    }
  });

  const cleanText = result.text || '';
  const words = cleanText.split(/\s+/).filter(Boolean).length;

  let method: ChatDocumentExtractionResult['method'] = 'plain_text';
  if (isImage || (isPdf && result.method !== 'client_pdfjs')) {
    method = result.method === 'gemini_vision_ocr' ? 'server_vision_fallback' : 'tesseract_ocr';
  } else if (isPdf) {
    method = 'pdf_digital';
  } else if (isWord) {
    method = 'word_docx';
  }

  return {
    text: cleanText,
    fileName,
    fileSizeBytes,
    fileSizeFormatted,
    numPages: result.numPages || 1,
    isOcr: isImage || result.method !== 'client_pdfjs',
    method,
    wordCount: words,
  };
}
