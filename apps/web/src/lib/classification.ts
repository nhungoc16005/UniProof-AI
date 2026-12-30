export type ClassificationLabel = 'Xuất sắc' | 'Tốt' | 'Khá' | 'Trung bình' | 'Yếu';

export const NO_CLASSIFICATION_LABEL = 'Chưa xếp loại';

export function classifyScore(score: number): ClassificationLabel {
  if (score >= 90) return 'Xuất sắc';
  if (score >= 80) return 'Tốt';
  if (score >= 65) return 'Khá';
  if (score >= 50) return 'Trung bình';
  return 'Yếu';
}

export function getClassificationBadge(score: number): { label: ClassificationLabel; color: string } {
  const label = classifyScore(score);
  switch (label) {
    case 'Xuất sắc':
      return { label, color: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    case 'Tốt':
      return { label, color: 'bg-blue-50 text-blue-800 border-blue-200' };
    case 'Khá':
      return { label, color: 'bg-sky-50 text-sky-800 border-sky-200' };
    case 'Trung bình':
      return { label, color: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'Yếu':
      return { label, color: 'bg-rose-50 text-rose-800 border-rose-200' };
  }
}
