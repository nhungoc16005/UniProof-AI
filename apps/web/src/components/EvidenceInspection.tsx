import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiClient } from '../lib/apiClient';
import { Evidence } from '../types';
import { errorMessage } from './EvaluationBoard';
import { StatusBadge } from './ui/StatusBadge';
import { formatEvidenceTypeLabel, formatSearchEngineLabel, resolveSourceTier } from '../lib/evidenceTypes';

const verifLabel = (status?: string) => {
  if (status === 'PASS') return { text: 'Đạt', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (status === 'REVIEW') return { text: 'Cần xem xét', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  if (status === 'FAIL') return { text: 'Chưa đạt', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  return { text: status || 'Chưa kiểm tra', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
};

const isImageFile = (fileName?: string, fileUrl?: string) => {
  const target = `${fileName || ''} ${fileUrl || ''}`.toLowerCase();
  return /\.(png|jpe?g|webp|gif|bmp)(\?|$)/.test(target);
};

export const EvidenceInspection: React.FC = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [data, setData] = useState<Evidence | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const activeRequestIdRef = useRef(0);

  const loadData = useCallback((targetId?: string) => {
    const currentId = typeof targetId === 'string' ? targetId : id;
    if (!currentId) {
      setData(null);
      setLoading(false);
      return;
    }
    const requestId = ++activeRequestIdRef.current;
    setLoading(true);
    setError('');
    setData(null);

    apiClient.getEvidenceById(currentId)
      .then((value) => {
        if (requestId === activeRequestIdRef.current) {
          setData(value);
        }
      })
      .catch((err) => {
        if (requestId === activeRequestIdRef.current) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (requestId === activeRequestIdRef.current) {
          setLoading(false);
        }
      });
  }, [id]);

  useEffect(() => {
    loadData(id);
    return () => {
      activeRequestIdRef.current++;
    };
  }, [id, loadData]);

  const backTo = params.get('studentId')
    ? `/admin/results/${params.get('studentId')}?termId=${params.get('termId') || ''}&tab=evidence`
    : '/admin/results';

  const ocr = data?.ocrResults?.[0];
  const ai = data?.aiSuggestions?.[0];
  const previewFile = data?.files?.find(
    (f) => f.signedUrlAvailable !== false && !f.fileUrl.startsWith('evidence/') && isImageFile(f.fileName ?? undefined, f.fileUrl)
  );
  const ocrConfidencePct = ocr?.confidenceScore != null ? Math.round(Number(ocr.confidenceScore) * (Number(ocr.confidenceScore) <= 1 ? 100 : 1)) : null;
  const aiConfidencePct = ai?.confidenceScore != null ? Math.round(Number(ai.confidenceScore) * (Number(ai.confidenceScore) <= 1 ? 100 : 1)) : null;

  return (
    <div className="space-y-4 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D6FC2] hover:underline" to={backTo}>
          ← Quay lại phiếu
        </Link>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
          CTSV xem căn cứ; cán bộ Khoa chịu trách nhiệm thẩm định.
        </span>
      </div>
      <h1 className="sr-only">Tra cứu minh chứng</h1>

      {loading && (
        <div role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
          Đang tải hồ sơ…
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => loadData()} className="font-semibold underline shrink-0">
            Thử lại
          </button>
        </div>
      )}

      {data && (
        <>
          {/* Header Card */}
          <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-[#1D6FC2] bg-white p-4 shadow-2xs flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-bold font-heading text-slate-900">
                {data.declaredActivityName}
              </h2>
              <p className="text-xs text-slate-600">
                <span className="font-mono font-semibold text-[#1D6FC2]">{data.student?.studentCode}</span>
                {' · '}
                <strong className="text-slate-900">{data.student?.fullName}</strong>
                {data.criterionAssessment?.criterion?.code && (
                  <>
                    {' · '}
                    <span>Tiêu chí {data.criterionAssessment.criterion.code}</span>
                  </>
                )}
                {data.evidenceType && (
                  <>
                    {' · '}
                    <span>{formatEvidenceTypeLabel(data.evidenceType)}</span>
                  </>
                )}
              </p>
            </div>
            <StatusBadge status={data.status} />
          </div>

          {/* 2-Column Inspection Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Column (7 cols): Preview, Files & Description */}
            <div className="lg:col-span-7 space-y-4">
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                <h3 className="text-sm font-bold font-heading text-slate-900">Tệp minh chứng &amp; Mô tả</h3>

                {previewFile && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <img
                      src={previewFile.fileUrl}
                      alt={previewFile.fileName || 'Ảnh minh chứng'}
                      className="max-h-[420px] w-full object-contain mx-auto"
                    />
                  </div>
                )}

                <ul className="space-y-2">
                  {data.files?.map((f) => {
                    const isSigned = f.signedUrlAvailable !== false && !f.fileUrl.startsWith('evidence/');
                    return (
                      <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                        {isSigned ? (
                          <a className="font-semibold text-[#1D6FC2] hover:underline truncate" href={f.fileUrl} target="_blank" rel="noreferrer">
                            {f.fileName || 'Mở tệp minh chứng'}
                          </a>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-700">{f.fileName || 'Tệp minh chứng'}</span>
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                              Đã lưu, chưa có liên kết xem
                            </span>
                            <button type="button" onClick={() => loadData()} className="text-xs font-semibold text-[#1D6FC2] hover:underline">
                              Thử tải lại
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {!data.files?.length && <p className="text-xs text-slate-500">Chưa có tệp.</p>}

                {data.description && (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                    <div className="font-semibold text-slate-900 mb-1">Mô tả của sinh viên</div>
                    {data.description}
                  </div>
                )}
              </section>
            </div>

            {/* Right Column (5 cols): AI, OCR, Verification & History */}
            <div className="lg:col-span-5 space-y-4">
              {/* 1. OCR Extraction Card */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold font-heading text-slate-900">Trích xuất OCR</h3>
                  {ocrConfidencePct !== null && (
                    <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-[#1D6FC2] tabular-nums">
                      Tin cậy {ocrConfidencePct}%
                    </span>
                  )}
                </div>
                {ocr ? (
                  <div className="space-y-2 text-xs">
                    <div className="grid grid-cols-1 gap-1.5 rounded-lg bg-slate-50 border border-slate-100 p-2.5">
                      <div><span className="text-slate-500">Tên hoạt động:</span> <strong className="text-slate-900">{ocr.activityNameExtracted || '—'}</strong></div>
                      <div><span className="text-slate-500">Đơn vị tổ chức:</span> <strong className="text-slate-900">{ocr.organizerExtracted || '—'}</strong></div>
                      <div><span className="text-slate-500">Ngày ghi nhận:</span> <strong className="text-slate-900">{ocr.dateExtracted ? new Date(ocr.dateExtracted).toLocaleDateString('vi-VN') : '—'}</strong></div>
                    </div>
                    {ocr.extractedText && (
                      <details className="rounded-lg border border-slate-200 bg-slate-50/50 p-2">
                        <summary className="cursor-pointer font-semibold text-slate-700">Văn bản thô OCR</summary>
                        <p className="mt-2 whitespace-pre-wrap text-[11px] text-slate-600 max-h-40 overflow-y-auto">{ocr.extractedText}</p>
                      </details>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa có kết quả trích xuất OCR.</p>
                )}
              </section>

              {/* 2. Verification Results */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
                <h3 className="text-sm font-bold font-heading text-slate-900">Căn cứ xác minh</h3>
                {data.verificationResults?.length ? (
                  <div className="space-y-2">
                    {data.verificationResults.map((v) => {
                      const badge = verifLabel(v.status);
                      return (
                        <div key={v.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-800">Mức L{v.verificationLevel}</span>
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>{badge.text}</span>
                          </div>
                          <p className="whitespace-pre-wrap text-slate-600">{v.sourceDescription}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa có kết quả xác minh.</p>
                )}

                {(() => {
                  const out = (data.aiProcessingJobs?.[0]?.pipelineRuns?.[0]?.output || {}) as Record<string, any>;
                  const webVerif = out.webVerification || (ocr?.extractedFieldsJson as any)?.webVerification || null;
                  const forensic = out.forensicCheck || null;
                  const marks = out.documentMarks || (ocr?.extractedFieldsJson as any)?.documentMarks || null;
                  const scene = out.sceneVision || null;
                  const queryText = (webVerif?.queryUsed || ocr?.activityNameExtracted || data.declaredActivityName || '').trim();
                  const tierInfo = resolveSourceTier(webVerif);
                  const engineLabel = formatSearchEngineLabel(webVerif?.searchEngine);
                  if (!webVerif && !forensic && !marks && !scene && !queryText) return null;
                  return (
                    <div className="mt-2 space-y-2 border-t border-slate-100 pt-2.5 text-xs">
                      {(forensic || marks || scene) && (
                        <div className="flex flex-wrap gap-1.5">
                          {forensic && (
                            <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${forensic.isTampered ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                              {forensic.isTampered ? 'Nghi vấn chỉnh sửa' : 'Forensics OK'}
                              {typeof forensic.elaAnomalyScore === 'number' ? ` · ELA ${(forensic.elaAnomalyScore * 100).toFixed(1)}%` : ''}
                            </span>
                          )}
                          {marks && (
                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700">
                              Dấu: {marks.sealStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'} · Chữ ký: {marks.signatureStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'}
                            </span>
                          )}
                          {scene?.sceneContext && (
                            <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] text-sky-900">
                              {scene.sceneContext}
                            </span>
                          )}
                        </div>
                      )}
                      {webVerif?.articleUrl && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {engineLabel && <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 border border-slate-200">{engineLabel}</span>}
                            {tierInfo && <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tierInfo.cls}`}>{tierInfo.label}</span>}
                          </div>
                          <a href={webVerif.articleUrl} target="_blank" rel="noopener noreferrer" className="block font-semibold text-sky-800 hover:underline break-all">
                            {webVerif.articleTitle || webVerif.articleUrl} ↗
                          </a>
                        </div>
                      )}
                      {queryText && (
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <a href={`https://duckduckgo.com/?q=${encodeURIComponent(queryText)}`} target="_blank" rel="noopener noreferrer" className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100">
                            Tra cứu DuckDuckGo ↗
                          </a>
                          <a href={`https://www.google.com/search?q=${encodeURIComponent(queryText)}`} target="_blank" rel="noopener noreferrer" className="rounded border border-sky-200 bg-sky-50 px-2 py-1 font-semibold text-sky-800 hover:bg-sky-100">
                            Tra cứu Google ↗
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>

              {/* 3. AI Suggestion */}
              <section className="rounded-xl border border-purple-200/80 bg-purple-50/20 p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold font-heading text-slate-900">Đề xuất AI</h3>
                  {aiConfidencePct !== null && (
                    <span className="rounded-full bg-purple-100 border border-purple-200 px-2 py-0.5 text-[11px] font-bold text-purple-800 tabular-nums">
                      Độ tin cậy {aiConfidencePct}%
                    </span>
                  )}
                </div>
                {data.aiSuggestions?.length ? (
                  <div className="space-y-2">
                    {data.aiSuggestions.map((a) => (
                      <div key={a.id} className="rounded-lg border border-purple-100 bg-white p-3 text-xs space-y-1">
                        <div className="font-bold text-purple-900">
                          {a.suggestedScore != null ? `Điểm gợi ý: ${a.suggestedScore} đ` : 'Chưa đề xuất điểm'}
                        </div>
                        {a.reasoning && <p className="text-slate-600 whitespace-pre-wrap">{a.reasoning}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa có đề xuất AI còn hiệu lực.</p>
                )}
              </section>

              {/* 4. Review History */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
                <h3 className="text-sm font-bold font-heading text-slate-900">Lịch sử thẩm định</h3>
                {data.reviews?.length ? (
                  <div className="space-y-2">
                    {data.reviews.map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-slate-900">{r.decision}</strong>
                          <span className="text-[11px] text-slate-500">{new Date(r.createdAt).toLocaleString('vi-VN')}</span>
                        </div>
                        {r.reason && <p className="text-slate-600">{r.reason}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa có lịch sử thẩm định.</p>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
