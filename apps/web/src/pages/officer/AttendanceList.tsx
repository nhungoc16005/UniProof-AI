import React, { useEffect, useRef, useState } from 'react';
import { apiClient as api, AttendanceRow, DraftRef } from '../../lib/apiClient';
import { roles, roleCode, download } from './AttendanceImport';
import { Criterion } from '../../types';

function roleOptionsFor(criterion?: Criterion): Record<string, string> {
  const kind = String(criterion?.scoringConfig?.kind || '');
  if (kind === 'award_tier') {
    return {
      PARTICIPATED: roles.PARTICIPATED || 'Tham gia (2đ)',
      CONSOLATION_OR_HIGHER: roles.CONSOLATION_OR_HIGHER || 'Đạt giải từ KK trở lên (3đ)',
    };
  }
  if (kind === 'verified_boolean') {
    return {
      ORGANIZER: roles.ORGANIZER || 'Ban tổ chức / CTV',
      PARTICIPANT: 'Thành viên hỗ trợ',
    };
  }
  return {
    PARTICIPANT: roles.PARTICIPANT || 'Tham gia chính',
    ORGANIZER: roles.ORGANIZER || 'Ban tổ chức / CTV',
    CHEERLEADER: roles.CHEERLEADER || 'Cổ vũ',
  };
}
import { CheckCircle2, Download, RotateCcw, Trash2 } from 'lucide-react';

