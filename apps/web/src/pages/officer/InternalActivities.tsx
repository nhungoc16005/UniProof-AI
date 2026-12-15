import { AttendanceList, ActivityHistory } from './AttendanceList';
import { AttendanceImport } from './AttendanceImport';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Activity, Criterion, Term } from '../../types';
import { apiClient as api } from '../../lib/apiClient';
import { CalendarDays, Plus, ChevronLeft } from 'lucide-react';

const input = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-w-0';
const primary = 'rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40';
const message = (e: any) => String(e.response?.data?.error?.message || e.response?.data?.message || e.message);
const source = (a: Activity) => (a.type === 'INTERNAL' ? 'Trong trường' : 'Ngoài trường');
const scope = (a: Activity) => (a.facultyId ? a.facultyName || 'Cấp Khoa' : 'Toàn trường');
const date = (d?: string) =>
  d ? new Date(d).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
export function InternalActivities() {
  const { user, activeTerm, terms } = useAuth();
  const [params] = useSearchParams();
  const term = terms.find((t) => t.id === params.get('termId')) || activeTerm;
  return (
    <Workspace
      key={term.id + user?.id}
      term={term}
      admin={user?.role === 'ADMIN'}
      initial={params.get('type') || ''}
    />
  );
}
function Workspace({ term, admin, initial }: { term: Term; admin: boolean; initial: string }) {
  const [filters, setFilters] = useState({
    search: '',
    type: initial,
    scope: '',
    facultyId: '',
    criterionId: '',
    page: 1,
  });
  const [data, setData] = useState<Awaited<ReturnType<typeof api.activityPage>>>();
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [selected, select] = useState<Activity>();
  const [tab, setTab] = useState(0);
  const [form, edit] = useState<Activity | null | undefined>();
  const [version, reload] = useState(0);
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const closed = term.correctionOnly || !['ACTIVE', 'REVIEWING'].includes(term.status);
  const writable =
    !!selected && !!selected.termId && !closed && (admin ? !selected.facultyId : !!selected.facultyId);
  useEffect(() => {
    let live = true;
    setData(undefined);
    fail('');
    Promise.all([api.activityPage({ ...filters, termId: term.id }), api.getRubric(term.id)])
      .then(([result, r]) => {
        if (!live) return;
        setData(result);
        setCriteria(
          r.categories
            .flatMap((c) => c.criteria)
            .filter((c) =>
              ['activity_threshold', 'community_activity_tier'].includes(String(c.scoringConfig?.kind)),
            ),
        );
      })
      .catch((e) => live && fail(message(e)));
    return () => {
      live = false;
    };
  }, [filters, term.id, version]);
  const filter = (key: string, value: string) =>
    setFilters((f) => ({ ...f, ...(key === 'scope' ? { facultyId: '' } : {}), [key]: value, page: 1 }));
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      await fn();
      reload((x) => x + 1);
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  const criterion = criteria.find((c) => c.id === selected?.criterionId);
  function options() {
    return criteria.map((c) => (
      <option value={c.id} key={c.id}>
        {c.code}. {c.name}
      </option>
    ));
  }
  return (
    <main className="space-y-5 text-sm text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-blue-700">{term.name}</p>
          <h1 className="text-2xl font-bold">{selected?.name || 'Quản lý hoạt động'}</h1>
        </div>
        {selected ? (
          <button className={input} onClick={() => select(undefined)}>
            <ChevronLeft className="inline h-4" /> Danh sách hoạt động
          </button>
        ) : (
          <button className={primary} disabled={closed || !criteria.length} onClick={() => edit(null)}>
            <Plus className="inline h-4" />
            Tạo hoạt động
          </button>
        )}
      </header>
      {error && form === undefined && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
          {error} <button onClick={() => reload((x) => x + 1)}>Tải lại</button>
        </p>
      )}
      {closed && <p>{term.correctionOnly ? 'Kỳ chỉ mở để đính chính kết quả' : 'Kỳ chưa mở hoặc đã đóng'} · Chỉ xem</p>}
      {!selected ? (
        <>
          {data && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {['Hoạt động', 'Đã xác nhận', 'Chờ xác nhận', 'Đã thu hồi'].map((label, i) => (
                <div key={label} className="rounded-xl border bg-white p-4 text-slate-500">
                  {label}
                  <strong className="block mt-2 text-2xl text-slate-900">
                    {[data.total, data.totals.CONFIRMED, data.totals.DRAFT, data.totals.REVOKED][i]}
                  </strong>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Tìm hoạt động"
              className={input + ' flex-1'}
              placeholder="Tên hoạt động hoặc đơn vị tổ chức"
              value={filters.search}
              onChange={(e) => filter('search', e.target.value)}
            />
            <select
              aria-label="Phạm vi"
              className={input}
              value={filters.scope}
              onChange={(e) => filter('scope', e.target.value)}
            >
              <option value="">Mọi phạm vi</option>
              <option value="SCHOOL">Toàn trường</option>
              <option value="FACULTY">Cấp Khoa</option>
            </select>
            {admin && filters.scope !== 'SCHOOL' && (
              <select
                className={input + ' max-w-56'}
                aria-label="Khoa quản lý"
                value={filters.facultyId}
                onChange={(e) => filter('facultyId', e.target.value)}
              >
                <option value="">Tất cả Khoa</option>
                {data?.faculties?.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Nguồn"
              className={input}
              value={filters.type}
              onChange={(e) => filter('type', e.target.value)}
            >
              <option value="">Mọi nguồn</option>
              <option value="INTERNAL">Trong trường</option>
              <option value="EXTERNAL">Ngoài trường</option>
            </select>
            <select
              aria-label="Mục đánh giá"
              className={input + ' max-w-64'}
              value={filters.criterionId}
              onChange={(e) => filter('criterionId', e.target.value)}
            >
              <option value="">Mọi mục</option>
              {options()}
            </select>
          </div>
          {!data && !error && <p>Đang tải hoạt động…</p>}
          {data && !criteria.length && <p>Kỳ chưa có mục hỗ trợ tính điểm từ hoạt động.</p>}
          <div className="overflow-auto rounded-xl border bg-white">
            <table className="w-full text-left whitespace-nowrap">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  {['Hoạt động', 'Phạm vi · Nguồn', 'Mục', 'Đã xác nhận / Tổng', ''].map((k) => (
                    <th className="p-4" key={k}>
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data?.items.map((a) => (
                  <tr className="border-t" key={a.id}>
                    <td className="p-4">
                      <strong>{a.name}</strong>
                      <p className="text-xs text-slate-500 mt-1">
                        <CalendarDays className="inline h-3 w-3" /> {date(a.startDate)} · {a.organizer}
                      </p>
                    </td>
                    <td className="p-4">
                      {scope(a)} · {source(a)}
                    </td>
                    <td className="p-4">{criteria.find((c) => c.id === a.criterionId)?.code || '—'}</td>
                    <td className="p-4">
                      {a.counts.CONFIRMED} / {a._count?.participants}
                    </td>
                    <td className="p-4">
                      <button
                        className="font-semibold text-blue-700"
                        onClick={() => {
                          select(a);
                          setTab(0);
                        }}
                      >
                        Chi tiết
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && !data.items.length && <p className="p-8 text-center">Không có hoạt động phù hợp.</p>}
          </div>
          {data && (
            <div className="flex justify-end gap-3 items-center">
              <button
                className={input}
                disabled={filters.page === 1}
                onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
              >
                Trước
              </button>
              Trang {filters.page}
              <button
                className={input}
                disabled={filters.page * data.pageSize >= data.total}
                onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
              >
                Sau
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p>
            {scope(selected)} · {source(selected)} · {writable ? 'Được quản lý' : 'Chỉ xem'}
          </p>
          <nav className="flex gap-2 flex-wrap border-b">
            {['Thông tin hoạt động', 'Danh sách tham gia', 'Lịch sử'].map((t, i) => (
              <button
                key={t}
                onClick={() => setTab(i)}
                className={
                  'p-3 font-semibold ' +
                  (tab === i ? 'border-b-2 border-blue-700 text-blue-700' : 'text-slate-500')
                }
              >
                {t}
              </button>
            ))}
          </nav>
          {tab === 0 && (
            <article className="rounded-xl border bg-white p-6 space-y-4">
              <h2 className="font-bold">
                Mục {criterion?.code} · {criterion?.name}
              </h2>
              <p>
                {criterion?.scoringConfig?.kind === 'community_activity_tier'
                  ? 'Theo số hoạt động và điểm quy đổi vai trò'
                  : 'Theo số hoạt động đã xác minh'}{' '}
                · Tối đa {criterion?.maxScore} điểm
              </p>
              <p>
                {selected.organizer} · {date(selected.startDate)}{' '}
                {selected.endDate && ' – ' + date(selected.endDate)} · {selected.location}
              </p>
              <p>{selected.description}</p>
              {writable && (
                <div className="flex gap-3">
                  <button className={input} onClick={() => edit(selected)}>
                    Sửa thông tin
                  </button>
                  <button
                    disabled={busy}
                    className="text-red-700"
                    onClick={() => {
                      if (window.confirm('Xóa hoạt động chưa có dữ liệu?'))
                        void run(async () => {
                          await api.deleteActivity(selected.id);
                          select(undefined);
                        });
                    }}
                  >
                    Xóa hoạt động
                  </button>
                </div>
              )}
            </article>
          )}
          {tab === 1 && (
            <AttendanceList
              key={selected.id}
              id={selected.id}
              writable={writable}
              version={version}
              refresh={() => reload((x) => x + 1)}
            >
              {writable && (
                <AttendanceImport activityId={selected.id} term={term} saved={() => reload((x) => x + 1)} />
              )}
            </AttendanceList>
          )}
          {tab === 2 && (
            <ActivityHistory
              id={selected.id}
              writable={writable}
              version={version}
              refresh={() => reload((x) => x + 1)}
            />
          )}
        </>
      )}
      {form !== undefined && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-3">
          <form
            role="dialog"
            aria-label="Thông tin hoạt động"
            className="grid gap-3 max-h-[90vh] overflow-auto w-full max-w-lg bg-white p-6 rounded-xl"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
              void run(async () => {
                const payload = {
                  ...values,
                  startDate: new Date(values.startDate + 'T00:00:00+07:00').toISOString(),
                  endDate: values.endDate
                    ? new Date(values.endDate + 'T23:59:59+07:00').toISOString()
                    : undefined,
                };
                const result = form
                  ? await api.updateActivity(form.id, payload)
                  : await api.createActivity({ ...payload, termId: term.id });
                select(result);
                edit(undefined);
                setTab(form ? 0 : 1);
              });
            }}
          >
            <h2 className="text-lg font-bold">
              {form ? 'Sửa' : 'Tạo'} hoạt động · {admin ? 'Toàn trường' : 'Cấp Khoa'}
            </h2>
            <p>{term.name}</p>
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            {!form && (
              <>
                <label>
                  Nguồn
                  <select name="type" className={input + ' w-full'}>
                    <option value="INTERNAL">Trong trường</option>
                    <option value="EXTERNAL">Ngoài trường</option>
                  </select>
                </label>
                <label>
                  Mục đánh giá
                  <select className={input + ' w-full'} required name="criterionId">
                    <option value="">Chọn mục</option>
                    {options()}
                  </select>
                </label>
              </>
            )}
            {(['name', 'organizer', 'startDate', 'endDate', 'location', 'description'] as const).map((k, i) => (
              <label key={k}>
                {['Tên hoạt động', 'Đơn vị tổ chức', 'Ngày bắt đầu', 'Ngày kết thúc', 'Địa điểm', 'Mô tả'][i]}
                {i < 3 ? ' *' : ''}
                <input
                  className={input + ' w-full'}
                  name={k}
                  required={i < 3}
                  type={k.endsWith('Date') ? 'date' : 'text'}
                  defaultValue={
                    k.endsWith('Date') && form?.[k]
                      ? new Date(form[k]!).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
                      : form?.[k] || ''
                  }
                />
              </label>
            ))}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  edit(undefined);
                  fail('');
                }}
              >
                Hủy
              </button>
              <button disabled={busy} className={primary}>
                Lưu hoạt động
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
