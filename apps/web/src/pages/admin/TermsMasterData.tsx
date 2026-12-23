import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Term } from '../../types';
import { apiClient } from '../../lib/apiClient';
import { DeadlineExtensionsDialog } from '../../components/admin/DeadlineExtensionsDialog';
import {
  CreateTermModal,
  CreateTermPayload,
  EditTermDeadlinesModal,
  UpdateTermDeadlinesPayload,
} from '../../components/admin/TermFormModals';
import { toast } from '../../components/ui/Toast';
import {
  Plus,
  Lock,
  Unlock,
  Edit2,
  ShieldAlert,
  Clock,
  ExternalLink,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';

export const TermsMasterData: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightTermId = searchParams.get('termId') || '';
  const { refreshTerms } = useAuth();
  const [terms, setTerms] = useState<Array<Term & { rubricVersions?: Array<{ id: string; version: number; status: string }> }>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [extensionTerm, setExtensionTerm] = useState<Term | null>(null);
  const activeTab = 'TERMS';

  // Load master data
  const loadTerms = async () => {
    try {
      setIsLoading(true);
      const data = await refreshTerms();
      setTerms(data as Array<Term & { rubricVersions?: Array<{ id: string; version: number; status: string }> }>);
    } catch (err) {
      console.error('Lỗi tải danh sách học kỳ', err);
    } finally {
      setIsLoading(false);
    }
  };


  useEffect(() => {
    loadTerms();
  }, []);

  // Format ngày tháng sạch sẽ
  const formatDate = (isoString?: string) => {
    if (!isoString) return '—';
    const d = new Date(isoString);
    const day = d.getDate().toString().padStart(2, '0');
    const month = (d.getMonth() + 1).toString().padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // Xác định trạng thái tự động theo thời gian thực
  const getStatusBadge = (term: Term) => {
    if (term.status === 'CLOSED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600">
          <Lock className="w-3 h-3 text-slate-400" />
          <span>Đã chốt sổ</span>
        </span>
      );
    }

    if (term.status === 'UPCOMING') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-700">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          <span>Sắp diễn ra</span>
        </span>
      );
    }

    if (term.status === 'REVIEWING') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
          <span>{term.correctionOnly ? 'Đang đính chính' : 'Đã công bố tạm'}</span>
        </span>
      );
    }

    const now = new Date();
    const subDeadline = term.submissionDeadline ? new Date(term.submissionDeadline) : null;
    const revDeadline = term.reviewDeadline ? new Date(term.reviewDeadline) : null;
    const appDeadline = term.appealDeadline ? new Date(term.appealDeadline) : null;

    if (subDeadline && now <= subDeadline) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>Đang mở nộp</span>
        </span>
      );
    }

    if (revDeadline && now <= revDeadline) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
          <span>Đang chấm duyệt</span>
        </span>
      );
    }

    if (appDeadline && now <= appDeadline) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-50 text-indigo-700">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
          <span>Chờ công bố</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-50 text-rose-700">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        <span>Quá hạn công bố</span>
      </span>
    );
  };

  // Modal Tạo kỳ mới
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleCreateTerm = async (payload: CreateTermPayload) => {
    try {
      setIsSubmitting(true);
      await apiClient.createTerm(payload);
      setShowCreateModal(false);
      await loadTerms();
      toast.success(`Đã tạo ${payload.name} ở trạng thái Sắp diễn ra. Có thể mở kỳ khi sẵn sàng.`);
    } catch (err: any) {
      console.error('Lỗi tạo kỳ', err);
      toast.error(err.response?.data?.message || 'Không thể tạo kỳ đánh giá.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Modal Sửa hạn
  const [editingTerm, setEditingTerm] = useState<Term | null>(null);
  const [isUpdatingDeadline, setIsUpdatingDeadline] = useState(false);

  const handleSaveDeadlines = async (payload: UpdateTermDeadlinesPayload) => {
    if (!editingTerm) return;
    try {
      setIsUpdatingDeadline(true);
      await apiClient.updateTerm(editingTerm.id, payload);
      setEditingTerm(null);
      await loadTerms();
      toast.success('Đã cập nhật mốc thời gian kỳ đánh giá.');
    } catch (err: any) {
      console.error('Lỗi gia hạn kỳ', err);
      toast.error(err.response?.data?.message || 'Không thể cập nhật mốc thời gian.');
    } finally {
      setIsUpdatingDeadline(false);
    }
  };

  // Modal Chốt sổ
  const [closingTerm, setClosingTerm] = useState<Term | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [closePolicy, setClosePolicy] = useState<{ canClose: boolean; closeBlockers: string[] } | null>(null);
  const [closePolicyError, setClosePolicyError] = useState('');
  const [policyReload, setPolicyReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setClosePolicy(null);
    setClosePolicyError('');
    if (!closingTerm?.workflowEnabled) return;
    apiClient.getPublicationConditions(closingTerm.id).then(policy => {
      if (!cancelled) setClosePolicy(policy);
    }).catch(() => {
      if (!cancelled) setClosePolicyError('Không tải được điều kiện chốt kỳ. Vui lòng thử lại.');
    });
    return () => { cancelled = true; };
  }, [closingTerm?.id, policyReload]);

  const handleConfirmClose = async () => {
    if (!closingTerm) return;
    if (closingTerm.workflowEnabled && !closePolicy?.canClose) return;
    try {
      setIsClosing(true);
      if (closingTerm.workflowEnabled) await apiClient.closeWorkflowTerm(closingTerm.id);
      else await apiClient.closeTerm(closingTerm.id);
      setClosingTerm(null);
      await loadTerms();
    } catch (err: any) {
      console.error('Lỗi chốt sổ kỳ', err);
      toast.error(err.response?.data?.message || 'Không thể chốt sổ kỳ đánh giá.');
    } finally {
      setIsClosing(false);
    }
  };

  const handleActivateTerm = async (term: Term & { rubricVersions?: Array<{ id: string; version: number; status: string }> }) => {
    try {
      const published = term.rubricVersions?.find(version => version.status === 'PUBLISHED');
      const pending = term.rubricVersions?.some(version => version.status === 'DRAFT');
      if (published && pending) {
        if (!window.confirm(`Mở kỳ bằng bộ tiêu chí đã ban hành v${published.version}? Bản nháp sẽ được giữ để tra cứu.`)) return;
      } else if (!window.confirm(`Xác nhận mở kỳ "${term.name}" để bắt đầu nhận phiếu sinh viên?`)) {
        return;
      }
      await apiClient.activateTerm(term.id, pending ? published?.id : undefined);
      await loadTerms();
      toast.success(`Đã mở kỳ ${term.name}.`);
    } catch (err: any) {
      const message = err.response?.data?.error?.message || err.response?.data?.message || 'Chưa thể mở kỳ.';
      if (err.response?.data?.error?.code === 'TERM_RUBRIC_CONFIRMATION_REQUIRED') await loadTerms();
      if (message.includes('ban hành bộ tiêu chí')) navigate('/admin/criteria');
      toast.error(message);
    }
  };

  // Modal Mở lại kỳ
  const [reopeningTerm, setReopeningTerm] = useState<Term | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [isReopening, setIsReopening] = useState(false);

  // Menu thao tác gọn theo từng dòng
  const [openActionMenu, setOpenActionMenu] = useState<{
    term: Term & { rubricVersions?: Array<{ id: string; version: number; status: string }> };
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openActionMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (actionMenuRef.current?.contains(target)) return;
      if (target?.closest('[data-term-action-trigger="true"]')) return;
      setOpenActionMenu(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenActionMenu(null);
    };
    const handleScrollOrResize = () => setOpenActionMenu(null);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openActionMenu]);

  const toggleRowActionMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    term: Term & { rubricVersions?: Array<{ id: string; version: number; status: string }> }
  ) => {
    if (openActionMenu?.term.id === term.id) {
      setOpenActionMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 240 && rect.top > 240;
    setOpenActionMenu({
      term,
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUp,
    });
  };

  const handleConfirmReopen = async () => {
    if (!reopeningTerm || !reopenReason.trim()) return;
    try {
      setIsReopening(true);
      await apiClient.reopenTerm(reopeningTerm.id, reopenReason.trim());
      setReopeningTerm(null);
      await loadTerms();
      toast.success('Đã mở kỳ để đính chính kết quả.');
    } catch (err: any) {
      console.error('Lỗi mở lại kỳ', err);
      toast.error(err.response?.data?.error?.message || err.response?.data?.message || 'Không thể mở lại kỳ đánh giá.');
    } finally {
      setIsReopening(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">Kỳ đánh giá</h1>
        </div>

        <button
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs rounded-lg transition shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tạo kỳ mới</span>
        </button>
      </div>

      {terms.some((t) => t.correctionOnly) && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <strong>Lưu ý đính chính:</strong> Kỳ{' '}
          <span className="font-semibold">
            {terms
              .filter((t) => t.correctionOnly)
              .map((t) => t.name)
              .join(', ')}
          </span>{' '}
          đang ở chế độ <strong>Mở lại đính chính</strong> (không giới hạn thời gian) — hãy bấm <strong>Chốt kỳ</strong> sau khi hoàn tất công bố lại.
        </div>
      )}

      {/* Content TERMS */}
      {activeTab === 'TERMS' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">Đang tải dữ liệu...</div>
          ) : terms.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">Chưa có kỳ đánh giá nào.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Tên kỳ học</th>
                    <th className="py-3 px-4">Hạn nộp (SV)</th>
                    <th className="py-3 px-4">Hạn duyệt (CB)</th>
                    <th className="py-3 px-4">Hạn phúc khảo</th>
                    <th className="py-3 px-4">Trạng thái kỳ</th>
                    <th className="py-3 px-4">Bộ tiêu chí</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {terms.map((t) => {
                    const isClosed = t.status === 'CLOSED';
                    const rubricStatus = t.rubricVersions?.some((version) => version.status === 'PUBLISHED')
                      ? 'PUBLISHED'
                      : t.rubricVersions?.some((version) => version.status === 'DRAFT') ? 'DRAFT' : 'NONE';
                    return (
                      <tr
                        key={t.id}
                        className={`transition ${
                          highlightTermId === t.id ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-300' : 'hover:bg-slate-50/60'
                        }`}
                      >
                        {/* Tên kỳ */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{t.name}</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">{t.code}</div>
                        </td>

                        {/* Hạn nộp */}
                        <td className="py-3 px-4 text-slate-600">
                          {formatDate(t.submissionDeadline)}
                        </td>

                        {/* Hạn duyệt */}
                        <td className="py-3 px-4 text-slate-600">
                          {formatDate(t.reviewDeadline)}
                        </td>

                        {/* Hạn phúc khảo */}
                        <td className="py-3 px-4 text-slate-600">
                          {formatDate(t.appealDeadline)}
                        </td>

                        {/* Trạng thái */}
                        <td className="py-3 px-4">
                          {getStatusBadge(t)}
                        </td>

                        <td className="py-3 px-4">
                          <div className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${rubricStatus === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-700' : rubricStatus === 'DRAFT' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                            {rubricStatus === 'PUBLISHED' ? 'Đã ban hành' : rubricStatus === 'DRAFT' ? 'Bản nháp' : 'Chưa thiết lập'}
                          </div>
                          <button onClick={() => navigate(`/admin/criteria?termId=${encodeURIComponent(t.id)}`)} className="ml-2 text-[11px] font-semibold text-blue-700 hover:underline">
                            {rubricStatus === 'PUBLISHED' ? 'Xem' : 'Thiết lập'}
                          </button>
                        </td>

                        {/* Thao tác gọn bằng menu */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {(() => {
                            const hasAnyAction =
                              (!isClosed && !t.correctionOnly) ||
                              t.status === 'UPCOMING' ||
                              (!isClosed && t.status === 'REVIEWING') ||
                              t.workflowEnabled;
                            if (!hasAnyAction) {
                              return <span className="text-[11px] font-medium text-slate-400">Chỉ xem</span>;
                            }
                            const isOpen = openActionMenu?.term.id === t.id;
                            return (
                              <button
                                type="button"
                                data-term-action-trigger="true"
                                onClick={(e) => toggleRowActionMenu(e, t)}
                                aria-expanded={isOpen}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  isOpen
                                    ? 'border-blue-300 bg-blue-50 text-[#1D6FC2]'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <span>Thao tác</span>
                                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                              </button>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Dropdown Menu Thao tác */}
      {openActionMenu && (() => {
        const t = openActionMenu.term;
        const isClosed = t.status === 'CLOSED';
        return (
          <div
            ref={actionMenuRef}
            style={{
              top: openActionMenu.top,
              right: openActionMenu.right,
              transform: openActionMenu.openUp ? 'translateY(-100%)' : undefined,
            }}
            className="fixed z-50 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5"
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1 truncate">
              {t.name}
            </div>

            {!isClosed && !t.correctionOnly && (
              <>
                <button
                  type="button"
                  onClick={() => { setOpenActionMenu(null); setEditingTerm(t); }}
                  className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 transition"
                >
                  <Edit2 className="w-3.5 h-3.5 text-slate-600 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-slate-800">Sửa hạn chung</div>
                    <div className="text-[11px] text-slate-500">Điều chỉnh hạn nộp, duyệt, phúc khảo</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => { setOpenActionMenu(null); setExtensionTerm(t); }}
                  className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-indigo-50/70 transition"
                >
                  <Clock className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-indigo-700">Gia hạn riêng</div>
                    <div className="text-[11px] text-slate-500">Gia hạn cho SV hoặc lớp</div>
                  </div>
                </button>
              </>
            )}

            {t.status === 'UPCOMING' && (
              <button
                type="button"
                onClick={() => { setOpenActionMenu(null); handleActivateTerm(t); }}
                className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-emerald-50/80 transition"
              >
                <Unlock className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-emerald-700">Mở kỳ đánh giá</div>
                  <div className="text-[11px] text-slate-500">Cho phép sinh viên bắt đầu nộp phiếu</div>
                </div>
              </button>
            )}

            {!isClosed && t.status === 'REVIEWING' && (
              <button
                type="button"
                onClick={() => { setOpenActionMenu(null); setClosingTerm(t); }}
                className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-rose-50/80 transition"
              >
                <Lock className="w-3.5 h-3.5 text-rose-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-rose-700">Chốt sổ toàn kỳ</div>
                  <div className="text-[11px] text-slate-500">Khóa chính thức kết quả của kỳ</div>
                </div>
              </button>
            )}

            {t.workflowEnabled && t.status !== 'UPCOMING' && (
              <button
                type="button"
                onClick={() => { setOpenActionMenu(null); navigate('/admin/results?termId=' + t.id); }}
                className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-blue-50/80 transition"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#1D6FC2] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-[#1D6FC2]">Tiếp nhận & Công bố</div>
                  <div className="text-[11px] text-slate-500">Đi tới bảng tiếp nhận kết quả</div>
                </div>
              </button>
            )}

            {isClosed && t.workflowEnabled && (
              <button
                type="button"
                onClick={() => { setOpenActionMenu(null); setReopenReason(''); setReopeningTerm(t); }}
                className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-amber-50/80 transition"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-amber-800">Mở lại đính chính</div>
                  <div className="text-[11px] text-slate-500">Mở lại kỳ đã chốt để chỉnh sửa</div>
                </div>
              </button>
            )}
          </div>
        );
      })()}

      {/* Modal Tạo kỳ mới & Điều chỉnh hạn */}
      {extensionTerm && <DeadlineExtensionsDialog term={extensionTerm} onClose={() => setExtensionTerm(null)} />}
      {showCreateModal && (
        <CreateTermModal
          terms={terms}
          isSubmitting={isSubmitting}
          onClose={() => setShowCreateModal(false)}
          onSubmit={handleCreateTerm}
        />
      )}
      {editingTerm && (
        <EditTermDeadlinesModal
          term={editingTerm}
          isUpdating={isUpdatingDeadline}
          onClose={() => setEditingTerm(null)}
          onSubmit={handleSaveDeadlines}
        />
      )}

      {/* Modal Chốt sổ */}
      {closingTerm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-slate-100 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-rose-50 text-rose-600 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 text-sm">Chốt Sổ Kỳ Đánh Giá?</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Kỳ <strong>{closingTerm.name}</strong> sẽ được chốt chính thức và khóa thay đổi kết quả.
                </p>
              </div>
            </div>

            {closingTerm.workflowEnabled && <div className="text-xs" role="status">
              {closePolicyError ? <p role="alert">{closePolicyError} <button onClick={() => setPolicyReload(n => n + 1)} className="underline">Thử lại</button></p> : !closePolicy ? 'Đang kiểm tra điều kiện chốt kỳ…' : closePolicy.canClose ? 'Kỳ đánh giá đủ điều kiện chốt.' : <ul className="list-disc pl-4 text-amber-800">{closePolicy.closeBlockers.map(reason => <li key={reason}>{reason}</li>)}</ul>}
            </div>}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setClosingTerm(null)}
                disabled={isClosing}
                className="px-3 py-1.5 border border-slate-200 text-slate-600 font-medium rounded-lg hover:bg-slate-50 transition"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmClose}
                disabled={isClosing || Boolean(closingTerm.workflowEnabled && !closePolicy?.canClose)}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-medium rounded-lg transition"
              >
                {isClosing ? 'Đang chốt...' : 'Xác nhận Chốt sổ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Mở lại kỳ */}
      {reopeningTerm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-slate-100 space-y-3.5">
            <div>
              <h3 className="font-semibold text-slate-900 text-sm">Mở lại để đính chính</h3>
              <p className="text-xs text-slate-500 mt-0.5">{reopeningTerm.name}</p>
              <p className="mt-2 text-xs text-amber-800">Chỉ cho phép hiệu chỉnh kết quả đã công bố. Sinh viên không thể nộp phiếu hoặc gửi phúc khảo mới. Hãy chốt lại kỳ sau khi hoàn tất.</p>
            </div>

            <div className="text-xs space-y-1.5">
              <label className="block font-medium text-slate-700">Lý do mở lại (Ghi vào Audit Log) *</label>
              <textarea
                rows={2}
                maxLength={2000} value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Nhập lý do..."
                className="w-full p-2 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setReopeningTerm(null)}
                disabled={isReopening}
                className="px-3 py-1.5 border border-slate-200 text-slate-600 font-medium rounded-lg hover:bg-slate-50 transition"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmReopen}
                disabled={isReopening || !reopenReason.trim()}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition disabled:opacity-50"
              >
                {isReopening ? 'Đang mở...' : 'Mở để đính chính'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