const btn = 'rounded-lg border px-3 py-2 bg-white font-medium disabled:opacity-40';
const labels: Record<string, string> = { DRAFT: 'Bản nháp', CONFIRMED: 'Đã xác nhận', REVOKED: 'Đã thu hồi' };
function message(e: any) {
  return String(e.response?.data?.error?.message || e.message);
}
export function AttendanceList({
  id,
  criterion,
  writable,
  version,
  refresh,
  children,
}: {
  children?: React.ReactNode;
  id: string;
  criterion?: Criterion;
  writable: boolean;
  version: number;
  refresh: () => void;
}) {
  const availableRoles = roleOptionsFor(criterion);
  const [filters, set] = useState({ page: 1, status: '', search: '' });
  const [data, load] = useState<Awaited<ReturnType<typeof api.attendancePage>>>();
  const [notice, show] = useState(''),
    [errors, report] = useState<string[]>([]);
  const [selected, choose] = useState<string[]>([]),
    [busy, hold] = useState(false);
  const lock = useRef(false);
  const [retry, again] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<AttendanceRow | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AttendanceRow | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  useEffect(() => {
    let live = true;
    load(undefined);
    choose([]);
    api
      .attendancePage(id, filters)
      .then((r) => {
        if (live) load(r);
      })
      .catch((e) => {
        if (live) show(message(e));
      });
    return () => {
      live = false;
    };
  }, [version, id, filters, retry]);
  const drafts = data?.drafts || [];
  const eligible = drafts.filter((d) => !d.blocker);
  const picked = eligible.filter((r) => selected.includes(r.id));
  async function act(fn: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    hold(true);
    report([]);
    show('');
    try {
      await fn();
    } catch (e) {
      show(message(e));
    } finally {
      hold(false);
      lock.current = false;
      refresh();
    }
  }
  function confirm(rows: DraftRef[]) {
    if (!rows.length) return;
    return act(async () => {
      let total = 0;
      const failed: string[] = [];
      for (let i = 0; i < rows.length; i += 50) {
        const chunk = rows.slice(i, i + 50);
        try {
          const result = await api.confirmActivityParticipants(id, chunk);
          total += result.confirmedCount;
          for (const f of result.failures)
            failed.push((chunk.find((r) => r.id === f.id)?.studentCode || '') + ' · ' + f.reason);
        } catch (e) {
          failed.push('Chưa xác định kết quả từ dòng ' + (i + 1) + ' · ' + message(e));
          break;
        }
      }
      show('Đã xác nhận ' + total + '/' + rows.length + ' bản nháp đã yêu cầu.');
      report(failed);
    });
  }
  return (
    <section className="space-y-3">
      {writable && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
          <div className="flex gap-3 flex-wrap">
            <button
              className="rounded-lg bg-emerald-700 py-2.5 px-4 font-bold text-white disabled:opacity-40"
              disabled={busy || !eligible.length}
              onClick={() => confirm(eligible)}
            >
              Xác nhận tất cả bản nháp ({eligible.length})
            </button>
            <button className={btn} disabled={busy || !picked.length} onClick={() => confirm(picked)}>
              Xác nhận đã chọn ({picked.length})
            </button>
          </div>
          <p className="text-xs text-emerald-900">
            Áp dụng cho tất cả bản nháp đủ điều kiện của hoạt động trên mọi trang, kể cả ngoài bộ lọc.
          </p>
          {drafts.some((d) => d.blocker) && (
            <details>
              <summary>{drafts.length - eligible.length} bản nháp bị chặn</summary>
              {drafts
                .filter((d) => d.blocker)
                .map((r) => (
                  <p key={r.id}>
                    {r.studentCode} · {r.blocker}
                  </p>
                ))}
            </details>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="rounded bg-blue-50 p-3">
          {notice}
        </p>
      )}
      {children}
      {errors.map((e, i) => (
        <p key={i} className="text-red-700">
          {e}
        </p>
      ))}
      <div className="flex gap-2 flex-wrap">
        <input
          className={btn + ' text-xs min-w-[200px]'}
          placeholder="Tìm MSSV, họ tên hoặc lớp..."
          value={filters.search}
          onChange={(e) => set({ ...filters, search: e.target.value, page: 1 })}
        />
        <select
          className={btn}
          aria-label="Trạng thái tham gia"
          value={filters.status}
          onChange={(e) => set({ ...filters, status: e.target.value, page: 1 })}
        >
          <option value="">Mọi trạng thái</option>
          {Object.entries(labels).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button className={btn + ' inline-flex items-center gap-1.5 text-xs'} onClick={() => again((n) => n + 1)}>
          <RotateCcw className="h-3.5 w-3.5" />
          Tải lại
        </button>
        <button
          className={btn + ' inline-flex items-center gap-1.5 text-xs'}
          disabled={busy || !data?.total}
          onClick={() =>
            void act(async () => {
              const rows = [];
              for (let page = 1; page <= Math.ceil(data!.total / data!.pageSize); page++) {
                const result = await api.attendancePage(id, { ...filters, page });
                rows.push(
                  ...result.items.map((r) => ({
                    MSSV: r.student.studentCode,
                    Ho_va_ten: r.student.fullName,
                    Lop: r.student.class?.name || r.student.class?.code || '',
                    Vai_tro: availableRoles[roleCode(r.formRole || '')] || roles[roleCode(r.formRole || '')] || r.formRole || '',
                    Trang_thai: labels[r.status],
                    Ly_do: r.revokeReason,
                  })),
                );
              }
              download('Danh-sach-tham-gia', rows);
            })
          }
        >
          <Download className="h-3.5 w-3.5" />
          Xuất Excel theo bộ lọc
        </button>
      </div>
      {!data && !notice && <p>Đang tải…</p>}
      {data && (
        <>
          <div className="overflow-auto rounded-xl border bg-white">
            <table className="w-full whitespace-nowrap text-left">
              <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-600">
                <tr>
                  {['Sinh viên', 'Lớp', 'Vai trò', 'Trạng thái', 'Thao tác'].map((t) => (
                    <th className={'p-3' + (t === 'Thao tác' ? ' text-right' : '')} key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => {
                  const draft = r.status === 'DRAFT',
                    edit = writable && !r.blocker;
                  return (
                    <tr key={r.id} className="border-t text-xs sm:text-sm hover:bg-slate-50/70">
                      <td className="p-3">
                        {edit && draft && (
                          <input
                            type="checkbox"
                            aria-label={'Chọn ' + r.student.studentCode}
                            checked={selected.includes(r.id)}
                            onChange={(e) =>
                              choose(
                                e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id),
                              )
                            }
                          />
                        )}{' '}
                        <span className="font-mono font-semibold text-slate-900">{r.student.studentCode}</span> ·{' '}
                        {r.student.fullName}
                      </td>
                      <td className="p-3 text-slate-600">
                        {r.student.class?.name || r.student.class?.code || '—'}
                      </td>
                      <td className="p-3">
                        {edit && draft ? (
                          <select
                            className="rounded border border-slate-200 px-2 py-1 text-xs bg-white"
                            aria-label={'Vai trò ' + r.student.studentCode}
                            disabled={busy}
                            value={roleCode(r.formRole || '')}
                            onChange={(e) => void act(() => api.changeRole(id, r, e.target.value))}
                          >
                            {!availableRoles[roleCode(r.formRole || '')] && r.formRole && (
                              <option value={roleCode(r.formRole)}>{roles[roleCode(r.formRole)] || r.formRole}</option>
                            )}
                            {Object.entries(availableRoles).map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        ) : (
                          availableRoles[roleCode(r.formRole || '')] || roles[roleCode(r.formRole || '')] || r.formRole
                        )}
                      </td>
                      <td className="p-3">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          r.status === 'CONFIRMED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'REVOKED'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}>
                          {labels[r.status]}
                        </span>
                        {(r.revokeReason || r.blocker) && (
                          <p className="text-xs text-slate-500 mt-0.5">{r.revokeReason || r.blocker}</p>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {edit && draft && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                title="Xác nhận tham gia"
                                aria-label="Xác nhận tham gia"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 transition"
                                onClick={() => confirm([r])}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                title="Xóa nháp"
                                aria-label="Xóa nháp"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-40 transition"
                                onClick={() => setDeleteTarget(r)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {edit && r.status === 'CONFIRMED' && (
                            <button
                              type="button"
                              disabled={busy}
                              title="Thu hồi tham gia"
                              aria-label="Thu hồi"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-40 transition"
                              onClick={() => {
                                setRevokeTarget(r);
                                setRevokeReason('');
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.items.length && <p className="p-5">Chưa có sinh viên phù hợp.</p>}
          </div>
          <div className="flex gap-3 items-center">
            <button
              className={btn}
              disabled={filters.page === 1}
              onClick={() => set({ ...filters, page: filters.page - 1 })}
            >
              Trước
            </button>
            Trang {filters.page} · {data.total} dòng
            <button
              className={btn}
              disabled={filters.page * data.pageSize >= data.total}
              onClick={() => set({ ...filters, page: filters.page + 1 })}
            >
              Sau
            </button>
          </div>
        </>
      )}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-3">
          <div role="dialog" aria-label="Xóa bản nháp" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-rose-700 flex items-center gap-2">
              <Trash2 className="h-4 w-4" /> Xóa bản nháp tham gia
            </h3>
            <p className="text-xs text-slate-600">
              Xác nhận xóa bản nháp của <strong className="text-slate-900">{deleteTarget.student.studentCode} · {deleteTarget.student.fullName}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => setDeleteTarget(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                onClick={() => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  void act(() => api.deleteActivityParticipant(id, target.id));
                }}
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-3">
          <div role="dialog" aria-label="Thu hồi tham gia" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-rose-700 flex items-center gap-2">
              <RotateCcw className="h-4 w-4" /> Thu hồi xác nhận tham gia
            </h3>
            <p className="text-xs text-slate-600">
              Thu hồi xác nhận của <strong className="text-slate-900">{revokeTarget.student.studentCode} · {revokeTarget.student.fullName}</strong>. Vui lòng nhập lý do (ít nhất 5 ký tự):
            </p>
            <textarea
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Ví dụ: Nhập nhầm MSSV hoặc sinh viên vắng mặt..."
              className="w-full rounded-lg border border-slate-200 p-2.5 text-xs focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => setRevokeTarget(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy || revokeReason.trim().length < 5}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                onClick={() => {
                  const target = revokeTarget;
                  const reason = revokeReason.trim();
                  setRevokeTarget(null);
                  void act(() => api.revokeActivityParticipant(id, target.id, reason));
                }}
              >
                Xác nhận thu hồi
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const actions: Record<string, string> = {
  ACTIVITY_CREATED: 'Tạo hoạt động',
  ACTIVITY_UPDATED: 'Sửa thông tin',
  ATTENDANCE_ADDED: 'Thêm bản nháp',
  ATTENDANCE_IMPORTED: 'Nhập danh sách',
  ATTENDANCE_CONFIRMED: 'Xác nhận tham gia',
  ATTENDANCE_REVOKED: 'Thu hồi tham gia',
  ATTENDANCE_ROLE_UPDATED: 'Đổi vai trò',
  ATTENDANCE_REMOVED: 'Xóa bản nháp',
};
export function ActivityHistory({
  id,
  writable,
  version,
  refresh,
}: {
  id: string;
  writable: boolean;
  version: number;
  refresh: () => void;
}) {
  const [info, set] = useState<Awaited<ReturnType<typeof api.activityHistory>>>();
  const [error, fail] = useState(''),
    [busy, hold] = useState(false);
  const [revokeBatchTarget, setRevokeBatchTarget] = useState<{ id: string; source: string } | null>(null);
  const [batchRevokeReason, setBatchRevokeReason] = useState('');
  useEffect(() => {
    let live = true;
    api
      .activityHistory(id)
      .then((r) => {
        if (live) set(r);
      })
      .catch((e) => {
        if (live) fail(message(e));
      });
    return () => {
      live = false;
    };
  }, [id, version]);
  return (
    <section className="space-y-3">
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {!info && !error && <p>Đang tải lịch sử…</p>}
      {info?.batches.map((b) => (
        <div className="rounded-xl border bg-white p-4" key={b.id}>
          <strong>
            {b.source} · {b.validRows} dòng
          </strong>{' '}
          · {new Date(b.importedAt).toLocaleString('vi-VN')}
          {b.status === 'REVOKED' ? (
            <p>Đã thu hồi · {b.revokeReason}</p>
          ) : (
            writable && (
              <button
                type="button"
                title="Thu hồi lô"
                aria-label="Thu hồi lô"
                className="ml-3 inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                disabled={busy}
                onClick={() => {
                  setRevokeBatchTarget({ id: b.id, source: b.source });
                  setBatchRevokeReason('');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Thu hồi lô
              </button>
            )
          )}
        </div>
      ))}
      {info?.events.map((e) => (
        <div className="border-l-2 border-blue-500 pl-3" key={e.id}>
          <strong>{actions[e.action] || e.action}</strong> {e.count != null && ' · ' + e.count + ' dòng'}{' '}
          {e.role && roles[roleCode(e.role)]} {e.reason}
          <p className="text-xs text-slate-600">
            {e.actor} · {new Date(e.createdAt).toLocaleString('vi-VN')}
          </p>
        </div>
      ))}
      {info && !info.events.length && !info.batches.length && <p>Chưa có lịch sử.</p>}
      {revokeBatchTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-3">
          <div role="dialog" aria-label="Thu hồi lô điểm danh" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-rose-700 flex items-center gap-2">
              <RotateCcw className="h-4 w-4" /> Thu hồi lô {revokeBatchTarget.source}
            </h3>
            <textarea
              rows={3}
              value={batchRevokeReason}
              onChange={(e) => setBatchRevokeReason(e.target.value)}
              placeholder="Nhập lý do thu hồi toàn bộ lô (ít nhất 5 ký tự)..."
              className="w-full rounded-lg border border-slate-200 p-2.5 text-xs focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => setRevokeBatchTarget(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy || batchRevokeReason.trim().length < 5}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                onClick={async () => {
                  const target = revokeBatchTarget;
                  const reason = batchRevokeReason.trim();
                  setRevokeBatchTarget(null);
                  hold(true);
                  fail('');
                  try {
                    await api.revokeGroundingBatch(target.id, { reason });
                    refresh();
                  } catch (e) {
                    fail(message(e));
                  } finally {
                    hold(false);
                  }
                }}
              >
                Xác nhận thu hồi
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
