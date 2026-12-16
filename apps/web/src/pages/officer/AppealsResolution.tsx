import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import { PageHeader } from '../../components/shared/PageHeader';
import { StatusBadge } from '../../components/ui/StatusBadge';
import {
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  User,
  X,
  Check,
  Ban,
  Eye,
  FileText,
  Clock,
} from 'lucide-react';

export const AppealsResolution: React.FC = () => {
  const { activeTerm } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;
  const status = params.get('status') ?? 'PENDING';
  const q = params.get('q') || '';
  const classCode = params.get('classCode') || '';
  const [nextLink, setNextLink] = useState('');
  const classId = params.get('classId') || '';
  const returnTo = params.get('returnTo');
  const safeReturnTo = returnTo?.startsWith('/officer/evaluations?') ? returnTo : '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [opened, setOpened] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);
  const linkedId = params.get('appealId');
  const lastLinked = useRef(linkedId);

  const load = async () => {
    const generation = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.getAppealsPage({
        termId,
        q,
        classCode,
        classId: classId || undefined,
        status: status || undefined,
        page,
        pageSize: 20,
      });
      if (generation !== requestId.current) return;
      setItems(response.items);
      const appealId = params.get('appealId');
      if (appealId) {
        const linked =
          response.items.find((item) => item.id === appealId) ??
          (await apiClient.getAppealsPage({ termId, appealId, pageSize: 1 })).items[0];
        if (generation !== requestId.current) return;
        if (linked) setOpened(linked);
        else setError('Không tìm thấy đơn trong phạm vi được xem.');
        setParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete('appealId');
            return next;
          },
          { replace: true },
        );
      }
      setTotal(response.total);
    } catch (err: any) {
      if (generation !== requestId.current) return;
      setError(err.response?.data?.error?.message || 'Không tải được phúc khảo.');
    } finally {
      if (generation === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    setOpened(null);
    setReason('');
    setItems([]);
    setNextLink('');
    void load();
    return () => {
      requestId.current++;
    };
  }, [termId, status, page, classId, q, classCode]);

  useEffect(() => {
    if (linkedId && lastLinked.current !== linkedId) void load();
    lastLinked.current = linkedId;
  }, [linkedId]);

  const setFilter = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('termId', termId);
      if (key === 'classCode') next.delete('classId');
      value || key === 'status' ? next.set(key, value) : next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    });

  const resolve = async (decision: string) => {
    const generation = requestId.current;
    setBusy(true);
    setError('');
    try {
      await apiClient.resolveAppeal(opened.id, { status: decision, resolutionNote: reason });
      if (generation !== requestId.current) return;
      if (decision === 'ACCEPTED' && opened.criterion)
        setNextLink(
          '/officer/students/' +
            opened.studentId +
            '/assessment?' +
            new URLSearchParams({ termId, criterionId: opened.criterion.id }),
        );
      setOpened(null);
      setReason('');
      await load();
    } catch (err: any) {
      setError(
        err.response?.data?.error?.message || err.response?.data?.message || 'Không lưu được quyết định.',
      );
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.ceil(total / 20) || 1;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Giải quyết phúc khảo"
        badge={
          <span className="inline-flex items-center rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-semibold text-[#6B6B6B] border border-[#E8E8EC]">
            {total} đơn
          </span>
        }
      />

      {safeReturnTo && (
        <Link
          to={safeReturnTo}
          className="inline-flex items-center gap-1 text-sm font-semibold text-[#1D6FC2] hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Quay lại lớp đang xem
        </Link>
      )}

      {nextLink && (
        <Link className="block rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-800" to={nextLink}>
          Đã chấp thuận · Mở mục cần chấm lại →
        </Link>
      )}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-[#1D6FC2] bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">Tổng đơn theo lọc</span>
            <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">{total}</strong>
          </div>
          <div className="h-8 w-8 rounded-lg bg-blue-50 text-[#1D6FC2] flex items-center justify-center">
            <MessageSquare className="h-4 w-4" />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-amber-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">Đang xem trên trang</span>
            <strong className="text-2xl font-extrabold text-amber-700 tabular-nums">{items.length}</strong>
          </div>
          <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="h-4 w-4" />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-emerald-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">Trạng thái lọc</span>
            <strong className="text-sm font-bold text-slate-800 mt-1 block">
              {status === 'PENDING' ? 'Chờ xử lý' : status === 'ACCEPTED' ? 'Đã chấp thuận' : status === 'REJECTED' ? 'Đã bác' : 'Tất cả'}
            </strong>
          </div>
          <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Check className="h-4 w-4" />
          </div>
        </div>
      </div>
      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">Trạng thái:</label>
          <select
            aria-label="Trạng thái phúc khảo"
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs sm:text-sm font-semibold text-[#0F172A] focus:bg-white focus:border-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
          >
            <option value="PENDING">Chờ xử lý</option>
            <option value="ACCEPTED">Đã chấp thuận</option>
            <option value="REJECTED">Đã bác</option>
            <option value="">Tất cả trạng thái</option>
          </select>
        </div>

        <input
          className="rounded-lg border p-2 text-sm"
          aria-label="Tìm sinh viên"
          placeholder="Tên hoặc MSSV"
          value={q}
          onChange={(e) => setFilter('q', e.target.value)}
        />
        <input
          className="rounded-lg border p-2 text-sm"
          aria-label="Mã lớp"
          placeholder="Mã lớp"
          value={classCode}
          onChange={(e) => setFilter('classCode', e.target.value)}
        />
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors shadow-2xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#64748B] ${loading ? 'animate-spin text-[#1D6FC2]' : ''}`}
          />
          Làm mới
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs sm:text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Main Table */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-2xs">
        {loading ? (
          <div className="p-12 text-center text-xs text-[#64748B]">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#1D6FC2] mb-2" />
            Đang tải danh sách phúc khảo…
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center">
            <MessageSquare className="mx-auto h-10 w-10 text-[#94A3B8] mb-2" />
            <p className="font-heading font-bold text-sm text-[#0F172A]">Không có đơn phúc khảo phù hợp</p>
            <p className="text-xs text-[#64748B] mt-1">
              Các đơn phúc khảo từ sinh viên sẽ xuất hiện tại đây sau khi công bố kết quả
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                <tr>
                  <th className="py-3 px-4 w-[28%]">Sinh viên</th>
                  <th className="py-3 px-4 w-[32%]">Nội dung phúc khảo</th>
                  <th className="py-3 px-4 w-[16%]">Điểm đã công bố</th>
                  <th className="py-3 px-4 w-[12%]">Trạng thái</th>
                  <th className="py-3 px-4 w-[12%] text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {items.map((a) => (
                  <tr key={a.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="h-7 w-7 rounded-full bg-[#E1EDF9] text-[#1D6FC2] flex items-center justify-center text-xs font-bold shrink-0">
                          {a.student?.fullName?.charAt(0) || <User className="h-3.5 w-3.5" />}
                        </div>
                        <div>
                          <p className="font-bold text-[#0F172A]">{a.student?.fullName || '—'}</p>
                          <p className="text-xs text-[#64748B] font-mono">
                            {a.student?.studentCode} · {a.classCode}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-[#0F172A]">
                        {a.criterion
                          ? `Mục ${a.criterion.code}. ${a.criterion.name}`
                          : a.evidence?.declaredActivityName || 'Đơn phúc khảo'}
                      </p>
                      <p className="text-xs text-[#64748B] mt-0.5 line-clamp-1">{a.content}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-heading font-extrabold text-[#0F172A] tabular-nums">
                        {a.publishedScore !== null && a.publishedScore !== undefined
                          ? `${a.publishedScore} đ`
                          : '—'}
                      </div>
                      {a.publicationRevision && (
                        <p className="text-xs text-[#64748B]">Đợt {a.publicationRevision}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                          a.status === 'ACCEPTED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : a.status === 'REJECTED'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {a.status === 'ACCEPTED'
                          ? 'Đã chấp thuận'
                          : a.status === 'REJECTED'
                            ? 'Đã bác'
                            : 'Chờ xử lý'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          title="Xem giải trình & xử lý"
                          aria-label="Xem giải trình"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] text-[#1D6FC2] hover:bg-[#E1EDF9] transition"
                          onClick={() => {
                            setOpened(a);
                            setReason('');
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <Link
                          title="Xem phiếu đánh giá sinh viên"
                          aria-label="Xem phiếu đánh giá"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
                          to={`/officer/students/${a.studentId}/assessment?termId=${termId}&returnTo=${encodeURIComponent('/officer/appeals?' + params.toString())}`}
                        >
                          <FileText className="h-4 w-4" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs text-[#64748B]">
          <span>
            Trang <strong className="text-[#0F172A]">{page}</strong> / {totalPages} · Tổng{' '}
            <strong className="text-[#0F172A]">{total}</strong> đơn
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setFilter('page', String(page - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Trước
            </button>
            <button
              disabled={page * 20 >= total}
              onClick={() => setFilter('page', String(page + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs"
            >
              Sau
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Detail Dialog */}
      {opened && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-2xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Giải quyết phúc khảo"
            className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-6 shadow-2xl border border-[#E2E8F0] animate-in fade-in duration-200"
          >
            <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Đơn phúc khảo rèn luyện
                </span>
                <h2 className="font-heading font-bold text-lg text-[#0F172A]">
                  Giải trình của {opened.student?.fullName}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 font-mono">
                  MSSV: {opened.student?.studentCode}{' '}
                  {opened.criterion ? `· Tiêu chí ${opened.criterion.code}` : ''}
                </p>
              </div>
              <button
                onClick={() => setOpened(null)}
                className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                  Nội dung phản ánh của sinh viên
                </label>
                <div className="mt-1 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 text-xs sm:text-sm text-[#0F172A] whitespace-pre-wrap leading-relaxed">
                  {opened.content}
                </div>
              </div>

              <div className="rounded-lg bg-blue-50 p-3 text-sm">
                <strong>
                  {opened.criterion?.name} · {opened.publishedScore ?? '—'} điểm · Bản{' '}
                  {opened.publicationRevision}
                </strong>
                <p>
                  Căn cứ khi công bố ·{' '}
                  {opened.verificationNote || opened.publishedReason || 'Chưa có ghi chú'}
                </p>
                <Link
                  className="text-blue-700 underline"
                  to={
                    '/officer/students/' +
                    opened.studentId +
                    '/assessment?' +
                    new URLSearchParams({ termId, criterionId: opened.criterion?.id || '' })
                  }
                >
                  Đối chiếu phiếu và minh chứng gốc
                </Link>
              </div>
              {error && (
                <div role="alert" className="text-red-700">
                  {error}
                </div>
              )}
              {opened.attachments?.map((file: { id: string; name: string }) => (
                <button
                  type="button"
                  key={file.id}
                  className="block text-sm text-blue-700 underline break-all"
                  onClick={() =>
                    apiClient
                      .downloadAppealFile(opened.id, file)
                      .catch(() => setError('Không tải được tệp đính kèm'))
                  }
                >
                  Tải {file.name}
                </button>
              ))}
              {opened.resolutionNote && (
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[#059669]">
                    Phản hồi đã lưu
                  </label>
                  <div className="mt-1 rounded-xl bg-[#ECFDF5] border border-emerald-200 p-3.5 text-xs sm:text-sm text-[#065F46] leading-relaxed">
                    {opened.resolutionNote}
                  </div>
                </div>
              )}

              {opened.status === 'PENDING' && opened.term?.status !== 'CLOSED' && (
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                    Căn cứ giải quyết <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ghi rõ lý do chấp thuận mở lại tiêu chí hoặc bác đơn (bắt buộc)…"
                    rows={3}
                    className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs sm:text-sm text-[#0F172A] placeholder-[#94A3B8] focus:border-[#1D6FC2] focus:outline-none focus:ring-2 focus:ring-[#1D6FC2]/15 transition-colors"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0]">
              <button
                disabled={busy}
                onClick={() => setOpened(null)}
                className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors"
              >
                Đóng
              </button>
              {opened.status === 'PENDING' && opened.term?.status !== 'CLOSED' && (
                <>
                  <button
                    disabled={busy || !reason.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                    onClick={() => void resolve('REJECTED')}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Bác đơn
                  </button>
                  <button
                    disabled={busy || !reason.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] px-4 py-2 text-xs font-bold text-white hover:bg-[#175A9E] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-2xs"
                    onClick={() => void resolve('ACCEPTED')}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Chấp thuận & mở lại đánh giá
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
