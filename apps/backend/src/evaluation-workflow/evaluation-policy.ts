// The same policy is used by queue readiness, handoff and publication validation.
export const unresolvedEvidenceStatuses = ['PROCESSING', 'PLAUSIBLE', 'VERIFIED', 'NEEDS_HUMAN_REVIEW', 'NEEDS_SUPPLEMENT', 'APPEALING', 'INVALID'] as const;
export const classification = (score: number) => score >= 90 ? 'Xuất sắc' : score >= 80 ? 'Tốt' : score >= 65 ? 'Khá' : score >= 50 ? 'Trung bình' : 'Yếu';
export function sendBlockers(submitted: boolean, complete: boolean, pendingEvidence: number, pendingAppeals: number) {
  return [!submitted && 'Sinh viên chưa nộp phiếu', !complete && 'Chưa xác minh và chốt đủ tiêu chí', pendingEvidence > 0 && `${pendingEvidence} minh chứng chưa xử lý`, pendingAppeals > 0 && `${pendingAppeals} phúc khảo chờ xử lý`].filter(Boolean) as string[];
}
export function roundScore(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
export function distributionBucketKey(score: number): 'XUAT_SAC' | 'TOT' | 'KHA' | 'TRUNG_BINH' | 'YEU' {
  const label = classification(score);
  if (label === 'Xuất sắc') return 'XUAT_SAC';
  if (label === 'Tốt') return 'TOT';
  if (label === 'Khá') return 'KHA';
  if (label === 'Trung bình') return 'TRUNG_BINH';
  return 'YEU';
}
export function sumCategory(maxScore: number, scores: Array<number | null | undefined>) {
  const raw = scores.reduce<number>((sum, score) => sum + (score ?? 0), 0);
  return roundScore(Math.min(maxScore, Math.max(0, raw)));
}


export function appealBlocker(status: string, deadline: Date, snapshot: unknown, assessmentId?: string | null, pending = false) {
  if (!['ACTIVE', 'REVIEWING'].includes(status)) return 'Kỳ không nhận phúc khảo';
  if (!snapshot) return 'Chưa công bố kết quả';
  if (new Date() > deadline) return 'Đã hết hạn phúc khảo';
  const data = snapshot as { categories?: { criteria?: { assessment?: { id: string; officialScore?: number } }[] }[] };
  if (!assessmentId || !data.categories?.some(c => c.criteria?.some(i =>
    i.assessment?.id === assessmentId && i.assessment.officialScore != null))) return 'Tiêu chí chưa có điểm công bố';
  return pending ? 'Đang chờ Khoa giải quyết' : null;
}

export function studentWindowOpen(status: string, returned: boolean, deadline: Date) {
  return (status === 'ACTIVE' || (returned && status === 'REVIEWING')) && new Date() <= deadline;
}

export function supplementLimit(review: Date, requested?: Date | null) {
  return requested && requested < review ? requested : review;
}

export function criterionReady(row?: { status: string; suggestedScore: number | null; verificationNote: string | null }) {
  return row?.status === 'READY_FOR_REVIEW' && row.suggestedScore != null && !!row.verificationNote?.trim();
}

export function criterionComplete(row?: { status: string; officialScore: number | null; verificationNote: string | null }) {
  return row?.status === 'FINALIZED' && row.officialScore != null && !!row.verificationNote?.trim();
}
