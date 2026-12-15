import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Term } from '../../types';
import { apiClient } from '../../lib/apiClient';
import { DeadlineExtensionsDialog } from '../../components/admin/DeadlineExtensionsDialog';
import { toast } from '../../components/ui/Toast';
import {
  Plus,
  Lock,
  Unlock,
  Building,
  GraduationCap,
  X,
  Calendar,
  Edit2,
  ShieldAlert,
  Clock,
  ExternalLink,
  RotateCcw,
} from 'lucide-react';

export const TermsMasterData: React.FC = () => {
  const navigate = useNavigate();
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
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formSubmissionDeadline, setFormSubmissionDeadline] = useState('');
  const [formReviewDeadline, setFormReviewDeadline] = useState('');
  const [formAppealDeadline, setFormAppealDeadline] = useState('');
  const [rubricSourceType, setRubricSourceType] = useState<'DEFAULT' | 'TERM'>('DEFAULT');
  const [sourceTermId, setSourceTermId] = useState('');
  const [formEvidenceBasisWorkflowEnabled, setFormEvidenceBasisWorkflowEnabled] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const initDefaultDates = () => {
    const today = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const start = new Date(today);
    const sub = new Date(today);
    sub.setDate(sub.getDate() + 30);
    const rev = new Date(sub);
    rev.setDate(rev.getDate() + 15);
    const app = new Date(rev);
    app.setDate(app.getDate() + 10);

    setFormStartDate(toYMD(start));
    setFormSubmissionDeadline(toYMD(sub));
    setFormReviewDeadline(toYMD(rev));
    setFormAppealDeadline(toYMD(app));
  };

  const handleOpenCreateModal = () => {
    setFormName('');
    setFormCode('');
    setRubricSourceType('DEFAULT');
    setSourceTermId('');
    setFormEvidenceBasisWorkflowEnabled(true);
    initDefaultDates();
    setShowCreateModal(true);
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formCode.trim()) {
      toast.error('Vui lòng nhập tên và mã kỳ');
      return;
    }
    try {
      setIsSubmitting(true);
      await apiClient.createTerm({
        name: formName.trim(),
        code: formCode.trim().toUpperCase(),
        startDate: new Date(formStartDate).toISOString(),
        endDate: new Date(formAppealDeadline).toISOString(),
        submissionDeadline: new Date(formSubmissionDeadline).toISOString(),
        reviewDeadline: new Date(formReviewDeadline).toISOString(),
        appealDeadline: new Date(formAppealDeadline).toISOString(),
        status: 'UPCOMING',
        rubricSourceType,
        sourceTermId: rubricSourceType === 'TERM' ? sourceTermId : undefined,
        evidenceBasisWorkflowEnabled: formEvidenceBasisWorkflowEnabled,
      });
      setShowCreateModal(false);
      await loadTerms();
      toast.success('Đã tạo kỳ ở trạng thái Sắp diễn ra với bộ tiêu chí đã ban hành. Có thể mở kỳ khi sẵn sàng.');
      navigate('/admin/criteria');
    } catch (err: any) {
      console.error('Lỗi tạo kỳ', err);
      toast.error(err.response?.data?.message || 'Không thể tạo kỳ đánh giá.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Modal Sửa hạn
  const [editingTerm, setEditingTerm] = useState<Term | null>(null);
  const [editSubmissionDeadline, setEditSubmissionDeadline] = useState('');
  const [editReviewDeadline, setEditReviewDeadline] = useState('');
  const [editAppealDeadline, setEditAppealDeadline] = useState('');
  const [editEvidenceBasisWorkflowEnabled, setEditEvidenceBasisWorkflowEnabled] = useState(false);
  const [isUpdatingDeadline, setIsUpdatingDeadline] = useState(false);

  const handleOpenEditModal = (t: Term) => {
    setEditingTerm(t);
    const toYMD = (iso?: string) => {
      if (!iso) return '';
      const d = new Date(iso);
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    setEditSubmissionDeadline(toYMD(t.submissionDeadline));
    setEditReviewDeadline(toYMD(t.reviewDeadline));
    setEditAppealDeadline(toYMD(t.appealDeadline));
    setEditEvidenceBasisWorkflowEnabled(t.evidenceBasisWorkflowEnabled ?? false);
  };

  const handleSaveDeadlines = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTerm) return;
    try {
      setIsUpdatingDeadline(true);
      await apiClient.updateTerm(editingTerm.id, {
        submissionDeadline: editSubmissionDeadline ? new Date(editSubmissionDeadline).toISOString() : undefined,
        reviewDeadline: editReviewDeadline ? new Date(editReviewDeadline).toISOString() : undefined,
        appealDeadline: editAppealDeadline ? new Date(editAppealDeadline).toISOString() : undefined,
        evidenceBasisWorkflowEnabled: editEvidenceBasisWorkflowEnabled,
      });
      setEditingTerm(null);
      await loadTerms();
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
      if (published && pending && !window.confirm(`Mở kỳ bằng bộ tiêu chí đã ban hành v${published.version}? Bản nháp sẽ được giữ để tra cứu.`)) return;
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
          onClick={handleOpenCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs rounded-lg transition shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tạo kỳ mới</span>
        </button>
      </div>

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
                      <tr key={t.id} className="hover:bg-slate-50/60 transition">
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

                        {/* Thao tác (Icon gọn 1 hàng) */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isClosed || t.correctionOnly}
                              onClick={() => handleOpenEditModal(t)}
                              title="Sửa hạn"
                              aria-label="Sửa hạn"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#1D6FC2] hover:border-blue-300 hover:bg-blue-50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>

                            {!isClosed && !t.correctionOnly && (
                              <button
                                type="button"
                                onClick={() => setExtensionTerm(t)}
                                title="Ngoại lệ / Gia hạn riêng"
                                aria-label="Ngoại lệ"
                                className="p-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 transition"
                              >
                                <Clock className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {t.status === 'UPCOMING' && (
                              <button
                                type="button"
                                onClick={() => handleActivateTerm(t)}
                                title="Mở kỳ"
                                aria-label="Mở kỳ"
                                className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {!isClosed && t.status === 'REVIEWING' && (
                              <button
                                type="button"
                                onClick={() => setClosingTerm(t)}
                                title="Chốt chính thức"
                                aria-label="Chốt chính thức"
                                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {t.workflowEnabled && t.status !== 'UPCOMING' && (
                              <button
                                type="button"
                                onClick={() => navigate('/admin/results?termId=' + t.id)}
                                title="Tiếp nhận & công bố"
                                aria-label="Tiếp nhận & công bố"
                                className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {isClosed && t.workflowEnabled && (
                              <button
                                type="button"
                                onClick={() => { setReopenReason(''); setReopeningTerm(t); }}
                                title="Mở lại để đính chính"
                                aria-label="Mở lại để đính chính"
                                className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {t.correctionOnly && (
                              <span title="Chỉ hiệu chỉnh" className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                                Hiệu chỉnh
                              </span>
                            )}
                            {isClosed && !t.workflowEnabled && (
                              <span title="Chỉ xem" className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-medium text-slate-500">
                                Chỉ xem
                              </span>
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
        </div>
      )}

      {/* Modal Tạo kỳ mới */}
      {extensionTerm && <DeadlineExtensionsDialog term={extensionTerm} onClose={() => setExtensionTerm(null)} />}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-slate-900 text-sm">Tạo Kỳ Đánh Giá Mới</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTerm} className="py-3.5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tên kỳ học *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: Học kỳ 2 (2026-2027)"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Mã kỳ (Code) *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: 2026_2"
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  className="w-full px-3 py-1.5 font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Nguồn bộ tiêu chí *</label>
                <select value={rubricSourceType} onChange={(event) => setRubricSourceType(event.target.value as 'DEFAULT' | 'TERM')} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                  <option value="DEFAULT">Bộ chuẩn hiện tại (khuyến nghị)</option>
                  <option value="TERM">Sao chép từ một kỳ đã ban hành</option>
                </select>
                {rubricSourceType === 'TERM' && (
                  <select required value={sourceTermId} onChange={(event) => setSourceTermId(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <option value="">Chọn kỳ nguồn</option>
                    {(terms as Array<Term & { rubricVersions?: Array<{ status: string }> }>).filter((term) => term.rubricVersions?.some((version) => version.status === 'PUBLISHED')).map((term) => <option key={term.id} value={term.id}>{term.name} · {term.code}</option>)}
                  </select>
                )}
                <p className="mt-1 text-[11px] text-slate-500">Kỳ mới kế thừa bộ tiêu chí đã ban hành và ở trạng thái Sắp diễn ra.</p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Ngày bắt đầu</label>
                  <input
                    type="date"
                    required
                    value={formStartDate}
                    onChange={(e) => setFormStartDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hạn nộp (SV)</label>
                  <input
                    type="date"
                    required
                    value={formSubmissionDeadline}
                    onChange={(e) => setFormSubmissionDeadline(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hạn duyệt (CB)</label>
                  <input
                    type="date"
                    required
                    value={formReviewDeadline}
                    onChange={(e) => setFormReviewDeadline(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hạn phúc khảo</label>
                  <input
                    type="date"
                    required
                    value={formAppealDeadline}
                    onChange={(e) => setFormAppealDeadline(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-lg bg-blue-50/60 border border-blue-100 p-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formEvidenceBasisWorkflowEnabled}
                    onChange={(e) => setFormEvidenceBasisWorkflowEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <span className="text-xs font-semibold text-slate-900 block">
                      Bật quy trình căn cứ mới
                    </span>
                    <span className="text-[11px] text-slate-600 block mt-0.5 leading-relaxed">
                      Cho phép import dữ liệu học vụ / hoạt động / CLB, sinh viên nộp minh chứng 0 file có mô tả chi tiết, và cán bộ chốt phiếu hàng loạt.
                    </span>
                  </div>
                </label>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 font-medium rounded-lg hover:bg-slate-50 transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition"
                >
                  {isSubmitting ? 'Đang tạo...' : 'Tạo kỳ học'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Sửa hạn */}
      {editingTerm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-semibold text-slate-900 text-sm">Điều Chỉnh Hạn Chót</h3>
                <span className="text-[11px] text-slate-500">{editingTerm.name}</span>
              </div>
              <button
                onClick={() => setEditingTerm(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDeadlines} className="py-3.5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Hạn nộp của SV</label>
                <input
                  type="date"
                  value={editSubmissionDeadline}
                  onChange={(e) => setEditSubmissionDeadline(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Hạn duyệt Cán bộ</label>
                <input
                  type="date"
                  value={editReviewDeadline}
                  onChange={(e) => setEditReviewDeadline(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Hạn phúc khảo</label>
                <input
                  type="date"
                  value={editAppealDeadline}
                  onChange={(e) => setEditAppealDeadline(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="rounded-lg bg-blue-50/60 border border-blue-100 p-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editEvidenceBasisWorkflowEnabled}
                    onChange={(e) => setEditEvidenceBasisWorkflowEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <span className="text-xs font-semibold text-slate-900 block">
                      Quy trình căn cứ mới
                    </span>
                    <span className="text-[11px] text-slate-600 block mt-0.5 leading-relaxed">
                      Bật/tắt tính năng import căn cứ, minh chứng 0 file và chốt phiếu hàng loạt cho kỳ này.
                    </span>
                  </div>
                </label>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingTerm(null)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 font-medium rounded-lg hover:bg-slate-50 transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingDeadline}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition"
                >
                  {isUpdatingDeadline ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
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
