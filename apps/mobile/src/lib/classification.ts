export type ClassificationLabel = 'Xuất sắc' | 'Tốt' | 'Khá' | 'Trung bình' | 'Yếu';

export const NO_CLASSIFICATION_LABEL = 'Chưa xếp loại';

export function classifyScore(score: number): ClassificationLabel {
  if (score >= 90) return 'Xuất sắc';
  if (score >= 80) return 'Tốt';
  if (score >= 65) return 'Khá';
  if (score >= 50) return 'Trung bình';
  return 'Yếu';
}

export function getClassificationTone(labelOrScore: string | number | null | undefined): {
  label: string;
  bg: string;
  text: string;
  border: string;
} {
  const label =
    typeof labelOrScore === 'number'
      ? classifyScore(labelOrScore)
      : !labelOrScore ||
          ['CHUA_XEP_LOAI', 'CHƯA_XẾP_LOẠI', 'CHƯA XẾP LOẠI', 'CHƯA CÔNG BỐ'].includes(
            String(labelOrScore).toUpperCase(),
          )
        ? NO_CLASSIFICATION_LABEL
        : String(labelOrScore);

  switch (label) {
    case 'Xuất sắc':
      return { label, bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' };
    case 'Tốt':
      return { label, bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' };
    case 'Khá':
      return { label, bg: '#F0F9FF', text: '#0369A1', border: '#BAE6FD' };
    case 'Trung bình':
      return { label, bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' };
    case 'Yếu':
    case 'Kém':
      return { label, bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' };
    default:
      return { label: NO_CLASSIFICATION_LABEL, bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' };
  }
}
