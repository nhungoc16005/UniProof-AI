import React from 'react';
import { Award, ChevronRight } from 'lucide-react';
import { percentage } from '../../lib/facultyAnalytics';

type ReportSummary = {
  total: number;
  totalEvaluated: number;
  pendingStudents: number;
  averageScore: number | null;
  distribution: Record<string, number>;
  source: string;
  summary?: { recordedNotSubmitted?: number };
  classProgress?: {
    id: string;
    code: string;
    total: number;
    completed: number;
    pending: number;
    average: number | null;
  }[];
};

const GRADE_LEVELS = [
  { key: 'XUAT_SAC', label: 'Xuất sắc', range: '≥ 90', color: '#059669' },
  { key: 'TOT', label: 'Tốt', range: '80 – 89', color: '#1D6FC2' },
  { key: 'KHA', label: 'Khá', range: '65 – 79', color: '#0284C7' },
  { key: 'TRUNG_BINH', label: 'Trung bình', range: '50 – 64', color: '#F59E0B' },
  { key: 'YEU', label: 'Yếu', range: '< 50', color: '#EF4444' },
] as const;

export const FacultyResultsCard: React.FC<{
  report: ReportSummary | null;
  termId: string;
  onOpenLookup?: (classId?: string) => void;
}> = ({ report, onOpenLookup }) => {
  if (!report) {
    return (
      <div className="py-8 text-center text-xs text-[#6B6B6B]">
        Đang tổng hợp kết quả công bố…
      </div>
    );
  }

  const { total, totalEvaluated, pendingStudents, averageScore, distribution } = report;
  const maxGradeCount = Math.max(1, ...GRADE_LEVELS.map((g) => distribution[g.key] || 0));
  const recorded = report.summary?.recordedNotSubmitted ?? 0;

  return (
    <div className="flex h-full flex-col justify-between gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold font-heading text-[#0A0A0A] flex items-center gap-1.5">
            <Award className="h-4 w-4 text-[#1D6FC2]" />
            Kết quả &amp; Phổ điểm
          </h2>
          <p className="mt-0.5 text-xs text-[#6B6B6B]">
            Phiên bản công bố chính thức mới nhất của kỳ.
          </p>
        </div>
        {onOpenLookup && (
          <button
            type="button"
            onClick={() => onOpenLookup()}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#1D6FC2] hover:underline cursor-pointer"
          >
            Tra cứu <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* 3 Contextual Stats */}
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/80 px-2 py-2.5">
          <span className="block text-[10px] font-semibold text-[#065F46] uppercase tracking-wider">Đã công bố</span>
          <strong className="mt-0.5 block text-base font-bold font-heading text-[#059669] tabular-nums">
            {totalEvaluated}/{total}
          </strong>
          <span className="block text-[10px] text-[#065F46] font-medium tabular-nums">
            {percentage(totalEvaluated, total)}%
          </span>
        </div>
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/80 px-2 py-2.5">
          <span className="block text-[10px] font-semibold text-[#92400E] uppercase tracking-wider">Chưa có KQ</span>
          <strong className="mt-0.5 block text-base font-bold font-heading text-[#D97706] tabular-nums">
            {pendingStudents}
          </strong>
          <span className="block text-[10px] text-[#92400E] font-medium tabular-nums">
            {percentage(pendingStudents, total)}%
          </span>
        </div>
        <div className="rounded-xl border border-[#C2DBF2] bg-[#F0F6FC]/80 px-2 py-2.5">
          <span className="block text-[10px] font-semibold text-[#12457A] uppercase tracking-wider">Điểm TB</span>
          <strong className="mt-0.5 block text-base font-bold font-heading text-[#1D6FC2] tabular-nums">
            {averageScore !== null && averageScore !== undefined ? averageScore : '—'}
          </strong>
          <span className="block text-[10px] text-[#12457A] font-medium">thang 100</span>
        </div>
      </div>

      {/* Full-width Grade Distribution */}
      <div className="flex-1 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#0F172A]">Phổ điểm xếp loại</p>
          {totalEvaluated === 0 && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-[#64748B]">
              Chưa có điểm công bố
            </span>
          )}
        </div>

        <div className="space-y-2">
          {GRADE_LEVELS.map((grade) => {
            const count = distribution[grade.key] || 0;
            const pctVal = totalEvaluated > 0 ? percentage(count, totalEvaluated) : 0;
            const barWidth = totalEvaluated > 0 ? Math.round((count / maxGradeCount) * 100) : 0;

            return (
              <div key={grade.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-[#334155] font-medium">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: grade.color }}
                    />
                    <span>{grade.label}</span>
                    <span className="text-[10px] text-[#94A3B8] font-normal">({grade.range})</span>
                  </span>
                  <span className="tabular-nums font-bold text-[#0F172A]">
                    {count} <span className="text-[#64748B] font-normal">({pctVal}%)</span>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${barWidth}%`, backgroundColor: grade.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer callouts */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5 text-[11px] text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#D97706] shrink-0" />
          Chưa có KQ: <strong className="text-[#0F172A]">{pendingStudents} SV</strong>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#BE123C] shrink-0" />
          Không nộp quy chế: <strong className="text-[#0F172A]">{recorded} SV</strong>
        </span>
      </div>
    </div>
  );
};
