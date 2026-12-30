import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtimeEvents } from '../../lib/realtime';
import { Link, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { Evidence } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { PageHeader } from '../../components/shared/PageHeader';
import { Search, RefreshCw, ChevronLeft, ChevronRight, ChevronDown, FileCheck, User, ShieldCheck, FileText, Clock, AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import type { EvidenceQueueSummary } from '../../lib/facultyAnalytics';

const emptySummary: EvidenceQueueSummary = { NEEDS_HUMAN_REVIEW: 0, NEEDS_SUPPLEMENT: 0, PROCESSING: 0, APPROVED: 0, REJECTED: 0, decided: 0 };

export const ReviewQueue: React.FC = () => {
  const { activeTerm, terms } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const currentTerm = terms.find((t) => t.id === termId) || activeTerm;
  const status = params.get('status') || 'NEEDS_HUMAN_REVIEW';
  const query = params.get('q') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [search, setSearch] = useState(query);
  const [aiFilter, setAiFilter] = useState<'ALL' | 'ALERT' | 'DUPLICATE' | 'GREEN'>('ALL');
  const [items, setItems] = useState<Evidence[]>([]);

  const getAiSignal = (e: any): { key: 'DUPLICATE' | 'MISMATCH' | 'FAILED' | 'RED' | 'YELLOW' | 'GREEN'; label: string; badgeClass: string } | null => {
    const flags = Array.isArray(e?.anomalyFlags) ? e.anomalyFlags : [];
    if (flags.some((f: any) => f.flagType === 'DUPLICATE')) {
      return { key: 'DUPLICATE', label: 'Trùng lặp (DUPLICATE)', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' };
    }
    if (flags.some((f: any) => typeof f.description === 'string' && f.description.includes('[AI_CRITERION_MISMATCH]'))) {
      return { key: 'MISMATCH', label: 'AI cảnh báo lệch tiêu chí', badgeClass: 'bg-amber-50 text-amber-800 border-amber-300' };
    }
    const latestJob = e?.aiProcessingJobs?.[0];
    if (latestJob?.status === 'FAILED' || latestJob?.status === 'UNAVAILABLE') {
      return { key: 'FAILED', label: 'AI lỗi (Cần duyệt tay)', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' };
    }
    const tier = latestJob?.pipelineRuns?.[0]?.output?.tier;
    if (tier === 'RED' || e?.status === 'INVALID') {
      return { key: 'RED', label: 'Nghi vấn (RED)', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
    }
    if (tier === 'YELLOW_STRONG' || tier === 'YELLOW_WEAK' || tier === 'YELLOW') {
      return { key: 'YELLOW', label: 'Cần xem kỹ (YELLOW)', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' };
    }
    if (tier === 'GREEN') {
      return { key: 'GREEN', label: 'Đạt chuẩn (GREEN)', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    }
    return null;
  };

  const visibleItems = items.filter((e) => {
    if (aiFilter === 'ALL') return true;
    const sig = getAiSignal(e);
    if (aiFilter === 'ALERT') return sig?.key === 'RED' || sig?.key === 'FAILED' || sig?.key === 'YELLOW' || sig?.key === 'DUPLICATE' || sig?.key === 'MISMATCH';
    if (aiFilter === 'DUPLICATE') return sig?.key === 'DUPLICATE';
    if (aiFilter === 'GREEN') return sig?.key === 'GREEN';
    return true;
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<EvidenceQueueSummary>(emptySummary);
  const [summaryError, setSummaryError] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(true);
  const requestId = useRef(0);
  const summaryRequestId = useRef(0);
  const classId = params.get('classId') || '';
  const returnTo = params.get('returnTo');
  const safeReturnTo = returnTo?.startsWith('/officer/evaluations?') ? returnTo : '';
  const [showQuickModal, setShowQuickModal] = useState(false);
  const [quickPreview, setQuickPreview] = useState<any>(null);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickExecuting, setQuickExecuting] = useState(false);
  const [quickError, setQuickError] = useState('');
  const [quickResultMsg, setQuickResultMsg] = useState('');

  const openQuickApproveModal = async () => {
    setQuickPreview(null);
    setQuickError('');
    setShowQuickModal(true);
    setQuickLoading(true);
    try {
      const data = await apiClient.previewQuickApproveQueue({ termId, classId: classId || undefined, limit: 100 });
      setQuickPreview(data);
    } catch (err: any) {
      setQuickError(err.response?.data?.message || err.message || 'Không kiểm tra được hàng đợi duyệt nhanh.');
    } finally {
      setQuickLoading(false);
    }
  };

  const confirmQuickApproveQueue = async () => {
    if (!quickPreview?.eligible?.length) return;
    setQuickExecuting(true);
    setQuickError('');
    try {
      const res = await apiClient.executeQuickApproveQueue({
        termId,
        classId: classId || undefined,
        evidenceIds: quickPreview.eligible.map((x: any) => x.id),
      });
      setShowQuickModal(false);
      setQuickResultMsg(
        `Đã duyệt ${res.approvedCount} minh chứng GREEN sạch · Bỏ qua ${res.skippedCount + (quickPreview.skippedCount || 0)} hồ sơ có cảnh báo/phúc khảo/đang khóa.`,
      );
      await Promise.all([load(), loadSummary()]);
    } catch (err: any) {
      setQuickError(err.response?.data?.message || err.message || 'Không thực thi được duyệt nhanh hàng đợi.');
    } finally {
      setQuickExecuting(false);
    }
  };

  const load = async () => {
    const generation = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.getReviewQueuePage({
        termId,
        status,
        search: query || undefined,
        classId: classId || undefined,
        page,
        pageSize: 20,
      });
      if (generation !== requestId.current) return;
      setItems(response.items);
      setTotal(response.total);
    } catch (err: any) {
      if (generation !== requestId.current) return;
      setError(err.response?.data?.error?.message || 'Không tải được danh sách minh chứng');
      setItems([]);
    } finally {
      if (generation === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      requestId.current++;
    };
  }, [termId, status, page, query, classId]);

  const handleRealtimeRefresh = useCallback(() => {
    void load();
    void loadSummary();
  }, [termId, status, page, query, classId]);

  useRealtimeEvents(
    ['ASSESSMENT_SUBMITTED', 'AI_JOB_UPDATED', 'EVIDENCE_UPDATED', 'REVIEW_COMPLETED'],
    handleRealtimeRefresh,
  );

  const loadSummary = async () => {
    const generation = ++summaryRequestId.current;
    setSummaryError('');
    setSummaryLoading(true);
    try {
      const res = await apiClient.getReviewQueuePage({ termId, classId: classId || undefined, status: 'ALL', page: 1, pageSize: 1 });
      if (generation !== summaryRequestId.current) return;
      const counts = res.counts || {};
      const next = {
        NEEDS_HUMAN_REVIEW: counts.NEEDS_HUMAN_REVIEW || 0,
        NEEDS_SUPPLEMENT: counts.NEEDS_SUPPLEMENT || 0,
        PROCESSING: counts.PROCESSING || 0,
        APPROVED: counts.APPROVED || 0,
        REJECTED: counts.REJECTED || 0,
      };
      setSummary({ ...next, decided: next.APPROVED + next.REJECTED });
    } catch (err: any) {
      if (generation === summaryRequestId.current) setSummaryError(err.response?.data?.error?.message || 'Không tải được số lượng theo trạng thái.');
    } finally {
      if (generation === summaryRequestId.current) setSummaryLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
    return () => { summaryRequestId.current++; };
  }, [termId, classId]);

  useEffect(() => {
    setSearch(query);
  }, [query]);

  useEffect(() => {
    if (search === query) return;
    const timer = window.setTimeout(() => {
      setParams((old) => {
        const next = new URLSearchParams(old);
        next.set('termId', termId);
        search ? next.set('q', search) : next.delete('q');
        next.delete('page');
        return next;
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search, query, termId, setParams]);

  const filter = (key: string, value: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.set('termId', termId);
      next.set(key, value);
      if (key !== 'page') next.delete('page');
      return next;
    });

  const totalPages = Math.ceil(total / 20) || 1;
  const decided = status === 'APPROVED' || status === 'REJECTED';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hàng đợi minh chứng"
        badge={
          <span className="inline-flex items-center rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-semibold text-[#6B6B6B] border border-[#E8E8EC]">
            {total} hồ sơ
          </span>
        }
      />

      {safeReturnTo && <Link to={safeReturnTo} className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D6FC2] hover:underline"><ChevronLeft className="h-3.5 w-3.5" /> Quay lại lớp đang xem</Link>}

      {/* 4 KPI Cards kiêm bộ lọc trạng thái chính (bỏ hàng tab trùng lặp) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Nhóm trạng thái minh chứng">
        {[
          { label: 'Chờ xác minh', value: summary.NEEDS_HUMAN_REVIEW, key: 'NEEDS_HUMAN_REVIEW', Icon: ShieldCheck, top: 'border-t-[#1D6FC2]', color: 'text-[#1D6FC2] bg-blue-50', activeRing: 'ring-2 ring-[#1D6FC2]/25 border-blue-300 bg-blue-50/20' },
          { label: 'Chờ bổ sung', value: summary.NEEDS_SUPPLEMENT, key: 'NEEDS_SUPPLEMENT', Icon: AlertCircle, top: 'border-t-amber-500', color: 'text-amber-700 bg-amber-50', activeRing: 'ring-2 ring-amber-400/30 border-amber-300 bg-amber-50/20' },
          { label: 'Đang xử lý AI', value: summary.PROCESSING, key: 'PROCESSING', Icon: Clock, top: 'border-t-indigo-500', color: 'text-indigo-700 bg-indigo-50', activeRing: 'ring-2 ring-indigo-400/30 border-indigo-300 bg-indigo-50/20' },
          { label: 'Đã quyết định', value: summary.decided, key: 'DECIDED', Icon: CheckCircle2, top: 'border-t-emerald-500', color: 'text-emerald-700 bg-emerald-50', activeRing: 'ring-2 ring-emerald-400/30 border-emerald-300 bg-emerald-50/20' },
        ].map(({ label, value, key, Icon, top, color, activeRing }) => {
          const isActive = key === 'DECIDED' ? decided : status === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              onClick={() => filter('status', key === 'DECIDED' ? 'APPROVED' : key)}
              className={`text-left rounded-xl border border-slate-200 border-t-[3px] ${top} bg-white px-4 py-3 flex items-center justify-between shadow-2xs hover:bg-slate-50/80 transition cursor-pointer ${isActive ? activeRing : ''}`}
            >
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500 block">{label}</span>
                <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">
                  {summaryLoading ? '…' : value}
                </strong>
              </div>
              <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${color}`}>
                <Icon className="h-4 w-4" />
              </div>
            </button>
          );
        })}
      </div>

      {decided && (
        <div className="flex items-center gap-2" aria-label="Kết quả quyết định">
          <button
            type="button"
            onClick={() => filter('status', 'APPROVED')}
            aria-pressed={status === 'APPROVED'}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              status === 'APPROVED'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'border border-[#E2E8F0] bg-white text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            Hợp lệ ({summaryLoading ? '…' : summary.APPROVED})
          </button>
          <button
            type="button"
            onClick={() => filter('status', 'REJECTED')}
            aria-pressed={status === 'REJECTED'}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              status === 'REJECTED'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'border border-[#E2E8F0] bg-white text-rose-700 hover:bg-rose-50'
            }`}
          >
            Từ chối ({summaryLoading ? '…' : summary.REJECTED})
          </button>
        </div>
      )}
      {summaryError && <p role="status" className="text-xs text-amber-700">{summaryError} <button type="button" onClick={() => void loadSummary()} className="font-semibold underline">Thử lại</button></p>}

      {/* Filter bar chuẩn Safari */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-2xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#94A3B8] pointer-events-none" />
          <input
            aria-label="Tìm minh chứng"
            placeholder="Tìm theo tên hoạt động, MSSV, họ tên sinh viên…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-3 text-xs text-[#0F172A] placeholder-[#94A3B8] focus:bg-white focus:border-[#1D6FC2] focus:outline-none focus:ring-2 focus:ring-[#1D6FC2]/15 transition-colors"
          />
        </div>

        <div className="relative">
          <select
            aria-label="Trạng thái minh chứng"
            value={status}
            onChange={(e) => filter('status', e.target.value)}
            className="h-9 appearance-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-3 pr-8 text-xs font-semibold text-[#0F172A] focus:bg-white focus:border-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
          >
            {[
              ['NEEDS_HUMAN_REVIEW', 'Chờ Khoa xác minh'],
              ['NEEDS_SUPPLEMENT', 'Chờ sinh viên bổ sung'],
              ['PROCESSING', 'Đang xử lý AI'],
              ['APPROVED', 'Hợp lệ'],
              ['REJECTED', 'Từ chối'],
              ['APPEALING', 'Đang phúc khảo'],
              ['WITHDRAWN', 'Đã rút'],
              ['ALL', 'Tất cả trạng thái'],
            ].map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
        </div>

        <div className="relative">
          <select
            aria-label="Lọc tín hiệu AI"
            value={aiFilter}
            onChange={(e) => setAiFilter(e.target.value as any)}
            className="h-9 appearance-none rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-3 pr-8 text-xs font-semibold text-[#0F172A] focus:bg-white focus:border-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
          >
            <option value="ALL">Tất cả tín hiệu AI</option>
            <option value="ALERT">Cần chú ý (RED / Lỗi / Trùng / Vàng)</option>
            <option value="DUPLICATE">Chỉ hồ sơ trùng lặp</option>
            <option value="GREEN">Đạt chuẩn (GREEN)</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
        </div>

        {currentTerm?.status !== 'CLOSED' && !currentTerm?.correctionOnly && (
          <button
            type="button"
            onClick={() => void openQuickApproveModal()}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Duyệt nhanh GREEN sạch
          </button>
        )}

        <button
          type="button"
          onClick={() => { void load(); void loadSummary(); }}
          className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#64748B] ${loading ? 'animate-spin text-[#1D6FC2]' : ''}`} />
          Làm mới
        </button>
      </div>
      {quickResultMsg && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          <span>{quickResultMsg}</span>
          <button type="button" onClick={() => setQuickResultMsg('')} className="text-emerald-700 hover:text-emerald-900 font-bold">✕</button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs sm:text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Main Table */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-2xs">
        {loading ? (
          <div className="p-12 text-center text-xs text-[#64748B]">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#1D6FC2] mb-2" />
            Đang tải danh sách minh chứng…
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="p-12 text-center">
            <FileCheck className="mx-auto h-10 w-10 text-[#94A3B8] mb-2" />
            <p className="font-heading font-bold text-sm text-[#0F172A]">Không có minh chứng phù hợp</p>
            <p className="text-xs text-[#64748B] mt-1">Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                <tr>
                  <th className="py-3 px-4 w-[30%]">Minh chứng / Hoạt động</th>
                  <th className="py-3 px-4 w-[25%]">Sinh viên</th>
                  <th className="py-3 px-4 w-[15%]">Ngày nộp</th>
                  <th className="py-3 px-4 w-[15%]">Trạng thái</th>
                  <th className="py-3 px-4 w-[15%] text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {visibleItems.map((e) => {
                  const aiSignal = getAiSignal(e);
                  return (
                  <tr key={e.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-[#0F172A] line-clamp-2">{e.declaredActivityName}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {e.criterionAssessment?.criterion && (
                          <span className="text-xs text-[#64748B]">
                            Tiêu chí {e.criterionAssessment.criterion.code}
                          </span>
                        )}
                        {aiSignal && (
                          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${aiSignal.badgeClass}`}>
                            {aiSignal.label}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="h-7 w-7 rounded-full bg-[#E1EDF9] text-[#1D6FC2] flex items-center justify-center text-xs font-bold shrink-0">
                          {e.student?.fullName?.charAt(0) || <User className="h-3.5 w-3.5" />}
                        </div>
                        <div>
                          <p className="font-bold text-[#0F172A]">{e.student?.fullName || '—'}</p>
                          <p className="text-xs text-[#64748B]">
                            <span className="font-mono">{e.student?.studentCode}</span>
                            {(e.student?.class?.name || e.student?.class?.code) && (
                              <span> · {e.student?.class?.name || e.student?.class?.code}</span>
                            )}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#64748B] tabular-nums">
                      {e.submittedAt ? new Date(e.submittedAt).toLocaleDateString('vi-VN') : 'Chưa nộp'}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={e.status} isOfficer />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Link
                          to={`/officer/review/${e.id}?termId=${termId}&returnTo=${encodeURIComponent(
                            '/officer/queue?' + params.toString()
                          )}`}
                          title="Xác minh minh chứng"
                          aria-label="Xác minh minh chứng"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] px-2.5 py-1.5 text-xs font-semibold text-[#1D6FC2] hover:bg-[#E1EDF9] transition"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Xác minh</span>
                        </Link>
                        <Link
                          to={`/officer/students/${e.studentId}/assessment?termId=${termId}&returnTo=${encodeURIComponent('/officer/queue?' + params.toString())}`}
                          title="Xem phiếu đánh giá sinh viên"
                          aria-label="Xem phiếu đánh giá sinh viên"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
                        >
                          <FileText className="h-4 w-4" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs text-[#64748B]">
          <span>
            Trang <strong className="text-[#0F172A]">{page}</strong> / {totalPages} · Tổng{' '}
            <strong className="text-[#0F172A]">{total}</strong> minh chứng
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => filter('page', String(page - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Trước
            </button>
            <button
              disabled={page * 20 >= total}
              onClick={() => filter('page', String(page + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs"
            >
              Sau
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {showQuickModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-sky-600" />
                  Duyệt nhanh minh chứng AI GREEN sạch
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tối đa 100 minh chứng/lần · Chỉ duyệt hồ sơ GREEN (≥ 85%), không có cờ cảnh báo/trùng lặp/phúc khảo/khóa bởi cán bộ khác.
                </p>
              </div>
              <button type="button" onClick={() => setShowQuickModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-md">✕</button>
            </div>

            {quickLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">Đang quét hàng đợi minh chứng...</div>
            ) : quickError ? (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">{quickError}</div>
            ) : quickPreview ? (
              <div className="space-y-3 flex-1 overflow-y-auto text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <div className="text-[11px] font-bold text-emerald-700 uppercase">Đủ điều kiện duyệt nhanh</div>
                    <div className="text-xl font-extrabold text-emerald-900">{quickPreview.eligibleCount} hồ sơ</div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="text-[11px] font-bold text-amber-700 uppercase">Dừng lại để kiểm tra tay</div>
                    <div className="text-xl font-extrabold text-amber-900">{quickPreview.skippedCount} hồ sơ</div>
                  </div>
                </div>

                {quickPreview.eligible?.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {quickPreview.eligible.map((item: any) => (
                      <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-800">
                          {item.student?.studentCode} · {item.criterionCode ? `TC${item.criterionCode} · ` : ''}{item.declaredActivityName}
                        </span>
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          GREEN {item.confidence != null ? `${Math.round(item.confidence * 100)}%` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {quickPreview.skipped?.length > 0 && (
                  <div className="border border-amber-200 rounded-lg divide-y divide-amber-100 bg-amber-50/40 max-h-40 overflow-y-auto">
                    {quickPreview.skipped.map((item: any) => (
                      <div key={item.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate text-slate-700">
                          {item.student?.studentCode} · {item.declaredActivityName}
                        </span>
                        <span className="shrink-0 text-amber-800 font-semibold">{item.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 text-xs">
              <button
                type="button"
                disabled={quickExecuting}
                onClick={() => setShowQuickModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={quickExecuting || quickLoading || !quickPreview?.eligibleCount}
                onClick={() => void confirmQuickApproveQueue()}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 font-bold text-white transition disabled:opacity-40"
              >
                {quickExecuting ? 'Đang duyệt...' : `Xác nhận duyệt nhanh (${quickPreview?.eligibleCount || 0})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
