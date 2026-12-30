import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { apiClient as api } from '../../lib/apiClient';
import { Criterion, Term } from '../../types';
import { AlertCircle, CheckCircle2, Download, Plus, Trash2, UploadCloud } from 'lucide-react';

function normHeader(key: string): string {
  return key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase()
    .replace(/[\s\-./]+/g, '_');
}

function readCell(row: Record<string, string>, aliases: string[]): string {
  for (const a of aliases) {
    if (row[a] !== undefined && row[a] !== null && String(row[a]).trim() !== '') {
      return String(row[a]).trim();
    }
  }
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      map.set(normHeader(k), String(v).trim());
    }
  }
  for (const a of aliases) {
    const val = map.get(normHeader(a));
    if (val) return val;
  }
  return '';
}

export const roles: Record<string, string> = {
  PARTICIPANT: 'Tham gia chính',
  ORGANIZER: 'Ban tổ chức / CTV',
  CHEERLEADER: 'Cổ vũ',
  PARTICIPATED: 'Tham gia (2đ)',
  CONSOLATION_OR_HIGHER: 'Đạt giải từ KK trở lên (3đ)',
};
export function roleOptionsForCriterion(criterion?: Criterion): Record<string, string> {
  const kind = String(criterion?.scoringConfig?.kind || '');
  if (kind === 'award_tier') {
    return {
      PARTICIPATED: 'Tham gia (2đ)',
      CONSOLATION_OR_HIGHER: 'Đạt giải từ KK trở lên (3đ)',
    };
  }
  if (kind === 'verified_boolean') {
    return {
      ORGANIZER: 'Ban tổ chức / CTV',
      PARTICIPANT: 'Thành viên hỗ trợ',
    };
  }
  return {
    PARTICIPANT: 'Tham gia chính',
    ORGANIZER: 'Ban tổ chức',
    CHEERLEADER: 'Cổ vũ',
  };
}
export function defaultRoleForCriterion(criterion?: Criterion): string {
  const kind = String(criterion?.scoringConfig?.kind || '');
  if (kind === 'award_tier') return 'PARTICIPATED';
  if (kind === 'verified_boolean') return 'ORGANIZER';
  return 'PARTICIPANT';
}
export function roleCode(raw: string) {
  const value = raw.trim().toUpperCase();
  if (['BAN_TO_CHUC', 'BTC', 'BAN TỔ CHỨC', 'ORGANIZER', 'CTV', 'CONG_TAC_VIEN', 'CỘNG TÁC VIÊN'].includes(value))
    return 'ORGANIZER';
  if (['CO_VU', 'CỔ VŨ', 'CHEERLEADER'].includes(value)) return 'CHEERLEADER';
  if (['PARTICIPATED', 'THAM_DU', 'THAM DỰ'].includes(value)) return 'PARTICIPATED';
  if (
    [
      'CONSOLATION_OR_HIGHER',
      'DAT_GIAI',
      'ĐẠT GIẢI',
      'KHUYEN_KHICH',
      'GIAI_KHUYEN_KHICH',
      'GIẢI KHUYẾN KHÍCH',
      'DAT_GIAI_KK_TRO_LEN',
      'ĐẠT GIẢI TỪ KK TRỞ LÊN',
    ].includes(value)
  )
    return 'CONSOLATION_OR_HIGHER';
  if (['THAM_GIA_CHINH', 'THAM_GIA', 'THAM GIA CHÍNH', 'PARTICIPANT', ''].includes(value)) return 'PARTICIPANT';
  return value;
}
export function download(name: string, rows: object[]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Danh sách');
  XLSX.writeFile(book, name + '.xlsx');
}
type Row = { studentCode: string; role: string; fullName?: string; className?: string };
type Preview = Awaited<ReturnType<typeof api.previewParticipants>>;
const btn = 'rounded-lg border bg-white px-3 py-2 font-semibold disabled:opacity-40';
export function AttendanceImport({
  activityId,
  criterion,
  term,
  saved,
}: {
  activityId: string;
  criterion?: Criterion;
  term: Term;
  saved: () => void;
}) {
  const availableRoles = roleOptionsForCriterion(criterion);
  const initialRole = defaultRoleForCriterion(criterion);
  const [text, setText] = useState(''),
    [quickCode, setQuickCode] = useState(''),
    [role, setRole] = useState(initialRole);
  const [preview, setPreview] = useState<Preview>(),
    [source, setSource] = useState('');
  const [notice, show] = useState(''),
    [saving, setSaving] = useState(false);
  const gen = useRef(0),
    key = useRef(''),
    lock = useRef(false);
  const f15 = !!term.evidenceBasisWorkflowEnabled;
  function invalidate() {
    gen.current++;
    setPreview(undefined);
    show('');
  }
  useEffect(() => {
    invalidate();
    setText('');
    setRole(defaultRoleForCriterion(criterion));
    return () => {
      gen.current++;
    };
  }, [activityId, term.id, criterion?.id]);
  async function check(rows: Row[], file: string) {
    invalidate();
    const version = gen.current;
    try {
      if (!rows.length || rows.length > (f15 ? 2000 : 1000))
        throw Error('Danh sách cần 1–' + (f15 ? 2000 : 1000) + ' dòng');
      show('Đang kiểm tra…');
      const data = await api.previewParticipants(activityId, term.id, rows, file, f15);
      if (version !== gen.current) return;
      setSource(file);
      key.current = crypto.randomUUID();
      setPreview(data);
      show('');
    } catch (e: any) {
      if (version === gen.current) show(e.response?.data?.error?.message || e.message);
    }
  }
  async function upload(file: File) {
    invalidate();
    const version = gen.current;
    try {
      const buf = await file.arrayBuffer();
      if (version !== gen.current) return;
      const book = XLSX.read(buf, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(book.Sheets[book.SheetNames[0]], {
        raw: false,
        defval: '',
      });
      setText('');
      await check(
        rows.map((r) => {
          const studentCode = readCell(r, ['MSSV', 'Ma_SV', 'Ma_sinh_vien', 'studentCode']);
          const fullName = readCell(r, ['Ho_va_ten', 'Ho_ten', 'Họ và tên', 'Họ tên', 'fullName']);
          const className = readCell(r, ['Lop', 'Lớp', 'Lop_SH', 'Lớp sinh hoạt', 'Ma_lop', 'className']);
          const rawRole = readCell(r, ['Vai_tro', 'Vai trò', 'Chuc_vu', 'role']);
          return {
            studentCode,
            role: roleCode(rawRole || role),
            ...(fullName ? { fullName } : {}),
            ...(className ? { className } : {}),
          };
        }),
        file.name,
      );
    } catch {
      if (version === gen.current) show('Không đọc được tệp. Vui lòng dùng mẫu Excel.');
    }
  }
  async function save() {
    if (!preview?.validCount || lock.current) return;
    const version = gen.current;
    const rows = preview.previewItems
      .filter((r) => r.status === 'VALID')
      .map(({ studentCode, role }) => ({ studentCode, role }));
    lock.current = true;
    setSaving(true);
    try {
      await api.saveParticipants(activityId, term.id, rows, source, f15, preview.previewKey, key.current);
      if (gen.current !== version) return;
      setText('');
      setPreview({
        ...preview,
        validCount: 0,
        previewItems: preview.previewItems.filter((r) => r.status !== 'VALID'),
      });
      show('Đã lưu ' + rows.length + ' bản nháp. Hãy xác nhận tham gia để cập nhật điểm gợi ý.');
      saved();
    } catch (e: any) {
      if (version === gen.current) show(e.response?.data?.error?.message || e.message);
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const rejected = preview?.previewItems.filter((r) => r.status !== 'VALID') || [];
  return (
    <fieldset disabled={saving} className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between">
        <strong>Thêm sinh viên tham gia</strong>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
          onClick={() =>
            download('Mau-tham-gia', [
              { MSSV: '102210001', Ho_va_ten: 'Nguyễn Văn An', Lop: '21TCLC_DT1', Vai_tro: initialRole },
            ])
          }
        >
          <Download className="h-3.5 w-3.5" />
          Tải mẫu Excel
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
        <input
          value={quickCode}
          onChange={(e) => setQuickCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && quickCode.trim()) {
              e.preventDefault();
              const nextCode = quickCode.trim();
              setQuickCode('');
              const current = preview?.previewItems.map((x) => ({
                studentCode: x.studentCode,
                role: x.role,
                ...(x.fullName ? { fullName: x.fullName } : {}),
                ...(x.className ? { className: x.className } : {}),
              })) || [];
              void check([...current, { studentCode: nextCode, role }], source || 'Nhập nhanh');
            }
          }}
          placeholder="Nhập nhanh 1 MSSV (VD: 102210001)..."
          className="flex-1 min-w-[200px] rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono focus:border-[#1D6FC2] focus:outline-none"
        />
        <select
          aria-label="Vai trò mặc định"
          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
          value={role}
          onChange={(e) => {
            invalidate();
            setRole(e.target.value);
          }}
        >
          {Object.entries(availableRoles).map(([v, label]) => (
            <option value={v} key={v}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!quickCode.trim()}
          onClick={() => {
            const nextCode = quickCode.trim();
            if (!nextCode) return;
            setQuickCode('');
            const current = preview?.previewItems.map((x) => ({
              studentCode: x.studentCode,
              role: x.role,
              ...(x.fullName ? { fullName: x.fullName } : {}),
              ...(x.className ? { className: x.className } : {}),
            })) || [];
            void check([...current, { studentCode: nextCode, role }], source || 'Nhập nhanh');
          }}
          className="inline-flex items-center gap-1 rounded-md border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          Thêm nhanh
        </button>
        <label className="inline-flex items-center gap-1.5 rounded-md bg-[#1D6FC2] hover:bg-[#175A9E] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
          <UploadCloud className="h-3.5 w-3.5" />
          Nhập Excel
          <input
            type="file"
            className="sr-only"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) return upload(f);
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <textarea
          aria-label="Danh sách MSSV"
          rows={2}
          className="flex-1 min-w-[240px] rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#1D6FC2] focus:outline-none"
          placeholder="Hoặc dán nhiều MSSV (cách nhau bằng dấu phẩy, khoảng trắng hoặc xuống dòng)..."
          value={text}
          onChange={(e) => {
            invalidate();
            setText(e.target.value);
          }}
        />
        <button
          type="button"
          className={btn + ' text-xs'}
          disabled={!text.trim()}
          onClick={() =>
            check(
              text
                .trim()
                .split(/[,;\s]+/)
                .filter(Boolean)
                .map((studentCode) => ({ studentCode, role })),
              'Nhập MSSV',
            )
          }
        >
          Kiểm tra danh sách dán
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {!!preview?.previewItems.length && (
        <section className="space-y-3">
          <strong className="text-xs sm:text-sm block text-slate-800">
            {source} · {preview.validCount} hợp lệ · {rejected.length} lỗi hoặc bỏ qua
          </strong>
          <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-center w-12">STT</th>
                  <th className="px-3 py-2">MSSV</th>
                  <th className="px-3 py-2">Họ và tên</th>
                  <th className="px-3 py-2">Lớp</th>
                  <th className="px-3 py-2">Vai trò</th>
                  <th className="px-3 py-2">Trạng thái / Cảnh báo</th>
                  <th className="px-3 py-2 text-right w-14">Xóa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {preview.previewItems.map((r, i) => (
                  <tr key={r.rowIndex} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-center font-mono text-slate-500">{r.rowIndex}</td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{r.studentCode}</td>
                    <td className="px-3 py-2 text-slate-800">{r.fullName || '—'}</td>
                    <td className="px-3 py-2 text-slate-600">{r.className || r.classCode || '—'}</td>
                    <td className="px-3 py-2">
                      <select
                        className="border border-slate-200 rounded px-2 py-1 text-xs bg-white"
                        aria-label={'Vai trò dòng ' + r.rowIndex}
                        value={r.role}
                        onChange={(e) =>
                          check(
                            preview.previewItems.map((x, j) => ({
                              studentCode: x.studentCode,
                              role: i === j ? e.target.value : x.role,
                              ...(x.fullName ? { fullName: x.fullName } : {}),
                              ...(x.className ? { className: x.className } : {}),
                            })),
                            source,
                          )
                        }
                      >
                        {!availableRoles[r.role] && <option value={r.role}>{roles[r.role] || r.role}</option>}
                        {Object.entries(availableRoles).map(([v, label]) => (
                          <option key={v} value={v}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 space-y-1">
                      <span className={`inline-flex items-center gap-1 font-medium ${r.reason ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {r.reason ? r.reason : <><CheckCircle2 className="h-3 w-3" /> Hợp lệ</>}
                      </span>
                      {r.warning && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 border border-amber-200 ml-2">
                          <AlertCircle className="h-3 w-3 shrink-0" /> {r.warning}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        title="Bỏ dòng này"
                        aria-label={`Xóa dòng ${r.rowIndex}`}
                        onClick={() => {
                          const next = preview.previewItems
                            .filter((_, j) => j !== i)
                            .map((x) => ({
                              studentCode: x.studentCode,
                              role: x.role,
                              ...(x.fullName ? { fullName: x.fullName } : {}),
                              ...(x.className ? { className: x.className } : {}),
                            }));
                          if (!next.length) {
                            invalidate();
                          } else {
                            void check(next, source);
                          }
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-3 flex-wrap">
            <button className={btn} onClick={invalidate}>
              Hủy
            </button>
            {!!rejected.length && (
              <button
                className={btn}
                onClick={() =>
                  download(
                    'Loi-danh-sach',
                    rejected.map((r) => ({
                      MSSV: r.studentCode,
                      Ho_va_ten: r.fullName || '',
                      Lop: r.className || r.classCode || '',
                      Vai_tro: r.role,
                      Loi: r.reason,
                    })),
                  )
                }
              >
                Tải dòng lỗi
              </button>
            )}
            {!!preview.validCount && (
              <button className="rounded-lg bg-blue-700 px-4 py-2 text-white text-xs font-semibold" onClick={save}>
                Lưu nháp ({preview.validCount})
              </button>
            )}
          </div>
        </section>
      )}
    </fieldset>
  );
}
