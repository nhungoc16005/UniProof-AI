import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { apiClient as api } from '../../lib/apiClient';
import { Term } from '../../types';

export const roles: Record<string, string> = {
  PARTICIPANT: 'Tham gia chính',
  ORGANIZER: 'Ban tổ chức',
  CHEERLEADER: 'Cổ vũ',
};
export function roleCode(raw: string) {
  const value = raw.trim().toUpperCase();
  if (['BAN_TO_CHUC', 'BTC', 'BAN TỔ CHỨC'].includes(value)) return 'ORGANIZER';
  if (['CO_VU', 'CỔ VŨ'].includes(value)) return 'CHEERLEADER';
  if (['THAM_GIA_CHINH', 'THAM_GIA', 'THAM GIA CHÍNH', ''].includes(value)) return 'PARTICIPANT';
  return value;
}
export function download(name: string, rows: object[]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Danh sách');
  XLSX.writeFile(book, name + '.xlsx');
}
type Row = { studentCode: string; role: string };
type Preview = Awaited<ReturnType<typeof api.previewParticipants>>;
const btn = 'rounded-lg border bg-white px-3 py-2 font-semibold disabled:opacity-40';
export function AttendanceImport({
  activityId,
  term,
  saved,
}: {
  activityId: string;
  term: Term;
  saved: () => void;
}) {
  const [text, setText] = useState(''),
    [role, setRole] = useState('PARTICIPANT');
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
    return () => {
      gen.current++;
    };
  }, [activityId, term.id]);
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
        rows.map((r) => ({
          studentCode: String(r.MSSV || r.studentCode || '').trim(),
          role: roleCode(r.Vai_tro || r.role || role),
        })),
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
        <strong>Thêm sinh viên</strong>
        <button
          className="text-blue-700"
          onClick={() =>
            download('Mau-tham-gia', [{ MSSV: '0012345', Ho_va_ten: '', Vai_tro: 'THAM_GIA_CHINH' }])
          }
        >
          Tải mẫu Excel
        </button>
      </div>
      <textarea
        aria-label="Danh sách MSSV"
        className="w-full rounded-lg border p-3"
        placeholder="Nhập một MSSV hoặc dán nhiều mã, cách nhau bằng dấu phẩy, khoảng trắng hoặc xuống dòng"
        value={text}
        onChange={(e) => {
          invalidate();
          setText(e.target.value);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Vai trò mặc định"
          className={btn}
          value={role}
          onChange={(e) => {
            invalidate();
            setRole(e.target.value);
          }}
        >
          {Object.entries(roles).map(([v, label]) => (
            <option value={v} key={v}>
              {label}
            </option>
          ))}
        </select>
        <button
          className={btn}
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
          Xem trước
        </button>
        <label className={btn + ' cursor-pointer text-blue-700'}>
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
      {notice && <p role="status">{notice}</p>}
      {!!preview?.previewItems.length && (
        <section className="space-y-2">
          <strong>
            {source} · {preview.validCount} hợp lệ · {rejected.length} lỗi hoặc bỏ qua
          </strong>
          <div className="max-h-72 overflow-auto">
            {preview.previewItems.map((r, i) => (
              <div className="flex flex-wrap items-center gap-3 border-b py-2" key={r.rowIndex}>
                <span>
                  {r.rowIndex}. {r.studentCode} {r.fullName}
                </span>
                <select
                  className="border rounded p-1"
                  aria-label={'Vai trò dòng ' + r.rowIndex}
                  value={r.role}
                  onChange={(e) =>
                    check(
                      preview.previewItems.map((x, j) => ({
                        studentCode: x.studentCode,
                        role: i === j ? e.target.value : x.role,
                      })),
                      source,
                    )
                  }
                >
                  {!roles[r.role] && <option value={r.role}>{r.role}</option>}
                  {Object.entries(roles).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className={r.reason ? 'text-red-700' : 'text-emerald-700'}>{r.reason || 'Hợp lệ'}</span>
              </div>
            ))}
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
                    rejected.map((r) => ({ MSSV: r.studentCode, Vai_tro: r.role, Loi: r.reason })),
                  )
                }
              >
                Tải dòng lỗi
              </button>
            )}
            {!!preview.validCount && (
              <button className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={save}>
                Lưu nháp ({preview.validCount})
              </button>
            )}
          </div>
        </section>
      )}
    </fieldset>
  );
}
