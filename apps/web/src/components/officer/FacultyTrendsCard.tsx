import React, { useMemo, useState } from 'react';
import { TrendingUp, BarChart3 } from 'lucide-react';
import type { FacultyTrendTerm } from '../../lib/facultyAnalytics';

interface FacultyTrendsCardProps {
  terms: FacultyTrendTerm[];
  currentTermId: string;
}

function shortTermLabel(term: FacultyTrendTerm) {
  if (term.termCode && /^\d{4}_[123]$/.test(term.termCode)) {
    const [year, sem] = term.termCode.split('_');
    return `HK${sem} · ${year}`;
  }
  return term.termCode || term.termName;
}

export const FacultyTrendsCard: React.FC<FacultyTrendsCardProps> = ({ terms, currentTermId }) => {
  const recentTerms = useMemo(() => terms.slice(-6), [terms]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const activeTerm = useMemo(() => {
    if (hoveredId) {
      return recentTerms.find((t) => t.termId === hoveredId) || null;
    }
    const scoredTerms = recentTerms.filter((t) => typeof t.avgScore === 'number');
    return (
      recentTerms.find((t) => t.termId === currentTermId && typeof t.avgScore === 'number') ||
      scoredTerms[scoredTerms.length - 1] ||
      recentTerms.find((t) => t.termId === currentTermId) ||
      recentTerms[recentTerms.length - 1] ||
      null
    );
  }, [hoveredId, recentTerms, currentTermId]);

  const scoredCount = recentTerms.filter((t) => typeof t.avgScore === 'number').length;

  return (
    <div className="flex h-full flex-col justify-between gap-4" data-testid="faculty-trends-chart">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold font-heading text-[#0A0A0A] flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-[#1D6FC2]" />
            Xu hướng điểm rèn luyện của Khoa
          </h2>
          <p className="mt-0.5 text-xs text-[#6B6B6B]">
            So sánh điểm trung bình công bố qua {recentTerms.length || 0} học kỳ gần nhất.
          </p>
        </div>
        {scoredCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D6FC2] tabular-nums">
            {scoredCount}/{recentTerms.length} kỳ có điểm
          </span>
        )}
      </div>

      {/* Chart Body */}
      {recentTerms.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
          <BarChart3 className="h-8 w-8 text-slate-300" />
          <p className="text-xs text-[#64748B]">Chưa có dữ liệu lịch sử học kỳ của Khoa.</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-end">
          {/* Reference grid + vertical bars */}
          <div className="relative flex items-end justify-between gap-2.5 h-44 pt-5 pb-1 px-2 border-b border-[#E2E8F0]">
            {/* Horizontal guide lines at 50 & 80 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-[50%] border-t border-dashed border-slate-200"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-[80%] border-t border-dashed border-slate-200"
            />

            {recentTerms.map((t) => {
              const hasScore = typeof t.avgScore === 'number';
              const barH = hasScore ? Math.max(12, Math.min(100, t.avgScore!)) : 10;
              const isCurrent = t.termId === currentTermId;
              const isHovered = hoveredId === t.termId;

              return (
                <button
                  key={t.termId}
                  type="button"
                  onMouseEnter={() => setHoveredId(t.termId)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(t.termId)}
                  onBlur={() => setHoveredId(null)}
                  className="relative z-10 flex-1 flex flex-col items-center gap-1.5 h-full justify-end group focus:outline-none cursor-pointer"
                  title={`${t.termName}: ${hasScore ? `${t.avgScore!.toFixed(2)} điểm (${t.publishedCount}/${t.totalStudents} SV)` : `Chưa công bố (${t.totalStudents} SV)`}`}
                >
                  <span
                    className={`text-[11px] font-bold tabular-nums transition-colors ${
                      hasScore
                        ? isCurrent
                          ? 'text-[#059669]'
                          : 'text-[#0F172A] group-hover:text-[#1D6FC2]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {hasScore ? t.avgScore!.toFixed(1) : '—'}
                  </span>

                  <div className="w-full max-w-[44px] flex-1 flex items-end">
                    <div
                      style={{ height: `${barH}%` }}
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        hasScore
                          ? isCurrent
                            ? 'bg-gradient-to-t from-[#059669] to-[#34D399] shadow-xs'
                            : isHovered
                            ? 'bg-gradient-to-t from-[#175A9E] to-[#3B82F6] shadow-xs'
                            : 'bg-gradient-to-t from-[#1D6FC2] to-[#60A5FA]'
                          : isCurrent
                          ? 'bg-amber-200/80 border border-dashed border-amber-400'
                          : 'bg-slate-200/80'
                      }`}
                    />
                  </div>

                  <div className="flex flex-col items-center leading-tight">
                    <span
                      className={`text-[10px] font-semibold truncate max-w-[78px] ${
                        isCurrent ? 'text-[#1D6FC2]' : 'text-[#475569]'
                      }`}
                    >
                      {shortTermLabel(t)}
                    </span>
                    <span className="text-[10px] text-[#94A3B8] tabular-nums">
                      {t.publishedCount > 0 ? `${t.publishedCount} SV` : `${t.totalStudents} SV`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Focused term footer summary */}
          {activeTerm && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475569]">
              <span className="font-semibold text-[#0F172A] truncate">
                {activeTerm.termName}
                {activeTerm.termId === currentTermId ? ' (Kỳ đang xem)' : ''}
              </span>
              <div className="flex items-center gap-3 tabular-nums">
                <span>
                  Điểm TB:{' '}
                  <strong className="text-[#1D6FC2]">
                    {typeof activeTerm.avgScore === 'number' ? activeTerm.avgScore.toFixed(2) : 'Chưa có'}
                  </strong>
                </span>
                <span>
                  Công bố:{' '}
                  <strong className="text-[#0F172A]">
                    {activeTerm.publishedCount}/{activeTerm.totalStudents}
                  </strong>
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
