import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Users,
  FileClock,
  CheckCircle2,
  Award,
  FileText,
  Clock,
  RefreshCw,
  AlertTriangle,
  MessageSquareWarning,
  Lock,
  LayoutDashboard,
  TableProperties,
  Calendar,
  ListChecks,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFacultyDashboard } from '../../hooks/useFacultyDashboard';
import { ActionQueue, DataState, StatCard } from '../../components/shared';
import type { ActionQueueItem } from '../../components/shared/ActionQueue';
import {
  FacultyStateChart,
  FacultyClassChart,
  FacultyEvidenceDonut,
  facultyListHref,
} from '../../components/officer/FacultyCharts';
import { FacultyResultsCard } from '../../components/officer/FacultyResultsCard';
import { FacultyTrendsCard } from '../../components/officer/FacultyTrendsCard';
import { FacultyStudentLookup } from '../../components/officer/FacultyStudentLookup';
import { aggregateFacultyClasses, countFacultyStates, percentage } from '../../lib/facultyAnalytics';

const card = 'rounded-[12px] border border-[#E8E8EC] bg-white p-4 sm:p-5 shadow-sm';

function SourceState({
  loading,
  error,
  retry,
  children,
}: {
  loading: boolean;
  error?: string;
  retry: () => unknown;
  children: React.ReactNode;
}) {
  return (
    <DataState
      loading={loading}
      loadingMessage="Đang tổng hợp dữ liệu Khoa…"
      error={error}
      onRetry={() => void retry()}
      skeletonRows={4}
    >
      {children}
    </DataState>
  );
}

