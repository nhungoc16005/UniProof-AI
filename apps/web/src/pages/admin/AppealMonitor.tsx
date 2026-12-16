import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import type { Appeal } from '../../types';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';

const labels = {
  PENDING: 'Chờ Khoa xét',
  REGRADING: 'Cần chấm lại',
  GRADED: 'Chờ Khoa gửi',
  SENT: 'Chờ CTSV công bố',
  REPUBLISHED: 'Đã công bố lại',
  REJECTED: 'Đã bác',
};
const blocks = (a: Appeal) => !!a.stage && !['REPUBLISHED', 'REJECTED'].includes(a.stage);

export function AppealMonitor() {
  const [params] = useSearchParams();
  const { activeTerm } = useAuth();
  const termId = params.get('termId') || activeTerm.id;
  return <Monitor key={termId} termId={termId} />;
}

function Monitor({ termId }: { termId: string }) {
  const [rows, setRows] = useState<Appeal[]>();
  const [faculty, filter] = useState('');
  const [stage, select] = useState('');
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
        if (live) show('Không tải được thống kê. Hãy thử lại.');
      });
    return () => {
      live = false;
    };
  }, [termId, version]);
  const faculties = [...new Set(rows?.map((a) => a.facultyName || 'Chưa phân Khoa'))];
  const scoped = (rows || []).filter((a) => !faculty || (a.facultyName || 'Chưa phân Khoa') === faculty);
  const filtered = scoped.filter((a) => !stage || (stage === 'BLOCKED' ? blocks(a) : a.stage === stage));
  const count = scoped.filter(blocks).length;
  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-slate-900">Giám sát phúc khảo</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Theo dõi tiến trình giải quyết đơn phúc khảo của từng Khoa trước khi công bố lại hoặc chốt kỳ.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] transition"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition shadow-2xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${!rows && !notice ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </header>
      {notice && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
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
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-[#1D6FC2] bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500 block">Tổng đơn theo lọc</span>
                <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">{scoped.length}</strong>
              </div>
              <div className="h-8 w-8 rounded-lg bg-blue-50 text-[#1D6FC2] flex items-center justify-center">
                <MessageSquare className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-amber-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500 block">Đang chặn đóng kỳ</span>
                <strong className="text-2xl font-extrabold text-amber-700 tabular-nums">{count}</strong>
              </div>
              <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <AlertTriangle className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-indigo-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500 block">Chờ Khoa xét / Chấm lại</span>
                <strong className="text-2xl font-extrabold text-indigo-700 tabular-nums">
                  {scoped.filter((a) => a.stage === 'PENDING' || a.stage === 'REGRADING').length}
                </strong>
              </div>
              <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-emerald-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-bold uppercase text-slate-500 block">Đã công bố lại / Bác</span>
                <strong className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                  {scoped.filter((a) => a.stage === 'REPUBLISHED' || a.stage === 'REJECTED').length}
                </strong>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 items-center rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
            <select
              aria-label="Khoa"
              className="border border-slate-200 bg-slate-50 rounded-lg px-3 py-1.5 text-xs font-medium max-w-full"
              value={faculty}
              onChange={(e) => {
                filter(e.target.value);
                go(1);
              }}
            >
              <option value="">Toàn trường</option>
              {faculties.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <button
              type="button"
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                stage === '' ? 'bg-[#1D6FC2] text-white border-[#1D6FC2]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              onClick={() => {
                select('');
                go(1);
              }}
            >
              Tất cả ({scoped.length})
            </button>
            <button
              type="button"
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                stage === 'BLOCKED'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
              }`}
              onClick={() => {
                select('BLOCKED');
                go(1);
              }}
            >
              {count} đơn đang chặn đóng kỳ
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {Object.entries(labels).map(([k, v]) => (
              <button
                key={k}
                type="button"
                aria-pressed={stage === k}
                className={
                  'flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-semibold transition ' +
                  (stage === k ? 'bg-[#F0F6FC] border-[#1D6FC2] text-[#1D6FC2]' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50')
                }
                onClick={() => {
                  select(k);
                  go(1);
                }}
              >
                <span className="truncate">{v}</span>
                <strong className="ml-2 tabular-nums">{scoped.filter((a) => a.stage === k).length}</strong>
              </button>
            ))}
          </div>
          {!filtered.length && (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              Không có đơn phù hợp.
            </div>
          )}
          {filtered.slice((page - 1) * 20, page * 20).map((a) => (
            <details key={a.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs sm:text-sm shadow-2xs">
              <summary className="cursor-pointer font-semibold flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono text-[#1D6FC2]">{a.student?.studentCode}</span> · {a.student?.fullName} · {a.facultyName} · Mục{' '}
                  {a.criterion?.code}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                  {labels[a.stage!]}
                </span>
              </summary>
              <div className="space-y-2.5 pt-3 mt-3 border-t border-slate-100 break-words text-xs">
                <p className="text-slate-600">
                  Lớp: <strong className="text-slate-800">{a.classCode}</strong> · Gửi lúc {new Date(a.createdAt!).toLocaleString('vi-VN')} · Bản{' '}
                  {a.publicationRevision} · <strong className="text-slate-900">{a.publishedScore} điểm</strong>
                </p>
                <p className="rounded-lg bg-slate-50 p-2.5 text-slate-800">{a.content}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {a.attachments?.map((f) => (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      key={f.id}
                      onClick={() =>
                        apiClient.downloadAppealFile(a.id, f).catch(() => show('Không tải được tệp'))
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      {f.name}
                    </button>
                  ))}
                  {a.status === 'PENDING' && (
                    <button
                      type="button"
                      title="Nhắc Khoa xem xét"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      onClick={async () => {
                        try {
                          const result = await apiClient.remindAppeal(a.id);
                          show(result.count ? 'Đã nhắc Khoa xem xét.' : 'Đã gửi nhắc trước đó.');
                        } catch {
                          show('Không gửi được nhắc nhở. Tải lại danh sách để kiểm tra trạng thái.');
                        }
                      }}
                    >
                      <Bell className="h-3.5 w-3.5" />
                      Nhắc Khoa xem xét
                    </button>
                  )}
                </div>
                {a.resolvedAt && (
                  <p className="text-slate-600">
                    {a.resolver?.fullName} · {new Date(a.resolvedAt).toLocaleString('vi-VN')} · {a.resolutionNote}
                  </p>
                )}
                {a.comparison && (
                  <p className="font-semibold text-emerald-700">
                    Bản {a.comparison.revision} · {a.comparison.score} điểm
                  </p>
                )}
              </div>
            </details>
          ))}
          {filtered.length > 20 && (
            <div className="flex gap-4">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Trước
              </button>
              Trang {page}/{Math.ceil(filtered.length / 20)}
              <button disabled={page * 20 >= filtered.length} onClick={() => go(page + 1)}>
                Sau
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
