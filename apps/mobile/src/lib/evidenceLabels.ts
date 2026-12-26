import { EvidenceStatus } from '../types';

export const EVIDENCE_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'GIAY_CHUNG_NHAN', label: 'Giấy chứng nhận' },
  { value: 'GIAY_XAC_NHAN', label: 'Giấy xác nhận / Quyết định' },
  { value: 'GIAY_KHEN', label: 'Giấy khen / Bằng khen' },
  { value: 'GIAY_HIEN_MAU', label: 'Giấy chứng nhận hiến máu' },
  { value: 'VE_CHECKIN', label: 'Vé tham dự / Điểm danh' },
  { value: 'ANH_SU_KIEN', label: 'Ảnh chụp tham gia sự kiện' },
  { value: 'OTHER', label: 'Tài liệu minh chứng khác' },
];

export const DECLARED_ROLE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'PARTICIPANT', label: 'Tham gia chính / Thành viên' },
  { value: 'CHEERLEADER', label: 'Cổ vũ / Tham dự' },
  { value: 'ORGANIZER', label: 'Ban tổ chức / Cộng tác viên' },
  { value: 'CONSOLATION_OR_HIGHER', label: 'Đạt giải / Được khen thưởng' },
];

export function getEvidenceTypeLabel(type?: string | null): string {
  if (type === 'CHUNG_CHI') return 'Giấy chứng nhận';
  const found = EVIDENCE_TYPE_OPTIONS.find((item) => item.value === type);
  return found ? found.label : 'Tài liệu minh chứng';
}

export function getDeclaredRoleLabel(role?: string | null): string {
  if (role === 'AWARDEE') return 'Đạt giải / Được khen thưởng';
  if (role === 'MEMBER') return 'Tham gia chính / Thành viên';
  const found = DECLARED_ROLE_OPTIONS.find((item) => item.value === role);
  return found ? found.label : 'Tham gia';
}

export function getEvidenceStatusMeta(status: EvidenceStatus | string): {
  label: string;
  bg: string;
  text: string;
  border: string;
} {
  switch (status) {
    case 'DRAFT':
      return { label: 'Bản nháp', bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' };
    case 'PROCESSING':
      return { label: 'Đang xử lý AI', bg: '#F5F3FF', text: '#6D28D9', border: '#DDD6FE' };
    case 'VERIFIED':
    case 'APPROVED':
      return { label: 'Hợp lệ', bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' };
    case 'PLAUSIBLE':
    case 'NEEDS_HUMAN_REVIEW':
      return { label: 'Chờ duyệt', bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' };
    case 'NEEDS_SUPPLEMENT':
      return { label: 'Cần bổ sung', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' };
    case 'REJECTED':
    case 'INVALID':
      return { label: 'Từ chối', bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' };
    case 'APPEALING':
      return { label: 'Đang phúc khảo', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' };
    case 'WITHDRAWN':
      return { label: 'Đã rút', bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0' };
    default:
      return { label: 'Chờ xử lý', bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' };
  }
}
