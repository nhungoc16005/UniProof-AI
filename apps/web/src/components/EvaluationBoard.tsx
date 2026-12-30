import React, { useCallback, useEffect, useState } from 'react';
import { useRealtimeEvents } from '../lib/realtime';
import { Link, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { useAuth } from '../context/AuthContext';
import { ClipboardList, Search, SearchX, CheckCircle2, XCircle, AlertTriangle, Loader2, ArrowLeft, Layers, Users, ChevronRight, Building2, ChevronDown, ChevronUp, FileClock, Send, FileCheck, MessageSquareWarning, Eye, Undo2, FileEdit, UserMinus, RotateCcw, Download, Printer, Sparkles, X } from 'lucide-react';
import { TableSkeleton } from './ui/Skeleton';
import { apiClient } from '../lib/apiClient';
import { BatchFinalizeResult } from '../types';
import { toast } from './ui/Toast';

export const evaluationStateLabels: Record<string, string> = {
  SUBMISSION_OVERDUE: 'Quá hạn nộp', RESUBMISSION_OVERDUE: 'Quá hạn nộp lại',
  WAITING_SUPPLEMENT: 'Chờ bổ sung minh chứng', TO_FINALIZE: 'Sẵn sàng chốt',
  NOT_SUBMITTED: 'Chưa nộp', STUDENT_RETURNED: 'Chờ sinh viên sửa', REVIEWING: 'Đang chấm',
  READY: 'Hoàn tất chấm', SENT: 'Đã gửi CTSV', PUBLISHED: 'Đã công bố',
  FACULTY_RETURNED: 'CTSV trả lại', NOT_SUBMITTED_RECORDED: 'Đã ghi nhận không nộp',
};
export type EvaluationRow = { stage?: string; pendingSupplements?: number; requiresFeedback?: boolean; publication?: {revision:number} | null; batchBlockers?: string[]; canRecordNotSubmitted?: boolean; canRestore?: boolean; canFinalize?: boolean; reviewWindow?: { submissionDeadline: string; finalizeReason?: string | null; deadline: string; reason: string | null; reopened: string | null }; studentId: string; student?: { fullName: string; studentCode: string; isActive?: boolean }; classId: string; class?: { id: string; code: string; name?: string }; facultyId: string; faculty?: { id: string; name: string }; state: string; ready: boolean; blockers: string[]; finalizedCriteria: number; totalCriteria: number; pendingAppeals: number; pendingEvidence: number; returnReason?: string; notSubmittedReason?: string; exclusionReason?: string; revision: number; officialScore?: number | null; classification?: string | null; publicationRevision?: number | null };
export type ClassProgressRow = { id: string; code?: string; name?: string; facultyId: string; facultyName?: string; total: number; notSubmitted: number; reviewing: number; ready: number; sent: number; published: number; recordedNotSubmitted: number; pendingAppeals: number; pendingEvidence: number };
export type EvaluationData = { items: EvaluationRow[]; summary: Record<string, number>; updatedAt: string; total: number; page: number; pageSize: number; facultyProgress: { id: string; name: string; total: number; excluded?: number; sent: number; published: number; pendingAppeals: number }[]; classProgress?: ClassProgressRow[]; filters: { classes: { id: string; code: string; name?: string }[]; faculties: { id: string; name: string }[] }; term: { id: string; name: string; status: string; correctionOnly?: boolean; workflowEnabled: boolean; evidenceBasisWorkflowEnabled?: boolean; submissionDeadline: string; appealDeadline: string; reviewDeadline?: string } };
export type PublicationConditions = { correctionOnly?: boolean; canPublish: boolean; canClose: boolean; publishBlockers: string[]; closeBlockers: string[] };
export const errorMessage = (err: any) => err.response?.data?.error?.message || err.response?.data?.message || err.message || 'Không thực hiện được thao tác';
export function evaluationStatus(row: EvaluationRow) {
  if (row.state === 'NOT_SUBMITTED_RECORDED') return row.exclusionReason ? 'Loại trừ' : 'Không nộp';
  return evaluationStateLabels[row.stage || row.state] || row.state;
}

export function evaluationWorkbook(items: EvaluationRow[]) {
  const book = XLSX.utils.book_new();
  const rows = items.map(r => {
    const adminExcluded = r.state === 'NOT_SUBMITTED_RECORDED' && (!!r.exclusionReason || !r.notSubmittedReason);
    return {
      'MSSV': r.student?.studentCode, 'Họ tên': r.student?.fullName,
      'Lớp': r.class?.name || r.class?.code, 'Khoa': r.faculty?.name,
      'Trạng thái': evaluationStatus(r),
      'Tiêu chí hoàn tất': `${r.finalizedCriteria}/${r.totalCriteria}`,
      'Minh chứng chờ': r.pendingEvidence, 'Phúc khảo chờ': r.pendingAppeals,
      'Điểm đã công bố': adminExcluded ? null : r.officialScore ?? null,
      'Xếp loại': adminExcluded ? null : r.classification ?? null,
      'Phiên bản công bố': adminExcluded ? null : r.publicationRevision ?? null,
    };
  });
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Ren-luyen');
  return book;
}

export function saveEvaluationExcel(items: EvaluationRow[], termId: string) {
  XLSX.writeFile(evaluationWorkbook(items), `Ren-luyen-${termId}.xlsx`);
}

export const EvaluationBoard: React.FC<{ admin?: boolean; compact?: boolean }> = ({ admin = false, compact = false }) => {
  const { activeTerm } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const [response, setResponse] = useState<{ key: string; data: EvaluationData; conditions: PublicationConditions | null; quickSummary: Record<string, number>; reportSummary?: { averageScore?: number | null; totalEvaluated?: number; distribution?: Record<string, number> } | null } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [reasonAction, setReasonAction] = useState<{ row: EvaluationRow; type: 'return' | 'not-submitted' | 'correction' | 'exclude' } | null>(null);
  const [publishConfirm, setPublishConfirm] = useState('');
  const [showPublish, setShowPublish] = useState(false);
  const [reason, setReason] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [adminViewMode, setAdminViewMode] = useState<'classes' | 'students'>('classes');
  const [showAllBlockers, setShowAllBlockers] = useState(false);

  const [sendPreview,setSendPreview] = useState('');
  const [feedback,setFeedback] = useState<Record<string,string>>({});
  const [showBatchFinalize, setShowBatchFinalize] = useState(false);
  const [isBatchFinalizing, setIsBatchFinalizing] = useState(false);
  const [batchFinalizeResult, setBatchFinalizeResult] = useState<BatchFinalizeResult | null>(null);
  const [batchFinalizeError, setBatchFinalizeError] = useState('');

  const handleOpenBatchFinalize = () => {
    if (!selected.length) return;
    if (selected.length > 100) {
      toast.error('Hệ thống chỉ hỗ trợ chốt tối đa 100 phiếu mỗi lần để đảm bảo an toàn hiệu năng.');
      return;
    }
    setBatchFinalizeResult(null);
    setBatchFinalizeError('');
    setShowBatchFinalize(true);
  };

  const handleConfirmBatchFinalize = async () => {
    setIsBatchFinalizing(true);
    setBatchFinalizeError('');
    try {
      const res = await apiClient.batchFinalizeAssessments({
        termId,
        studentIds: eligibleIds,
      });
      if (currentRequest.current !== requestKey) return;
      setBatchFinalizeResult(res);
      setRefresh(v => v + 1);
      setSelected([]);
    } catch (err: any) {
      setBatchFinalizeError(err.response?.data?.message || err.message || 'Lỗi khi chốt phiếu hàng loạt.');
    } finally {
      setIsBatchFinalizing(false);
    }
  };
  const state = params.get('state') || '';
  const classId = params.get('classId') || '';
  const facultyId = params.get('facultyId') || '';
  const query = params.get('q') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = Number(params.get('pageSize')) || 25;
  const filters = { ...(state ? { state } : {}), ...(classId ? { classId } : {}), ...(facultyId ? { facultyId } : {}), ...(query ? { q: query } : {}), page: compact ? 1 : page, pageSize: compact ? 6 : pageSize };
  const requestKey = JSON.stringify({ termId, filters, admin, refresh });
  useEffect(() => {
    setShowBatchFinalize(false); setBatchFinalizeResult(null); setNotice('');
    setShowQuickApprove(false); setQuickApprovePreview(null); setQuickApproveResult(null); setQuickApproveError('');
  }, [termId, state, classId, facultyId, query, page, pageSize]);

  const bumpRefresh = useCallback(() => {
    setRefresh(v => v + 1);
  }, []);

  useRealtimeEvents(
    ['ASSESSMENT_SUBMITTED', 'HANDOFF_UPDATED', 'PUBLICATION_UPDATED', 'REVIEW_COMPLETED'],
    bumpRefresh,
  );
  const [showQuickApprove, setShowQuickApprove] = useState(false);
  const [quickApprovePreview, setQuickApprovePreview] = useState<any>(null);
  const [quickApproveResult, setQuickApproveResult] = useState<any>(null);
  const [quickApproveBusy, setQuickApproveBusy] = useState(false);
  const [quickApproveError, setQuickApproveError] = useState('');
  const [includeMissingEvidenceZero, setIncludeMissingEvidenceZero] = useState(true);

  const loadBatchQuickApprovePreview = async (includeZero: boolean) => {
    if (!selected.length || !termId) return;
    setQuickApprovePreview(null);
    setQuickApproveError('');
    setQuickApproveBusy(true);
    try {
      const preview = await apiClient.previewBatchQuickApprove(termId, selected, includeZero);
      setQuickApprovePreview(preview);
    } catch (err: any) {
      setQuickApproveError(errorMessage(err));
    } finally {
      setQuickApproveBusy(false);
    }
  };

  const handleOpenQuickApprove = async () => {
    if (!selected.length || !termId) return;
    setShowQuickApprove(true);
    setQuickApproveResult(null);
    setIncludeMissingEvidenceZero(true);
    await loadBatchQuickApprovePreview(true);
  };

  const handleExecuteQuickApprove = async () => {
    if (!selected.length || !termId) return;
    setQuickApproveBusy(true);
    setQuickApproveError('');
    try {
      const res = await apiClient.executeBatchQuickApprove(termId, selected, includeMissingEvidenceZero);
      setQuickApproveResult(res);
      setSelected([]);
      setRefresh((v) => v + 1);
      toast.success(`Đã duyệt ${res.totalApprovedEvidences} minh chứng & chốt ${res.totalFinalizedCriteria} tiêu chí sạch.`);
    } catch (err: any) {
      setQuickApproveError(errorMessage(err));
    } finally {
      setQuickApproveBusy(false);
    }
  };
  const currentRequest = React.useRef(requestKey);
  currentRequest.current = requestKey;
  const [missing, setMissing] = useState<string[]>([]);
  const [absence, setAbsence] = useState<Awaited<ReturnType<typeof apiClient.checkAbsences>> | null>(null);
  const [absenceReason, setAbsenceReason] = useState('');
  const [absenceDone, setAbsenceDone] = useState(false);
  const checkMissing = async (confirm: boolean) => {
    const ids = confirm ? absence?.results.filter(r => !r.blocker).map(r => r.studentId) : missing;
    if (!classId || !ids?.length || busy || (confirm && !absenceReason.trim())) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.checkAbsences(termId,classId,ids,confirm ? absenceReason.trim() : undefined);
      if (currentRequest.current !== requestKey) return;
      setAbsence(result);
      setAbsenceDone(confirm);
      if (confirm) setRefresh(v => v + 1);
    } catch (err) {
      if (currentRequest.current === requestKey) setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  const data = response?.key === requestKey ? response.data : null;
  const conditions = response?.key === requestKey ? response.conditions : null;
  const reportSummary = response?.key === requestKey ? response.reportSummary : null;
  const loadError = failure?.key === requestKey ? failure.message : '';
  const loading = Boolean(termId && !data && !loadError);
  const options = response?.data.term.id === termId ? response.data.filters : { classes: [], faculties: [] };
  const hasFilters = Boolean(state || classId || facultyId || query.trim() || page > 1);
  useEffect(() => {
    let cancelled = false;
    setMissing([]); setAbsence(null); setAbsenceDone(false); setAbsenceReason('');
    setSelected([]); setError(''); setReasonAction(null); setReason('');
    setSendPreview(''); setFeedback({}); setShowPublish(false); setPublishConfirm('');
    if (!termId) return;
    Promise.all([
      apiClient.getEvaluationWorkflow(termId, filters),
      admin ? apiClient.getPublicationConditions(termId) : Promise.resolve(null),
      state ? apiClient.getEvaluationWorkflow(termId, { ...filters, state: undefined, page: 1, pageSize: 1 }) : Promise.resolve(null),
      admin && !compact && typeof apiClient.getResultReport === 'function'
        ? apiClient.getResultReport(termId, { ...(facultyId ? { facultyId } : {}), ...(classId ? { classId } : {}), ...(query ? { q: query } : {}), page: 1, pageSize: 1 }).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([result, policy, quickCounts, reportData]) => { if (!cancelled) setResponse({ key: requestKey, data: result, conditions: policy, quickSummary: quickCounts?.summary || result.summary, reportSummary: reportData }); })
      .catch(err => { if (!cancelled) setFailure({ key: requestKey, message: errorMessage(err) }); });
    return () => { cancelled = true; };
  }, [requestKey]);
  useEffect(() => {
    if (!reasonAction) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setReasonAction(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [reasonAction, busy]);
  const setFilter = (key: string, value: string) => setParams(current => { const next = new URLSearchParams(current); value ? next.set(key, value) : next.delete(key); if (key !== 'page') next.delete('page'); next.set('termId', termId); return next; });
  const act = async (operation: () => Promise<unknown>, message: string): Promise<boolean> => {
    setBusy(true); setError(''); setNotice('');
    try { await operation(); if (currentRequest.current !== requestKey) return false; setReasonAction(null); setReason(''); setRefresh(v => v + 1); setNotice(message); return true; }
    catch (err) { setError(errorMessage(err)); return false; }
    finally { setBusy(false); }
  };
  const exportRows = () => void act(async () => { const result = await apiClient.exportEvaluationWorkflow(termId, filters); saveEvaluationExcel(result.items, termId); }, 'Đã xuất toàn bộ dữ liệu phù hợp bộ lọc.');
  const batchRows = data?.items.filter(r => selected.includes(r.studentId)) ?? [];
  const sendRows = batchRows.filter(r => r.ready);
  const eligibleIds = batchRows.filter(r => !r.batchBlockers?.length).map(r => r.studentId);
  const canBatchFinalize = Boolean(
    data?.term.evidenceBasisWorkflowEnabled &&
      ['ACTIVE', 'REVIEWING'].includes(data.term.status) &&
      !conditions?.correctionOnly &&
      !(data.term as { correctionOnly?: boolean }).correctionOnly,
  );
  const closed = data?.term.status === 'CLOSED' || !data?.term.workflowEnabled;
  const base = admin ? '/admin/results' : '/officer/students';
  const cards = [['Chưa nộp','notSubmitted','NOT_SUBMITTED'], ['Đang chấm','reviewing','REVIEWING'], ['Cần chỉnh sửa','returned','RETURNED'], ['Hoàn tất chấm','ready','READY'], ['Đã gửi CTSV','sent','SENT'], ['Phúc khảo chờ','pendingAppeals','APPEALS']];
  return <div className="space-y-4 font-sans">
    {error && <div role="alert" className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs sm:text-sm text-[#991B1B]">{error}<button onClick={() => setRefresh(v => v + 1)} className="ml-3 underline font-semibold">Thử lại</button></div>}
    {!admin && !compact && data && !closed && data.term.status === 'ACTIVE' && (Boolean(absence) || data.items.some(r => r.canRecordNotSubmitted)) && (
      <section className="rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-rose-900">
          <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
          <div>
            <strong className="font-bold">Ghi nhận sinh viên không nộp:</strong>{' '}
            <span>
              Có <strong>{data.items.filter(r => r.canRecordNotSubmitted).length}</strong> sinh viên trên trang đủ điều kiện ghi nhận quá hạn không nộp.
            </span>
          </div>
        </div>
        {!classId ? (
          <span className="text-[11px] font-medium text-rose-700">Chọn một lớp cụ thể để xử lý hàng loạt.</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !!absence}
              onClick={() => {
                const eligible = data.items.filter(r => r.canRecordNotSubmitted).map(r => r.studentId);
                setMissing(eligible);
              }}
              className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-40 transition cursor-pointer"
            >
              Chọn tất cả đủ điều kiện ({data.items.filter(r => r.canRecordNotSubmitted).length})
            </button>
            <button
              type="button"
              disabled={busy || !!absence || !missing.length}
              onClick={() => void checkMissing(false)}
              className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 transition cursor-pointer"
            >
              Xem trước &amp; Ghi nhận ({missing.length})
            </button>
          </div>
        )}
      </section>
    )}
    {notice && <p role="status" className="rounded-[12px] bg-[#ECFDF5] border border-[#A7F3D0] p-3 text-xs sm:text-sm text-[#065F46] font-medium">{notice}</p>}
    {!termId && <p className="rounded-[12px] border border-[#E8E8EC] bg-[#FFFFFF] p-5 text-sm text-[#6B6B6B]">Chưa có kỳ đánh giá. {admin && <Link className="text-[#1D6FC2] font-semibold hover:underline" to="/admin/terms">Thiết lập kỳ đánh giá</Link>}</p>}
      {termId && !compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E2E8F0] bg-white p-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="relative w-56 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                aria-label="Tìm sinh viên"
                placeholder="Tìm theo MSSV hoặc họ tên…"
                value={query}
                onChange={e => setFilter('q', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-[#1D6FC2] focus:ring-2 focus:ring-[#1D6FC2]/15 transition-colors"
              />
            </div>
            <div className="relative">
              <select
                aria-label="Trạng thái đánh giá"
                value={state}
                onChange={e => setFilter('state', e.target.value)}
                className="h-9 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 text-xs font-medium text-slate-800 max-w-[165px] truncate focus:bg-white focus:outline-none focus:border-[#1D6FC2] cursor-pointer transition-colors"
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(evaluationStateLabels).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
                <option value="RETURNED">Cần chỉnh sửa (tất cả)</option>
                <option value="APPEALS">Có phúc khảo chờ</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
            {admin && (
              <div className="relative">
                <select
                  aria-label="Khoa"
                  value={facultyId}
                  onChange={e => setFilter('facultyId', e.target.value)}
                  className="h-9 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 text-xs font-medium text-slate-800 max-w-[180px] truncate focus:bg-white focus:outline-none focus:border-[#1D6FC2] cursor-pointer transition-colors"
                >
                  <option value="">Tất cả Khoa</option>
                  {options.faculties.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              </div>
            )}
            {(!admin || adminViewMode === 'students' || Boolean(classId)) && (
              <div className="relative">
                <select
                  aria-label="Lớp"
                  value={classId}
                  onChange={e => setFilter('classId', e.target.value)}
                  className="h-9 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 text-xs font-medium text-slate-800 max-w-[170px] truncate focus:bg-white focus:outline-none focus:border-[#1D6FC2] cursor-pointer transition-colors"
                >
                  <option value="">Tất cả lớp</option>
                  {options.classes.map(c => <option key={c.id} value={c.id}>{c.name || c.code}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={loading || busy || !data?.total}
              onClick={exportRows}
              className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 text-xs font-semibold text-slate-800 disabled:opacity-40 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              Xuất Excel
            </button>
            <button
              onClick={() => window.print()}
              title="In danh sách"
              aria-label="In"
              className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 print:hidden transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              In
            </button>
            {admin && !compact && !classId && !query.trim() && (
              <div className="h-9 inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setAdminViewMode('classes')}
                  className={`h-7 inline-flex items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-all ${
                    adminViewMode === 'classes'
                      ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Theo Khoa → Lớp
                </button>
                <button
                  type="button"
                  onClick={() => setAdminViewMode('students')}
                  className={`h-7 inline-flex items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-all ${
                    adminViewMode === 'students'
                      ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Sinh viên ({data?.total ?? 0})
                </button>
              </div>
            )}
            {!admin && data && !closed && (
              <>
                {!conditions?.correctionOnly && (
                  <button
                    type="button"
                    disabled={loading || busy || !selected.length}
                    onClick={() => void handleOpenQuickApprove()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3.5 py-2 text-xs sm:text-sm font-bold text-indigo-800 disabled:opacity-40 transition-colors shadow-2xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Duyệt nhanh phần sạch ({selected.length})
                  </button>
                )}
                {canBatchFinalize && <button
                  type="button"
                  disabled={loading || busy || !selected.length}
                  onClick={handleOpenBatchFinalize}
                  className="rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2 text-xs sm:text-sm font-bold text-emerald-800 disabled:opacity-40 transition-colors shadow-2xs"
                >
                  Chốt hàng loạt ({selected.length})
                </button>}
                <button
                  disabled={loading || busy || !selected.length}
                  onClick={() => { setFeedback({}); setSendPreview(requestKey); }}
                  className="rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-4 py-2 text-xs sm:text-sm font-bold text-white disabled:opacity-40 transition-colors shadow-2xs"
                >
                  Gửi CTSV ({selected.length})
                </button>
              </>
            )}
          </div>
        </div>
      )}
    {data && data.term.id === termId && <>
      {!admin && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>
            <strong className="text-[#0F172A]">{data.term.name}</strong> · <strong className="text-[#0F172A]">{data.total}</strong> sinh viên phù hợp
            {data.classProgress ? <> · <strong className="text-[#0F172A]">{data.classProgress.length}</strong> lớp</> : null}
            {closed ? ' · Chỉ xem' : ''}
          </span>
        </div>
      )}
      {!data.term.workflowEnabled && <p className="rounded-[12px] bg-[#F4F4F6] p-3 text-xs sm:text-sm text-[#6B6B6B]">Kỳ lịch sử: tra cứu kết quả theo bộ tiêu chí của kỳ; không áp dụng bàn giao mới.</p>}
      {!admin && (
        <div aria-label="Lọc nhanh trạng thái" className="flex flex-wrap gap-2">
          {cards.map(([title, key, filterKey]) => {
            const isActive = (filterKey === 'APPEALS' && state === 'APPEALS') || state === filterKey;
            return (
              <Link
                key={key}
                to={(filterKey === 'APPEALS' ? '/officer/appeals' : base) + '?termId=' + termId + '&state=' + filterKey}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-[#1D6FC2] text-white border-[#1D6FC2] shadow-2xs'
                    : 'bg-white text-[#475569] border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                }`}
              >
                <span>{title}</span>
                <strong className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-[#0F172A]'}`}>
                  {response?.quickSummary[key] ?? 0}
                </strong>
              </Link>
            );
          })}
        </div>
      )}
      {admin && !compact && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            { label: 'Tổng SV', value: response?.quickSummary.total ?? data.total, Icon: Users, filterKey: '', top: 'border-t-[#1D6FC2]', badge: 'bg-blue-50 text-[#1D6FC2] border-blue-100', tone: 'text-[#1D6FC2]' },
            { label: 'Chưa nộp', value: response?.quickSummary.notSubmitted ?? data.summary.notSubmitted ?? 0, Icon: FileClock, filterKey: 'NOT_SUBMITTED', top: 'border-t-slate-400', badge: 'bg-slate-100 text-slate-600 border-slate-200', tone: 'text-slate-800' },
            { label: 'Khoa chấm', value: response?.quickSummary.reviewing ?? data.summary.reviewing ?? 0, Icon: Building2, filterKey: 'REVIEWING', top: 'border-t-amber-500', badge: 'bg-amber-50 text-amber-700 border-amber-100', tone: 'text-amber-700' },
            { label: 'Khoa đã gửi', value: response?.quickSummary.sent ?? data.summary.sent ?? 0, Icon: Send, filterKey: 'SENT', top: 'border-t-sky-500', badge: 'bg-sky-50 text-sky-700 border-sky-100', tone: 'text-sky-700' },
            { label: 'Đã công bố', value: response?.quickSummary.published ?? data.summary.published ?? 0, Icon: FileCheck, filterKey: 'PUBLISHED', top: 'border-t-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-100', tone: 'text-emerald-700' },
            { label: 'Phúc khảo', value: response?.quickSummary.pendingAppeals ?? data.summary.pendingAppeals ?? 0, Icon: MessageSquareWarning, filterKey: 'APPEALS', top: 'border-t-rose-500', badge: 'bg-rose-50 text-rose-700 border-rose-100', tone: 'text-rose-700' },
          ].map(({ label, value, Icon, filterKey, top, badge, tone }) => {
            const isSelected = filterKey ? state === filterKey : !state;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setFilter('state', filterKey && state === filterKey ? '' : filterKey)}
                className={`text-left rounded-xl border border-t-[3px] ${top} px-3 py-2.5 transition-all cursor-pointer shadow-2xs ${
                  isSelected
                    ? 'bg-blue-50/70 border-[#1D6FC2] ring-1 ring-[#1D6FC2]/20'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`text-[11px] font-bold uppercase tracking-wide truncate ${isSelected ? 'text-[#1D6FC2]' : 'text-slate-500'}`}>{label}</span>
                  <div className={`h-6 w-6 rounded-md border flex items-center justify-center shrink-0 ${isSelected ? 'bg-[#1D6FC2] text-white border-[#1D6FC2]' : badge}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                </div>
                <div className={`mt-1 text-xl font-extrabold font-heading tabular-nums ${isSelected ? 'text-[#1D6FC2]' : tone}`}>
                  {value}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {((admin && conditions?.correctionOnly) || (!admin && data?.term?.correctionOnly)) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <span>
            <strong>Chế độ Mở lại đính chính (không giới hạn thời gian):</strong>{' '}
            {admin ? (
              <>
                Hãy bấm <Link to={`/admin/terms?termId=${termId}`} className="font-bold underline">Chốt kỳ</Link> sau khi hoàn tất công bố lại.
              </>
            ) : (
              'Khoa chỉ được cập nhật các hồ sơ có yêu cầu hiệu chỉnh sau công bố.'
            )}
          </span>
        </div>
      )}

      {admin && conditions && !facultyId && !classId && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs space-y-2 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                conditions.canPublish
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}>
                <span className={`h-1.5 w-1.5 rounded-full ${conditions.canPublish ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {conditions.canPublish ? 'Đủ điều kiện công bố' : 'Chưa đủ điều kiện công bố'}
              </span>
              {conditions.correctionOnly && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Chỉ công bố lại phần hiệu chỉnh
                </span>
              )}
              <span className="text-slate-600">
                {conditions.canPublish
                  ? 'Áp dụng cho toàn trường.'
                  : conditions.publishBlockers[0] || 'Còn hồ sơ chưa hoàn tất.'}
              </span>
              {!conditions.canPublish && conditions.publishBlockers.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllBlockers((v) => !v)}
                  className="inline-flex items-center gap-1 font-semibold text-[#1D6FC2] hover:underline"
                >
                  {showAllBlockers ? (
                    <>Thu gọn <ChevronUp className="w-3.5 h-3.5" /></>
                  ) : (
                    <>Xem ({conditions.publishBlockers.length}) <ChevronDown className="w-3.5 h-3.5" /></>
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                disabled={loading || busy || !conditions.canPublish || closed}
                onClick={() => { setPublishConfirm(''); setShowPublish(true); }}
                className="rounded-lg bg-[#1D6FC2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-40"
              >
                Công bố kết quả toàn trường
              </button>
              <button
                type="button"
                disabled={loading || busy || closed || conditions.correctionOnly}
                onClick={() => {
                  if (!window.confirm('Đồng bộ danh sách sinh viên bổ sung vào kỳ đánh giá này?')) return;
                  void act(async () => {
                    const res = await apiClient.syncWorkflowRoster(termId);
                    return res;
                  }, 'Đã đồng bộ danh sách sinh viên bổ sung cho kỳ.');
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Đồng bộ SV bổ sung
              </button>
              <Link className="text-xs font-semibold text-[#1D6FC2] hover:underline px-1" to={'/admin/terms?termId=' + termId}>
                Chốt kỳ →
              </Link>
            </div>
          </div>

          {showAllBlockers && !conditions.canPublish && conditions.publishBlockers.length > 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 pt-2 border-t border-slate-100 text-[11px] text-amber-800">
              {conditions.publishBlockers.map((reason, i) => (
                <div key={i} className="truncate" title={reason}>• {reason}</div>
              ))}
            </div>
          )}
        </div>
      )}


    </>}
    <section aria-label="Danh sách đánh giá" aria-busy={loading} className="min-h-[180px] space-y-3">
      {admin && !compact && (facultyId || classId) && data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setParams(current => {
                  const next = new URLSearchParams(current);
                  next.delete('facultyId');
                  next.delete('classId');
                  next.delete('page');
                  next.set('termId', termId);
                  return next;
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:border-[#1D6FC2] hover:text-[#1D6FC2] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Tất cả Khoa
            </button>
            {classId && (
              <button
                type="button"
                onClick={() => setFilter('classId', '')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:border-[#1D6FC2] hover:text-[#1D6FC2] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Danh sách Lớp
              </button>
            )}
            <span className="font-bold text-slate-900 text-sm">
              {facultyId ? (options.faculties.find(f => f.id === facultyId)?.name || 'Khoa đang chọn') : ''}
              {facultyId && classId ? ' / ' : ''}
              {classId ? `Lớp ${options.classes.find(c => c.id === classId)?.name || options.classes.find(c => c.id === classId)?.code || 'đang chọn'}` : ''}
            </span>
            <span className="text-slate-500">
              · {!classId ? `${data.classProgress?.length ?? 0} lớp · ` : ''}{data.total} sinh viên
            </span>
          </div>
        </div>
      )}

      {admin && !compact && data && (reportSummary?.totalEvaluated ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-slate-600">
              Điểm TB đã công bố:{' '}
              <strong className="text-[#1D6FC2] tabular-nums">
                {reportSummary?.averageScore !== null && reportSummary?.averageScore !== undefined ? reportSummary.averageScore : '—'}
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold tabular-nums">
              Xuất sắc: {reportSummary?.distribution?.XUAT_SAC ?? 0}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1D6FC2] border border-blue-200 font-semibold tabular-nums">
              Tốt: {reportSummary?.distribution?.TOT ?? 0}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 font-semibold tabular-nums">
              Khá: {reportSummary?.distribution?.KHA ?? 0}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold tabular-nums">
              TB: {reportSummary?.distribution?.TRUNG_BINH ?? 0}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold tabular-nums">
              Yếu: {reportSummary?.distribution?.YEU ?? 0}
            </span>
          </div>
        </div>
      )}

      {loading ? <div role="status" aria-label="Đang tải danh sách đánh giá" className="rounded-[12px] border border-[#E8E8EC] bg-[#FFFFFF] p-4"><p className="text-xs sm:text-sm text-[#6B6B6B] mb-3">Đang tải danh sách đánh giá…</p><TableSkeleton rows={5} cols={5} /></div>
      : loadError ? <div role="alert" className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] p-5 text-xs sm:text-sm text-[#991B1B]"><h2 className="font-bold font-heading text-sm sm:text-base">Không tải được danh sách đánh giá</h2><p className="mt-1">{loadError}</p><button type="button" onClick={() => setRefresh(value => value + 1)} className="mt-3 rounded-[6px] border border-[#FCA5A5] bg-[#FFFFFF] px-3.5 py-1.5 font-semibold text-xs text-[#991B1B] hover:bg-[#FEE2E2] transition-colors">Thử lại</button></div>
      : admin && !compact && !facultyId && !classId && !query.trim() && adminViewMode === 'classes' && data?.facultyProgress && data.facultyProgress.length > 0 ? (
        <div className="overflow-x-auto rounded-[12px] border border-[#E2E8F0] bg-white shadow-2xs">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
              <tr>
                <th className="p-3.5">Khoa</th>
                <th className="p-3.5 text-center whitespace-nowrap">Quy mô</th>
                <th className="p-3.5 min-w-[200px]">Tiến độ gửi CTSV</th>
                <th className="p-3.5 text-center whitespace-nowrap">Chưa nộp</th>
                <th className="p-3.5 text-center whitespace-nowrap">Khoa xử lý</th>
                <th className="p-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {data.facultyProgress.map(fac => {
                const facClasses = (data.classProgress || []).filter(c => c.facultyId === fac.id);
                const pct = fac.total > 0 ? Math.round((fac.sent / fac.total) * 100) : 0;
                const notSubmitted = facClasses.reduce((s, c) => s + c.notSubmitted, 0);
                const reviewing = facClasses.reduce((s, c) => s + c.reviewing + c.ready, 0);
                return (
                  <tr
                    key={fac.id}
                    onClick={() => setFilter('facultyId', fac.id)}
                    className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                  >
                    <td className="p-3.5 font-semibold text-slate-900 group-hover:text-[#1D6FC2] transition-colors">
                      {fac.name}
                      {fac.pendingAppeals > 0 && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                          {fac.pendingAppeals} phúc khảo
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-center text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {facClasses.length} lớp · <strong className="text-slate-800">{fac.total}</strong> SV
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className={`h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-[#1D6FC2]'}`}
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-800 tabular-nums w-20 text-right">
                          {fac.sent}/{fac.total} ({pct}%)
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5 text-center tabular-nums text-xs text-slate-600">
                      {notSubmitted}
                    </td>
                    <td className="p-3.5 text-center tabular-nums text-xs font-semibold text-amber-700">
                      {reviewing > 0 ? reviewing : <span className="text-slate-300 font-normal">0</span>}
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setFilter('facultyId', fac.id); }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D6FC2] group-hover:border-[#1D6FC2] group-hover:bg-[#EFF6FF] transition-colors"
                      >
                        Xem lớp <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )
      : admin && !compact && !classId && !query.trim() && adminViewMode === 'classes' && data?.classProgress && data.classProgress.length > 0 ? (
        <div className="overflow-x-auto rounded-[12px] border border-[#E2E8F0] bg-white shadow-2xs">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
              <tr>
                <th className="p-3.5">Lớp</th>
                <th className="p-3.5 text-center whitespace-nowrap">Sĩ số</th>
                <th className="p-3.5 min-w-[200px]">Tiến độ gửi CTSV</th>
                <th className="p-3.5 text-center whitespace-nowrap">Chưa nộp</th>
                <th className="p-3.5 text-center whitespace-nowrap">Khoa xử lý</th>
                <th className="p-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {data.classProgress.map(cls => {
                const pct = cls.total > 0 ? Math.round(((cls.sent + cls.recordedNotSubmitted) / cls.total) * 100) : 0;
                const classLabel = cls.name || cls.code || cls.id;
                const processing = cls.reviewing + cls.ready;
                return (
                  <tr
                    key={cls.id}
                    onClick={() => setFilter('classId', cls.id)}
                    className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                  >
                    <td className="p-3.5 font-semibold text-slate-900 group-hover:text-[#1D6FC2] transition-colors">
                      {classLabel}
                      {cls.recordedNotSubmitted > 0 && (
                        <span className="ml-2 text-[11px] font-normal text-slate-500">
                          ({cls.recordedNotSubmitted} không nộp / loại trừ)
                        </span>
                      )}
                      {cls.pendingAppeals > 0 && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                          {cls.pendingAppeals} phúc khảo
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-center text-xs font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                      {cls.total} SV
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className={`h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-[#1D6FC2]'}`}
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-800 tabular-nums w-20 text-right">
                          {cls.sent + cls.recordedNotSubmitted}/{cls.total} ({pct}%)
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5 text-center tabular-nums text-xs text-slate-600">
                      {cls.notSubmitted}
                    </td>
                    <td className="p-3.5 text-center tabular-nums text-xs font-semibold text-amber-700">
                      {processing > 0 ? processing : <span className="text-slate-300 font-normal">0</span>}
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setFilter('classId', cls.id); }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D6FC2] group-hover:border-[#1D6FC2] group-hover:bg-[#EFF6FF] transition-colors"
                      >
                        Xem sinh viên <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )
      : data && data.items.length > 0 ? <>
      <div className="overflow-x-auto rounded-[12px] border border-[#E2E8F0] bg-white shadow-2xs">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
            <tr>
              {!compact && !admin && (
                <th className="p-3.5 w-10">
                  <input
                    type="checkbox"
                    aria-label="Chọn kết quả trên trang"
                    checked={data.items.some(r => !r.reviewWindow?.reason && !['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED'].includes(r.state)) && data.items.filter(r => !r.reviewWindow?.reason && !['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED'].includes(r.state)).every(r => selected.includes(r.studentId))}
                    onChange={e => setSelected(e.target.checked ? data.items.filter(r => !r.reviewWindow?.reason && !['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED'].includes(r.state)).map(r => r.studentId) : [])}
                    className="rounded border-[#CBD5E1] text-[#1D6FC2] focus:ring-[#1D6FC2] cursor-pointer"
                  />
                </th>
              )}
              <th className="p-3.5">Sinh viên</th>
              <th className="p-3.5">Lớp</th>
              <th className="p-3.5">Trạng thái</th>
              <th className="p-3.5">Tiến độ tiêu chí</th>
              <th className="p-3.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {data.items.map(r => (
              <tr key={r.studentId} className="hover:bg-[#F8FAFC]/80 transition-colors align-top">
                {!compact && !admin && (
                  <td className="p-3.5">
                    <input
                      type="checkbox"
                      aria-label={'Chọn ' + r.student?.fullName}
                      disabled={!!r.reviewWindow?.reason || ['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED'].includes(r.state) || closed || busy}
                      checked={selected.includes(r.studentId)}
                      onChange={e => setSelected(old => e.target.checked ? [...old, r.studentId] : old.filter(id => id !== r.studentId))}
                      className="rounded border-[#CBD5E1] text-[#1D6FC2] focus:ring-[#1D6FC2] cursor-pointer disabled:opacity-40"
                    />
                  </td>
                )}
                <td className="p-3.5">
                  <strong className="block text-[#0F172A] font-bold">{r.student?.fullName}</strong>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[#64748B] text-xs font-mono">{r.student?.studentCode}</span>
                    {r.student?.isActive === false && (
                      <span className="rounded bg-rose-100 border border-rose-200 px-1.5 py-0.2 text-[10px] font-bold text-rose-800">
                        TK đã khóa
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-3.5 text-xs text-slate-600 font-medium">
                  {r.class?.name || r.class?.code}
                </td>
                <td className="p-3.5">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                    r.state === 'READY'
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : r.state === 'REVIEWING'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : r.state === 'SENT'
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : r.state === 'PUBLISHED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : r.state === 'FACULTY_RETURNED'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : r.state === 'STUDENT_RETURNED'
                      ? 'bg-orange-50 text-orange-700 border-orange-200'
                      : r.state === 'NOT_SUBMITTED_RECORDED'
                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}>
                    {data.term.status === 'CLOSED' && r.state === 'PUBLISHED' ? 'Đã chốt chính thức' : evaluationStateLabels[r.stage || r.state]}
                  </span>
                  {!admin && r.reviewWindow && !['PUBLISHED','SENT','NOT_SUBMITTED_RECORDED'].includes(r.state) && (
                    <p className="mt-1 text-xs text-amber-800">{r.reviewWindow.finalizeReason || r.reviewWindow.reopened}</p>
                  )}
                  {r.stage === 'RESUBMISSION_OVERDUE' && <p className="text-xs text-red-700">Cần CTSV xem xét gia hạn chấm hoặc xử lý ngoại lệ.</p>}
                  {!!r.pendingSupplements && <p className="text-xs">Chờ bổ sung {r.pendingSupplements} minh chứng</p>}
                  {r.returnReason && <p className="text-xs text-[#DC2626] font-semibold mt-1">{r.returnReason}</p>}
                  {r.notSubmittedReason && <p className="text-xs text-[#64748B] mt-1">{r.notSubmittedReason}</p>}
                  {r.pendingAppeals > 0 && <p className="text-xs text-[#D97706] font-bold mt-1">{r.pendingAppeals} phúc khảo chờ</p>}
                </td>
                <td className="p-3.5 text-[#0F172A] font-medium">
                  <div className="font-bold tabular-nums">
                    {r.finalizedCriteria}/{r.totalCriteria} <span className="text-xs font-normal text-[#64748B]">tiêu chí</span>
                  </div>
                  {r.pendingEvidence > 0 && (
                    <p className="text-xs text-amber-700 font-semibold mt-0.5">
                      {r.pendingEvidence} minh chứng chờ
                    </p>
                  )}
                </td>
                <td className="p-3.5 text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <Link
                      title="Xem phiếu"
                      aria-label="Xem phiếu"
                      className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition-colors inline-flex items-center justify-center"
                      to={(admin ? '/admin/results/' : '/officer/students/') + r.studentId + (admin ? '' : '/assessment') + '?termId=' + termId + '&returnTo=' + encodeURIComponent(base + '?' + params.toString())}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </Link>
                    {!compact && !closed && admin && r.state === 'SENT' && !r.publication && !r.reviewWindow?.reason && (
                      <button
                        type="button"
                        title="Trả Khoa"
                        aria-label="Trả Khoa"
                        className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 text-[#D97706] hover:bg-amber-100 transition-colors"
                        onClick={() => { setReasonAction({row:r,type:'return'}); setReason(''); }}
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!compact && !closed && admin && r.state === 'PUBLISHED' && (
                      <button
                        type="button"
                        title="Yêu cầu điều chỉnh"
                        aria-label="Yêu cầu điều chỉnh"
                        className="p-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                        onClick={() => { setReasonAction({ row: r, type: 'correction' }); setReason(''); }}
                      >
                        <FileEdit className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!compact && !closed && admin && !conditions?.correctionOnly && !['PUBLISHED','NOT_SUBMITTED_RECORDED'].includes(r.state) && (
                      <button
                        type="button"
                        title="Loại trừ khỏi kỳ"
                        aria-label="Loại trừ khỏi kỳ"
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                        onClick={() => { setReasonAction({ row: r, type: 'exclude' }); setReason(''); }}
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!compact && !closed && admin && !conditions?.correctionOnly && r.canRestore && (
                      <button
                        type="button"
                        title="Khôi phục"
                        aria-label="Khôi phục"
                        disabled={busy}
                        className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 transition-colors"
                        onClick={() => {
                          if (!window.confirm(`Khôi phục sinh viên ${r.student?.fullName || r.studentId} trở lại kỳ đánh giá?`)) return;
                          void act(() => apiClient.restoreStudentToTerm(termId, r.studentId), 'Đã khôi phục sinh viên vào kỳ.');
                        }}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!compact && !closed && !admin && r.canRecordNotSubmitted && (
                      <button
                        type="button"
                        title="Ghi nhận không nộp"
                        aria-label="Ghi nhận không nộp"
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                        onClick={() => { setReasonAction({ row: r, type: 'not-submitted' }); setReason(''); }}
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compact ? (
        <Link className="inline-block text-xs sm:text-sm font-bold text-[#1D6FC2] hover:text-[#175A9E] hover:underline pt-1" to={base + '?termId=' + termId}>
          Xem toàn bộ danh sách →
        </Link>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[#64748B] pt-2">
          <div className="flex items-center gap-2">
            <span className="text-xs">Hiển thị:</span>
            <div className="relative">
              <select
                aria-label="Số dòng mỗi trang"
                value={pageSize}
                onChange={e => setFilter('pageSize', e.target.value)}
                className="h-8 appearance-none rounded-lg border border-[#E2E8F0] pl-2.5 pr-7 bg-white text-xs text-[#0F172A] font-medium cursor-pointer focus:outline-none focus:border-[#1D6FC2]"
              >
                {[25, 50, 100].map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
          </div>
          <span className="font-semibold text-[#0F172A] tabular-nums">
            Trang {page}/{Math.max(1, Math.ceil(data.total / pageSize))} · Tổng {data.total} sinh viên
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setFilter('page', String(page - 1))}
              className="rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] px-3 py-1.5 disabled:opacity-40 font-semibold text-xs text-[#0F172A] transition-colors"
            >
              Trước
            </button>
            <button
              disabled={page * pageSize >= data.total}
              onClick={() => setFilter('page', String(page + 1))}
              className="rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] px-3 py-1.5 disabled:opacity-40 font-semibold text-xs text-[#0F172A] transition-colors"
            >
              Sau
            </button>
          </div>
        </div>
      )}
      </> : data ? <div role="status" className="flex flex-col items-center rounded-[12px] border border-[#E8E8EC] bg-[#FFFFFF] px-5 py-10 text-center">
        {hasFilters ? <SearchX aria-hidden="true" className="mb-4 h-10 w-10 text-[#9C9C9C]" /> : <ClipboardList aria-hidden="true" className="mb-4 h-10 w-10 text-[#9C9C9C]" />}
        <h2 className="text-base font-bold font-heading text-[#0A0A0A]">{hasFilters ? 'Không tìm thấy đánh giá phù hợp' : 'Chưa có danh sách đánh giá cho kỳ này'}</h2>
        <p className="mt-2 max-w-lg text-xs sm:text-sm leading-6 text-[#6B6B6B]">{hasFilters ? 'Hãy thử từ khóa khác hoặc xóa bộ lọc để xem lại danh sách của kỳ đang chọn.' : admin ? 'Danh sách sinh viên được tạo khi kỳ đánh giá được mở. Hãy kiểm tra thiết lập và trạng thái kỳ.' : 'Vui lòng liên hệ Phòng CTSV để kiểm tra danh sách sinh viên và phân công của Khoa trong kỳ này.'}</p>
        {hasFilters ? <button type="button" onClick={() => setParams(current => { const next = new URLSearchParams(current); ['q','state','classId','facultyId','page'].forEach(key => next.delete(key)); next.set('termId', termId); return next; })} className="mt-4 rounded-[6px] border border-[#C2DBF2] bg-[#E1EDF9] px-4 py-2 text-xs font-semibold text-[#1D6FC2] hover:bg-[#C2DBF2] transition-colors">Xóa bộ lọc</button> : admin && <Link to={`/admin/terms?termId=${encodeURIComponent(termId)}`} className="mt-4 rounded-[6px] bg-[#1D6FC2] hover:bg-[#175A9E] px-4 py-2 text-xs font-semibold text-white btn-primary-lift">Quản lý kỳ đánh giá</Link>}
      </div> : null}
    </section>

    {reasonAction && data && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0A0A]/40 backdrop-blur-xs p-4"><form onSubmit={e => { e.preventDefault(); const operations = { return: () => apiClient.returnFacultyResult(termId, reasonAction.row.studentId, reason, reasonAction.row.revision), 'not-submitted': () => apiClient.recordNonSubmission(termId, reasonAction.row.studentId, reason), correction: () => apiClient.requestPublicationCorrection(termId, reasonAction.row.studentId, reason), exclude: () => apiClient.excludeStudentFromTerm(termId, reasonAction.row.studentId, reason) }; void act(operations[reasonAction.type], 'Đã ghi nhận và lưu lịch sử.'); }} role="dialog" aria-modal="true" aria-label="Nhập lý do" className="w-full max-w-lg space-y-4 rounded-[12px] bg-[#FFFFFF] border border-[#E8E8EC] p-5 shadow-xl"><h2 className="font-bold font-heading text-sm sm:text-base text-[#0A0A0A]">{{ return: 'Trả kết quả cho Khoa', 'not-submitted': 'Ghi nhận không nộp', correction: 'Yêu cầu Khoa điều chỉnh sau công bố', exclude: 'Loại trừ sinh viên khỏi kỳ' }[reasonAction.type]} · {reasonAction.row.student?.fullName}</h2><textarea autoFocus required value={reason} onChange={e => setReason(e.target.value)} aria-label="Lý do bắt buộc" rows={3} className="w-full rounded-[6px] border border-[#E8E8EC] p-3 text-xs sm:text-sm text-[#0A0A0A] focus:outline-none focus:border-[#1D6FC2] focus:ring-2 focus:ring-[#1D6FC2]/15" /><div className="flex justify-end gap-3"><button type="button" disabled={loading || busy} onClick={() => setReasonAction(null)} className="px-3.5 py-2 text-xs font-medium text-[#6B6B6B] hover:text-[#0A0A0A]">Hủy</button><button disabled={loading || busy || !reason.trim()} className="rounded-[6px] bg-[#1D6FC2] hover:bg-[#175A9E] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 transition-colors btn-primary-lift">Xác nhận</button></div></form></div>}
    {showPublish && data && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-4"><h2 className="font-bold text-slate-900">Xác nhận công bố kết quả toàn trường</h2><p className="text-sm text-slate-600">Thao tác áp dụng cho toàn trường, kể cả khi đang lọc theo Khoa hoặc lớp. Chỉ sinh viên có phiên bản kết quả mới nhận thông báo. Nhập <strong>CÔNG BỐ</strong> để tiếp tục.</p><input autoFocus value={publishConfirm} onChange={e => setPublishConfirm(e.target.value)} className="w-full rounded-lg border p-3 font-semibold" placeholder="CÔNG BỐ"/><div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setShowPublish(false)} className="px-3 py-2 text-sm disabled:opacity-40">Hủy</button><button disabled={publishConfirm !== 'CÔNG BỐ' || busy} onClick={() => void act(() => apiClient.publishResults(termId), 'Đã công bố kết quả toàn trường.').then((ok) => { if (ok) setShowPublish(false); })} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Công bố</button></div></div></div>}

    {/* Modal Ghi nhận không nộp hàng loạt */}
    {absence && data && !admin && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Danh sách không nộp"
          className="max-h-[85vh] w-full max-w-xl flex flex-col rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 className="font-bold text-sm text-slate-900">
              {absenceDone
                ? `Đã ghi nhận ${absence.recorded} sinh viên không nộp`
                : `Xem trước ghi nhận không nộp (${absence.results.length} sinh viên)`}
            </h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => { setAbsence(null); setAbsenceReason(''); if (absenceDone) setRefresh(v => v + 1); }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              ✕
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {absence.results.map(r => {
                const row = data.items.find(x => x.studentId === r.studentId);
                return (
                  <div key={r.studentId} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div>
                      <strong className="text-slate-900">{row?.student?.fullName || r.studentId}</strong>
                      <span className="ml-1.5 font-mono text-slate-500">{row?.student?.studentCode}</span>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.blocker ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                      {r.blocker || (r.recorded ? 'Đã ghi nhận' : 'Đủ điều kiện')}
                    </span>
                  </div>
                );
              })}
            </div>
            {!absenceDone && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Lý do chung <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  className="block w-full rounded-xl border border-slate-200 p-2.5 text-xs focus:border-[#1D6FC2] focus:outline-none"
                  placeholder="Nhập lý do chung ghi nhận không nộp cho các sinh viên đủ điều kiện..."
                  aria-label="Lý do chung"
                  value={absenceReason}
                  onChange={e => setAbsenceReason(e.target.value)}
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => { setAbsence(null); setAbsenceReason(''); if (absenceDone) setRefresh(v => v + 1); }}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
            {!absenceDone && (
              <button
                type="button"
                disabled={busy || !absenceReason.trim() || !absence.results.some(r => !r.blocker)}
                onClick={() => void checkMissing(true)}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                Xác nhận ghi nhận các dòng đủ điều kiện
              </button>
            )}
          </div>
        </section>
      </div>
    )}

    {/* Modal Xác nhận gửi CTSV */}
    {sendPreview === requestKey && !admin && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
        <section role="dialog" aria-modal="true" aria-label="Xác nhận gửi CTSV" className="max-h-[85vh] w-full max-w-xl flex flex-col rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 className="font-bold text-sm text-slate-900">Gửi và khóa {sendRows.length}/{batchRows.length} kết quả đến CTSV</h2>
            <button type="button" disabled={busy} onClick={() => setSendPreview('')} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer">✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-2.5 text-xs">
            {batchRows.map(r => (
              <div key={r.studentId} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900">{r.student?.studentCode} · {r.student?.fullName}</strong>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.ready ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
                    {r.ready ? `Sẽ gửi phiên bản ${r.revision + 1}` : 'Bỏ qua'}
                  </span>
                </div>
                {!r.ready && <p className="text-amber-800">{r.blockers.join(', ')}</p>}
                {r.ready && r.requiresFeedback && (
                  <label className="block pt-1">
                    <span className="text-slate-600 font-medium block mb-1">CTSV yêu cầu · {r.returnReason}</span>
                    <textarea
                      rows={2}
                      className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-[#1D6FC2] focus:outline-none"
                      required
                      maxLength={2000}
                      placeholder="Phản hồi của Khoa"
                      value={feedback[r.studentId] || ''}
                      onChange={e => setFeedback({ ...feedback, [r.studentId]: e.target.value })}
                    />
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => setSendPreview('')}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              className="rounded-lg bg-[#1D6FC2] hover:bg-[#175EA5] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              disabled={busy || !sendRows.length || sendRows.some(r => r.requiresFeedback && !feedback[r.studentId]?.trim())}
              onClick={() => void act(() => apiClient.sendFacultyResults(termId, sendRows.map(r => r.studentId),
                sendRows.map(({ studentId, revision }) => ({ studentId, revision, feedback: feedback[studentId]?.trim() }))), 'Đã gửi kết quả đến CTSV.')}
            >
              Xác nhận gửi
            </button>
          </div>
        </section>
      </div>
    )}
    {showBatchFinalize && canBatchFinalize && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
        <div className="bg-white rounded-xl max-w-xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Chốt phiếu đánh giá hàng loạt
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Đã chọn {selected.length} sinh viên
              </p>
            </div>
            <button
              type="button"
              disabled={isBatchFinalizing}
              onClick={() => setShowBatchFinalize(false)}
              className="text-slate-400 hover:text-slate-700 p-1 rounded-md"
            >
              ✕
            </button>
          </div>

          {!batchFinalizeResult ? (
            <div className="space-y-3">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 space-y-1.5">
                <strong>{eligibleIds.length}/{batchRows.length} phiếu đủ điều kiện. Giữ nguyên điểm đã chốt.</strong>
                {batchRows.map(row => <p key={row.studentId}>{row.student?.studentCode} · {row.student?.fullName} — {row.batchBlockers?.join(', ') || 'Sẵn sàng chốt'}</p>)}
                <p>Hệ thống kiểm tra lại từng phiếu khi xác nhận.</p>
              </div>
              {batchFinalizeError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                  {batchFinalizeError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 text-xs">
                <button
                  type="button"
                  disabled={isBatchFinalizing}
                  onClick={() => setShowBatchFinalize(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  disabled={isBatchFinalizing || !eligibleIds.length}
                  onClick={handleConfirmBatchFinalize}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-bold text-white transition disabled:opacity-40"
                >
                  {isBatchFinalizing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang chốt hàng loạt...
                    </>
                  ) : (
                    'Bắt đầu chốt hàng loạt'
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 flex-1 overflow-y-auto">
              {/* Thống kê kết quả */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
                  <span className="text-[11px] text-emerald-700 font-medium block">Chốt thành công</span>
                  <span className="text-xl font-bold text-emerald-800">{batchFinalizeResult.successCount} phiếu</span>
                </div>
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3">
                  <span className="text-[11px] text-rose-700 font-medium block">Không thể chốt / Bỏ qua</span>
                  <span className="text-xl font-bold text-rose-800">{batchFinalizeResult.failureCount} phiếu</span>
                </div>
              </div>

              {/* Bảng chi tiết từng sinh viên */}
              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[300px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="px-3 py-2">MSSV</th>
                      <th className="px-3 py-2">Họ và tên</th>
                      <th className="px-3 py-2">Kết quả</th>
                      <th className="px-3 py-2">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {batchFinalizeResult.results.map((res) => (
                      <tr key={res.studentId} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-bold text-slate-800">{res.studentCode || '—'}</td>
                        <td className="px-3 py-2 text-slate-700">{res.fullName || '—'}</td>
                        <td className="px-3 py-2">
                          {res.success ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-[11px]">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Thành công
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold text-[11px]">
                              <XCircle className="h-3.5 w-3.5" /> Thất bại
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {res.success ? (
                            <span>Vừa chốt <strong>{res.finalizedCount}</strong> tiêu chí</span>
                          ) : (
                            <span className="text-rose-700">{res.blockers.join(', ')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setShowBatchFinalize(false)}
                  className="px-4 py-2 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] font-bold text-white transition"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )}

    {showQuickApprove && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
        <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                Duyệt nhanh phần sạch ({selected.length} sinh viên)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động duyệt minh chứng AI GREEN sạch &amp; chốt tiêu chí đạt chuẩn theo điểm gợi ý; các tiêu chí có vấn đề sẽ dừng lại để Khoa kiểm tra tay.
              </p>
            </div>
            <button
              type="button"
              onClick={() => !quickApproveBusy && setShowQuickApprove(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {quickApproveError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {quickApproveError}
            </div>
          )}

          {quickApproveBusy && !quickApprovePreview && !quickApproveResult ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              Đang quét minh chứng &amp; tiêu chí sạch của {selected.length} sinh viên...
            </div>
          ) : quickApproveResult ? (
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">SV đã xử lý</div>
                  <div className="text-xl font-black text-slate-900">{quickApproveResult.processedStudents}/{quickApproveResult.totalStudents}</div>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <div className="text-[11px] font-semibold text-emerald-700">Minh chứng đã duyệt</div>
                  <div className="text-xl font-black text-emerald-700">{quickApproveResult.totalApprovedEvidences}</div>
                </div>
                <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
                  <div className="text-[11px] font-semibold text-indigo-700">Tiêu chí đã chốt</div>
                  <div className="text-xl font-black text-indigo-700">{quickApproveResult.totalFinalizedCriteria}</div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                  <div className="text-[11px] font-semibold text-amber-700">Tiêu chí dừng lại</div>
                  <div className="text-xl font-black text-amber-700">{quickApproveResult.totalStoppedCriteria}</div>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
                {quickApproveResult.results.map((r: any) => (
                  <div key={r.studentId} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{r.studentName || r.studentId}</span>
                      {r.studentCode && <span className="ml-1.5 font-mono text-slate-500">({r.studentCode})</span>}
                    </div>
                    {r.blocker ? (
                      <span className="text-rose-700 font-medium">{r.blocker}</span>
                    ) : (
                      <span className="text-slate-600">
                        Duyệt <strong>{r.approvedEvidenceCount}</strong> MC · Chốt <strong>{r.finalizedCriteriaCount}</strong> TC
                        {r.stoppedCriteriaCount > 0 && <span className="text-amber-700 font-semibold"> · Dừng {r.stoppedCriteriaCount} TC</span>}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowQuickApprove(false)}
                  className="px-4 py-2 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] text-xs font-bold text-white transition"
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : quickApprovePreview ? (
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">SV có phần sạch</div>
                  <div className="text-xl font-black text-slate-900">{quickApprovePreview.eligibleStudents}/{quickApprovePreview.totalStudents}</div>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <div className="text-[11px] font-semibold text-emerald-700">Sẽ duyệt MC GREEN</div>
                  <div className="text-xl font-black text-emerald-700">{quickApprovePreview.totalApprovedEvidences}</div>
                </div>
                <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
                  <div className="text-[11px] font-semibold text-indigo-700">Sẽ chốt tiêu chí</div>
                  <div className="text-xl font-black text-indigo-700">{quickApprovePreview.totalFinalizedCriteria}</div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                  <div className="text-[11px] font-semibold text-amber-700">Dừng kiểm tra tay</div>
                  <div className="text-xl font-black text-amber-700">{quickApprovePreview.totalStoppedCriteria}</div>
                </div>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={includeMissingEvidenceZero}
                    disabled={quickApproveBusy}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeMissingEvidenceZero(next);
                      void loadBatchQuickApprovePreview(next);
                    }}
                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Chốt 0đ cho tiêu chí SV tự chấm &gt; 0đ nhưng không có minh chứng/căn cứ</span>
                </label>
                {quickApprovePreview.totalMissingEvidenceZeroCriteria > 0 && (
                  <span className="shrink-0 rounded bg-amber-200/80 px-1.5 py-0.5 text-[11px] font-bold text-amber-950">
                    {quickApprovePreview.totalMissingEvidenceZeroCriteria} tiêu chí
                  </span>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
                {quickApprovePreview.students.map((s: any) => (
                  <div key={s.studentId} className="p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900">{s.studentName || s.studentId}</span>
                        {s.studentCode && <span className="ml-1.5 font-mono text-slate-500">({s.studentCode})</span>}
                      </div>
                      {s.blocker ? (
                        <span className="text-rose-700 font-semibold">{s.blocker}</span>
                      ) : (
                        <span className="text-slate-700">
                          Sẽ duyệt <strong className="text-emerald-700">{s.approvedEvidenceCount}</strong> MC · Chốt <strong className="text-indigo-700">{s.finalizedCriteriaCount}</strong> TC
                          {s.missingEvidenceZeroCount > 0 && <span className="text-amber-700 font-semibold"> ({s.missingEvidenceZeroCount} TC thiếu MC → 0đ)</span>}
                          {s.stoppedCriteriaCount > 0 && <span className="text-amber-700 font-semibold"> · Dừng {s.stoppedCriteriaCount} TC</span>}
                        </span>
                      )}
                    </div>
                    {!s.blocker && s.missingEvidenceZeroCriteria?.length > 0 && (
                      <div className="pl-2 border-l-2 border-amber-400 text-[11px] text-amber-950 space-y-0.5">
                        {s.missingEvidenceZeroCriteria.map((c: any) => (
                          <div key={c.code}>
                            <strong>TC{c.code}:</strong> SV tự chấm {c.selfScore}đ, không có minh chứng/căn cứ → <strong>Chốt 0đ</strong>
                          </div>
                        ))}
                      </div>
                    )}
                    {!s.blocker && s.stoppedCriteria.length > 0 && (
                      <div className="pl-2 border-l-2 border-amber-300 text-[11px] text-amber-900 space-y-0.5">
                        {s.stoppedCriteria.map((c: any) => (
                          <div key={c.code}>
                            <strong>TC{c.code}:</strong> {c.reason}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 text-xs">
                <button
                  type="button"
                  disabled={quickApproveBusy}
                  onClick={() => setShowQuickApprove(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={quickApproveBusy || (quickApprovePreview.totalApprovedEvidences === 0 && quickApprovePreview.totalFinalizedCriteria === 0)}
                  onClick={() => void handleExecuteQuickApprove()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 font-bold text-white disabled:opacity-40 transition"
                >
                  {quickApproveBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Xác nhận duyệt &amp; chốt phần sạch
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    )}
  </div>;
};
