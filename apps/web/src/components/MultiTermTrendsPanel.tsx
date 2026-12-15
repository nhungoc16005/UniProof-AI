import React, { useEffect, useState } from 'react';
import { TrendingUp, Building2, Calendar } from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import { errorMessage } from './EvaluationBoard';

interface TrendRow {
  termId: string;
  termCode: string;
  termName: string;
  status: string;
  totalStudents: number;
  sentCount: number;
  excludedStudents: number;
  publishedCount: number;
  completionRate: number;
  avgScore: number | null;
  pendingAppeals: number;
  distribution: {
    XUAT_SAC: number;
    TOT: number;
    KHA: number;
    TRUNG_BINH: number;
    YEU: number;
  };
}

export const MultiTermTrendsPanel: React.FC<{ admin?: boolean }> = ({ admin = false }) => {
  const [facultyId, setFacultyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [terms, setTerms] = useState<TrendRow[]>([]);
  const [faculties, setFaculties] = useState<Array<{ id: string; code: string; name: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiClient
      .getReportTrends(facultyId || undefined)
      .then((res) => {
        if (cancelled) return;
        setTerms(res?.terms || []);
        if (res?.faculties?.length) setFaculties(res.faculties);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [facultyId]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
        Đang tổng hợp số liệu qua các kỳ…
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm text-rose-800">
        {error}
      </div>
    );
  }

  if (!terms.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Chưa có dữ liệu kỳ đánh giá nào để thống kê xu hướng.
      </div>
    );
  }

  // SVG Line chart points for avgScore
  const scoredTerms = terms.filter((t) => t.avgScore !== null);
  const svgWidth = Math.max(360, terms.length * 110);
  const svgHeight = 160;
  const padX = 44;
  const padY = 20;
  const plotW = svgWidth - padX * 2;
  const plotH = svgHeight - padY * 2;

  const linePoints = terms
    .map((t, idx) => {
      if (t.avgScore === null) return null;
      const x = terms.length === 1 ? padX + plotW / 2 : padX + (idx / (terms.length - 1)) * plotW;
      const y = padY + plotH - (Math.min(100, Math.max(0, t.avgScore)) / 100) * plotH;
      return { x, y, term: t };
    })
    .filter((p): p is { x: number; y: number; term: TrendRow } => p !== null);

  return (
    <div className="space-y-5">
      {admin && faculties.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Building2 className="h-4 w-4 text-[#1D6FC2]" />
            <span>Phạm vi thống kê đa kỳ:</span>
          </div>
          <select
            value={facultyId}
            onChange={(e) => setFacultyId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-[#1D6FC2] focus:outline-none"
          >
            <option value="">Toàn trường (Tất cả các Khoa)</option>
            {faculties.map((f) => (
              <option key={f.id} value={f.id}>
                {f.code} — {f.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 1. Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Stacked Distribution per Term */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Phân bổ xếp loại ĐRL qua các kỳ</h3>
            <span className="text-[11px] text-slate-500">Tỷ lệ trên số SV đã công bố</span>
          </div>
          <div className="space-y-3">
            {terms.map((t) => {
              const totalPub =
                t.distribution.XUAT_SAC +
                t.distribution.TOT +
                t.distribution.KHA +
                t.distribution.TRUNG_BINH +
                t.distribution.YEU;
              const pct = (n: number) => (totalPub > 0 ? Math.round((n / totalPub) * 100) : 0);
              return (
                <div key={t.termId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{t.termName}</span>
                    <span className="text-[11px] text-slate-500">{totalPub} SV đã công bố</span>
                  </div>
                  <div className="h-3.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                    {totalPub > 0 && (
                      <>
                        <div style={{ width: `${pct(t.distribution.XUAT_SAC)}%` }} className="bg-emerald-500" title={`Xuất sắc: ${t.distribution.XUAT_SAC}`} />
                        <div style={{ width: `${pct(t.distribution.TOT)}%` }} className="bg-sky-500" title={`Tốt: ${t.distribution.TOT}`} />
                        <div style={{ width: `${pct(t.distribution.KHA)}%` }} className="bg-indigo-400" title={`Khá: ${t.distribution.KHA}`} />
                        <div style={{ width: `${pct(t.distribution.TRUNG_BINH)}%` }} className="bg-amber-400" title={`Trung bình: ${t.distribution.TRUNG_BINH}`} />
                        <div style={{ width: `${pct(t.distribution.YEU)}%` }} className="bg-rose-500" title={`Yếu: ${t.distribution.YEU}`} />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Xuất sắc</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Tốt</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-indigo-400" /> Khá</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Trung bình</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Yếu</span>
          </div>
        </div>

        {/* Average Score Trend Line Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-[#1D6FC2]" />
              Xu hướng điểm ĐRL trung bình
            </h3>
            <span className="text-[11px] text-slate-500">Thang 100 điểm</span>
          </div>

          {scoredTerms.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Chưa có kỳ nào công bố điểm để vẽ biểu đồ xu hướng.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-44">
                {[25, 50, 75, 100].map((v) => {
                  const y = padY + plotH - (v / 100) * plotH;
                  return (
                    <g key={v}>
                      <line x1={padX} y1={y} x2={svgWidth - padX} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                      <text x={8} y={y + 3} fontSize="10" fill="#94A3B8">{v}</text>
                    </g>
                  );
                })}
                {linePoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#1D6FC2"
                    strokeWidth="2.5"
                    points={linePoints.map((p) => `${p.x},${p.y}`).join(' ')}
                  />
                )}
                {linePoints.map((p) => (
                  <g key={p.term.termId}>
                    <circle cx={p.x} cy={p.y} r="4.5" fill="#1D6FC2" stroke="#FFFFFF" strokeWidth="2" />
                    <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#0F172A">
                      {p.term.avgScore}
                    </text>
                    <text x={p.x} y={svgHeight - 4} textAnchor="middle" fontSize="9.5" fill="#64748B">
                      {p.term.termCode}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* 2. Multi-Term Comparison Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3">Học kỳ</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Sĩ số</th>
              <th className="px-4 py-3 text-right">Không nộp / loại trừ</th>
              <th className="px-4 py-3 text-right">Đã xử lý</th>
              <th className="px-4 py-3 text-right">Đã công bố</th>
              <th className="px-4 py-3 text-right">Điểm TB</th>
              <th className="px-4 py-3 text-right">Xuất sắc + Tốt</th>
              <th className="px-4 py-3 text-right">Phúc khảo chờ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {terms.map((t) => {
              const highRank = t.distribution.XUAT_SAC + t.distribution.TOT;
              const highPct = t.publishedCount > 0 ? Math.round((highRank / t.publishedCount) * 100) : 0;
              return (
                <tr key={t.termId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-[#1D6FC2]" />
                      {t.termName}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{t.totalStudents}</td>
                  <td className="px-4 py-3 text-right font-mono">{t.excludedStudents}</td>
                  <td className="px-4 py-3 text-right font-mono">{t.sentCount + t.excludedStudents} ({t.completionRate}%)</td>
                  <td className="px-4 py-3 text-right font-mono">{t.publishedCount}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-[#1D6FC2]">
                    {t.avgScore !== null ? t.avgScore : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-700 font-semibold">
                    {t.publishedCount > 0 ? `${highRank} (${highPct}%)` : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{t.pendingAppeals}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
