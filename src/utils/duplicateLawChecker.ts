/**
 * Duplicate Law & Document Checker Utility
 * Prevents uploading or saving duplicate files, titles, or identical content to the Palestinian legal knowledge base.
 */

export interface LawCandidate {
  fileName?: string;
  title?: string;
  content?: string;
}

export interface LawReference {
  id: string;
  title: string;
  sourceFileName?: string;
  content?: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  matchedLaw?: LawReference;
  reason?: 'exact_filename' | 'normalized_filename' | 'exact_title' | 'normalized_title' | 'identical_content';
  message?: string;
}

/**
 * Normalizes Arabic and legal text for robust comparison:
 * - Strips file extensions
 * - Removes diacritics / tashkeel & tatweel
 * - Normalizes Alef (أ إ آ ٱ -> ا)
 * - Normalizes Taa Marbuta (ة -> ه)
 * - Normalizes Yaa (ى -> ي, ئ -> ي)
 * - Normalizes Waw (ؤ -> و)
 * - Removes non-alphanumeric punctuation and collapses whitespace
 */
export function normalizeLegalText(str?: string): string {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/\.(pdf|docx|doc|pptx|ppt|txt)$/i, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // remove tashkeel & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ة]/g, 'ه')
    .replace(/[ى]/g, 'ي')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, ' ') // replace symbols/punctuation with space
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Checks if a file, title, or content already exists in the given knowledge base laws list
 */
export function findDuplicateLaw(
  candidate: LawCandidate,
  existingLaws: LawReference[]
): DuplicateCheckResult {
  if (!existingLaws || existingLaws.length === 0) {
    return { isDuplicate: false };
  }

  const GENERIC_TITLES = new Set([
    'تشريع قانوني جديد',
    'تشريع قانوني رسمي',
    'تشريع فلسطيني',
    'تشريع جديد',
  ]);

  const rawFileNameLower = candidate.fileName ? candidate.fileName.trim().toLowerCase() : '';
  const rawTitleTrimmed = candidate.title ? candidate.title.trim() : '';
  const isCandidateGenericTitle = GENERIC_TITLES.has(rawTitleTrimmed);
  const rawTitleLower = (!isCandidateGenericTitle && rawTitleTrimmed) ? rawTitleTrimmed.toLowerCase() : '';
  const normCandidateFileName = candidate.fileName ? normalizeLegalText(candidate.fileName) : '';
  const normCandidateTitle = (!isCandidateGenericTitle && rawTitleTrimmed) ? normalizeLegalText(rawTitleTrimmed) : '';

  for (const law of existingLaws) {
    const lawFileNameLower = law.sourceFileName ? law.sourceFileName.trim().toLowerCase() : '';
    const lawTitleTrimmed = law.title ? law.title.trim() : '';
    const isLawGenericTitle = GENERIC_TITLES.has(lawTitleTrimmed);
    const lawTitleLower = (!isLawGenericTitle && lawTitleTrimmed) ? lawTitleTrimmed.toLowerCase() : '';
    const normLawFileName = law.sourceFileName ? normalizeLegalText(law.sourceFileName) : '';
    const normLawTitle = (!isLawGenericTitle && lawTitleTrimmed) ? normalizeLegalText(lawTitleTrimmed) : '';

    // 1. Exact raw filename match
    if (rawFileNameLower && lawFileNameLower && rawFileNameLower === lawFileNameLower) {
      return {
        isDuplicate: true,
        matchedLaw: law,
        reason: 'exact_filename',
        message: `هذا الملف موجود بالفعل في قاعدة المعرفة بعنوان "${law.title}" (اسم الملف: ${law.sourceFileName})، ولا يمكن إعادة رفعه.`,
      };
    }

    // 2. Normalized filename match
    if (
      normCandidateFileName &&
      normLawFileName &&
      normCandidateFileName.length >= 3 &&
      normCandidateFileName === normLawFileName
    ) {
      return {
        isDuplicate: true,
        matchedLaw: law,
        reason: 'normalized_filename',
        message: `هذا الملف موجود بالفعل في قاعدة المعرفة بعنوان "${law.title}"، ولا يمكن إعادة رفعه.`,
      };
    }

    // 3. Candidate filename matches law title
    if (
      normCandidateFileName &&
      normLawTitle &&
      normCandidateFileName.length >= 3 &&
      normCandidateFileName === normLawTitle
    ) {
      return {
        isDuplicate: true,
        matchedLaw: law,
        reason: 'normalized_title',
        message: `هذا الملف موجود بالفعل في قاعدة المعرفة بعنوان "${law.title}"، ولا يمكن إعادة رفعه.`,
      };
    }

    // 4. Exact title match
    if (rawTitleLower && lawTitleLower && rawTitleLower === lawTitleLower) {
      return {
        isDuplicate: true,
        matchedLaw: law,
        reason: 'exact_title',
        message: `هذا التشريع موجود بالفعل في قاعدة المعرفة بعنوان "${law.title}"، ولا يمكن تكراره.`,
      };
    }

    // 5. Normalized title match
    if (
      normCandidateTitle &&
      normLawTitle &&
      normCandidateTitle.length >= 3 &&
      normCandidateTitle === normLawTitle
    ) {
      return {
        isDuplicate: true,
        matchedLaw: law,
        reason: 'normalized_title',
        message: `هذا التشريع موجود بالفعل في قاعدة المعرفة بعنوان "${law.title}"، ولا يمكن تكراره.`,
      };
    }

    // 6. Content matching (if substantial content is provided on both sides)
    if (
      candidate.content &&
      law.content &&
      candidate.content.length > 250 &&
      law.content.length > 250
    ) {
      const sampleCand = normalizeLegalText(candidate.content);
      const sampleLaw = normalizeLegalText(law.content);
      if (
        sampleCand.length > 150 &&
        sampleCand.length === sampleLaw.length &&
        sampleCand.substring(0, 1000) === sampleLaw.substring(0, 1000) &&
        sampleCand.slice(-500) === sampleLaw.slice(-500)
      ) {
        return {
          isDuplicate: true,
          matchedLaw: law,
          reason: 'identical_content',
          message: `محتوى هذا المستند متطابق مع التشريع الموجود مسبقاً بعنوان "${law.title}"، ولا يمكن تكراره.`,
        };
      }
    }
  }

  return { isDuplicate: false };
}
