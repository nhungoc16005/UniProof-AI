import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { apiClient } from '../../../lib/apiClient';
import type { PreviewImportResult } from '../../../types';
import { toast } from '../../../components/ui/Toast';
import { ClubPreviewRow, downloadClubTemplateExcel, pickCol } from './clubUtils';
import type { ClubOption } from './ClubModals';

export const ClubExcelImportModal: React.FC<{
  termId: string;
  initialTargetClub: string;
  clubsList: ClubOption[];
  onImported: (savedClubName?: string) => Promise<void>;
  onClose: () => void;
}> = ({ termId, initialTargetClub, clubsList, onImported, onClose }) => {
  const [targetClub, setTargetClub] = useState(initialTargetClub);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ClubPreviewRow[]>([]);
  const [previewResult, setPreviewResult] = useState<PreviewImportResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [quickRow, setQuickRow] = useState({
    studentCode: '',
    organizationName: initialTargetClub,
    roleTitle: 'Thành viên',
  });
  const idempotencyKeyRef = useRef(`club_${Date.now()}`);
  const inputRef = useRef<HTMLInputElement>(null);

  const runPreview = async (nextRows: ClubPreviewRow[], sourceName: string) => {
    if (!termId || !nextRows.length) {
      setPreviewResult(null);
      return;
    }
    setPreviewing(true);
    setError('');
    try {
      const res = await apiClient.previewGroundingImport({
        termId,
        type: 'CLUB_LEADERSHIP',
        rows: nextRows,
        source: sourceName || 'Nhap_CLB.xlsx',
      });
      setRows(nextRows);
      setPreviewResult(res);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Không kiểm tra được dữ liệu.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !termId) return;
    setFileName(file.name);
    idempotencyKeyRef.current = `club_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
      if (!raw.length) throw new Error('Tệp Excel đang trống.');

      const parsed: ClubPreviewRow[] = raw.map((row) => ({
        studentCode: pickCol(row, ['MSSV', 'Ma_SV', 'Ma_sinh_vien', 'StudentCode', 'studentCode']),
        fullName: pickCol(row, ['Ho_va_ten', 'Ho_ten', 'Họ và tên', 'Họ tên', 'fullName', 'studentName']) || undefined,
        className: pickCol(row, ['Lop', 'Lớp', 'Lop_SH', 'Lớp sinh hoạt', 'Ma_lop', 'className', 'classCode']) || undefined,
        criterionCode: '4',
        organizationName:
          targetClub.trim() ||
          pickCol(row, ['Ten_CLB', 'Tên CLB', 'CLB', 'Ten_to_chuc', 'Tên tổ chức', 'Don_vi', 'organizationName']),
        roleTitle: pickCol(row, ['Chuc_vu_vai_tro', 'Chuc_vu', 'Chức vụ', 'Vai_tro', 'Vai trò', 'roleTitle']) || 'Thành viên',
        source: file.name,
        note: pickCol(row, ['Ghi_chu', 'Ghi chú', 'ghiChu', 'note']) || undefined,
      }));
      await runPreview(parsed, file.name);
    } catch (err: any) {
      setError(err?.message || 'Không đọc được tệp Excel.');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleEditField = (idx: number, field: 'organizationName' | 'roleTitle', value: string) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
    setPreviewResult((prev) => {
      if (!prev?.previewItems) return prev;
      return {
        ...prev,
        previewItems: prev.previewItems.map((item, i) =>
          i === idx ? { ...item, data: { ...(item.data || {}), [field]: value } } : item,
        ),
      };
    });
  };

  const handleRemoveRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
    setPreviewResult((prev) => {
      if (!prev?.previewItems) return prev;
      const nextItems = prev.previewItems.filter((_, i) => i !== idx);
      return {
        ...prev,
        totalRows: nextItems.length,
        validCount: nextItems.filter((x) => x.status === 'VALID').length,
        errorCount: nextItems.filter((x) => x.status === 'ERROR').length,
        previewItems: nextItems,
      };
    });
  };

  const handleAddQuickRow = async () => {
    const studentCode = quickRow.studentCode.trim();
    const organizationName = (targetClub || quickRow.organizationName).trim();
    const roleTitle = quickRow.roleTitle.trim() || 'Thành viên';
    if (!studentCode || !organizationName) {
      toast.error('Vui lòng nhập MSSV và Tên CLB.');
      return;
    }
    const nextRows: ClubPreviewRow[] = [
      ...rows,
      {
        studentCode,
        criterionCode: '4',
        organizationName,
        roleTitle,
        source: fileName || 'Nhập Excel CLB',
      },
    ];
    setQuickRow({ studentCode: '', organizationName: targetClub || organizationName, roleTitle: 'Thành viên' });
    await runPreview(nextRows, fileName || 'Nhập Excel CLB');
  };

  const handleCommit = async () => {
    if (!previewResult || committing) return;
    const validIndices = new Set(
      (previewResult.previewItems || [])
        .map((item, idx) => (item.status === 'VALID' ? idx : -1))
        .filter((idx) => idx >= 0),
    );
    const rowsToSave = rows.filter(
      (r, idx) => validIndices.has(idx) && r.studentCode.trim() && r.organizationName.trim() && r.roleTitle.trim(),
    );
    if (!rowsToSave.length) {
      toast.error('Không có dòng hợp lệ nào để lưu.');
      return;
    }
    setCommitting(true);
    setError('');
    try {
      const res = await apiClient.confirmGroundingImport({
        termId,
        previewTermId: previewResult.termId,
        type: 'CLUB_LEADERSHIP',
        rows: rowsToSave,
        source: fileName || 'Danh_sach_CLB.xlsx',
        idempotencyKey: idempotencyKeyRef.current,
      });
      toast.success(`Đã lưu ${res.validRows || res.recordCount || rowsToSave.length} thành viên CLB.`);
      await onImported(targetClub || undefined);
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Lỗi khi lưu danh sách CLB.');
    } finally {
      setCommitting(false);
    }
  };

  const previewItems = previewResult?.previewItems || [];
  const validPreviewCount = previewItems.filter((i) => i.status === 'VALID').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
      <div className="bg-white rounded-xl max-w-4xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Nhập danh sách CLB từ Excel</h3>
            <p className="text-xs text-slate-500">
              Chọn CLB đích hoặc đọc từ cột Ten_CLB, có thể sửa, xóa hoặc thêm dòng trước khi lưu.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={targetClub}
            onChange={(e) => {
              setTargetClub(e.target.value);
              setQuickRow((prev) => ({ ...prev, organizationName: e.target.value }));
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">Theo cột Ten_CLB trong file Excel</option>
            {clubsList.map((c) => (
              <option key={c.name} value={c.name}>
                Gán vào CLB: {c.name}
              </option>
            ))}
            {targetClub && !clubsList.some((c) => c.name === targetClub) && (
              <option value={targetClub}>Gán vào CLB mới: {targetClub}</option>
            )}
          </select>
          <button
            type="button"
            onClick={downloadClubTemplateExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 py-1.5 text-xs font-semibold text-[#1D6FC2]"
          >
            <Download className="h-3.5 w-3.5" />
            Tải file mẫu Excel
          </button>
          <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer">
            <UploadCloud className="h-3.5 w-3.5" />
            {previewing ? 'Đang kiểm tra...' : 'Chọn file Excel'}
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              disabled={previewing || committing}
              className="hidden"
            />
          </label>
          {fileName && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              {fileName}
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-3">
          {previewItems.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-2.5 py-2 w-10 text-center">STT</th>
                    <th className="px-2.5 py-2">MSSV</th>
                    <th className="px-2.5 py-2">Họ tên</th>
                    <th className="px-2.5 py-2">Lớp</th>
                    <th className="px-2.5 py-2">Tên CLB</th>
                    <th className="px-2.5 py-2">Chức vụ</th>
                    <th className="px-2.5 py-2">Trạng thái</th>
                    <th className="px-2.5 py-2 text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewItems.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-2.5 py-1.5 text-center font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-2.5 py-1.5 font-mono font-bold">{item.studentCode}</td>
                      <td className="px-2.5 py-1.5">{item.fullName || '—'}</td>
                      <td className="px-2.5 py-1.5 text-slate-600">{item.className || item.classCode || '—'}</td>
                      <td className="px-2.5 py-1.5">
                        <input
                          value={rows[idx]?.organizationName ?? ''}
                          onChange={(e) => handleEditField(idx, 'organizationName', e.target.value)}
                          className="w-full min-w-[140px] rounded border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          value={rows[idx]?.roleTitle ?? ''}
                          onChange={(e) => handleEditField(idx, 'roleTitle', e.target.value)}
                          className="w-full min-w-[110px] rounded border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        {item.status === 'VALID' ? (
                          <span className="text-emerald-700 font-semibold">Hợp lệ</span>
                        ) : (
                          <span className="text-rose-700 font-medium">{item.reason || 'Lỗi'}</span>
                        )}
                        {item.warning && (
                          <span className="block text-[10px] text-amber-700">{item.warning}</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-right">
                        <button
                          type="button"
                          title="Xóa dòng"
                          onClick={() => handleRemoveRow(idx)}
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
          )}

          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              value={quickRow.studentCode}
              onChange={(e) => setQuickRow({ ...quickRow, studentCode: e.target.value })}
              placeholder="MSSV..."
              className="w-32 rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono"
            />
            <input
              value={targetClub || quickRow.organizationName}
              disabled={Boolean(targetClub)}
              onChange={(e) => setQuickRow({ ...quickRow, organizationName: e.target.value })}
              placeholder="Tên CLB..."
              className="flex-1 min-w-[150px] rounded border border-slate-200 bg-white px-2.5 py-1.5 disabled:bg-slate-100"
            />
            <input
              value={quickRow.roleTitle}
              onChange={(e) => setQuickRow({ ...quickRow, roleTitle: e.target.value })}
              placeholder="Chức vụ..."
              className="w-36 rounded border border-slate-200 bg-white px-2.5 py-1.5"
            />
            <button
              type="button"
              disabled={previewing}
              onClick={handleAddQuickRow}
              className="inline-flex items-center gap-1 rounded-lg border border-[#C2DBF2] bg-white hover:bg-[#F0F6FC] px-3 py-1.5 font-semibold text-[#1D6FC2]"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm dòng
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 pt-3">
          <span className="text-xs text-slate-500">
            Hợp lệ: <strong className="text-emerald-700">{validPreviewCount}</strong> / {previewItems.length} dòng
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={committing}
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={committing || validPreviewCount === 0}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white disabled:opacity-40"
            >
              {committing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Lưu danh sách ({validPreviewCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
