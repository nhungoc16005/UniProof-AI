import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import type { Appeal } from '../../types';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';

const labels: Record<string, string> = {
  PENDING: 'Chờ Khoa xét',
  REGRADING: 'Cần chấm lại',
  GRADED: 'Chờ Khoa gửi',
  SENT: 'Chờ CTSV công bố',
  REPUBLISHED: 'Đã công bố lại',
  REJECTED: 'Đã bác',
};

const stageBadge: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  REGRADING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  GRADED: 'bg-sky-50 text-sky-700 border-sky-200',
  SENT: 'bg-blue-50 text-[#1D6FC2] border-blue-200',
  REPUBLISHED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-slate-100 text-slate-600 border-slate-200',
};

const blocks = (a: Appeal) => !!a.stage && !['REPUBLISHED', 'REJECTED'].includes(a.stage);

export function AppealMonitor() {
  const [params] = useSearchParams();
  const { activeTerm, terms } = useAuth();
  const termId = params.get('termId') || activeTerm.id;
  const currentTerm = terms.find((t) => t.id === termId) ?? (activeTerm?.id === termId ? activeTerm : undefined);
  const isTermLocked = Boolean(currentTerm && (currentTerm.status === 'CLOSED' || currentTerm.correctionOnly));
  return <Monitor key={termId} termId={termId} isTermLocked={isTermLocked} />;
}

