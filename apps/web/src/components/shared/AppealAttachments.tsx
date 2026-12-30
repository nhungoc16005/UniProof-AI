import React, { useEffect, useState } from 'react';
import { Download, Eye, Loader2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient';

interface AppealAttachmentItem {
  id: string;
  name: string;
}

interface Props {
  appealId: string;
  attachments?: AppealAttachmentItem[];
  onError?: (message: string) => void;
}

function isImageAttachment(name: string, mime: string) {
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name);
}

function isPdfAttachment(name: string, mime: string) {
  return mime.includes('pdf') || /\.pdf$/i.test(name);
}

export const AppealAttachments: React.FC<Props> = ({ appealId, attachments, onError }) => {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; url: string; mime: string } | null>(null);

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview?.url]);

  if (!attachments?.length) return null;

  const handleOpenPreview = async (file: AppealAttachmentItem) => {
    setLoadingId(file.id);
    try {
      const { url, mime } = await apiClient.fetchAppealFileUrl(appealId, file.id);
      if (isImageAttachment(file.name, mime) || isPdfAttachment(file.name, mime)) {
        setPreview({ name: file.name, url, mime });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      onError?.('Không tải được tệp đính kèm');
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {attachments.map((file) => (
          <div
            key={file.id}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs text-blue-900"
          >
            <span className="max-w-[200px] truncate font-medium">{file.name}</span>
            <button
              type="button"
              disabled={loadingId === file.id}
              onClick={() => void handleOpenPreview(file)}
              className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#1D6FC2] border border-blue-200 hover:bg-blue-100 disabled:opacity-50"
            >
              {loadingId === file.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
              Xem
            </button>
            <button
              type="button"
              onClick={() =>
                apiClient.downloadAppealFile(appealId, file).catch(() => onError?.('Không tải được tệp đính kèm'))
              }
              className="inline-flex items-center rounded p-1 text-slate-600 hover:bg-white hover:text-blue-700"
              title={`Tải ${file.name}`}
              aria-label={`Tải ${file.name}`}
            >
              <Download className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="max-w-3xl w-full rounded-xl bg-white p-3 shadow-2xl space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-800 truncate">{preview.name}</span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" /> Đóng
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto flex justify-center bg-slate-50 rounded-lg p-2">
              {isImageAttachment(preview.name, preview.mime) ? (
                <img src={preview.url} alt={preview.name} className="max-h-[70vh] object-contain" />
              ) : (
                <iframe src={preview.url} title={preview.name} className="w-full h-[70vh] rounded border-0" />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
