import React, { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, CheckCircle2, PieChart } from 'lucide-react';
import { FacultyClassProgress, FacultyKpi, StateCounts, facultyStates, percentage } from '../../lib/facultyAnalytics';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D6FC2]';
const countFormat = (n: number) => n.toLocaleString('vi-VN');
const pct = (n: number, total: number) => percentage(n, total).toLocaleString('vi-VN') + '%';

export function facultyListHref(termId: string, state?: string, classId?: string) {
  const params = new URLSearchParams({ termId });
  if (state) params.set('state', state);
  if (classId) params.set('classId', classId);
  return '/officer/students?' + params.toString();
}

export function FacultyStateChart({ counts, total, termId }: { counts: StateCounts; total: number; termId: string }) {
  const id = useId();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const handedOver = counts.SENT + counts.PUBLISHED;

  const donutArcs = useMemo(() => {
    const r = 56;
    const circumference = 2 * Math.PI * r;
    let accumulated = 0;
    return facultyStates.map((state) => {
      const count = counts[state.key];
      const frac = total > 0 ? count / total : 0;
      const dashLen = frac * circumference;
      const offset = -accumulated * circumference;
      accumulated += frac;
      return {
        ...state,
        count,
        strokeDasharray: `${dashLen} ${circumference}`,
        strokeDashoffset: offset,
      };
    });
  }, [counts, total]);

  const activeState = hoveredKey ? facultyStates.find((s) => s.key === hoveredKey) || null : null;

  return (
    <figure aria-labelledby={id} className="flex h-full flex-col justify-between gap-4" data-testid="faculty-state-chart">
      <figcaption id={id} className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold font-heading text-[#0A0A0A] flex items-center gap-1.5">
            <PieChart className="h-4 w-4 text-[#1D6FC2]" />
            Tiến độ xử lý đánh giá
          </h2>
          <p className="mt-0.5 text-xs text-[#6B6B6B]">
            Phân bố {countFormat(total)} sinh viên theo từng bước thẩm định.
          </p>
        </div>
        <Link className={'text-xs font-semibold text-[#1D6FC2] hover:underline ' + focus} to={facultyListHref(termId)}>
          Xem danh sách đánh giá →
        </Link>
      </figcaption>

      {total === 0 ? (
        <p className="py-8 text-center text-xs text-[#6B6B6B]">Chưa có dữ liệu đánh giá trong kỳ này.</p>
      ) : (
        <>
          <div className="rounded-xl bg-gradient-to-r from-[#EFF6FF] via-[#F0F7FF] to-[#E0F2FE] border border-[#BFDBFE] px-3.5 py-2 text-xs text-[#1E3A8A] flex items-center justify-between gap-2 shadow-2xs">
            <span className="font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#1D6FC2] shrink-0" />
              Đã bàn giao CTSV (gồm đã công bố):
            </span>
            <strong className="text-sm font-extrabold text-[#1D6FC2] tabular-nums shrink-0">
              {countFormat(handedOver)}/{countFormat(total)} ({pct(handedOver, total)})
            </strong>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
            {/* Interactive SVG Donut */}
            <div className="relative h-40 w-40 shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 140 140"
                className="h-full w-full -rotate-90"
                role="img"
                aria-label={`Phân bố ${countFormat(total)} sinh viên theo trạng thái đánh giá`}
              >
                <circle cx="70" cy="70" r="56" fill="none" stroke="#F1F5F9" strokeWidth="18" />
                {donutArcs.map((arc) => {
                  if (arc.count <= 0) return null;
                  const isHovered = hoveredKey === arc.key;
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
                      onMouseEnter={() => setHoveredKey(arc.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    />
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] line-clamp-1">
                  {activeState ? activeState.label : 'Tổng SV'}
                </span>
                <span className="text-2xl font-extrabold font-heading text-[#0F172A] tabular-nums leading-tight">
                  {countFormat(activeState ? counts[activeState.key] : total)}
                </span>
                <span className="text-[11px] font-semibold text-[#1D6FC2] tabular-nums">
                  {activeState
                    ? pct(counts[activeState.key], total)
                    : `${pct(handedOver, total)} bàn giao`}
                </span>
              </div>
            </div>

            {/* Compact clickable 8-state legend (preserves all 8 li + strong for E2E & drilldown) */}
            <ul className="w-full flex-1 space-y-1">
              {facultyStates.map((state) => {
                const count = counts[state.key];
                const isHovered = hoveredKey === state.key;
                return (
                  <li key={state.key}>
                    <Link
                      to={facultyListHref(termId, state.key)}
                      onMouseEnter={() => setHoveredKey(state.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
                        isHovered ? 'bg-[#F1F5F9]' : 'hover:bg-[#F8FAFC]'
                      } ${count === 0 && !isHovered ? 'opacity-60 hover:opacity-100' : ''} ${focus}`}
                      aria-label={`${state.label}: ${count} sinh viên, ${pct(count, total)}. Xem danh sách.`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: state.color }}
                        />
                        <span className="truncate font-medium text-[#334155]">{state.label}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        <strong className="font-bold text-[#0F172A]">{countFormat(count)}</strong>
                        <span className="ml-1 text-[#64748B] font-normal">({pct(count, total)})</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="text-[11px] text-[#64748B]">
            Chọn bất kỳ trạng thái nào để mở danh sách hồ sơ tương ứng.
          </p>
        </>
      )}
    </figure>
  );
}

const classGroups = [
  { key: 'notSubmitted', label: 'Chưa nộp', color: '#64748B', chipBg: 'bg-slate-50 text-slate-700 border-slate-200', states: ['NOT_SUBMITTED'], desc: 'Chưa nộp tự đánh giá (còn trong kỳ/chờ sinh viên)' },
  { key: 'processing', label: 'Đang xử lý', color: '#F59E0B', chipBg: 'bg-amber-50 text-amber-800 border-amber-200', states: ['REVIEWING', 'STUDENT_RETURNED', 'FACULTY_RETURNED'], desc: 'Đang thẩm định, chờ sinh viên sửa hoặc CTSV trả' },
  { key: 'ready', label: 'Sẵn sàng gửi', color: '#0284C7', chipBg: 'bg-sky-50 text-sky-800 border-sky-200', states: ['READY'], desc: 'Đã hoàn tất tại Khoa, sẵn sàng bàn giao' },
  { key: 'sent', label: 'Chờ CTSV công bố', color: '#1D6FC2', chipBg: 'bg-blue-50 text-blue-800 border-blue-200', states: ['SENT'], desc: 'Khoa đã bàn giao cho CTSV, chờ công bố' },
  { key: 'published', label: 'Đã công bố', color: '#059669', chipBg: 'bg-emerald-50 text-emerald-800 border-emerald-200', states: ['PUBLISHED'], desc: 'CTSV đã công bố kết quả chính thức' },
  { key: 'recorded', label: 'Ghi nhận không nộp', color: '#BE123C', chipBg: 'bg-rose-50 text-rose-800 border-rose-200', states: ['NOT_SUBMITTED_RECORDED'], desc: 'Quá hạn nộp và ghi nhận không nộp theo quy chế (thống kê riêng)' },
] as const;

function FacultyClassRow({
  cls,
  termId,
  criteriaProgress,
}: {
  cls: FacultyClassProgress;
  termId: string;
  criteriaProgress?: { finalized: number; total: number };
}) {
  const [hoveredGroup, setHoveredGroup] = useState<typeof classGroups[number] | null>(null);
  const activeGroups = classGroups.filter((g) => cls[g.key] > 0);
  const isComplete = cls.handedOver === cls.total && cls.total > 0;
  const classLabel = cls.name || cls.code;

  return (
    <li className="rounded-xl border border-[#E2E8F0] bg-white p-3 transition-all duration-200 hover:border-[#1D6FC2]/40 hover:shadow-xs space-y-2">
      {/* 1. Header: Class name, student count, criteria progress & handoff status */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Link
            className={'font-bold text-sm text-[#0F172A] hover:text-[#1D6FC2] hover:underline truncate ' + focus}
            to={facultyListHref(termId, undefined, cls.id)}
          >
            {classLabel}
          </Link>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0] shrink-0">
            {countFormat(cls.total)} SV
          </span>
          {criteriaProgress && criteriaProgress.total > 0 && (
            <span
              className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0] tabular-nums shrink-0"
              title="Số tiêu chí đã được Khoa chốt trên tổng số tiêu chí của cả lớp"
            >
              Chốt tiêu chí: {criteriaProgress.finalized}/{criteriaProgress.total}
            </span>
          )}
        </div>

        <div className="tabular-nums text-xs shrink-0">
          {hoveredGroup ? (
            <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: hoveredGroup.color }}>
              <span className="h-2 w-2 rounded-full shadow-2xs" style={{ backgroundColor: hoveredGroup.color }} />
              {hoveredGroup.label}: <strong>{cls[hoveredGroup.key]} SV</strong> ({pct(cls[hoveredGroup.key], cls.total)})
            </span>
          ) : isComplete ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">
              <CheckCircle2 className="w-3.5 h-3.5" /> 100%
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-[#64748B]">
              <span>Bàn giao:</span>
              <strong className="text-[#0F172A] font-extrabold">
                {cls.handedOver}/{cls.total}
              </strong>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                  cls.handedOver > 0
                    ? 'bg-[#EFF6FF] text-[#1D6FC2] border border-[#BFDBFE]'
                    : 'bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0]'
                }`}
              >
                {pct(cls.handedOver, cls.total)}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* 2. Stacked progress bar aligned 1:1 with the 0% - 50% - 100% axis */}
      <div
        className="relative flex h-2.5 w-full rounded-full bg-[#F1F5F9] p-0.5 border border-[#E2E8F0]"
        role="img"
        aria-label={`${classLabel}: ${classGroups.map((g) => `${g.label} ${cls[g.key]}`).join(', ')}. Đã bàn giao ${pct(cls.handedOver, cls.total)}.`}
      >
        {activeGroups.map((group, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === activeGroups.length - 1;
          const roundedClass =
            isFirst && isLast ? 'rounded-full' : isFirst ? 'rounded-l-full' : isLast ? 'rounded-r-full' : '';
          return (
            <Link
              key={group.key}
              to={facultyListHref(termId, group.states[0], cls.id)}
              onMouseEnter={() => setHoveredGroup(group)}
              onMouseLeave={() => setHoveredGroup(null)}
              style={{ width: `${(cls[group.key] / cls.total) * 100}%`, backgroundColor: group.color }}
              className={`group/seg relative h-full transition-all duration-150 hover:brightness-110 hover:z-20 focus-visible:outline-none ${roundedClass}`}
              aria-label={`${group.label}: ${cls[group.key]} SV (${pct(cls[group.key], cls.total)})`}
            >
              <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/seg:flex flex-col items-center z-30 whitespace-nowrap">
                <div className="rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-medium text-white shadow-xl flex items-center gap-1.5 border border-white/10">
                  <span className="h-2 w-2 rounded-full shrink-0 shadow-2xs" style={{ backgroundColor: group.color }} />
                  <span>{group.label}:</span>
                  <strong className="text-white font-bold">{cls[group.key]} SV</strong>
                  <span className="text-white/70">({pct(cls[group.key], cls.total)})</span>
                </div>
                <div className="h-1.5 w-2.5 bg-[#0F172A] [clip-path:polygon(0_0,100%_0,50%_100%)]" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* 3. Quick mini breakdown chips + direct link */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {activeGroups.map((group) => (
            <Link
              key={group.key}
              to={facultyListHref(termId, group.states[0], cls.id)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-all hover:scale-102 ${group.chipBg}`}
              title={`Xem ${cls[group.key]} sinh viên ở trạng thái ${group.label}`}
            >
              <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: group.color }} />
              <span>{group.label}:</span>
              <strong>{cls[group.key]}</strong>
            </Link>
          ))}
        </div>

        <Link
          to={facultyListHref(termId, undefined, cls.id)}
          className="text-[11px] font-semibold text-[#1D6FC2] hover:underline inline-flex items-center gap-0.5 ml-auto"
        >
          Xem hồ sơ lớp <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </li>
  );
}

export function FacultyClassChart({
  classes,
  termId,
  classCriteriaMap,
}: {
  classes: FacultyClassProgress[];
  termId: string;
  classCriteriaMap?: Record<string, { finalized: number; total: number }>;
}) {
  const id = useId();
  const [table, setTable] = useState(false);
  const [all, setAll] = useState(false);
  const visible = all ? classes : classes.slice(0, 8);

  return (
    <figure aria-labelledby={id} data-testid="faculty-class-chart" className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <figcaption id={id}>
          <h2 className="text-base font-semibold font-heading text-[#0A0A0A]">Tiến độ giữa các lớp</h2>
          <p className="mt-0.5 max-w-xl text-xs text-[#6B6B6B]">
            Ưu tiên lớp có tỷ lệ kết quả chưa bàn giao cao; di chuột vào từng phân đoạn để xem chi tiết.
          </p>
        </figcaption>
        <button
          type="button"
          aria-pressed={table}
          onClick={() => setTable((v) => !v)}
          className={'rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer ' + focus}
        >
          {table ? 'Xem dạng thanh' : 'Xem dạng bảng'}
        </button>
      </div>

      {!classes.length ? (
        <p className="py-8 text-center text-sm text-[#6B6B6B]">Chưa có danh sách lớp trong kỳ này.</p>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <caption className="sr-only">Số sinh viên và tiến độ bàn giao theo lớp</caption>
            <thead>
              <tr className="border-b bg-[#F8FAFC]">
                {['Lớp', 'Sĩ số', ...classGroups.map((g) => g.label), 'Tỷ lệ bàn giao'].map((label) => (
                  <th key={label} scope="col" className="px-2 py-2.5 font-semibold text-[#475569]">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((cls) => (
                <tr key={cls.id} className="border-b border-[#E8E8EC] hover:bg-[#F8FAFC]/70">
                  <th scope="row" className="px-2 py-2.5 font-semibold">
                    <Link className={'text-[#1D6FC2] hover:underline ' + focus} to={facultyListHref(termId, undefined, cls.id)}>
                      {cls.name || cls.code}
                    </Link>
                  </th>
                  <td className="px-2 py-2.5 tabular-nums">{cls.total}</td>
                  {classGroups.map((group) => (
                    <td key={group.key} className="px-2 py-2.5 tabular-nums">
                      {group.key === 'processing' ? (
                        <details>
                          <summary className={'cursor-pointer ' + focus}>{cls.processing}</summary>
                          <div className="space-y-1.5 py-2">
                            {group.states.map((state) => (
                              <Link
                                key={state}
                                className="block text-[#1D6FC2] hover:underline"
                                to={facultyListHref(termId, state, cls.id)}
                              >
                                {facultyStates.find((s) => s.key === state)?.label}: {cls.counts[state]}
                              </Link>
                            ))}
                          </div>
                        </details>
                      ) : (
                        <Link className={'text-[#1D6FC2] hover:underline ' + focus} to={facultyListHref(termId, group.states[0], cls.id)}>
                          {cls[group.key]}
                        </Link>
                      )}
                    </td>
                  ))}
                  <td className="px-2 py-2.5 font-semibold tabular-nums">{pct(cls.handedOver, cls.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
            <ul aria-label="Chú giải tiến độ lớp" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
              {classGroups.map((group) => (
                <li key={group.key} className="flex items-center gap-1.5" title={group.desc}>
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full shrink-0 shadow-2xs" style={{ backgroundColor: group.color }} />
                  <span className="font-semibold text-[#334155]">{group.label}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-[11px] text-[#64748B] font-medium px-3" aria-hidden="true">
              <span>0%</span>
              <span>50%</span>
              <span>100%</span>
            </div>
            <ul className="space-y-2.5">
              {visible.map((cls) => (
                <FacultyClassRow
                  key={cls.id}
                  cls={cls}
                  termId={termId}
                  criteriaProgress={classCriteriaMap?.[cls.id]}
                />
              ))}
            </ul>
          </div>
        </>
      )}

      {classes.length > 8 && (
        <div>
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            className={'rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] hover:bg-[#F8FAFC] cursor-pointer ' + focus}
          >
            {all ? 'Thu gọn (8 lớp)' : `Xem tất cả ${classes.length} lớp`}
          </button>
        </div>
      )}
    </figure>
  );
}

type EvidenceSlice = {
  key: string;
  label: string;
  count: number;
  color: string;
  status?: string;
  hint?: string;
};

export function FacultyEvidenceDonut({
  kpi,
  queueCounts,
  termId,
}: {
  kpi: FacultyKpi;
  queueCounts?: Record<string, number>;
  termId: string;
}) {
  const id = useId();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const total = kpi.totalEvidences;
  const remaining = total - kpi.approvedEvidences - kpi.rejectedEvidences;
  const valid = [total, kpi.approvedEvidences, kpi.rejectedEvidences, remaining].every(
    (n) => Number.isInteger(n) && n >= 0,
  );

  // Preserve 3-part aria-label summary for automated accessibility/E2E checks
  const summaryAriaLabel = [
    { label: 'Đã duyệt', count: kpi.approvedEvidences },
    { label: 'Từ chối', count: kpi.rejectedEvidences },
    { label: 'Đang thẩm định / Chờ', count: remaining },
  ]
    .map((item) => `${item.label}: ${item.count} (${pct(item.count, total)})`)
    .join('; ');

  const items = useMemo<EvidenceSlice[]>(() => {
    if (!queueCounts) {
      return [
        { key: 'APPROVED', label: 'Đã duyệt', count: kpi.approvedEvidences, color: '#059669', status: 'APPROVED' },
        { key: 'REJECTED', label: 'Từ chối', count: kpi.rejectedEvidences, color: '#DC2626', status: 'REJECTED' },
        { key: 'PENDING', label: 'Đang thẩm định / Chờ', count: remaining, color: '#D97706' },
      ];
    }

    const humanReview =
      (queueCounts.NEEDS_HUMAN_REVIEW || 0) +
      (queueCounts.PLAUSIBLE || 0) +
      (queueCounts.INVALID || 0) +
      (queueCounts.APPEALING || 0);
    const supplement = queueCounts.NEEDS_SUPPLEMENT || 0;
    const processing = queueCounts.PROCESSING || 0;
    const queuePending = humanReview + supplement + processing;

    // If queueCounts fits cleanly within remaining, show exact detailed breakdown
    if (queuePending <= remaining) {
      const draftOrUnsubmitted = remaining - queuePending;
      const detailed: EvidenceSlice[] = [
        { key: 'APPROVED', label: 'Đã duyệt', count: kpi.approvedEvidences, color: '#059669', status: 'APPROVED' },
        { key: 'REJECTED', label: 'Từ chối', count: kpi.rejectedEvidences, color: '#DC2626', status: 'REJECTED' },
        { key: 'NEEDS_HUMAN_REVIEW', label: 'Chờ Khoa xác minh', count: humanReview, color: '#D97706', status: 'NEEDS_HUMAN_REVIEW' },
        { key: 'NEEDS_SUPPLEMENT', label: 'Chờ SV bổ sung', count: supplement, color: '#EA580C', status: 'NEEDS_SUPPLEMENT' },
        { key: 'PROCESSING', label: 'Đang phân tích AI', count: processing, color: '#0284C7', status: 'PROCESSING' },
      ];
      if (draftOrUnsubmitted > 0) {
        detailed.push({
          key: 'UNSUBMITTED',
          label: 'SV lưu nháp (chưa nộp)',
          count: draftOrUnsubmitted,
          color: '#94A3B8',
          hint: 'Minh chứng thuộc phiếu chưa được sinh viên nộp về Khoa.',
        });
      }
      return detailed;
    }

    return [
      { key: 'APPROVED', label: 'Đã duyệt', count: kpi.approvedEvidences, color: '#059669', status: 'APPROVED' },
      { key: 'REJECTED', label: 'Từ chối', count: kpi.rejectedEvidences, color: '#DC2626', status: 'REJECTED' },
      { key: 'PENDING', label: 'Đang thẩm định / Chờ', count: remaining, color: '#D97706' },
    ];
  }, [kpi.approvedEvidences, kpi.rejectedEvidences, remaining, queueCounts]);

  const activeItem = hoveredKey ? items.find((i) => i.key === hoveredKey) || null : null;
  let offset = 0;

  return (
    <figure aria-labelledby={id} data-testid="faculty-evidence-donut" className="flex h-full flex-col justify-between gap-4">
      <figcaption id={id} className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold font-heading text-[#0A0A0A]">Tình hình minh chứng</h2>
          <p className="mt-0.5 text-xs text-[#6B6B6B]">
            Chi tiết hồ sơ đã duyệt, đang chờ Khoa xác minh và chờ bổ sung.
          </p>
        </div>
        <Link className={'text-xs font-semibold text-[#1D6FC2] hover:underline ' + focus} to={'/officer/queue?' + new URLSearchParams({ termId })}>
          Mở hàng đợi →
        </Link>
      </figcaption>

      {!valid ? (
        <p role="alert" className="text-sm text-red-700">
          Số liệu minh chứng chưa nhất quán. Vui lòng làm mới.
        </p>
      ) : total === 0 ? (
        <p className="py-8 text-center text-xs text-[#6B6B6B]">Chưa có minh chứng trong kỳ này.</p>
      ) : (
        <>
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center my-auto">
            <div className="relative h-40 w-40 shrink-0">
              <svg viewBox="0 0 180 180" className="h-full w-full" role="img" aria-label={summaryAriaLabel}>
                <circle cx="90" cy="90" r="68" fill="none" stroke="#F1F5F9" strokeWidth="22" />
                {items.map((item) => {
                  const value = (item.count / total) * 100;
                  const start = offset;
                  offset += value;
                  if (value <= 0) return null;
                  const isHovered = hoveredKey === item.key;
                  return (
                    <circle
                      key={item.key}
                      cx="90"
                      cy="90"
                      r="68"
                      pathLength="100"
                      fill="none"
                      stroke={item.color}
                      strokeWidth={isHovered ? 26 : 22}
                      strokeDasharray={`${value} ${100 - value}`}
                      strokeDashoffset={-start}
                      transform="rotate(-90 90 90)"
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredKey(item.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    />
                  );
                })}
              </svg>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] line-clamp-1">
                  {activeItem ? activeItem.label : 'Tổng cộng'}
                </span>
                <strong className="text-2xl font-extrabold font-heading tabular-nums text-[#0F172A] leading-tight">
                  {countFormat(activeItem ? activeItem.count : total)}
                </strong>
                <span className="text-[11px] font-semibold text-[#64748B] tabular-nums">
                  {activeItem ? pct(activeItem.count, total) : 'minh chứng'}
                </span>
              </div>
            </div>

            <ul className="w-full min-w-0 space-y-1.5 text-xs">
              {items.map((item) => {
                const isHovered = hoveredKey === item.key;
                return (
                  <li
                    key={item.key}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className={`rounded-lg px-2 py-1 transition-colors ${
                      isHovered ? 'bg-[#F1F5F9]' : 'hover:bg-[#F8FAFC]'
                    } ${item.count === 0 && !isHovered ? 'opacity-60 hover:opacity-100' : ''}`}
                    title={item.hint}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.status ? (
                          <Link
                            className={'truncate font-medium text-[#1D6FC2] hover:underline ' + focus}
                            to={'/officer/queue?' + new URLSearchParams({ termId, status: item.status })}
                          >
                            {item.label}
                          </Link>
                        ) : (
                          <span className="truncate font-medium text-[#334155]">{item.label}</span>
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums font-medium text-[#0F172A]">
                        <strong>{countFormat(item.count)}</strong> ·{' '}
                        <span className="text-[#64748B]">{pct(item.count, total)}</span>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="text-xs text-[#64748B] leading-relaxed border-t border-[#F1F5F9] pt-2.5">
            <strong className="text-[#0F172A]">{pct(kpi.approvedEvidences + kpi.rejectedEvidences, total)}</strong> hồ sơ đã có quyết định cuối
            {kpi.pendingEvidences > 0 && (
              <>
                {' · '}
                <strong className="text-[#D97706]">{countFormat(kpi.pendingEvidences)}</strong> hồ sơ đang chờ xử lý trong hàng đợi Khoa.
              </>
            )}
          </p>
        </>
      )}
    </figure>
  );
}
