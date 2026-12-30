import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, UploadCloud, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiClient } from '../../lib/apiClient';

interface UserImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export const UserImportModal: React.FC<UserImportModalProps> = ({ open, onClose, onImported }) => {
  const [importFileName, setImportFileName] = useState('');
  const [parsedStudents, setParsedStudents] = useState<any[]>([]);
  const [importResult, setImportResult] = useState<{
    total: number;
    importedCount: number;
    updatedCount: number;
    errorCount: number;
    errors: string[];
    temporaryCredentials?: Array<{ email: string; temporaryPassword: string }>;
  } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState('');

  if (!open) return null;

  const handleClose = () => {
    setParsedStudents([]);
    setImportFileName('');
    setImportResult(null);
    setImportError('');
    onClose();
  };

  const handleDownloadTemplate = () => {
    const headers = ['Mã sinh viên', 'Họ và tên', 'Email', 'Mã lớp', 'Mã khoa', 'Vai trò'];
    const ws = XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mau_SinhVien');
    XLSX.writeFile(wb, 'Mau_Import_SinhVien_EduPoint.xlsx');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    setImportError('');
    setImportResult(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawRows = XLSX.utils.sheet_to_json<any>(ws);

        if (!rawRows || rawRows.length === 0) {
          setImportError('File không có dữ liệu');
          setParsedStudents([]);
          return;
        }

        const normalized = rawRows
          .map((row) => {
            const studentCode = row['Mã sinh viên'] || row['MSSV'] || row['studentCode'] || row['MaSV'] || '';
            const fullName = row['Họ và tên'] || row['Họ tên'] || row['fullName'] || row['HoTen'] || '';
            const email = row['Email'] || row['email'] || '';
            const classCode = row['Mã lớp'] || row['Lớp'] || row['classCode'] || row['Lop'] || '';
            const facultyCode = row['Mã khoa'] || row['Khoa'] || row['facultyCode'] || '';
            const role = (row['Vai trò'] || row['role'] || 'STUDENT').toUpperCase();

            return {
              studentCode: studentCode ? String(studentCode).trim() : undefined,
              fullName: String(fullName).trim(),
              email: String(email).trim().toLowerCase(),
              classCode: classCode ? String(classCode).trim() : undefined,
              facultyCode: facultyCode ? String(facultyCode).trim() : undefined,
              role: role === 'STAFF' ? 'STAFF' : 'STUDENT',
            };
          })
          .filter((item) => item.fullName && item.email);

        if (normalized.length === 0) {
          setImportError('Không tìm thấy dòng dữ liệu hợp lệ (Cần có Họ tên và Email)');
          setParsedStudents([]);
          return;
        }

        setParsedStudents(normalized);
      } catch (err: any) {
        console.error('Lỗi phân tích file Excel', err);
        setImportError('Không thể đọc file Excel. Vui lòng kiểm tra định dạng.');
        setParsedStudents([]);
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleConfirmImport = async () => {
    if (parsedStudents.length === 0) return;
    try {
      setIsImporting(true);
      setImportError('');
      const res = await apiClient.bulkImportUsers(parsedStudents);
      setImportResult(res);
      await onImported();
    } catch (err: any) {
      console.error('Lỗi import', err);
      setImportError(err.response?.data?.message || err.message || 'Lỗi khi gửi yêu cầu import');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/70">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">Import người dùng từ Excel / CSV</h3>
              <p className="text-[11px] text-slate-500">Đọc trực tiếp từ file Excel (.xlsx, .xls) hoặc CSV</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          <div className="bg-blue-50/70 border border-blue-200/70 rounded-xl p-3.5 flex items-center justify-between gap-3">
            <div className="text-xs text-blue-950">
              <span className="font-semibold block">Chưa có file mẫu chuẩn?</span>
              <span className="text-[11px] text-blue-700">Tải file mẫu gồm các cột MSSV, Họ tên, Email, Mã lớp, Mã khoa.</span>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-blue-200 text-[#1D6FC2] hover:bg-blue-50 font-semibold text-xs rounded-lg shadow-2xs transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tải mẫu .xlsx</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Chọn file danh sách sinh viên (.xlsx, .xls, .csv)
            </label>
            <label className="border-2 border-dashed border-slate-300 hover:border-[#1D6FC2] rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-50/60 hover:bg-blue-50/20 transition group">
              <UploadCloud className="w-8 h-8 text-slate-400 group-hover:text-[#1D6FC2] mb-2 transition" />
              <span className="text-xs font-semibold text-slate-700 group-hover:text-[#1D6FC2]">
                {importFileName || 'Nhấn để chọn file hoặc kéo thả vào đây'}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5">Hỗ trợ .xlsx, .xls và .csv</span>
              <input type="file" accept=".xlsx, .xls, .csv" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          {importError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {importResult && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Đã xử lý xong dữ liệu import!</span>
              </div>
              <div>• Tổng số dòng: <strong>{importResult.total}</strong></div>
              <div>• Thêm mới thành công: <strong className="text-emerald-700">{importResult.importedCount}</strong> tài khoản</div>
              <div>• Cập nhật thông tin: <strong className="text-blue-700">{importResult.updatedCount}</strong> tài khoản</div>
              {importResult.temporaryCredentials && importResult.temporaryCredentials.length > 0 && (
                <div className="pt-2 border-t border-emerald-200 mt-2 space-y-1.5">
                  <div className="font-semibold">
                    Danh sách mật khẩu tạm ({importResult.temporaryCredentials.length} tài khoản mới):
                  </div>
                  <p className="text-[11px] text-slate-600">Mật khẩu chỉ hiển thị một lần. Hãy tải file để bàn giao an toàn.</p>
                  <button
                    type="button"
                    onClick={() => {
                      const ws = XLSX.utils.json_to_sheet(
                        importResult.temporaryCredentials!.map((c) => ({
                          'Email': c.email,
                          'Mật khẩu tạm thời': c.temporaryPassword,
                        })),
                        { header: ['Email', 'Mật khẩu tạm thời'] }
                      );
                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, 'Credentials');
                      XLSX.writeFile(wb, `EduPoint_Credentials_${new Date().toISOString().slice(0, 10)}.xlsx`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Tải danh sách mật khẩu tạm (.xlsx)</span>
                  </button>
                </div>
              )}
              {importResult.errorCount > 0 && (
                <div className="text-amber-800 pt-1">
                  <div>• Bỏ qua / lỗi: <strong>{importResult.errorCount}</strong> dòng:</div>
                  <ul className="list-disc list-inside mt-1 max-h-24 overflow-y-auto text-[11px]">
                    {importResult.errors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {parsedStudents.length > 0 && !importResult && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-700">
                  Xem trước ({parsedStudents.length} tài khoản nhận diện)
                </span>
                <span className="text-[11px] text-slate-400">Hiển thị tối đa 5 dòng đầu</span>
              </div>
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-600 font-semibold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="p-2">MSSV</th>
                      <th className="p-2">Họ và tên</th>
                      <th className="p-2">Email</th>
                      <th className="p-2">Lớp</th>
                      <th className="p-2">Khoa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedStudents.slice(0, 5).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="p-2 font-mono font-semibold text-slate-700">{row.studentCode || '—'}</td>
                        <td className="p-2 font-semibold text-slate-900">{row.fullName}</td>
                        <td className="p-2 text-slate-500">{row.email}</td>
                        <td className="p-2 text-slate-600">{row.classCode || '—'}</td>
                        <td className="p-2 text-slate-600">{row.facultyCode || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
          >
            {importResult ? 'Đóng' : 'Hủy'}
          </button>
          {parsedStudents.length > 0 && !importResult && (
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={isImporting}
              className="px-5 py-2 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isImporting ? 'Đang lưu...' : `Xác nhận Import (${parsedStudents.length})`}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
