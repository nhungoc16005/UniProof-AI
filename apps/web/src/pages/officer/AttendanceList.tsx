import React, { useEffect, useRef, useState } from 'react';
import { apiClient as api, DraftRef } from '../../lib/apiClient';
import { roles, roleCode, download } from './AttendanceImport';

const btn = 'rounded-lg border px-3 py-2 bg-white font-medium disabled:opacity-40';
const labels: Record<string, string> = { DRAFT: 'Bản nháp', CONFIRMED: 'Đã xác nhận', REVOKED: 'Đã thu hồi' };
function message(e: any) {
  return String(e.response?.data?.error?.message || e.message);
}
export function AttendanceList({
  id,
  writable,
  version,
  refresh,
  children,
}: {
  children?: React.ReactNode;
  id: string;
  writable: boolean;
  version: number;
  refresh: () => void;
}) {
  const [filters, set] = useState({ page: 1, status: '', search: '' });
  const [data, load] = useState<Awaited<ReturnType<typeof api.attendancePage>>>();
  const [notice, show] = useState(''),
    [errors, report] = useState<string[]>([]);
  const [selected, choose] = useState<string[]>([]),
    [busy, hold] = useState(false);
  const lock = useRef(false);
  const [retry, again] = useState(0);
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
          className={btn}
          placeholder="Tìm tên hoặc MSSV"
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
        <button className={btn} onClick={() => again((n) => n + 1)}>
          Tải lại
        </button>
        <button
          className={btn}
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
                    Vai_tro: roles[roleCode(r.formRole || '')],
                    Trang_thai: labels[r.status],
                    Ly_do: r.revokeReason,
                  })),
                );
              }
              download('Danh-sach-tham-gia', rows);
            })
          }
        >
          Xuất Excel theo bộ lọc
        </button>
      </div>
      {!data && !notice && <p>Đang tải…</p>}
      {data && (
        <>
          <div className="overflow-auto rounded-xl border bg-white">
            <table className="w-full whitespace-nowrap text-left">
              <thead className="bg-slate-50">
                <tr>
                  {['Sinh viên', 'Vai trò', 'Trạng thái', 'Thao tác'].map((t) => (
                    <th className="p-3" key={t}>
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
                    <tr key={r.id} className="border-t">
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
                        {r.student.studentCode} · {r.student.fullName}
                      </td>
                      <td className="p-3">
                        {edit && draft ? (
                          <select
                            aria-label={'Vai trò ' + r.student.studentCode}
                            disabled={busy}
                            value={roleCode(r.formRole || '')}
                            onChange={(e) => void act(() => api.changeRole(id, r, e.target.value))}
                          >
                            {Object.entries(roles).map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        ) : (
                          roles[roleCode(r.formRole || '')]
                        )}
                      </td>
                      <td className="p-3">
                        {labels[r.status]}
                        <p className="text-xs text-slate-500">{r.revokeReason || r.blocker}</p>
                      </td>
                      <td className="p-3">
                        {edit && draft && (
                          <button
                            disabled={busy}
                            className="text-red-700"
                            onClick={() => {
                              if (window.confirm('Xóa bản nháp của ' + r.student.studentCode + '?'))
                                void act(() => api.deleteActivityParticipant(id, r.id));
                            }}
                          >
                            Xóa nháp
                          </button>
                        )}
                        {edit && r.status === 'CONFIRMED' && (
                          <button
                            className="text-red-700"
                            disabled={busy}
                            onClick={() => {
                              const reason = window.prompt('Lý do thu hồi tham gia (ít nhất 5 ký tự)');
                              if (reason?.trim())
                                void act(() => api.revokeActivityParticipant(id, r.id, reason.trim()));
                            }}
                          >
                            Thu hồi
                          </button>
                        )}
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
                className="ml-3 text-red-700"
                disabled={busy}
                onClick={async () => {
                  const reason = window.prompt('Thu hồi toàn bộ lô ' + b.source + ' · Nhập lý do')?.trim();
                  if (!reason) return;
                  hold(true);
                  fail('');
                  try {
                    await api.revokeGroundingBatch(b.id, { reason });
                    refresh();
                  } catch (e) {
                    fail(message(e));
                  } finally {
                    hold(false);
                  }
                }}
              >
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
    </section>
  );
}
