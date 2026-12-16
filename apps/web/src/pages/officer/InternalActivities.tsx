import { AttendanceList, ActivityHistory } from './AttendanceList';
import { AttendanceImport, download } from './AttendanceImport';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Activity, Criterion, Term } from '../../types';
import { apiClient as api } from '../../lib/apiClient';
import {
  CalendarDays,
  Plus,
  ChevronLeft,
  Download,
  Eye,
  Activity as ActivityIcon,
  CheckCircle2,
  Clock,
  RotateCcw,
  Pencil,
  Trash2,
  MapPin,
  Building2,
} from 'lucide-react';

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
    scope: admin ? 'SCHOOL' : 'FACULTY',
    facultyId: '',
    criterionId: '',
    page: 1,
  });
  const [data, setData] = useState<Awaited<ReturnType<typeof api.activityPage>>>();
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [selected, select] = useState<Activity>();
  const [tab, setTab] = useState(0);
  const [form, edit] = useState<Activity | null | undefined>();
  const [confirmDelete, setConfirmDelete] = useState<Activity | null>(null);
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
  const exportActivitiesExcel = () => {
    if (!data?.items?.length) return;
    const rows = data.items.map((a) => ({
      'Tên hoạt động': a.name,
      'Đơn vị tổ chức': a.organizer || '',
      'Ngày tổ chức': date(a.startDate),
      'Phạm vi': scope(a),
      'Nguồn': source(a),
      'Mục đánh giá': criteria.find((c) => c.id === a.criterionId)?.code || '',
      'Đã xác nhận': a.counts.CONFIRMED,
      'Chờ xác nhận': a.counts.DRAFT,
      'Đã thu hồi': a.counts.REVOKED,
      'Tổng tham gia': a._count?.participants ?? 0,
    }));
    download(`Hoat-dong-${term.code || term.id}`, rows);
  };

  return (
    <main className="space-y-4 text-sm text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#1D6FC2]">{term.name}</p>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-slate-900">{selected?.name || 'Quản lý hoạt động'}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selected ? (
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition" onClick={() => select(undefined)}>
              <ChevronLeft className="h-4 w-4" /> Danh sách hoạt động
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!data?.items?.length}
                onClick={exportActivitiesExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition shadow-2xs"
              >
                <Download className="h-3.5 w-3.5" />
                Xuất Excel
              </button>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40 transition shadow-2xs" disabled={closed || !criteria.length} onClick={() => edit(null)}>
                <Plus className="h-4 w-4" />
                Tạo hoạt động
              </button>
            </>
          )}
        </div>
      </header>
      {error && form === undefined && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error} <button className="ml-2 underline font-semibold" onClick={() => reload((x) => x + 1)}>Tải lại</button>
        </p>
      )}
      {closed && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-800">
          {term.correctionOnly ? 'Kỳ chỉ mở để đính chính kết quả' : 'Kỳ chưa mở hoặc đã đóng'} · Chỉ xem
        </div>
      )}
      {!selected ? (
        <>
          {data && (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {[
                { label: 'Tổng hoạt động', value: data.total, Icon: ActivityIcon, color: 'text-[#1D6FC2] bg-blue-50 border-blue-100', top: 'border-t-[#1D6FC2]' },
                { label: 'Lượt đã xác nhận', value: data.totals.CONFIRMED, Icon: CheckCircle2, color: 'text-emerald-700 bg-emerald-50 border-emerald-100', top: 'border-t-emerald-500' },
                { label: 'Chờ xác nhận', value: data.totals.DRAFT, Icon: Clock, color: 'text-amber-700 bg-amber-50 border-amber-100', top: 'border-t-amber-500' },
                { label: 'Đã thu hồi', value: data.totals.REVOKED, Icon: RotateCcw, color: 'text-rose-700 bg-rose-50 border-rose-100', top: 'border-t-rose-500' },
              ].map(({ label, value, Icon, color, top }) => (
                <div key={label} className={`rounded-xl border border-slate-200 border-t-[3px] ${top} bg-white p-3 shadow-2xs`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{label}</span>
                    <div className={`h-7 w-7 rounded-lg border flex items-center justify-center shrink-0 ${color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>
                  <strong className="mt-1 block text-2xl font-extrabold font-heading text-slate-900 tabular-nums">
                    {value}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {/* Scope Tabs: phân tách rõ Cấp Trường & Cấp Khoa */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 gap-1">
              {(admin
                ? [
                    { key: 'SCHOOL', label: 'Cấp Trường (Quản lý)' },
                    { key: 'FACULTY', label: 'Cấp Khoa (Theo dõi)' },
                    { key: '', label: 'Tất cả' },
                  ]
                : [
                    { key: 'FACULTY', label: 'Cấp Khoa (Quản lý)' },
                    { key: 'SCHOOL', label: 'Cấp Trường (Chỉ xem)' },
                    { key: '', label: 'Tất cả' },
                  ]
              ).map((item) => (
                <button
                  key={item.key || 'ALL'}
                  type="button"
                  onClick={() => filter('scope', item.key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    filters.scope === item.key
                      ? 'bg-white text-[#1D6FC2] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              {admin
                ? filters.scope === 'FACULTY'
                  ? 'Chế độ theo dõi hoạt động do từng Khoa tạo'
                  : 'Admin / CTSV trực tiếp quản lý hoạt động toàn trường'
                : filters.scope === 'SCHOOL'
                  ? 'Hoạt động cấp Trường — Khoa chỉ xem danh sách tham gia'
                  : 'Cán bộ Khoa trực tiếp quản lý hoạt động cấp Khoa'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
            <input
              aria-label="Tìm hoạt động"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm min-w-[200px] flex-1 focus:bg-white focus:outline-none focus:border-[#1D6FC2]"
              placeholder="Tìm tên hoạt động hoặc đơn vị tổ chức..."
              value={filters.search}
              onChange={(e) => filter('search', e.target.value)}
            />
            {admin && filters.scope !== 'SCHOOL' && (
              <select
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-medium max-w-52 focus:bg-white focus:outline-none focus:border-[#1D6FC2]"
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
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#1D6FC2]"
              value={filters.type}
              onChange={(e) => filter('type', e.target.value)}
            >
              <option value="">Mọi nguồn</option>
              <option value="INTERNAL">Trong trường</option>
              <option value="EXTERNAL">Ngoài trường</option>
            </select>
            <select
              aria-label="Mục đánh giá"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-medium max-w-56 focus:bg-white focus:outline-none focus:border-[#1D6FC2]"
              value={filters.criterionId}
              onChange={(e) => filter('criterionId', e.target.value)}
            >
              <option value="">Mọi mục</option>
              {options()}
            </select>
          </div>
          {!data && !error && <p className="text-xs text-slate-500">Đang tải hoạt động…</p>}
          {data && !criteria.length && <p className="text-xs text-amber-700">Kỳ chưa có mục hỗ trợ tính điểm từ hoạt động.</p>}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="p-3.5">Hoạt động</th>
                  <th className="p-3.5">Phạm vi · Nguồn</th>
                  <th className="p-3.5 text-center">Mục</th>
                  <th className="p-3.5 min-w-[160px]">Đã xác nhận / Tổng</th>
                  <th className="p-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data?.items.map((a) => {
                  const totalP = a._count?.participants ?? 0;
                  const pct = totalP > 0 ? Math.round((a.counts.CONFIRMED / totalP) * 100) : 0;
                  return (
                    <tr
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                      key={a.id}
                      onClick={() => {
                        select(a);
                        setTab(0);
                      }}
                    >
                      <td className="p-3.5">
                        <strong className="text-slate-900 group-hover:text-[#1D6FC2] transition-colors">{a.name}</strong>
                        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{date(a.startDate)}</span>
                          <span>·</span>
                          <span className="truncate max-w-xs">{a.organizer}</span>
                        </p>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`px-2 py-0.5 rounded-full font-semibold border ${a.facultyId ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-blue-50 text-[#1D6FC2] border-blue-200'}`}>
                            {scope(a)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full font-medium border ${a.type === 'INTERNAL' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                            {source(a)}
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs font-mono font-bold text-slate-700">
                          {criteria.find((c) => c.id === a.criterionId)?.code || '—'}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div style={{ width: `${pct}%` }} className="h-full bg-emerald-500 rounded-full" />
                          </div>
                          <span className="text-xs font-bold text-slate-800 tabular-nums shrink-0">
                            {a.counts.CONFIRMED}/{totalP}
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Chi tiết hoạt động"
                            aria-label="Chi tiết"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition"
                            onClick={(e) => {
                              e.stopPropagation();
                              select(a);
                              setTab(0);
                            }}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {!closed && (admin ? !a.facultyId : !!a.facultyId) && (
                            <>
                              <button
                                type="button"
                                title="Sửa thông tin"
                                aria-label="Sửa thông tin"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  edit(a);
                                }}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Xóa hoạt động"
                                aria-label="Xóa hoạt động"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDelete(a);
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data && !data.items.length && <p className="p-8 text-center text-xs text-slate-500">Không có hoạt động phù hợp.</p>}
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
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`px-2.5 py-1 rounded-full font-semibold border ${selected.facultyId ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-blue-50 text-[#1D6FC2] border-blue-200'}`}>
                {scope(selected)}
              </span>
              <span className={`px-2.5 py-1 rounded-full font-medium border ${selected.type === 'INTERNAL' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                {source(selected)}
              </span>
              <span className={`px-2.5 py-1 rounded-full font-medium border ${writable ? 'bg-blue-50 text-[#1D6FC2] border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                {writable ? 'Được quản lý' : 'Chỉ xem'}
              </span>
            </div>
            <nav className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 gap-1 flex-wrap">
              {['Thông tin hoạt động', 'Danh sách tham gia', 'Lịch sử'].map((t, i) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(i)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    tab === i ? 'bg-white text-[#1D6FC2] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </nav>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Đã xác nhận', value: selected.counts?.CONFIRMED ?? 0, Icon: CheckCircle2, top: 'border-t-emerald-500', color: 'text-emerald-700 bg-emerald-50 border-emerald-100' },
              { label: 'Bản nháp', value: selected.counts?.DRAFT ?? 0, Icon: Clock, top: 'border-t-amber-500', color: 'text-amber-700 bg-amber-50 border-amber-100' },
              { label: 'Đã thu hồi', value: selected.counts?.REVOKED ?? 0, Icon: RotateCcw, top: 'border-t-rose-500', color: 'text-rose-700 bg-rose-50 border-rose-100' },
              { label: 'Tổng tham gia', value: selected._count?.participants ?? 0, Icon: ActivityIcon, top: 'border-t-[#1D6FC2]', color: 'text-[#1D6FC2] bg-blue-50 border-blue-100' },
            ].map(({ label, value, Icon, top, color }) => (
              <div key={label} className={`rounded-xl border border-slate-200 border-t-[3px] ${top} bg-white px-4 py-3 flex items-center justify-between shadow-2xs`}>
                <div>
                  <span className="text-[11px] font-bold uppercase text-slate-500 block">{label}</span>
                  <span className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">{value}</span>
                </div>
                <div className={`h-8 w-8 rounded-lg border flex items-center justify-center ${color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
            ))}
          </div>

          {tab === 0 && (
            <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Mục {criterion?.code} · {criterion?.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {criterion?.scoringConfig?.kind === 'community_activity_tier'
                      ? 'Theo số hoạt động và điểm quy đổi vai trò'
                      : 'Theo số hoạt động đã xác minh'}{' '}
                    · Tối đa {criterion?.maxScore} điểm
                  </p>
                </div>
                {writable && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => edit(selected)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Sửa thông tin
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(selected)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa hoạt động
                    </button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-slate-500 block">Đơn vị tổ chức</span>
                    <strong className="text-slate-800">{selected.organizer}</strong>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-start gap-2">
                  <CalendarDays className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-slate-500 block">Thời gian</span>
                    <strong className="text-slate-800">
                      {date(selected.startDate)}
                      {selected.endDate ? ' – ' + date(selected.endDate) : ''}
                    </strong>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-slate-500 block">Địa điểm</span>
                    <strong className="text-slate-800">{selected.location || '—'}</strong>
                  </div>
                </div>
              </div>
              {selected.description && (
                <div className="rounded-lg bg-slate-50/70 border border-slate-100 p-3 text-xs text-slate-700">
                  {selected.description}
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
        </div>
      )}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-3">
          <div role="dialog" aria-label="Xác nhận xóa hoạt động" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <h2 className="text-sm font-bold text-rose-700 flex items-center gap-2">
              <Trash2 className="w-4 h-4" /> Xóa hoạt động
            </h2>
            <p className="text-xs text-slate-600">
              Bạn chắc chắn muốn xóa hoạt động <strong className="text-slate-900">{confirmDelete.name}</strong>? Chỉ xóa được khi hoạt động chưa có dữ liệu tham gia.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  void run(async () => {
                    await api.deleteActivity(target.id);
                    if (selected?.id === target.id) select(undefined);
                  });
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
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
