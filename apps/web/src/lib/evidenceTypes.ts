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

const EVIDENCE_TYPE_LABELS: Record<string, string> = {
  GIAY_CHUNG_NHAN: 'Giấy chứng nhận',
  GIAY_KHEN: 'Giấy khen / Bằng khen',
  GIAY_XAC_NHAN: 'Giấy xác nhận có dấu',
  GIAY_HIEN_MAU: 'Giấy chứng nhận hiến máu',
  VE_CHECKIN: 'Vé điện tử / Check-in',
  ANH_SU_KIEN: 'Ảnh chụp tại sự kiện',
  OTHER: 'Minh chứng khác',
};

export function formatEvidenceTypeLabel(code?: string | null): string {
  if (!code) return '—';
  const key = code.trim().toUpperCase();
  return EVIDENCE_TYPE_LABELS[key] || code;
}

const stripDiacritics = (raw: string): string =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

/**
 * Tự động phân biệt Giấy chứng nhận / Giấy khen / Giấy xác nhận / Hiến máu / Ảnh sự kiện
 * dựa trên văn bản OCR và kết quả phân loại bối cảnh Model 2.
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

  if (sceneClass === 'GIAY_HIEN_MAU' || /\bhien\s+mau\b/.test(norm)) {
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
  if (sceneClass.startsWith('SU_KIEN_')) {
    return 'ANH_SU_KIEN';
  }
  return null;
}