function Monitor({ termId, isTermLocked }: { termId: string; isTermLocked: boolean }) {
  const [rows, setRows] = useState<Appeal[]>();
  const [faculty, setFaculty] = useState('');
  const [stage, setStage] = useState('');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<Appeal | null>(null);
  const [notice, show] = useState('');
  const [page, go] = useState(1);
  const [version, refresh] = useState(0);

  useEffect(() => {
    let live = true;
    setRows(undefined);
    show('');
    apiClient
      .appealHistory(termId)
      .then((all) => {
        if (live) setRows(all);
      })
      .catch(() => {
        if (live) show('Không tải được danh sách phúc khảo. Hãy thử lại.');
      });
    return () => {
      live = false;
    };
  }, [termId, version]);

  const faculties = [...new Set(rows?.map((a) => a.facultyName || 'Chưa phân Khoa'))];
  const scoped = (rows || []).filter((a) => !faculty || (a.facultyName || 'Chưa phân Khoa') === faculty);
  const q = search.trim().toLowerCase();
  const filtered = scoped.filter((a) => {
    const matchStage =
      !stage ||
      (stage === 'BLOCKED'
        ? blocks(a)
        : stage === 'WAIT_FACULTY'
          ? a.stage === 'PENDING' || a.stage === 'REGRADING'
          : stage === 'DONE'
            ? a.stage === 'REPUBLISHED' || a.stage === 'REJECTED'
            : a.stage === stage);
    if (!matchStage) return false;
    if (!q) return true;
    return (
      (a.student?.studentCode || '').toLowerCase().includes(q) ||
      (a.student?.fullName || '').toLowerCase().includes(q) ||
      (a.className || a.classCode || '').toLowerCase().includes(q)
    );
  });

  const blockedCount = scoped.filter(blocks).length;
  const waitFacultyCount = scoped.filter((a) => a.stage === 'PENDING' || a.stage === 'REGRADING').length;
  const doneCount = scoped.filter((a) => a.stage === 'REPUBLISHED' || a.stage === 'REJECTED').length;
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleRemind = async (a: Appeal) => {
    try {
      const result = await apiClient.remindAppeal(a.id);
      show(result.count ? `Đã gửi nhắc nhở Khoa xem xét đơn của ${a.student?.fullName || a.student?.studentCode}.` : 'Đã gửi nhắc trước đó.');
    } catch {
      show('Không gửi được nhắc nhở. Tải lại danh sách để kiểm tra trạng thái.');
    }
  };

  return (
    <section className="space-y-4 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-slate-900">Giám sát phúc khảo</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Theo dõi tiến trình xử lý đơn phúc khảo của từng Khoa trước khi công bố lại hoặc chốt kỳ.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 text-xs font-semibold text-[#1D6FC2] transition"
            to={'/admin/results?termId=' + termId}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Tiếp nhận & Công bố
          </Link>
          <button
            type="button"
            onClick={() => {
              go(1);
              refresh(version + 1);
            }}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition shadow-2xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${!rows && !notice ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </header>

      {notice && (
        <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900">
          {notice}
        </p>
      )}

      {!rows ? (
        !notice && (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            <RefreshCw className="mx-auto h-5 w-5 animate-spin text-[#1D6FC2] mb-2" />
            Đang tải đơn phúc khảo…
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {[
              { label: 'Tổng đơn', value: scoped.length, Icon: MessageSquare, filterKey: '', tone: 'text-[#1D6FC2]', top: 'border-t-[#1D6FC2]', badge: 'bg-blue-50 text-[#1D6FC2] border-blue-100' },
              { label: 'Đang chặn đóng kỳ', value: blockedCount, Icon: AlertTriangle, filterKey: 'BLOCKED', tone: 'text-amber-700', top: 'border-t-amber-500', badge: 'bg-amber-50 text-amber-600 border-amber-100' },
              { label: 'Chờ Khoa xét / chấm', value: waitFacultyCount, Icon: Clock, filterKey: 'WAIT_FACULTY', tone: 'text-indigo-700', top: 'border-t-indigo-500', badge: 'bg-indigo-50 text-indigo-600 border-indigo-100' },
              { label: 'Đã xong (Công bố / Bác)', value: doneCount, Icon: CheckCircle2, filterKey: 'DONE', tone: 'text-emerald-700', top: 'border-t-emerald-500', badge: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
            ].map(({ label, value, Icon, filterKey, tone, top, badge }) => {
              const selected = filterKey ? stage === filterKey : stage === '';
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setStage(filterKey && stage === filterKey ? '' : filterKey);
                    go(1);
                  }}
                  className={`text-left rounded-xl border border-t-[3px] ${top} px-3.5 py-2.5 transition flex items-center justify-between gap-2 shadow-2xs ${
                    selected
                      ? 'bg-blue-50/70 border-[#1D6FC2] ring-1 ring-[#1D6FC2]/20'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <span className="text-[11px] font-bold uppercase text-slate-500 block">{label}</span>
                    <strong className={`text-xl font-extrabold font-heading tabular-nums ${selected ? 'text-[#1D6FC2]' : tone}`}>
                      {value}
                    </strong>
                  </div>
                  <div className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${selected ? 'bg-[#1D6FC2] text-white border-[#1D6FC2]' : badge}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
            <div className="relative w-56 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                aria-label="Tìm đơn phúc khảo"
                placeholder="Tìm MSSV, họ tên hoặc lớp..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  go(1);
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-[#1D6FC2]"
              />
            </div>

            <div className="relative">
              <select
                aria-label="Khoa"
                className="h-9 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 text-xs font-medium text-slate-800 max-w-[190px] truncate focus:bg-white focus:outline-none focus:border-[#1D6FC2] cursor-pointer"
                value={faculty}
                onChange={(e) => {
                  setFaculty(e.target.value);
                  go(1);
                }}
              >
                <option value="">Toàn trường</option>
                {faculties.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>

            <div className="relative">
              <select
                aria-label="Trạng thái phúc khảo"
                className="h-9 appearance-none rounded-lg border border-slate-200 bg-slate-50/70 pl-3 pr-8 text-xs font-medium text-slate-800 max-w-[185px] truncate focus:bg-white focus:outline-none focus:border-[#1D6FC2] cursor-pointer"
                value={stage}
                onChange={(e) => {
                  setStage(e.target.value);
                  go(1);
                }}
              >
                <option value="">Tất cả trạng thái ({scoped.length})</option>
                <option value="BLOCKED">Đang chặn đóng kỳ ({blockedCount})</option>
                {Object.entries(labels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v} ({scoped.filter((a) => a.stage === k).length})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>

            {(faculty || stage || search) && (
              <button
                type="button"
                onClick={() => {
                  setFaculty('');
                  setStage('');
                  setSearch('');
                  go(1);
                }}
                className="h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Xóa lọc
              </button>
            )}
          </div>

          {!filtered.length ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-1.5">
              <FileText className="mx-auto h-7 w-7 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                {rows.length === 0 ? 'Chưa có đơn phúc khảo nào trong kỳ này' : 'Không tìm thấy đơn phù hợp'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {rows.length === 0
                  ? 'Đơn phúc khảo chỉ phát sinh sau khi công bố kết quả toàn trường và sinh viên gửi đơn trong thời hạn quy định.'
                  : 'Hãy thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ danh sách.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="p-3.5">Sinh viên</th>
                    <th className="p-3.5">Khoa · Mục</th>
                    <th className="p-3.5">Điểm công bố</th>
                    <th className="p-3.5">Trạng thái</th>
                    <th className="p-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pagedRows.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => setDetail(a)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900">{a.student?.fullName || '—'}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {a.student?.studentCode} · <span className="font-sans">{a.className || a.classCode || '—'}</span>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-medium text-slate-800">{a.facultyName || '—'}</div>
                        <div className="text-xs text-slate-500">Mục {a.criterion?.code || '—'}</div>
                      </td>
                      <td className="p-3.5 whitespace-nowrap text-xs tabular-nums">
                        <span className="font-semibold text-slate-800">
                          v{a.publicationRevision}: {a.publishedScore ?? '—'} đ
                        </span>
                        {a.comparison && (
                          <span className="ml-1.5 font-bold text-emerald-700">
                            → v{a.comparison.revision}: {a.comparison.score} đ
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            stageBadge[a.stage || 'PENDING'] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {labels[a.stage || 'PENDING'] || a.stage}
                        </span>
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Xem chi tiết đơn"
                            aria-label="Xem chi tiết đơn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetail(a);
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {a.status === 'PENDING' && !isTermLocked && (
                            <button
                              type="button"
                              title="Nhắc Khoa xem xét"
                              aria-label="Nhắc Khoa xem xét"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRemind(a);
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 transition"
                            >
                              <Bell className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <Link
                            title="Xem phiếu sinh viên"
                            aria-label="Xem phiếu sinh viên"
                            onClick={(e) => e.stopPropagation()}
                            to={`/admin/results/${a.studentId}?termId=${encodeURIComponent(termId)}&returnTo=${encodeURIComponent('/admin/appeals?termId=' + termId)}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-[#1D6FC2] hover:text-[#1D6FC2] transition"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {filtered.length > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span>
                Trang <strong className="text-slate-900">{page}/{totalPages}</strong> · {filtered.length} đơn
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => go(page - 1)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => go(page + 1)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết đơn phúc khảo"
            className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {detail.student?.fullName} · <span className="font-mono text-[#1D6FC2]">{detail.student?.studentCode}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {detail.className || detail.classCode || '—'} · {detail.facultyName || '—'} · Mục {detail.criterion?.code || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="Đóng"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold ${
                  stageBadge[detail.stage || 'PENDING'] || 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {labels[detail.stage || 'PENDING'] || detail.stage}
              </span>
              <span className="text-slate-500">
                Gửi lúc {detail.createdAt ? new Date(detail.createdAt).toLocaleString('vi-VN') : '—'} · Bản v{detail.publicationRevision} ({detail.publishedScore ?? '—'} đ)
              </span>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-700">Nội dung khiếu nại</span>
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 whitespace-pre-wrap">
                {detail.content}
              </p>
            </div>

            {!!detail.attachments?.length && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">Tệp đính kèm ({detail.attachments.length})</span>
                <div className="flex flex-wrap gap-2">
                  {detail.attachments.map((f) => (
                    <button
                      type="button"
                      key={f.id}
                      onClick={() =>
                        apiClient.downloadAppealFile(detail.id, f).catch(() => show('Không tải được tệp'))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {f.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detail.resolvedAt && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="font-semibold text-slate-800">
                  Kết quả xử lý · {detail.resolver?.fullName || 'Cán bộ Khoa'} ({new Date(detail.resolvedAt).toLocaleString('vi-VN')})
                </div>
                <p className="text-slate-600">{detail.resolutionNote}</p>
              </div>
            )}

            {detail.comparison && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Đã công bố lại: Bản v{detail.comparison.revision} · {detail.comparison.score} điểm
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <Link
                to={`/admin/results/${detail.studentId}?termId=${encodeURIComponent(termId)}&returnTo=${encodeURIComponent('/admin/appeals?termId=' + termId)}`}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D6FC2] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Mở phiếu sinh viên
              </Link>
              <div className="flex items-center gap-2">
                {detail.status === 'PENDING' && !isTermLocked && (
                  <button
                    type="button"
                    onClick={() => void handleRemind(detail)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Nhắc Khoa xem xét
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
