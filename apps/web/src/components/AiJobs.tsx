import React, { useCallback, useEffect, useState } from 'react';
import { useRealtimeEvents } from '../lib/realtime';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, RotateCcw, Cpu } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/apiClient';
import { errorMessage } from './EvaluationBoard';
import { toast } from './ui/Toast';

type Job = {
  id: string;
  evidenceId: string;
  status: string;
  attempts: number;
  error?: string;
  createdAt: string;
  evidence: { declaredActivityName?: string; student: { fullName: string; studentCode: string } };
  pipelineRuns: {
    id: string;
    status: string;
    inputVersion: number;
    modelName?: string;
    modelVersion?: string;
    configVersion?: string;
    steps: { id: string; stepKey: string; status: string }[];
  }[];
};

const statusBadgeMap: Record<string, string> = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PROCESSING: 'bg-sky-50 text-sky-700 border-sky-200',
  QUEUED: 'bg-amber-50 text-amber-700 border-amber-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  UNAVAILABLE: 'bg-orange-50 text-orange-700 border-orange-200',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const AiJobs: React.FC = () => {
  const { activeTerm, terms } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const currentTerm = terms.find((t) => t.id === termId) ?? (activeTerm?.id === termId ? activeTerm : undefined);
  const isClosedOrCorrection = Boolean(currentTerm && (currentTerm.status === 'CLOSED' || currentTerm.correctionOnly));
  const status = params.get('jobStatus') || '';
  const page = Math.max(1, Number(params.get('jobPage')) || 1);
  const [data, setData] = useState<{ items: Job[]; total: number } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const bumpRefresh = useCallback(() => {
    setRefresh((v) => v + 1);
  }, []);

  useRealtimeEvents(['AI_JOB_UPDATED', 'EVIDENCE_UPDATED', 'REVIEW_COMPLETED'], bumpRefresh);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setData(null);
    apiClient
      .getAiJobs({ termId: termId || undefined, status: status || undefined, page, pageSize: 25 })
      .then((response) => {
        if (!cancelled) setData(response.data);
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
  }, [termId, status, page, refresh]);

  const change = (key: string, value: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      value ? n.set(key, value) : n.delete(key);
      if (key !== 'jobPage') n.delete('jobPage');
      return n;
    });

  const retry = async (job: Job) => {
    if (!window.confirm('Tạo lượt AI mới? Backend sẽ kiểm tra phiếu còn được xử lý trước khi thực hiện.')) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.retryAiJob(job.id);
      toast.success('Đã tạo lượt xử lý AI mới và lưu nhật ký.');
      setRefresh((n) => n + 1);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / 25));

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <Cpu className="h-4 w-4 text-[#1D6FC2]" />
          <select
            aria-label="Trạng thái job AI"
            value={status}
            onChange={(e) => change('jobStatus', e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 focus:bg-white focus:border-[#1D6FC2] focus:outline-none"
          >
            <option value="">Tất cả trạng thái</option>
            {[
              { code: 'QUEUED', label: 'Đang chờ' },
              { code: 'PROCESSING', label: 'Đang xử lý' },
              { code: 'COMPLETED', label: 'Hoàn tất' },
              { code: 'FAILED', label: 'Lỗi' },
              { code: 'UNAVAILABLE', label: 'Chưa khả dụng' },
              { code: 'CANCELLED', label: 'Đã hủy' },
            ].map((s) => (
              <option key={s.code} value={s.code}>{s.label}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => setRefresh((n) => n + 1)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs sm:text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3">Sinh viên / Minh chứng</th>
              <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
              <th className="px-4 py-3">Mô hình &amp; Bước xử lý</th>
              <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">
                  Đang tải hàng đợi AI Jobs…
                </td>
              </tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">
                  Chưa có job AI nào phù hợp bộ lọc.
                </td>
              </tr>
            ) : (
              data.items.map((j) => (
                <tr key={j.id} className="hover:bg-slate-50/70 transition-colors align-top">
                  <td className="px-4 py-3 max-w-md">
                    <div className="font-semibold text-slate-900">
                      <span className="font-mono text-[#1D6FC2]">{j.evidence.student.studentCode}</span> · {j.evidence.student.fullName}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 line-clamp-1" title={j.evidence.declaredActivityName || ''}>
                      {j.evidence.declaredActivityName || 'Chưa có tên hoạt động'}
                    </p>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeMap[j.status] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                        {({ QUEUED: 'Đang chờ', PROCESSING: 'Đang xử lý', COMPLETED: 'Hoàn tất', FAILED: 'Lỗi', UNAVAILABLE: 'Chưa khả dụng', CANCELLED: 'Đã hủy' } as Record<string, string>)[j.status] || j.status}
                      </span>
                      <span className="text-xs text-slate-500">Lượt {j.attempts}</span>
                    </div>
                    {j.error && <p className="max-w-xs break-words whitespace-normal text-xs text-rose-700">{j.error}</p>}
                  </td>
                  <td className="px-4 py-3">
                    {j.pipelineRuns.length ? (
                      j.pipelineRuns.map((r) => (
                        <div key={r.id} className="space-y-1 text-xs text-slate-600">
                          <div className="font-medium text-slate-800">
                            v{r.inputVersion} · {r.modelName || 'Local Pipeline'} {r.modelVersion || ''}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {r.steps.map((s) => (
                              <span key={s.id} className="rounded-md bg-slate-100 border border-slate-200/70 px-2 py-0.5 text-[11px] text-slate-700">
                                {s.stepKey === 'EXTERNAL_PIPELINE' ? 'Pipeline' : s.stepKey}:{' '}
                                <strong className={s.status === 'COMPLETED' ? 'text-emerald-700' : 'text-slate-800'}>
                                  {s.status === 'COMPLETED' ? 'Hoàn tất' : s.status === 'FAILED' ? 'Lỗi' : s.status}
                                </strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400 italic">Chưa chạy pipeline</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {['FAILED', 'UNAVAILABLE'].includes(j.status) ? (
                      <button
                        type="button"
                        disabled={busy || isClosedOrCorrection}
                        title={isClosedOrCorrection ? 'Kỳ đã chốt hoặc đang ở chế độ hiệu chỉnh' : undefined}
                        onClick={() => void retry(j)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-[#1D6FC2] hover:bg-blue-100 disabled:opacity-40 transition"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Xử lý lại</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>Tổng {data?.total || 0} job · Trang {page}/{totalPages}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => change('jobPage', String(page - 1))}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold hover:bg-slate-50 disabled:opacity-40"
          >
            Trước
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => change('jobPage', String(page + 1))}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold hover:bg-slate-50 disabled:opacity-40"
          >
            Tiếp
          </button>
        </div>
      </div>
    </section>
  );
};
