import React, { useEffect, useState } from 'react';
import { Download, Loader2, RotateCcw, X } from 'lucide-react';
import { apiClient } from '../../../lib/apiClient';
import type { GroundingImportBatch } from '../../../types';
import { toast } from '../../../components/ui/Toast';
import { exportBatchDetailsExcel } from './clubUtils';

export const ClubHistoryModal: React.FC<{
  termId: string;
  canImport: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}> = ({ termId, canImport, onChanged, onClose }) => {
  const [batches, setBatches] = useState<GroundingImportBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [revokingBatch, setRevokingBatch] = useState<GroundingImportBatch | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  const loadBatches = async () => {
    if (!termId) return;
    setLoading(true);
    try {
      const data = await apiClient.listGroundingBatches(termId);
      setBatches((data || []).filter((b) => b.type === 'CLUB_LEADERSHIP' && !b.facultyId));
    } catch {
      toast.error('Không tải được lịch sử lô nhập.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBatches();
  }, [termId]);

  const handleExport = async (batch: GroundingImportBatch) => {
    try {
      const details = await apiClient.getGroundingBatch(batch.id);
      if (!exportBatchDetailsExcel(batch, details)) {
        toast.error('Lô này chưa có bản ghi chi tiết.');
      }
    } catch {
      toast.error('Không thể xuất dữ liệu lô này.');
    }
  };

  const handleRevoke = async () => {
    if (!revokingBatch || revokeReason.trim().length < 5 || revoking) return;
    setRevoking(true);
    try {
      await apiClient.revokeGroundingBatch(revokingBatch.id, { reason: revokeReason.trim() });
      toast.success('Đã thu hồi lô nhập CLB.');
      setRevokingBatch(null);
      setRevokeReason('');
      await Promise.all([loadBatches(), onChanged()]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể thu hồi lô này.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
        <div className="bg-white rounded-xl max-w-3xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900">Lịch sử các lô nhập CLB</h3>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-[#1D6FC2]" />
                Đang tải lịch sử...
              </div>
            ) : batches.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Chưa có lô nhập CLB nào trong kỳ này.</div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Nguồn / File</th>
                    <th className="px-3 py-2 text-center">Số dòng</th>
                    <th className="px-3 py-2">Ngày nhập</th>
                    <th className="px-3 py-2 text-center">Trạng thái</th>
                    <th className="px-3 py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{b.source || 'File Excel'}</td>
                      <td className="px-3 py-2.5 text-center font-bold">{b.validRows ?? b.recordCount ?? 0}</td>
                      <td className="px-3 py-2.5 text-slate-500">{new Date(b.createdAt).toLocaleString('vi-VN')}</td>
                      <td className="px-3 py-2.5 text-center">
                        {b.status === 'REVOKED' ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Đã thu hồi
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            Có hiệu lực
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Xuất Excel lô"
                            onClick={() => void handleExport(b)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#C2DBF2] bg-[#F0F6FC] text-[#1D6FC2]"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {b.status !== 'REVOKED' && canImport && (
                            <button
                              type="button"
                              title="Thu hồi cả lô"
                              onClick={() => {
                                setRevokingBatch(b);
                                setRevokeReason('');
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {revokingBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-3">
            <h4 className="text-sm font-bold text-rose-700">Thu hồi lô {revokingBatch.source}</h4>
            <textarea
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Nhập lý do thu hồi (tối thiểu 5 ký tự)..."
              className="w-full rounded-lg border border-slate-200 p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokingBatch(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={revoking || revokeReason.trim().length < 5}
                onClick={handleRevoke}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-xs font-semibold text-white disabled:opacity-40"
              >
                {revoking ? 'Đang thu hồi...' : 'Xác nhận thu hồi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
