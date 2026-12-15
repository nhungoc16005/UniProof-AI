import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PieChart, BarChart3, Award, TrendingUp } from 'lucide-react';

type SummaryMap = Record<string, number>;
type FacultyRow = {
  id: string;
  name: string;
  total: number;
  excluded?: number;
  sent: number;
  published: number;
  pendingAppeals: number;
};
type ClassProgressItem = {
  id: string;
  facultyId: string;
  total: number;
  notSubmitted: number;
  reviewing: number;
  ready: number;
  sent: number;
  published: number;
  recordedNotSubmitted: number;
};

type Distribution = {
  XUAT_SAC?: number;
  TOT?: number;
  KHA?: number;
  TRUNG_BINH?: number;
  YEU?: number;
};

type TermTrend = {
  termId?: string;
  id?: string;
  termName?: string;
  name?: string;
  avgScore?: number | null;
  totalEvaluated?: number;
};

export const AdminCharts: React.FC<{
  termId: string;
  totalStudents: number;
  summary: SummaryMap;
  faculties: FacultyRow[];
  classProgress?: ClassProgressItem[];
  reportData?: {
    totalEvaluated?: number;
    pendingStudents?: number;
    averageScore?: number | null;
    distribution?: Distribution;
  } | null;
  trends?: { terms?: TermTrend[] } | null;
}> = ({
  termId,
  totalStudents,
  summary,
  faculties,
  classProgress = [],
  reportData,
  trends,
}) => {
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);

  // 1. Donut Chart Data (Cơ cấu trạng thái)
  const slices = useMemo(() => {
    const raw = [
      { key: 'NOT_SUBMITTED', label: 'Chưa nộp', count: summary.notSubmitted || 0, color: '#94A3B8' },
      { key: 'REVIEWING', label: 'Khoa đang chấm', count: summary.reviewing || 0, color: '#F59E0B' },
      { key: 'RETURNED', label: 'Cần chỉnh sửa', count: summary.returned || 0, color: '#EF4444' },
      { key: 'READY', label: 'Hoàn tất chấm', count: summary.ready || 0, color: '#0EA5E9' },
      {
        key: 'SENT',
        label: 'Chờ CTSV công bố',
        count: Math.max(0, (summary.sent || 0) - (summary.published || 0)),
        color: '#1D6FC2',
      },
      { key: 'PUBLISHED', label: 'Đã công bố tạm', count: summary.published || 0, color: '#10B981' },
      { key: 'NOT_SUBMITTED_RECORDED', label: 'Không nộp / loại trừ', count: summary.recordedNotSubmitted || 0, color: '#475569' },
    ];
    return raw;
  }, [summary]);

  const donutArcs = useMemo(() => {
    const total = Math.max(1, totalStudents);
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return slices
      .filter((s) => s.count > 0)
      .map((s) => {
        const dash = (s.count / total) * circumference;
        const arc = {
          ...s,
          pct: Math.round((s.count / total) * 100),
          strokeDasharray: `${dash} ${circumference}`,
          strokeDashoffset: -offset,
        };
        offset += dash;
        return arc;
      });
  }, [slices, totalStudents]);

  const activeSlice = slices.find((s) => s.key === hoveredSlice);

  // 2. Faculty Stacked Bar Breakdown (aggregating from classProgress when available)
  const facultyBreakdown = useMemo(() => {
    const byFaculty = new Map<
      string,
      { published: number; waitingPublish: number; processing: number; notSubmitted: number; total: number }
    >();
    for (const cls of classProgress) {
      const cur = byFaculty.get(cls.facultyId) || {
        published: 0,
        waitingPublish: 0,
        processing: 0,
        notSubmitted: 0,
        total: 0,
      };
      cur.published += cls.published;
      cur.waitingPublish += Math.max(0, cls.sent - cls.published);
      cur.processing += cls.reviewing + cls.ready;
      cur.notSubmitted += cls.notSubmitted;
      cur.total += cls.total;
      byFaculty.set(cls.facultyId, cur);
    }

    return faculties.map((f) => {
      const agg = byFaculty.get(f.id);
      if (agg && agg.total > 0) {
        return { ...f, ...agg };
      }
      const waitingPublish = Math.max(0, (f.sent || 0) - (f.published || 0));
      const remaining = Math.max(0, (f.total || 0) - (f.sent || 0) - (f.excluded || 0));
      return {
        ...f,
        published: f.published || 0,
        waitingPublish,
        processing: 0,
        notSubmitted: remaining,
      };
    });
  }, [faculties, classProgress]);

  // 3. Classification Distribution
  const dist = reportData?.distribution || {};
  const gradeBars = [
    { key: 'XUAT_SAC', label: 'Xuất sắc (90–100)', count: dist.XUAT_SAC || 0, color: '#059669' },
    { key: 'TOT', label: 'Tốt (80–89)', count: dist.TOT || 0, color: '#1D6FC2' },
    { key: 'KHA', label: 'Khá (65–79)', count: dist.KHA || 0, color: '#0EA5E9' },
    { key: 'TRUNG_BINH', label: 'Trung bình (50–64)', count: dist.TRUNG_BINH || 0, color: '#F59E0B' },
    { key: 'YEU', label: 'Yếu / Kém (<50)', count: dist.YEU || 0, color: '#EF4444' },
  ];
  const totalEvaluated = reportData?.totalEvaluated || 0;
  const maxGradeCount = Math.max(1, ...gradeBars.map((g) => g.count));

  const termTrends = useMemo(() => {
    const list = trends?.terms || [];
    return list.slice(-6);
  }, [trends]);

  return (
    <section aria-label="Sơ đồ thống kê phân tích" className="space-y-4">
      {/* Row 1: Donut Cơ cấu trạng thái (5 cols) + Cột xếp chồng theo Khoa (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Donut Card */}
        <div className="lg:col-span-5 rounded-[14px] border border-[#E2E8F0] bg-white p-4 sm:p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold font-heading text-[#0F172A] flex items-center gap-2">
                <PieChart className="w-4 h-4 text-[#1D6FC2]" />
                Cơ cấu hồ sơ toàn trường
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Phân bổ {totalStudents.toLocaleString('vi-VN')} sinh viên theo trạng thái xử lý
              </p>
            </div>
          </div>

          {totalStudents === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">Chưa có dữ liệu sinh viên trong kỳ.</div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
              {/* SVG Donut */}
              <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                  <circle cx="70" cy="70" r="56" fill="none" stroke="#F1F5F9" strokeWidth="18" />
                  {donutArcs.map((arc) => {
                    const isHovered = hoveredSlice === arc.key;
                    return (
                      <circle
                        key={arc.key}
                        cx="70"
                        cy="70"
                        r="56"
                        fill="none"
                        stroke={arc.color}
                        strokeWidth={isHovered ? 22 : 18}
                        strokeDasharray={arc.strokeDasharray}
                        strokeDashoffset={arc.strokeDashoffset}
                        className="transition-all duration-200 cursor-pointer"
                        onMouseEnter={() => setHoveredSlice(arc.key)}
                        onMouseLeave={() => setHoveredSlice(null)}
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] line-clamp-1">
                    {activeSlice ? activeSlice.label : 'Tổng SV'}
                  </span>
                  <span className="text-2xl font-extrabold font-heading text-[#0F172A] tabular-nums leading-tight">
                    {activeSlice ? activeSlice.count : totalStudents}
                  </span>
                  <span className="text-[11px] font-semibold text-[#1D6FC2] tabular-nums">
                    {activeSlice
                      ? `${Math.round((activeSlice.count / Math.max(1, totalStudents)) * 100)}%`
                      : `${Math.round(((summary.sent || 0) / Math.max(1, totalStudents)) * 100)}% đã gửi`}
                  </span>
                </div>
              </div>

              {/* Interactive Legend */}
              <ul className="flex-1 w-full space-y-1.5">
                {slices.map((s) => {
                  const pct = totalStudents > 0 ? Math.round((s.count / totalStudents) * 100) : 0;
                  return (
                    <li key={s.key}>
                      <Link
                        to={`/admin/results?termId=${termId}&state=${s.key}`}
                        onMouseEnter={() => setHoveredSlice(s.key)}
                        onMouseLeave={() => setHoveredSlice(null)}
                        className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
                          hoveredSlice === s.key ? 'bg-[#F1F5F9]' : 'hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                          <span className="truncate font-medium text-[#334155]">{s.label}</span>
                        </span>
                        <span className="shrink-0 tabular-nums font-bold text-[#0F172A]">
                          {s.count} <span className="text-[#64748B] font-normal">({pct}%)</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Stacked Bar Chart by Faculty */}
        <div className="lg:col-span-7 rounded-[14px] border border-[#E2E8F0] bg-white p-4 sm:p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold font-heading text-[#0F172A] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1D6FC2]" />
                So sánh tiến độ xử lý giữa các Khoa
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Tỷ lệ hoàn thành và tồn đọng theo từng đơn vị
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#10B981]" />Công bố</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#1D6FC2]" />Chờ CTSV</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#F59E0B]" />Đang chấm</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#CBD5E1]" />Chưa nộp</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#475569]" />Không nộp / loại trừ</span>
            </div>
          </div>

          {facultyBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">Chưa có dữ liệu phân công Khoa.</div>
          ) : (
            <div className="space-y-2.5 max-h-[290px] overflow-y-auto pr-1">
              {facultyBreakdown.map((f) => {
                const total = Math.max(1, f.total);
                const pubPct = (f.published / total) * 100;
                const waitPct = (f.waitingPublish / total) * 100;
                const procPct = (f.processing / total) * 100;
                const notPct = (f.notSubmitted / total) * 100;
                const excludedPct = ((f.excluded || 0) / total) * 100;
                const donePct = Math.round(((f.published + f.waitingPublish + (f.excluded || 0)) / total) * 100);
                return (
                  <Link
                    key={f.id}
                    to={`/admin/results?termId=${termId}&facultyId=${f.id}`}
                    className="block group rounded-lg p-1.5 -mx-1.5 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <span className="font-semibold text-[#0F172A] group-hover:text-[#1D6FC2] truncate">
                        {f.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-[#475569] font-medium">
                        <strong className="text-[#0F172A]">{f.published + f.waitingPublish + (f.excluded || 0)}/{f.total}</strong> ({donePct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[#E2E8F0] overflow-hidden flex">
                      {pubPct > 0 && <div style={{ width: `${pubPct}%` }} className="bg-[#10B981] h-full" title={`Đã công bố: ${f.published}`} />}
                      {waitPct > 0 && <div style={{ width: `${waitPct}%` }} className="bg-[#1D6FC2] h-full" title={`Chờ CTSV: ${f.waitingPublish}`} />}
                      {procPct > 0 && <div style={{ width: `${procPct}%` }} className="bg-[#F59E0B] h-full" title={`Khoa đang chấm: ${f.processing}`} />}
                      {excludedPct > 0 && <div style={{ width: `${excludedPct}%` }} className="bg-[#475569] h-full" title={`Không nộp / loại trừ: ${f.excluded}`} />}
                      {notPct > 0 && <div style={{ width: `${notPct}%` }} className="bg-[#CBD5E1] h-full" title={`Chưa nộp: ${f.notSubmitted}`} />}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Phân bố xếp loại rèn luyện + Xu hướng các học kỳ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Grade Distribution */}
        <div className="lg:col-span-6 rounded-[14px] border border-[#E2E8F0] bg-white p-4 sm:p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold font-heading text-[#0F172A] flex items-center gap-2">
                <Award className="w-4 h-4 text-[#1D6FC2]" />
                Phân bố xếp loại kết quả công bố
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                {totalEvaluated > 0
                  ? `${totalEvaluated} sinh viên đã có kết quả · Điểm TB: ${reportData?.averageScore ?? '—'}`
                  : 'Chưa có kết quả công bố trong kỳ này'}
              </p>
            </div>
            <Link to={`/admin/results?termId=${termId}`} className="text-xs font-semibold text-[#1D6FC2] hover:underline shrink-0">
              Xem chi tiết &amp; Xuất Excel →
            </Link>
          </div>

          <div className="space-y-2.5">
            {gradeBars.map((g) => {
              const pct = totalEvaluated > 0 ? Math.round((g.count / totalEvaluated) * 100) : 0;
              const barW = totalEvaluated > 0 ? (g.count / maxGradeCount) * 100 : 0;
              return (
                <div key={g.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#334155]">{g.label}</span>
                    <span className="tabular-nums font-bold text-[#0F172A]">
                      {g.count} <span className="text-[#64748B] font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      style={{ width: `${barW}%`, backgroundColor: g.color }}
                      className="h-full rounded-full transition-all duration-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Multi-term Trend Chart */}
        <div className="lg:col-span-6 rounded-[14px] border border-[#E2E8F0] bg-white p-4 sm:p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold font-heading text-[#0F172A] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#1D6FC2]" />
                Xu hướng điểm trung bình qua các học kỳ
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                So sánh điểm rèn luyện trung bình giữa các kỳ gần nhất
              </p>
            </div>
          </div>

          {termTrends.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">
              Chưa có dữ liệu xu hướng nhiều học kỳ để hiển thị.
            </div>
          ) : (
            <div className="flex items-end justify-between gap-3 h-40 pt-4 pb-1 px-2 border-b border-[#E2E8F0]">
              {termTrends.map((t, idx) => {
                const score = typeof t.avgScore === 'number' ? t.avgScore : 0;
                const barH = Math.max(8, Math.min(100, score));
                const name = t.termName || t.name || `Kỳ ${idx + 1}`;
                return (
                  <div key={t.termId || t.id || idx} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
                    <span className="text-[11px] font-bold text-[#0F172A] tabular-nums">
                      {typeof t.avgScore === 'number' ? t.avgScore.toFixed(1) : '—'}
                    </span>
                    <div className="w-full max-w-[44px] flex-1 flex items-end">
                      <div
                        style={{ height: `${typeof t.avgScore === 'number' ? barH : 12}%` }}
                        className={`w-full rounded-t-lg transition-all duration-300 ${
                          typeof t.avgScore === 'number'
                            ? 'bg-gradient-to-t from-[#1D6FC2] to-[#60A5FA] group-hover:from-[#175A9E] group-hover:to-[#3B82F6]'
                            : 'bg-[#E2E8F0]'
                        }`}
                        title={`${name}: ${typeof t.avgScore === 'number' ? t.avgScore.toFixed(2) + ' điểm' : 'Chưa công bố'}`}
                      />
                    </div>
                    <span className="text-[10px] font-medium text-[#64748B] truncate max-w-[80px] text-center" title={name}>
                      {name}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
