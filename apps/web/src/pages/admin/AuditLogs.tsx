import React, { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient';
import { Shield, Search, Filter, Lock, Eye, FileCode, CheckCircle2, X, RefreshCw, Clock, Globe } from 'lucide-react';

interface AuditLogItem {
  id: string;
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue: any;
  newValue: any;
  ipAddress: string | null;
  createdAt: string;
  user?: {
    id: string;
    fullName: string;
    email: string;
    role: string;
  };
}

export const AuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error,setError] = useState('');

  // Filters
  const [filterAction, setFilterAction] = useState<string>('ALL');
  const [filterEntityType, setFilterEntityType] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Detail Modal
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const loadAuditLogs = async () => {
    try {
      setIsLoading(true); setError('');
      const res = await apiClient.getAuditLogs({
        action: filterAction !== 'ALL' ? filterAction : undefined,
        entityType: filterEntityType !== 'ALL' ? filterEntityType : undefined,
        page,
        pageSize,
        search: searchQuery || undefined,
      });
      setLogs(res.items || []);
      setTotalCount(res.total || 0);
    } catch (err) {
      setError('Không tải được nhật ký. Vui lòng thử lại.'); setLogs([]); setTotalCount(0);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAuditLogs();
  }, [filterAction, filterEntityType, page, searchQuery]);

  const filteredLogs = logs;

  return (
    <div className="space-y-4 pb-10">
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}

      {/* Filters & Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Action Filter */}
          <select
            value={filterAction}
            onChange={(e) => {
              setFilterAction(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1D6FC2]"
          >
            <option value="ALL">Tất cả hành động</option>
            <option value="EVIDENCE_APPROVED">Duyệt minh chứng</option>
            <option value="EVIDENCE_REJECTED">Từ chối minh chứng</option>
            <option value="CRITERION_SCORE_ADJUSTED">Điều chỉnh điểm</option>
            <option value="LOGIN">Đăng nhập (LOGIN)</option>
            <option value="TERM_RUBRIC_UPDATED">Sửa rubric nháp</option>
            <option value="FACULTY_RESULT_SENT">Khoa gửi CTSV</option>
            <option value="PROVISIONAL_RESULTS_PUBLISHED">Công bố kết quả</option>
            <option value="TERM_REOPENED">Mở lại để đính chính</option>
            <option value="TERM_FINALIZED">Chốt kỳ</option>
            <option value="USER_UPDATED">Cập nhật tài khoản</option>
          </select>

          {/* Entity Filter */}
          <select
            value={filterEntityType}
            onChange={(e) => {
              setFilterEntityType(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="ALL">Tất cả đối tượng</option>
            <option value="Evidence">Hồ sơ minh chứng (Evidence)</option>
            <option value="Review">Đánh giá (Review)</option>
            <option value="User">Người dùng (User)</option>
            <option value="Criterion">Tiêu chí (Criterion)</option>
            <option value="Term">Học kỳ (Term)</option>
            <option value="AssessmentWorkflow">Bàn giao & công bố</option>
            <option value="CriterionAssessment">Đánh giá tiêu chí</option>
            <option value="RubricVersion">Rubric của kỳ</option>
          </select>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              placeholder="Tìm người thực hiện, IP, ID..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 bg-slate-50 rounded-lg focus:bg-white focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition"
            />
          </div>
          <button
            onClick={loadAuditLogs}
            disabled={isLoading}
            title="Làm mới nhật ký"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 border border-slate-200 bg-white rounded-lg transition shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* 3. Audit Logs Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[760px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Hành vi</th>
                <th className="py-3 px-4">Đối tượng</th>
                <th className="py-3 px-4">Địa chỉ IP</th>
                <th className="py-3 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                    Đang tải nhật ký kiểm toán...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                    Không có bản ghi nhật ký kiểm toán nào.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('vi-VN')}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-slate-900 block">
                        {log.user?.fullName || 'Hệ thống'}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {log.user?.email || `User ID: ${log.userId.slice(0, 8)}...`}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                          /APPROVE|PUBLISH|ACCEPT|CREATE|CONFIRM|RESTORE/i.test(log.action)
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : /REJECT|REVOKE|EXCLUDE|DELETE|FAIL|INVALID/i.test(log.action)
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : /LOGIN|LOGOUT|PASSWORD/i.test(log.action)
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-slate-800 block">{log.entityType}</span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {log.entityId ? `ID: ${log.entityId.slice(0, 8)}...` : '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                      {log.ipAddress || '127.0.0.1'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        title="Xem JSON chi tiết"
                        aria-label="Xem JSON"
                        onClick={() => setSelectedLog(log)}
                        className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition inline-flex items-center justify-center"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Modal Chi tiết JSON Diff */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-sm">
                Chi tiết Bản ghi Kiểm toán ({selectedLog.action})
              </h3>
              <button
                onClick={() => setSelectedLog(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-100">
                <div>
                  <span className="text-slate-400 text-[10px] block">Người thực hiện:</span>
                  <span className="font-bold text-slate-800">{selectedLog.user?.fullName || selectedLog.userId}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Thời gian:</span>
                  <span className="font-mono text-slate-700">{new Date(selectedLog.createdAt).toLocaleString('vi-VN')}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Hành vi:</span>
                  <span className="font-mono font-bold text-blue-700">{selectedLog.action}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Đối tượng:</span>
                  <span className="font-semibold text-slate-800">{selectedLog.entityType} ({selectedLog.entityId})</span>
                </div>
              </div>

              {selectedLog.oldValue && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Dữ liệu trước thay đổi (Old Value):</span>
                  <pre className="p-3 bg-slate-900 text-slate-100 rounded-xl text-[11px] font-mono overflow-x-auto max-h-36">
                    {JSON.stringify(selectedLog.oldValue, null, 2)}
                  </pre>
                </div>
              )}

              {selectedLog.newValue && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Dữ liệu mới cập nhật (New Value):</span>
                  <pre className="p-3 bg-slate-900 text-emerald-400 rounded-xl text-[11px] font-mono overflow-x-auto max-h-36">
                    {JSON.stringify(selectedLog.newValue, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                onClick={() => setSelectedLog(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
