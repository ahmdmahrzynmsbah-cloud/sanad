import { normalizeAndFixArabicText } from './arabicText';
import {
  detectLawMetadataLocally,
  sanitizeLawTitle,
  formatBytes,
  extractTextFromPDF,
  fileToBase64,
  type PDFExtractionResult,
  type PDFProgress,
} from './pdfParser';
import { performTesseractOcrOnImage } from './tesseractOcr';

/**
 * Comprehensive OCR for image files (PNG, JPG, WEBP, BMP, TIFF)
 * Calls Server Gemini Vision OCR FIRST for accurate Arabic/table extraction,
 * then falls back to client-side Tesseract.js if the server is unavailable.
 */
export async function performImageOCR(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<PDFExtractionResult> {
  const cleanTitle = sanitizeLawTitle(file.name);
  const fileSizeFormatted = formatBytes(file.size);

  let currentPercent = 20;
  const updateProgress = (pct: number, status: string) => {
    currentPercent = Math.max(currentPercent, pct);
    if (onProgress) {
      onProgress({
        currentPage: 1,
        totalPages: 1,
        percent: currentPercent,
        statusText: status,
      });
    }
  };

  // 1. Server-side Gemini Multimodal Vision OCR FIRST (dramatically cleaner Arabic & layout accuracy)
  updateProgress(35, 'جاري قراءة واستخراج النصوص من الصورة بدقة عالية...');

  try {
    const base64Data = await fileToBase64(file);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);

    const res = await fetch('/api/admin/parse-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Data,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (res.ok) {
      const aiData = await res.json();
      const rawText = aiData.content || aiData.text || '';
      const finalContent = normalizeAndFixArabicText(rawText.trim());

      if (
        finalContent &&
        finalContent.trim().length >= 10 &&
        !finalContent.includes('المادة (1):\n\nالمادة (2):')
      ) {
        const localMeta = detectLawMetadataLocally(finalContent, file.name);
        updateProgress(100, 'تم استخراج كافة النصوص من الصورة بنجاح');

        return {
          text: finalContent,
          numPages: 1,
          fileName: file.name,
          fileSizeBytes: file.size,
          fileSizeFormatted,
          suggestedTitle:
            aiData.title && sanitizeLawTitle(aiData.title) !== 'تشريع قانوني جديد'
              ? sanitizeLawTitle(aiData.title)
              : localMeta.title || cleanTitle,
          suggestedCategory: aiData.category || localMeta.category || 'جمارك',
          summary: aiData.summary || localMeta.summary || `تشريع مستخرج من صورة "${file.name}"`,
          method: 'gemini_vision_ocr',
          model: aiData.model,
        };
      }
    }
  } catch (err) {
    console.warn('[OCR] Server image parse note, falling back to Tesseract.js:', err);
  }

  // 2. Fallback: Direct Tesseract.js client OCR
  updateProgress(65, 'جاري تشغيل محرك Tesseract OCR المحلي لقراءة الصورة...');
  try {
    const rawTessText = await performTesseractOcrOnImage(file, file.name, (p) => {
      updateProgress(Math.max(65, p.percent), p.statusText);
    });

    const cleanText = normalizeAndFixArabicText(rawTessText);
    if (cleanText && cleanText.trim().length >= 10 && !cleanText.startsWith('[مستند مصور:')) {
      const localMeta = detectLawMetadataLocally(cleanText, file.name);
      updateProgress(100, 'تم استخراج النصوص بواسطة Tesseract OCR بنجاح');

      return {
        text: cleanText,
        numPages: 1,
        fileName: file.name,
        fileSizeBytes: file.size,
        fileSizeFormatted,
        suggestedTitle: localMeta.title || cleanTitle,
        suggestedCategory: localMeta.category || 'جمارك',
        summary: localMeta.summary || `تشريع مستخرج من صورة وثيقة "${file.name}"`,
        method: 'tesseract_canvas_ocr',
      };
    }
  } catch (tessErr) {
    console.warn('[Image OCR] Tesseract client fallback error:', tessErr);
  }

  throw new Error(
    `تعذر قراءة نص واضح من الصورة "${file.name}". تأكد من وضوح الصورة وجودة الإضاءة ثم أعد المحاولة.`
  );
}

/**
 * Unified scanned PDF extractor delegating to extractTextFromPDF's digital + page-by-page OCR pipeline
 */
export async function performScannedPdfOCR(
  file: File,
  onProgress?: (progress: PDFProgress) => void
): Promise<PDFExtractionResult> {
  return extractTextFromPDF(file, onProgress);
}
