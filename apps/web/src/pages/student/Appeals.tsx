import { useSearchParams } from 'react-router-dom';
import React, { useCallback, useEffect, useState } from 'react';
import { useRealtimeEvents } from '../../lib/realtime';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import { PageHeader } from '../../components/shared/PageHeader';
import { InsightPanel } from '../../components/shared/InsightPanel';
import { AppealAttachments } from '../../components/shared/AppealAttachments';
import { MessageSquare, Send, Clock, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';

export const Appeals: React.FC = () => {
  const { activeTerm: current, terms } = useAuth();
  const [params] = useSearchParams();
  const activeTerm = terms.find((t) => t.id === params.get('termId')) ?? current;
  const requestId = React.useRef(0);
  const initialId = params.get('termId') === activeTerm.id ? params.get('assessmentId') : null;
  const [items, setItems] = useState<any[]>([]);
  const [criteria, setCriteria] = useState<any[]>([]);
  const [revision, setRevision] = useState<number>();
  const [canAppeal, setCanAppeal] = useState(false);
  const [effectiveAppealDeadline, setEffectiveAppealDeadline] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<Array<{ file: File; url: string }>>([]);
  const [previewModal, setPreviewModal] = useState<{ name: string; url: string } | null>(null);
  const picker = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(next);
    return () => {
      next.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [files]);
  const [selected, setSelected] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (preselect = false) => {
    const token = ++requestId.current;
    setError('');
    try {
      const [appeals, payload] = await Promise.all([
        apiClient.appealHistory(activeTerm.id),
        apiClient.getMyAssessments(activeTerm.id),
      ]);
      if (token !== requestId.current) return;
      setItems(appeals);
      setRevision(payload.publication?.revision);
      setCanAppeal(!!payload.permissions?.canAppeal);
      setEffectiveAppealDeadline(payload.permissions?.effectiveDeadlines?.appeal?.deadline ?? null);
      const choices = payload.categories
        .flatMap((c) => c.criteria)
        .filter((c) => c.assessment?.officialScore != null);
      setCriteria(choices);
      if (preselect) setSelected(choices.some((c) => c.assessment?.id === initialId) ? initialId! : '');
    } catch (err: any) {
      if (token !== requestId.current) return;
      setError(err.response?.data?.error?.message || 'Không tải được phúc khảo và kết quả công bố.');
    }
  };

  useEffect(() => {
    setRevision(undefined);
    setItems([]);
    setCriteria([]);
    setEffectiveAppealDeadline(null);
    setCanAppeal(false);
    setSelected('');
    setContent('');
    setFiles([]);
    if (picker.current) picker.current.value = '';
    setBusy(false);
    void load(true);
    return () => {
      requestId.current++;
    };
  }, [activeTerm.id, initialId]);

  const handleRealtimeAppeal = useCallback(() => {
    void load(false);
  }, [activeTerm.id, initialId]);

  useRealtimeEvents(['APPEAL_UPDATED', 'PUBLICATION_UPDATED', 'HANDOFF_UPDATED'], handleRealtimeAppeal);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      busy ||
      !revision ||
      !canAppeal ||
      !criteria.some((c) => c.assessment.id === selected && !c.assessment.appealFiled)
    )
      return;
    const token = requestId.current;
    setBusy(true);
    setError('');
    try {
      const attachments = await Promise.all(
        files.map(
          (file) =>
            new Promise<{ name: string; mime: string; base64: string }>((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(new Error('Không đọc được tệp'));
              reader.onload = () =>
                resolve({ name: file.name, mime: file.type, base64: String(reader.result).split(',')[1] });
              reader.readAsDataURL(file);
            }),
        ),
      );
      if (token !== requestId.current) return;
      await apiClient.createAppeal({
        ...(attachments.length ? { attachments } : {}),
        publicationRevision: revision,
        criterionAssessmentId: selected,
        content: content.trim(),
      });
      if (token !== requestId.current) return;
      setContent('');
      setSelected('');
      setFiles([]);
      if (picker.current) picker.current.value = '';
      await load();
    } catch (err: any) {
      if (token !== requestId.current) return;
      if (err.response?.status === 409) {
        setSelected('');
        await load();
      }
      setError(
        err.response?.data?.error?.message || err.response?.data?.message || 'Không gửi được phúc khảo.',
      );
    } finally {
      setBusy(false);
    }
  };

  const chosen = criteria.find((c) => c.assessment.id === selected);
  const displayDeadline = effectiveAppealDeadline || activeTerm.appealDeadline;
  const appealDeadlineFormatted = displayDeadline
    ? new Date(displayDeadline).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : 'Chưa xác định';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phúc khảo kết quả rèn luyện"
        description={`${activeTerm.name} · Hạn phúc khảo: ${appealDeadlineFormatted}`}
        badge={
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              canAppeal
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-[#F3F4F6] text-[#6B6B6B] border border-[#E8E8EC]'
            }`}
          >
            {canAppeal ? 'Đang mở tiếp nhận' : 'Chưa đến hạn / Đã đóng'}
          </span>
        }
      />

      {error && (
        <div role="alert" className="rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {canAppeal ? (
        <form
          onSubmit={submit}
          className="space-y-4 rounded-[12px] border border-[#E8E8EC] bg-white p-5 shadow-xs"
        >
          <div className="border-b border-[#E8E8EC] pb-3">
            <h2 className="font-heading font-semibold text-base text-[#0A0A0A]">
              Tạo đơn khiếu nại / phúc khảo
            </h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">
              Chọn tiêu chí đã có điểm chính thức và nêu rõ căn cứ đối chiếu để Khoa xem xét mở lại đánh giá.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#0A0A0A]">
              Tiêu chí đề nghị xem lại <span className="text-red-500">*</span>
            </label>
            <select
              required
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="mt-1 w-full rounded-[6px] border border-[#E8E8EC] bg-[#FAFAFA] p-2.5 text-sm font-medium text-[#0A0A0A] focus:bg-white focus:border-[#1D6FC2] focus:outline-none transition-colors"
            >
              <option value="">Chọn tiêu chí đã công bố</option>
              {criteria.map((c) => (
                <option key={c.id} value={c.assessment.id} disabled={c.assessment.appealFiled}>
                  {c.assessment.appealPending
                    ? 'Đang chờ xử lý · '
                    : c.assessment.appealFiled
                      ? 'Đã giải quyết · '
                      : ''}
                  Mục {c.code}. {c.name} · Điểm công bố: {c.assessment.officialScore}/{c.maxScore} đ
                </option>
              ))}
            </select>
            {chosen && (
              <div className="mt-2 rounded-lg bg-blue-50 p-3 text-sm">
                Bản {revision} · Tự đánh giá {chosen.assessment.selfScore ?? '—'} · Công bố{' '}
                {chosen.assessment.officialScore}
                <p>{chosen.assessment.officialReason || 'Chưa có ghi chú công bố'}</p>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#0A0A0A]">
              Giải trình chi tiết <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              className="mt-1 w-full rounded-[6px] border border-[#E8E8EC] bg-[#FAFAFA] p-3 text-sm text-[#0A0A0A] placeholder-[#8A8A8E] focus:bg-white focus:border-[#1D6FC2] focus:outline-none transition-colors"
              placeholder="Nêu rõ lý do, nội dung cần xem lại và các minh chứng bổ sung liên quan…"
            />
          </div>

          <div className="block text-sm font-semibold">
            <span>Minh chứng bổ sung (tùy chọn)</span>
            <span className="block text-xs font-normal text-slate-600 mt-0.5">
              Tối đa 3 ảnh JPEG, PNG hoặc PDF, tổng cộng 8 MiB. Có thể chọn từng tệp một, chỉ lưu kèm đơn khi bấm Gửi.
            </span>
            <input
              className="sr-only"
              ref={picker}
              type="file"
              disabled={busy}
              multiple
              accept="image/png,image/jpeg,application/pdf"
              onChange={(e) => {
                const incoming = Array.from(e.target.files || []);
                e.target.value = '';
                if (!incoming.length) return;
                if (
                  incoming.some(
                    (f) => !f.size || !['image/png', 'image/jpeg', 'application/pdf'].includes(f.type),
                  )
                ) {
                  setError('Chỉ chấp nhận ảnh JPEG, PNG hoặc PDF hợp lệ.');
                  return;
                }
                const merged = [...files];
                for (const f of incoming) {
                  if (!merged.some((x) => x.name === f.name && x.size === f.size)) {
                    merged.push(f);
                  }
                }
                if (merged.length > 3 || merged.reduce((n, f) => n + f.size, 0) > 8388608) {
                  setError('Tổng số tệp không quá 3 tệp và tổng dung lượng không quá 8 MiB.');
                  return;
                }
                setFiles(merged);
                setError('');
              }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || files.length >= 3}
                onClick={() => picker.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                + Thêm tệp ({files.length}/3)
              </button>
              {files.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFiles([])}
                  className="text-xs font-medium text-rose-600 hover:underline"
                >
                  Xóa tất cả
                </button>
              )}
            </div>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {previews.map(({ file: f, url }, idx) => {
                  const isImage = f.type.startsWith('image/');
                  return (
                    <li
                      key={`${f.name}-${f.size}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-normal text-slate-700"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isImage ? (
                          <button
                            type="button"
                            onClick={() => setPreviewModal({ name: f.name, url })}
                            className="shrink-0 rounded border border-slate-200 overflow-hidden hover:opacity-80"
                            title="Bấm để xem ảnh"
                          >
                            <img src={url} alt={f.name} className="w-10 h-10 object-cover" />
                          </button>
                        ) : (
                          <span className="shrink-0 rounded bg-slate-200 px-1.5 py-1 text-[10px] font-bold text-slate-700">
                            PDF
                          </span>
                        )}
                        <span className="truncate">
                          {f.name} <span className="text-slate-400">({(f.size / 1024).toFixed(0)} KB)</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isImage) setPreviewModal({ name: f.name, url });
                            else window.open(url, '_blank', 'noopener,noreferrer');
                          }}
                          className="rounded px-2 py-0.5 text-xs font-semibold text-[#1D6FC2] hover:bg-blue-50"
                        >
                          Xem
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200 hover:text-rose-700"
                          aria-label={`Bỏ tệp ${f.name}`}
                        >
                          ✕
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={
                busy ||
                !selected ||
                !content.trim() ||
                criteria.some((c) => c.assessment.id === selected && c.assessment.appealFiled)
              }
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#1D6FC2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#175A9E] disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <Send className="h-4 w-4" />
              {busy ? 'Đang gửi…' : 'Gửi đơn phúc khảo'}
            </button>
          </div>
        </form>
      ) : (
        <InsightPanel type="info" title="Cổng phúc khảo hiện đang đóng">
          Sinh viên chỉ có thể gửi đơn phúc khảo sau khi CTSV công bố kết quả tạm thời, trong thời hạn quy
          định và trước khi học kỳ chính thức chốt sổ.
        </InsightPanel>
      )}

      {/* History */}
      <div className="space-y-4">
        <h2 className="font-heading font-semibold text-base text-[#0A0A0A]">
          Lịch sử đơn phúc khảo ({items.length})
        </h2>

        {items.length === 0 ? (
          <div className="rounded-[12px] border border-[#E8E8EC] bg-white p-8 text-center text-sm text-[#6B6B6B]">
            <MessageSquare className="mx-auto h-8 w-8 text-[#8A8A8E] mb-2" />
            <p className="font-medium text-[#0A0A0A]">Chưa có đơn phúc khảo nào trong kỳ này</p>
            <p className="text-xs text-[#6B6B6B] mt-0.5">
              Các đơn phúc khảo bạn gửi sẽ được lưu và cập nhật trạng thái tại đây
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((a) => (
              <article
                key={a.id}
                className="rounded-[12px] border border-[#E8E8EC] bg-white p-4 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-3 border-b border-[#E8E8EC] pb-2.5">
                  <div>
                    <h3 className="font-heading font-semibold text-sm text-[#0A0A0A]">
                      {a.criterion
                        ? `Mục ${a.criterion.code}. ${a.criterion.name}`
                        : 'Đề nghị xem lại minh chứng'}
                    </h3>
                    {a.publishedScore !== undefined && a.publishedScore !== null && (
                      <p className="text-xs text-[#6B6B6B] mt-0.5">
                        Điểm công bố: <strong className="text-[#0A0A0A]">{a.publishedScore} đ</strong>
                      </p>
                    )}
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      a.status === 'ACCEPTED'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : a.status === 'REJECTED'
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {a.status === 'ACCEPTED' ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        {a.stage === 'REPUBLISHED'
                          ? 'Đã công bố lại'
                          : a.stage === 'SENT'
                            ? 'Chờ CTSV công bố'
                            : a.stage === 'GRADED'
                              ? 'Chờ Khoa gửi lại'
                              : 'Chấp thuận, đánh giá lại'}
                      </>
                    ) : a.status === 'REJECTED' ? (
                      <>
                        <XCircle className="h-3 w-3" />
                        Đã bác đơn
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3" />
                        Chờ Khoa xử lý
                      </>
                    )}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-1">
                    Giải trình của bạn:
                  </p>
                  <p className="whitespace-pre-wrap text-sm text-[#0A0A0A] bg-[#FAFAFA] rounded-[6px] p-2.5 border border-[#E8E8EC]">
                    {a.content}
                  </p>
                </div>

                <ol className="flex flex-wrap gap-2 text-xs" aria-label="Tiến trình phúc khảo">
                  <li>
                    Đã gửi · Bản {a.publicationRevision ?? '—'} ·{' '}
                    {new Date(a.createdAt).toLocaleDateString('vi-VN')}
                  </li>
                  {a.resolvedAt && (
                    <li>
                      → {a.status === 'REJECTED' ? 'Bác đơn' : 'Chấp thuận'} ·{' '}
                      {new Date(a.resolvedAt).toLocaleDateString('vi-VN')}
                    </li>
                  )}
                  {a.gradedAt && <li>→ Đã chấm lại · {new Date(a.gradedAt).toLocaleDateString('vi-VN')}</li>}
                  {(a.sentAt || a.comparison) && <li>→ Đã gửi CTSV</li>}
                  {a.comparison && (
                    <li>→ Công bố lại · {new Date(a.comparison.publishedAt).toLocaleDateString('vi-VN')}</li>
                  )}
                </ol>
                {a.comparison && (
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th>Kết quả</th>
                        <th>Bản {a.publicationRevision}</th>
                        <th>Bản {a.comparison.revision}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th>Điểm mục</th>
                        <td>{a.publishedScore}</td>
                        <td>{a.comparison.score}</td>
                      </tr>
                      <tr>
                        <th>Tổng điểm</th>
                        <td>{a.comparison.beforeTotal}</td>
                        <td>{a.comparison.total}</td>
                      </tr>
                      <tr>
                        <th>Xếp loại</th>
                        <td>{a.comparison.beforeClassification}</td>
                        <td>{a.comparison.classification}</td>
                      </tr>
                    </tbody>
                  </table>
                )}
                {!!a.attachments?.length && (
                  <AppealAttachments
                    appealId={a.id}
                    attachments={a.attachments}
                    onError={(msg) => setError(msg)}
                  />
                )}
                {a.resolutionNote && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 mb-1">
                      Phản hồi từ Cán bộ Khoa:
                    </p>
                    <p className="text-sm text-emerald-900 bg-emerald-50/50 rounded-[6px] p-2.5 border border-emerald-200">
                      {a.resolutionNote}
                    </p>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
      {previewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="max-w-3xl w-full rounded-xl bg-white p-3 shadow-2xl space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-800 truncate">{previewModal.name}</span>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="rounded px-2 py-0.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Đóng ✕
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto flex justify-center bg-slate-50 rounded-lg p-2">
              <img src={previewModal.url} alt={previewModal.name} className="max-h-[70vh] object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
