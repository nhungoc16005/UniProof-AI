import { EvidenceInspectionResult } from '../types';

export const EVIDENCE_TYPE_OPTIONS = [
  { value: 'GIAY_CHUNG_NHAN', label: 'Giấy chứng nhận / Giấy xác nhận' },
  { value: 'GIAY_KHEN', label: 'Giấy khen / Bằng khen' },
  { value: 'GIAY_HIEN_MAU', label: 'Giấy chứng nhận hiến máu' },
  { value: 'DANH_SACH_THAM_GIA', label: 'Ảnh chụp danh sách tham gia' },
  { value: 'ANH_SU_KIEN', label: 'Ảnh chụp tại sự kiện' },
] as const;

const EVIDENCE_TYPE_LABELS: Record<string, string> = {
  GIAY_CHUNG_NHAN: 'Giấy chứng nhận / Giấy xác nhận',
  GIAY_KHEN: 'Giấy khen / Bằng khen',
  GIAY_XAC_NHAN: 'Giấy chứng nhận / Giấy xác nhận',
  GIAY_HIEN_MAU: 'Giấy chứng nhận hiến máu',
  DANH_SACH_THAM_GIA: 'Ảnh chụp danh sách tham gia',
  VE_CHECKIN: 'Vé điện tử / Check-in',
  ANH_SU_KIEN: 'Ảnh chụp tại sự kiện',
  OTHER: 'Minh chứng khác',
};

const CANONICAL_EVIDENCE_TYPES = new Set<string>(EVIDENCE_TYPE_OPTIONS.map((o) => o.value));

export function normalizeEvidenceTypeForSelect(code?: string | null): string {
  const key = (code || '').trim().toUpperCase();
  if (CANONICAL_EVIDENCE_TYPES.has(key)) return key;
  return 'GIAY_CHUNG_NHAN';
}

export function formatEvidenceTypeLabel(evidenceType?: string | null): string {
  if (!evidenceType) return '—';
  const key = evidenceType.trim().toUpperCase();
  return EVIDENCE_TYPE_LABELS[key] || evidenceType;
}

const stripDiacritics = (raw: string): string =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

/**
 * Tự động phân biệt 5 nhóm minh chứng chuẩn khớp với Model 2 & 5 thang điểm AI:
 * GIAY_CHUNG_NHAN | GIAY_KHEN | GIAY_HIEN_MAU | DANH_SACH_THAM_GIA | ANH_SU_KIEN
 */
export function detectEvidenceTypeFromInspection(
  inspection?: EvidenceInspectionResult | null,
): string | null {
  if (!inspection) return null;
  const rawText = [
    inspection.ocrExtraction?.rawText || '',
    inspection.ocrExtraction?.activityNameExtracted || '',
    inspection.ocrExtraction?.organizerExtracted || '',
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
    /\b(danh\s+sach\s+(sinh\s+vien|tham\s+gia|co\s+vu)|kem\s+theo\s+danh\s+sach)\b/.test(norm) &&
    /\b(stt|mssv|ma\s+sv|lop)\b/.test(norm)
  ) {
    return 'DANH_SACH_THAM_GIA';
  }
  if (
    /\b(giay\s+khen|bang\s+khen|khen\s+thuong|dat\s+giai|giai\s+(nhat|nhi|ba|khuyen\s+khich)|huy\s+chuong)\b/.test(
      norm,
    )
  ) {
    return 'GIAY_KHEN';
  }
  if (/\b(giay\s+chung\s+nhan|chung\s+nhan|giay\s+xac\s+nhan|xac\s+nhan\s+tham\s+gia|certificate)\b/.test(norm)) {
    return 'GIAY_CHUNG_NHAN';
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
