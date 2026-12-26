import { EvidenceInspectionResult } from '../types';

export const EVIDENCE_TYPE_OPTIONS = [
  { value: 'GIAY_CHUNG_NHAN', label: 'Giấy chứng nhận' },
  { value: 'GIAY_KHEN', label: 'Giấy khen / Bằng khen' },
  { value: 'GIAY_XAC_NHAN', label: 'Giấy xác nhận có dấu' },
  { value: 'GIAY_HIEN_MAU', label: 'Giấy chứng nhận hiến máu' },
  { value: 'VE_CHECKIN', label: 'Vé điện tử / Check-in' },
  { value: 'ANH_SU_KIEN', label: 'Ảnh chụp tại sự kiện' },
  { value: 'OTHER', label: 'Minh chứng khác' },
] as const;

const EVIDENCE_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  EVIDENCE_TYPE_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export function formatEvidenceTypeLabel(evidenceType?: string | null): string {
  if (!evidenceType) return '—';
  return EVIDENCE_TYPE_LABELS[evidenceType] || evidenceType;
}

const stripDiacritics = (raw: string): string =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

/**
 * Tự động phân biệt Giấy chứng nhận / Giấy khen / Giấy xác nhận / Hiến máu / Ảnh sự kiện
 * dựa trên văn bản OCR và kết quả phân loại bối cảnh Model 2 (EfficientNet-B0).
 */
export function detectEvidenceTypeFromInspection(
  inspection?: EvidenceInspectionResult | null,
): string | null {
  if (!inspection) return null;
  const rawText = [
    inspection.ocrExtraction?.rawText || '',
    inspection.ocrExtraction?.activityNameExtracted || '',
  ]
    .join(' ')
    .trim();
  const norm = stripDiacritics(rawText);
  const sceneClass = String((inspection.sceneVision as any)?.sceneClass || '');
  const sceneCtx = String(inspection.sceneVision?.sceneContext || '');

  if (sceneClass === 'GIAY_HIEN_MAU' || sceneCtx.includes('GIAY_HIEN_MAU') || /\bhien\s+mau\b/.test(norm)) {
    return 'GIAY_HIEN_MAU';
  }
  if (
    /\b(giay\s+khen|bang\s+khen|khen\s+thuong|dat\s+giai|giai\s+(nhat|nhi|ba|khuyen\s+khich)|huy\s+chuong)\b/.test(
      norm,
    )
  ) {
    return 'GIAY_KHEN';
  }
  if (/\b(giay\s+chung\s+nhan|chung\s+nhan|certificate)\b/.test(norm)) {
    return 'GIAY_CHUNG_NHAN';
  }
  if (/\b(giay\s+xac\s+nhan|xac\s+nhan\s+tham\s+gia|xac\s+nhan)\b/.test(norm)) {
    return 'GIAY_XAC_NHAN';
  }
  if (/\b(ve\s+dien\s+tu|check[\s-]?in|e-?ticket)\b/.test(norm)) {
    return 'VE_CHECKIN';
  }
  if (sceneClass.startsWith('SU_KIEN_') || sceneCtx.includes('SU_KIEN_')) {
    return 'ANH_SU_KIEN';
  }
  return null;
}

export const SEARCH_ENGINE_LABELS: Record<string, string> = {
  gemini_grounding: 'Gemini + Google Search',
  serper_google: 'Google (Serper)',
  bing: 'Bing Search',
  duckduckgo: 'DuckDuckGo',
};

export function formatSearchEngineLabel(engine?: string | null): string | null {
  if (!engine) return null;
  return SEARCH_ENGINE_LABELS[engine] || engine;
}

export function resolveSourceTier(webVerif?: {
  articleUrl?: string | null;
  confidenceBoost?: number | null;
  sourceTier?: string | null;
} | null): { label: string; cls: string } | null {
  if (!webVerif?.articleUrl) return null;
  const tier =
    webVerif.sourceTier ||
    (Number(webVerif.confidenceBoost || 0) >= 20
      ? 'official'
      : Number(webVerif.confidenceBoost || 0) >= 15
      ? 'news'
      : /facebook\.com|fb\.com|youtube\.com|tiktok\.com|instagram\.com/i.test(webVerif.articleUrl)
      ? 'social'
      : 'public');
  const map: Record<string, { label: string; cls: string }> = {
    official: { label: 'Nguồn chính thống (Trường / Đoàn - Hội)', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    news: { label: 'Báo chí / Trang tin', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    social: { label: 'Mạng xã hội / Fanpage', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    public: { label: 'Nguồn web công khai', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  };
  return map[tier] || map.public;
}