function formatDeadlineCompact(deadline?: string) {
  if (!deadline) return 'Chưa thiết lập';
  const d = new Date(deadline);
  if (Number.isNaN(d.getTime())) return 'Chưa thiết lập';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const OfficerDashboard: React.FC = () => {
  const { user, activeTerm } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const sources = useFacultyDashboard(termId, user.id);
  const { workflow, rows, kpi, report, trends, queueCounts } = sources;

  const term = workflow.data?.term;
  const summary = workflow.data?.summary;
  const total = workflow.data?.total ?? 0;
  const legacy = Boolean(term && !term.workflowEnabled);
  const isClosed = term?.status === 'CLOSED';
  const counts = useMemo(() => countFacultyStates(rows.data || []), [rows.data]);
  const classes = useMemo(() => aggregateFacultyClasses(rows.data || []), [rows.data]);
  const rowReady = Boolean(rows.data);

  // Aggregate criteria finalization progress per class and across faculty
  const { facultyCriteriaProgress, classCriteriaMap } = useMemo(() => {
    const map: Record<string, { finalized: number; total: number }> = {};
    let finalized = 0;
    let totalCrit = 0;
    let studentsFullyFinalized = 0;
    for (const r of rows.data || []) {
      const f = Number(r.finalizedCriteria || 0);
      const t = Number(r.totalCriteria || 0);
      finalized += f;
      totalCrit += t;
      if (t > 0 && f >= t) studentsFullyFinalized++;
      if (!map[r.classId]) map[r.classId] = { finalized: 0, total: 0 };
      map[r.classId].finalized += f;
      map[r.classId].total += t;
    }
    if (totalCrit === 0 && kpi.data?.totalCriteria) {
      finalized = kpi.data.finalizedCriteria || 0;
      totalCrit = kpi.data.totalCriteria;
    }
    return {
      facultyCriteriaProgress: {
        finalized,
        total: totalCrit,
        rate: percentage(finalized, totalCrit),
        studentsFullyFinalized,
      },
      classCriteriaMap: map,
    };
  }, [rows.data, kpi.data]);

  // View mode switcher: 'overview' vs 'lookup'
  const initialView = params.get('view') === 'lookup' || window.location.hash === '#tra-cuu' ? 'lookup' : 'overview';
  const [viewMode, setViewMode] = useState<'overview' | 'lookup'>(initialView);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    const view = params.get('view');
    if (view === 'lookup' || hash === '#tra-cuu') {
      setViewMode('lookup');
    } else if (view === 'overview') {
      setViewMode('overview');
    }
  }, [params]);

  const handleViewChange = (mode: 'overview' | 'lookup', classId?: string) => {
    setViewMode(mode);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', mode);
      if (classId) next.set('classId', classId);
      return next;
    });
  };

  const pastSubmission = Boolean(term?.submissionDeadline && now > Date.parse(term.submissionDeadline));
  const pastReview = Boolean(term?.reviewDeadline && now > Date.parse(term.reviewDeadline));
  const pastAppeal = Boolean(term?.appealDeadline && now > Date.parse(term.appealDeadline));

  const actions = useMemo<ActionQueueItem[]>(() => {
    if (!term || legacy || !summary) return [];
    const items: ActionQueueItem[] = [];
    if (rowReady && counts.FACULTY_RETURNED) {
      items.push({
        id: 'faculty-returned',
        title: counts.FACULTY_RETURNED + ' kết quả CTSV trả Khoa',
        subtitle: 'Kiểm tra lý do trả và hoàn thiện lại kết quả.',
        to: facultyListHref(termId, 'FACULTY_RETURNED'),
        icon: AlertTriangle,
        urgent: true,
      });
    }
    if (summary.pendingAppeals) {
      items.push({
        id: 'appeals',
        title: summary.pendingAppeals + ' phúc khảo chờ giải quyết',
        subtitle: 'Xem căn cứ và kết quả đã công bố liên quan.',
        to: '/officer/appeals?' + new URLSearchParams({ termId, status: 'PENDING' }),
        icon: MessageSquareWarning,
        urgent: true,
      });
    }
    if (kpi.data?.pendingEvidences) {
      const qc = queueCounts.data;
      const humanCount = qc
        ? (qc.NEEDS_HUMAN_REVIEW || 0) + (qc.PLAUSIBLE || 0) + (qc.INVALID || 0) + (qc.APPEALING || 0)
        : 0;
      const suppCount = qc?.NEEDS_SUPPLEMENT || 0;
      const procCount = qc?.PROCESSING || 0;
      const parts: string[] = [];
      if (humanCount > 0) parts.push(`${humanCount} chờ Khoa xác minh`);
      if (suppCount > 0) parts.push(`${suppCount} chờ SV bổ sung`);
      if (procCount > 0) parts.push(`${procCount} đang phân tích AI`);
      items.push({
        id: 'evidence',
        title: kpi.data.pendingEvidences + ' minh chứng chờ xử lý trong hàng đợi',
        subtitle: parts.length
          ? parts.join(' · ')
          : 'Có thể đang xác minh hoặc chờ bổ sung. Mở hàng đợi để kiểm tra.',
        to: '/officer/queue?' + new URLSearchParams({ termId }),
        icon: FileClock,
      });
    }
    if (summary.ready) {
      items.push({
        id: 'ready',
        title: summary.ready + ' kết quả sẵn sàng gửi CTSV',
        subtitle: 'Kiểm tra lần cuối trước khi bàn giao.',
        to: facultyListHref(termId, 'READY'),
        icon: CheckCircle2,
      });
    }
    if (rowReady && counts.STUDENT_RETURNED) {
      items.push({
        id: 'returned',
        title: counts.STUDENT_RETURNED + ' đánh giá chờ sinh viên chỉnh sửa',
        subtitle: 'Theo dõi bổ sung và nộp lại trước hạn chấm.',
        to: facultyListHref(termId, 'STUDENT_RETURNED'),
        icon: Clock,
      });
    }
    if (pastSubmission && summary.notSubmitted) {
      items.push({
        id: 'not-submitted',
        title: summary.notSubmitted + ' sinh viên quá hạn chưa nộp',
        subtitle: 'Kiểm tra danh sách và ghi nhận theo quy chế.',
        to: facultyListHref(termId, 'NOT_SUBMITTED'),
        icon: AlertTriangle,
        urgent: true,
      });
    }
    return items;
  }, [term, summary, legacy, rowReady, counts, kpi.data, queueCounts.data, termId, pastSubmission]);

  const termStatus = !term
    ? ''
    : isClosed
    ? 'Đã chốt · Chỉ xem'
    : term.status === 'REVIEWING'
    ? 'Đang chấm duyệt'
    : term.status === 'UPCOMING'
    ? 'Sắp diễn ra'
    : pastSubmission
    ? 'Đã hết hạn nộp mới'
    : 'Đang mở nộp';

  const busy = workflow.loading || rows.loading || kpi.loading || report.loading;

  const deadlinePill = (deadline: string | undefined, expired: boolean, kind: 'submission' | 'review' | 'appeal') => {
    if (isClosed) return { text: 'Kỳ đã đóng', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (!deadline) return { text: 'Chưa thiết lập', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (term?.status === 'UPCOMING') return { text: 'Kỳ chưa mở', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (expired) return { text: 'Đã hết hạn', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (kind === 'submission' && term?.status === 'REVIEWING') {
      return { text: 'Đóng nộp mới', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    }
    if (kind === 'appeal') {
      return { text: 'Khi đủ ĐK phúc khảo', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    }
    return { text: 'Còn trong hạn', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  return (
    <div className="space-y-5 pb-12 font-sans">
      {/* 1. HEADER CHÍNH */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6B6B6B]">
            {user.faculty?.name || 'Khoa phụ trách'}
            {term && ' · ' + term.name}
          </p>
          <h1 className="mt-1 text-xl font-semibold font-heading sm:text-2xl text-[#0A0A0A]">
            Tổng quan Khoa
          </h1>
          {term && (
            <p className="mt-1.5 text-xs text-[#6B6B6B]">
              <span className="mr-2 inline-flex items-center gap-1 rounded-full border border-[#E8E8EC] bg-white px-2.5 py-0.5 font-medium text-[#334155]">
                {isClosed && <Lock className="h-3 w-3" />}
                {termStatus}
              </span>
              Cập nhật {new Date(workflow.data!.updatedAt).toLocaleString('vi-VN')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !termId}
            onClick={() => void sources.refresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={'h-4 w-4 ' + (busy ? 'animate-spin' : '')} />
            Làm mới
          </button>
          <Link
            to={facultyListHref(termId)}
            className="rounded-lg bg-[#1D6FC2] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#175A9E] transition-colors"
          >
            Mở hồ sơ rèn luyện
          </Link>
        </div>
      </header>

      {!termId ? (
        <p className={card}>Chưa có kỳ đánh giá. Vui lòng liên hệ CTSV để kiểm tra phân công.</p>
      ) : (
        <SourceState loading={workflow.loading} error={workflow.error} retry={sources.refreshWorkflow}>
          {term && summary && (
            <>
              {/* 2. THANH MỐC THỜI HẠN GỌN 1 HÀNG */}
              <div
                aria-label="Mốc thời hạn của kỳ"
                className="rounded-[12px] border border-[#E2E8F0] bg-white shadow-2xs grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0]"
              >
                {[
                  {
                    label: 'Hạn nộp sinh viên',
                    deadline: term.submissionDeadline,
                    pill: deadlinePill(term.submissionDeadline, pastSubmission, 'submission'),
                  },
                  {
                    label: 'Hạn chấm của Khoa',
                    deadline: term.reviewDeadline,
                    pill: deadlinePill(term.reviewDeadline, pastReview, 'review'),
                  },
                  {
                    label: 'Hạn phúc khảo',
                    deadline: term.appealDeadline,
                    pill: deadlinePill(term.appealDeadline, pastAppeal, 'appeal'),
                  },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                        <Calendar className="h-3.5 w-3.5 text-[#1D6FC2] shrink-0" />
                        {item.label}
                      </span>
                      <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#0F172A] tabular-nums truncate">
                        {formatDeadlineCompact(item.deadline)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.pill.cls}`}
                    >
                      {item.pill.text}
                    </span>
                  </div>
                ))}
              </div>

              {legacy && (
                <p className="rounded-lg border border-[#E8E8EC] bg-[#F4F4F6] p-3 text-xs text-[#0A0A0A]">
                  Kỳ lịch sử: chỉ tra cứu kết quả và minh chứng hiện có; không áp dụng tiến độ bàn giao của quy trình hiện hành.
                </p>
              )}
              {isClosed && !legacy && (
                <p className="rounded-lg border border-[#E8E8EC] bg-[#F4F4F6] p-3 text-xs text-[#0A0A0A]">
                  Kỳ đã chốt. Số liệu được hiển thị để tra cứu, các hồ sơ chỉ được xem.
                </p>
              )}

              {/* 3. 5 CHỈ SỐ KPI CHÍNH */}
              {!legacy && (
                <div aria-label="5 chỉ số chính của Khoa" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                  <StatCard
                    label="Tổng sinh viên"
                    value={total}
                    subtitle={(workflow.data?.filters.classes.length ?? 0) + ' lớp trong kỳ'}
                    icon={Users}
                    variant="primary"
                    to={facultyListHref(termId)}
                  />
                  <StatCard
                    label="Chưa nộp phiếu"
                    value={summary.notSubmitted}
                    subtitle={percentage(summary.notSubmitted, total).toLocaleString('vi-VN') + '% sinh viên'}
                    icon={FileText}
                    variant="warning"
                    to={facultyListHref(termId, 'NOT_SUBMITTED')}
                  />
                  <StatCard
                    label="Khoa đang chấm"
                    value={summary.reviewing}
                    subtitle="Chưa hoàn tất thẩm định"
                    icon={FileClock}
                    variant="info"
                    to={facultyListHref(termId, 'REVIEWING')}
                  />
                  <StatCard
                    label="Sẵn sàng gửi CTSV"
                    value={summary.ready}
                    subtitle="Đủ điều kiện bàn giao"
                    icon={CheckCircle2}
                    variant="success"
                    to={facultyListHref(termId, 'READY')}
                  />
                  <StatCard
                    label="Đã công bố"
                    value={summary.published}
                    subtitle={`${percentage(summary.published, total)}% đã có kết quả`}
                    icon={Award}
                    highlight
                    variant="primary"
                    onClick={() => handleViewChange('lookup')}
                  />
                </div>
              )}

              {/* 4. SEGMENTED CONTROL: CHUYỂN ĐỔI CHẾ ĐỘ XEM */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => handleViewChange('overview')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      viewMode === 'overview'
                        ? 'bg-white text-[#1D6FC2] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    Tổng quan điều hành
                  </button>
                  <button
                    type="button"
                    onClick={() => handleViewChange('lookup')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      viewMode === 'lookup'
                        ? 'bg-white text-[#1D6FC2] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <TableProperties className="h-3.5 w-3.5" />
                    Tra cứu kết quả
                    {total ? (
                      <span className="ml-0.5 rounded-full bg-blue-50 border border-blue-200/70 px-1.5 py-0.2 text-[10px] font-bold text-[#1D6FC2]">
                        {total}
                      </span>
                    ) : null}
                  </button>
                </div>

                <div className="text-xs text-slate-500 font-medium">
                  {viewMode === 'overview'
                    ? '5 sơ đồ thống kê tiến độ phiếu, minh chứng, xu hướng và kết quả các lớp'
                    : 'Tra cứu điểm công bố theo lớp và xuất báo cáo Excel'}
                </div>
              </div>

              {/* 5A. CHẾ ĐỘ 1: TỔNG QUAN ĐIỀU HÀNH (3 HÀNG CÂN ĐỐI - 5 SƠ ĐỒ) */}
              {viewMode === 'overview' && (
                <div className="space-y-5">
                  {/* HÀNG 1: DONUT TIẾN ĐỘ PHIẾU (TRÁI) + VIỆC CẦN XỬ LÝ & TIẾN ĐỘ CHỐT TIÊU CHÍ (PHẢI) */}
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
                    <section className={`${card} flex flex-col`} aria-label="Tiến độ phiếu">
                      <SourceState loading={rows.loading} error={rows.error} retry={sources.refreshWorkflow}>
                        <FacultyStateChart counts={counts} total={total} termId={termId} />
                      </SourceState>
                    </section>

                    <section className="flex flex-col gap-4 h-full" aria-label="Việc cần xử lý">
                      <ActionQueue
                        className="flex-1"
                        title={isClosed ? 'Hồ sơ cần theo dõi' : 'Việc cần xử lý ngay'}
                        items={actions}
                        emptyMessage={
                          rows.loading || rows.error || kpi.loading || kpi.error
                            ? 'Chưa đủ dữ liệu để kết luận các việc còn tồn.'
                            : 'Không có việc cần xử lý trong kỳ này.'
                        }
                      />

                      {/* Thanh tiến độ chốt tiêu chí toàn Khoa */}
                      {!legacy && (
                        <div className="rounded-[12px] border border-[#E8E8EC] bg-white p-4 shadow-sm space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                              <ListChecks className="h-4 w-4 text-[#1D6FC2]" />
                              Tiến độ chốt tiêu chí toàn Khoa
                            </span>
                            <span className="text-xs font-extrabold text-[#1D6FC2] tabular-nums">
                              {facultyCriteriaProgress.finalized.toLocaleString('vi-VN')}/
                              {facultyCriteriaProgress.total.toLocaleString('vi-VN')} ({facultyCriteriaProgress.rate}%)
                            </span>
                          </div>

                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9] border border-[#E2E8F0]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#1D6FC2] to-[#38BDF8] transition-all duration-300"
                              style={{ width: `${Math.min(100, facultyCriteriaProgress.rate)}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                            <span>
                              <strong className="text-[#0F172A]">{facultyCriteriaProgress.studentsFullyFinalized}</strong>/{total} SV đã chốt đủ tiêu chí
                            </span>
                            <Link
                              to={facultyListHref(termId, 'REVIEWING')}
                              className="inline-flex items-center gap-1 font-semibold text-[#1D6FC2] hover:underline"
                            >
                              Đi tới chấm điểm <ArrowRight className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>
                      )}

                      {(rows.loading || kpi.loading) && (
                        <p role="status" className="text-xs text-[#6B6B6B]">
                          Đang kiểm tra thêm kết quả bị trả và minh chứng…
                        </p>
                      )}
                      {(rows.error || kpi.error) && (
                        <p className="text-xs text-amber-800">
                          Một phần thống kê công việc chưa tải được. Xem lỗi và thử lại ở khu vực tương ứng.
                        </p>
                      )}
                    </section>
                  </div>

                  {/* HÀNG 2: DONUT MINH CHỨNG 5 NHÓM (TRÁI) + XU HƯỚNG ĐRL NHIỀU HỌC KỲ (PHẢI) */}
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
                    <section className={`${card} flex flex-col`} aria-label="Tình hình minh chứng">
                      <SourceState loading={kpi.loading} error={kpi.error} retry={sources.refreshKpi}>
                        {kpi.data && (
                          <FacultyEvidenceDonut
                            kpi={kpi.data}
                            queueCounts={queueCounts.data}
                            termId={termId}
                          />
                        )}
                      </SourceState>
                    </section>

                    <section className={`${card} flex flex-col`} aria-label="Xu hướng điểm rèn luyện">
                      <SourceState loading={trends.loading} error={trends.error} retry={sources.refreshTrends}>
                        <FacultyTrendsCard terms={trends.data?.terms || []} currentTermId={termId} />
                      </SourceState>
                    </section>
                  </div>

                  {/* HÀNG 3: TIẾN ĐỘ GIỮA CÁC LỚP (8 CỘT) + KẾT QUẢ & PHỔ ĐIỂM KỲ HIỆN TẠI (4 CỘT) */}
                  <div className={`grid grid-cols-1 gap-5 items-stretch ${!legacy ? 'lg:grid-cols-12' : ''}`}>
                    {!legacy && (
                      <section className={`${card} lg:col-span-8 flex flex-col`} aria-label="Tiến độ giữa các lớp">
                        <SourceState loading={rows.loading} error={rows.error} retry={sources.refreshWorkflow}>
                          <FacultyClassChart
                            key={termId}
                            classes={classes}
                            termId={termId}
                            classCriteriaMap={classCriteriaMap}
                          />
                        </SourceState>
                      </section>
                    )}

                    <section
                      className={`${card} ${!legacy ? 'lg:col-span-4' : ''} flex flex-col`}
                      aria-label="Kết quả công bố"
                    >
                      <SourceState loading={report.loading} error={report.error} retry={sources.refreshReport}>
                        <FacultyResultsCard
                          report={report.data as any}
                          termId={termId}
                          onOpenLookup={(selectedClassId) => handleViewChange('lookup', selectedClassId)}
                        />
                      </SourceState>
                    </section>
                  </div>

                  {/* BOTTOM CTA: LINK CHUYỂN NHANH TRA CỨU */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E8E8EC] bg-[#FAFAFA] p-4 text-xs">
                    <div>
                      <p className="font-semibold text-[#0A0A0A]">
                        Cần tra cứu điểm chi tiết, phân loại sinh viên hoặc xuất file Excel?
                      </p>
                      <p className="text-[#6B6B6B] mt-0.5">
                        Chuyển sang chế độ Tra cứu để mở bảng dữ liệu toàn màn hình với bộ lọc nâng cao.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleViewChange('lookup')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#175A9E] transition-colors cursor-pointer"
                    >
                      <TableProperties className="h-3.5 w-3.5" />
                      Mở bảng tra cứu &amp; Xuất Excel →
                    </button>
                  </div>
                </div>
              )}

              {/* 5B. CHẾ ĐỘ 2: TRA CỨU KẾT QUẢ & XUẤT EXCEL */}
              {viewMode === 'lookup' && (
                <FacultyStudentLookup
                  termId={termId}
                  classOptions={workflow.data?.filters.classes || []}
                />
              )}
            </>
          )}
        </SourceState>
      )}
    </div>
  );
};
