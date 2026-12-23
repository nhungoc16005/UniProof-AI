import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { GroundingImportBatch } from '../../types';
import { toast } from '../ui/Toast';

interface GroundingBatchHistoryProps {
  batches: GroundingImportBatch[];
  loadingBatches: boolean;
  canImport: boolean;
  onRefresh: () => void;
}

export const GroundingBatchHistory: React.FC<GroundingBatchHistoryProps> = ({
  batches,
  loadingBatches,
  canImport,
  onRefresh,
}) => {
  const [selectedBatchDetails, setSelectedBatchDetails] = useState<GroundingImportBatch | null>(null);
  const [revokingBatch, setRevokingBatch] = useState<GroundingImportBatch | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState('');

function extractBatchRecords(details: any): any[] {
  if (!details) return [];
  if (Array.isArray(details.records) && details.records.length) return details.records;
  if (Array.isArray(details.groundingRecords) && details.groundingRecords.length) return details.groundingRecords;
  return [
    ...(Array.isArray(details.academicGroundings) ? details.academicGroundings : []),
    ...(Array.isArray(details.clubLeadershipGroundings) ? details.clubLeadershipGroundings : []),
    ...(Array.isArray(details.activityParticipants) ? details.activityParticipants : []),
  ];
}

  const handleExportBatch = async (batch: GroundingImportBatch) => {
    try {
      const details =
        selectedBatchDetails?.id === batch.id
          ? selectedBatchDetails
          : await apiClient.getGroundingBatch(batch.id);
      const records = extractBatchRecords(details);
      if (!records.length) {
        toast.error('Lô này chưa có bản ghi chi tiết để xuất.');
        return;
      }
      const wb = XLSX.utils.book_new();
      const rows = records.map((r: any, idx: number) => ({
        STT: idx + 1,
        MSSV: r.student?.studentCode || '',
        Ho_va_ten: r.student?.fullName || '',
        Lop: r.student?.class?.name || r.student?.class?.code || '',
        Tieu_chi: r.criterionCode ? `TC${r.criterionCode}` : '',
        Ten_to_chuc: r.organizationName || '',
        Chuc_vu_vai_tro: r.roleTitle || '',
        Can_cu: r.source || details.source || '',
        Trang_thai: r.status || details.status,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'Chi_tiet_lo');
      XLSX.writeFile(wb, `Lo_can_cu_${batch.id.substring(0, 8)}.xlsx`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể xuất dữ liệu lô này.');
    }
  };

  const handleViewBatchDetails = async (batchId: string) => {
    try {
      const details = await apiClient.getGroundingBatch(batchId);
      setSelectedBatchDetails(details);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể tải chi tiết lô.');
    }
  };

  const handleConfirmRevoke = async () => {
    if (!canImport || !revokingBatch || revokeReason.trim().length < 5) return;
    setIsRevoking(true);
    setRevokeError('');
    try {
      await apiClient.revokeGroundingBatch(revokingBatch.id, {
        reason: revokeReason.trim(),
      });
      setRevokingBatch(null);
      setRevokeReason('');
      onRefresh();
      toast.success('Đã thu hồi lô thành công. Điểm gợi ý liên quan đã được tính toán lại.');
    } catch (err: any) {
      setRevokeError(err.response?.data?.message || err.message || 'Không thể thu hồi lô căn cứ.');
    } finally {
      setIsRevoking(false);
    }
  };

  return (
    <>
      <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-[#E8E8EC] pb-3">
          <div>
            <h2 className="text-sm font-bold font-heading text-[#0A0A0A]">
              Danh sách các lô căn cứ trong kỳ
            </h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">
              Theo dõi lịch sử nhập, số lượng bản ghi và thực hiện thu hồi lô khi có sai sót dữ liệu.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingBatches}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${loadingBatches ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        {loadingBatches ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1D6FC2] mb-2" />
            Đang tải danh sách lô căn cứ...
          </div>
        ) : batches.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Chưa có lô căn cứ nào được nhập trong kỳ này.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC]">
                <tr>
                  <th className="px-3 py-2.5">Mã lô</th>
                  <th className="px-3 py-2.5">Loại căn cứ</th>
                  <th className="px-3 py-2.5">Nội dung / Nguồn</th>
                  <th className="px-3 py-2.5 text-center">Số bản ghi</th>
                  <th className="px-3 py-2.5">Người nhập</th>
                  <th className="px-3 py-2.5">Ngày nhập</th>
                  <th className="px-3 py-2.5 text-center">Trạng thái</th>
                  <th className="px-3 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8EC]">
                {batches.map((batch) => {
                  const isRevoked = batch.status === 'REVOKED';
                  return (
                    <tr key={batch.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-mono text-[11px] font-semibold text-slate-800">
                        {batch.id.substring(0, 8)}…
                      </td>
                      <td className="px-3 py-3">
                        <span className="font-semibold text-slate-900 block">
                          {batch.type === 'ACADEMIC'
                            ? 'Học vụ & Kỷ luật'
                            : batch.type === 'ACTIVITY'
                            ? 'Điểm danh hoạt động'
                            : batch.facultyId ? 'Ban cán sự lớp & Chi đoàn (TC14)' : 'CLB học thuật (TC4)'}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {batch.activity?.name ? (
                          <span className="font-medium text-[#1D6FC2]">{batch.activity.name}</span>
                        ) : (
                          batch.source || 'File tải lên'
                        )}
                      </td>
                      <td className="px-3 py-3 text-center font-bold text-slate-900 tabular-nums">
                        {batch.validRows ?? batch.recordCount ?? 0}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {(batch as any).importedBy?.fullName || batch.creator?.fullName || (batch.facultyId ? 'Cán bộ Khoa' : 'Admin CTSV')}
                      </td>
                      <td className="px-3 py-3 text-slate-500 tabular-nums">
                        {new Date(batch.createdAt).toLocaleString('vi-VN')}
                      </td>
                      <td className="px-3 py-3 text-center">
                        {isRevoked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 border border-slate-200">
                            <XCircle className="h-3 w-3" /> Đã thu hồi
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" /> Có hiệu lực
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Xem chi tiết lô"
                            aria-label="Xem chi tiết lô"
                            onClick={() => void handleViewBatchDetails(batch.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Xuất Excel lô"
                            aria-label="Xuất Excel lô"
                            onClick={() => void handleExportBatch(batch)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] text-[#1D6FC2] hover:bg-[#E1EDF9] transition cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {!isRevoked && canImport && (
                            <button
                              type="button"
                              title="Thu hồi lô"
                              aria-label="Thu hồi lô"
                              onClick={() => {
                                setRevokingBatch(batch);
                                setRevokeReason('');
                                setRevokeError('');
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition cursor-pointer"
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
          </div>
        )}
      </section>

      {selectedBatchDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Chi tiết lô căn cứ: {selectedBatchDetails.id}
                </h3>
                <p className="text-xs text-slate-500">
                  Loại: {selectedBatchDetails.type} · {selectedBatchDetails.validRows ?? selectedBatchDetails.recordCount ?? 0} bản ghi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBatchDetails(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Nguồn dữ liệu:</span>
                  <span className="font-semibold text-slate-800">{selectedBatchDetails.source || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Người nhập:</span>
                  <span className="font-semibold text-slate-800">
                    {selectedBatchDetails.creator?.fullName || selectedBatchDetails.importedBy?.fullName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Ngày nhập:</span>
                  <span className="font-semibold text-slate-800">
                    {new Date(selectedBatchDetails.createdAt).toLocaleString('vi-VN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Trạng thái:</span>
                  <span className="font-semibold text-slate-800">{selectedBatchDetails.status}</span>
                </div>
              </div>

              {selectedBatchDetails.status === 'REVOKED' && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 space-y-1 text-rose-800">
                  <div className="font-semibold">Lô đã bị thu hồi:</div>
                  <div>Lý do: {selectedBatchDetails.revokeReason || '—'}</div>
                  <div className="text-[11px] text-rose-600">
                    Thu hồi lúc: {selectedBatchDetails.revokedAt ? new Date(selectedBatchDetails.revokedAt).toLocaleString('vi-VN') : '—'}
                  </div>
                </div>
              )}

              {(() => {
                const detailRecords = extractBatchRecords(selectedBatchDetails);
                return Array.isArray(detailRecords) && detailRecords.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-60">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-2">MSSV</th>
                          <th className="px-2.5 py-2">Họ tên</th>
                          <th className="px-2.5 py-2">Lớp</th>
                          <th className="px-2.5 py-2">Tiêu chí</th>
                          <th className="px-2.5 py-2">Tổ chức / Nội dung</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailRecords.slice(0, 100).map((r: any) => (
                          <tr key={r.id}>
                            <td className="px-2.5 py-1.5 font-mono font-semibold">{r.student?.studentCode || '—'}</td>
                            <td className="px-2.5 py-1.5">{r.student?.fullName || '—'}</td>
                            <td className="px-2.5 py-1.5 text-slate-600">{r.student?.class?.name || r.student?.class?.code || '—'}</td>
                            <td className="px-2.5 py-1.5 font-semibold text-[#1D6FC2]">
                              {r.criterionCode ? `TC${r.criterionCode}` : '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-600">
                              {r.organizationName ? `${r.organizationName} (${r.roleTitle || 'Thành viên'})` : r.source || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null;
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void handleExportBatch(selectedBatchDetails)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] text-xs font-semibold text-[#1D6FC2] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Xuất Excel
              </button>
              <button
                type="button"
                onClick={() => setSelectedBatchDetails(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {revokingBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
              <AlertCircle className="h-5 w-5" />
              Xác nhận thu hồi lô căn cứ
            </div>
            <p className="text-xs text-slate-600">
              Hành động này sẽ vô hiệu hóa toàn bộ các căn cứ trong lô{' '}
              <strong className="font-mono text-slate-900">{revokingBatch.id.substring(0, 8)}…</strong> và tự động tính toán lại điểm gợi ý của các sinh viên liên quan.
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-800 block">
                Lý do thu hồi (Tối thiểu 5 ký tự) *
              </label>
              <textarea
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Ví dụ: Nhầm lẫn file điểm rèn luyện của học kỳ trước..."
                rows={3}
                className="w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>

            {revokeError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-800">
                {revokeError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isRevoking}
                onClick={() => setRevokingBatch(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isRevoking || revokeReason.trim().length < 5}
                onClick={() => void handleConfirmRevoke()}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                {isRevoking ? 'Đang thu hồi...' : 'Xác nhận thu hồi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
