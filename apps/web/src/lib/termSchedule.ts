import { Term } from '../types';

export type SemesterNumber = 1 | 2;

export interface TermDateRange {
  startDate: string; // YYYY-MM-DD
  submissionDeadline: string; // YYYY-MM-DD
  reviewDeadline: string; // YYYY-MM-DD
  appealDeadline: string; // YYYY-MM-DD
}

export interface TermDurationPreset {
  id: 'STANDARD' | 'FAST' | 'EXTENDED';
  label: string;
  shortLabel: string;
  submitDays: number;
  reviewDays: number;
  appealDays: number;
}

export const TERM_DURATION_PRESETS: readonly TermDurationPreset[] = [
  { id: 'STANDARD', label: 'Chuẩn trường (30 · 15 · 10 ngày)', shortLabel: 'Chuẩn (30·15·10)', submitDays: 30, reviewDays: 15, appealDays: 10 },
  { id: 'FAST', label: 'Rút gọn (14 · 7 · 5 ngày)', shortLabel: 'Rút gọn (14·7·5)', submitDays: 14, reviewDays: 7, appealDays: 5 },
  { id: 'EXTENDED', label: 'Mở rộng (45 · 20 · 14 ngày)', shortLabel: 'Mở rộng (45·20·14)', submitDays: 45, reviewDays: 20, appealDays: 14 },
] as const;

export function toYmdLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isoToVnYmd(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function diffDaysYmd(startYmd: string, endYmd: string): number {
  if (!startYmd || !endYmd) return 0;
  const [y1, m1, d1] = startYmd.split('-').map(Number);
  const [y2, m2, d2] = endYmd.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function toVnStartIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00+07:00`).toISOString();
}

export function toVnEndOfDayIso(ymd: string): string {
  return new Date(`${ymd}T23:59:59+07:00`).toISOString();
}

export function buildTermIdentity(semester: SemesterNumber, academicYearStart: number): { name: string; code: string } {
  return {
    name: `Học kỳ ${semester} (${academicYearStart}-${academicYearStart + 1})`,
    code: `${academicYearStart}_${semester}`,
  };
}

export function parseTermCode(code?: string): { academicYearStart: number; semester: SemesterNumber } | null {
  if (!code) return null;
  const match = String(code).trim().match(/^(\d{4})_([12])$/);
  if (!match) return null;
  return {
    academicYearStart: Number(match[1]),
    semester: Number(match[2]) as SemesterNumber,
  };
}

export function suggestNextTerm(
  existingTerms: Array<Pick<Term, 'code'>>,
  today: Date = new Date(),
): { semester: SemesterNumber; academicYearStart: number; name: string; code: string } {
  const existingCodes = new Set(existingTerms.map((t) => String(t.code || '').trim().toUpperCase()));
  const parsed = existingTerms
    .map((t) => parseTermCode(t.code))
    .filter((v): v is { academicYearStart: number; semester: SemesterNumber } => v !== null)
    .sort((a, b) => (a.academicYearStart !== b.academicYearStart ? b.academicYearStart - a.academicYearStart : b.semester - a.semester));

  let semester: SemesterNumber;
  let academicYearStart: number;

  if (parsed.length > 0) {
    const latest = parsed[0];
    if (latest.semester === 1) {
      semester = 2;
      academicYearStart = latest.academicYearStart;
    } else {
      semester = 1;
      academicYearStart = latest.academicYearStart + 1;
    }
  } else {
    const month = today.getMonth() + 1;
    if (month >= 8) {
      semester = 1;
      academicYearStart = today.getFullYear();
    } else {
      semester = 2;
      academicYearStart = today.getFullYear() - 1;
    }
  }

  // Đảm bảo không trùng mã đã có
  for (let guard = 0; guard < 12; guard++) {
    const candidate = buildTermIdentity(semester, academicYearStart);
    if (!existingCodes.has(candidate.code.toUpperCase())) {
      return { semester, academicYearStart, ...candidate };
    }
    if (semester === 1) {
      semester = 2;
    } else {
      semester = 1;
      academicYearStart += 1;
    }
  }

  return { semester, academicYearStart, ...buildTermIdentity(semester, academicYearStart) };
}

export function applyDurationPreset(startDateYmd: string, preset: TermDurationPreset): TermDateRange {
  const submissionDeadline = addDaysYmd(startDateYmd, preset.submitDays);
  const reviewDeadline = addDaysYmd(submissionDeadline, preset.reviewDays);
  const appealDeadline = addDaysYmd(reviewDeadline, preset.appealDays);
  return {
    startDate: startDateYmd,
    submissionDeadline,
    reviewDeadline,
    appealDeadline,
  };
}

export function cascadeTermDates(
  current: TermDateRange,
  changedField: keyof TermDateRange,
  newValue: string,
  autoShiftOnStart = true,
): { dates: TermDateRange; autoAdjustedNote: string } {
  if (!newValue) {
    return { dates: { ...current, [changedField]: newValue }, autoAdjustedNote: '' };
  }

  const prevSubmitGap = Math.max(1, diffDaysYmd(current.startDate, current.submissionDeadline) || 30);
  const prevReviewGap = Math.max(1, diffDaysYmd(current.submissionDeadline, current.reviewDeadline) || 15);
  const prevAppealGap = Math.max(1, diffDaysYmd(current.reviewDeadline, current.appealDeadline) || 10);

  const next: TermDateRange = { ...current, [changedField]: newValue };
  const adjusted: string[] = [];

  if (changedField === 'startDate') {
    if (autoShiftOnStart) {
      next.submissionDeadline = addDaysYmd(newValue, prevSubmitGap);
      next.reviewDeadline = addDaysYmd(next.submissionDeadline, prevReviewGap);
      next.appealDeadline = addDaysYmd(next.reviewDeadline, prevAppealGap);
      return {
        dates: next,
        autoAdjustedNote: `Đã tự động cập nhật các mốc hạn theo Ngày bắt đầu mới (+${prevSubmitGap}/${prevReviewGap}/${prevAppealGap} ngày).`,
      };
    }
    if (next.submissionDeadline && diffDaysYmd(newValue, next.submissionDeadline) < 0) {
      next.submissionDeadline = addDaysYmd(newValue, prevSubmitGap);
      adjusted.push('Hạn nộp');
    }
  }

  if (next.submissionDeadline && next.reviewDeadline && diffDaysYmd(next.submissionDeadline, next.reviewDeadline) < 0) {
    next.reviewDeadline = addDaysYmd(next.submissionDeadline, prevReviewGap);
    adjusted.push('Hạn duyệt');
  }

  if (next.reviewDeadline && next.appealDeadline && diffDaysYmd(next.reviewDeadline, next.appealDeadline) < 0) {
    next.appealDeadline = addDaysYmd(next.reviewDeadline, prevAppealGap);
    adjusted.push('Hạn phúc khảo');
  }

  return {
    dates: next,
    autoAdjustedNote: adjusted.length
      ? `Đã tự điều chỉnh ${adjusted.join(' & ')} để đảm bảo đúng thứ tự mốc thời gian.`
      : '',
  };
}
