import React, { useEffect, useState } from 'react';
import { Check, Grid3X3, Loader2, RotateCcw, RotateCw, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { normalizeAngle, rotateImageDataUrl } from '../../lib/imageRotate';

interface ImageRotateModalProps {
  open: boolean;
  fileName: string;
  originalDataUrl: string;
  mimeType: string;
  initialAngle: number;
  onClose: () => void;
  onApply: (result: { angle: number; rotatedDataUrl: string }) => void;
}

export const ImageRotateModal: React.FC<ImageRotateModalProps> = ({
  open,
  fileName,
  originalDataUrl,
  mimeType,
  initialAngle,
  onClose,
  onApply,
}) => {
  // Tách góc xoay nhanh (bội số 90°) và góc chỉnh nghiêng tinh (-45° đến +45°)
  const splitAngle = (total: number) => {
    const norm = normalizeAngle(total);
    const base90 = Math.round(norm / 90) * 90;
    const fine = Math.max(-45, Math.min(45, norm - base90));
    return { base90: normalizeAngle(base90), fine };
  };

  const initial = splitAngle(initialAngle);
  const [base90, setBase90] = useState(initial.base90);
  const [fineAngle, setFineAngle] = useState(initial.fine);
  const [showGrid, setShowGrid] = useState(true);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (open) {
      const next = splitAngle(initialAngle);
      setBase90(next.base90);
      setFineAngle(next.fine);
    }
  }, [open, initialAngle]);

  if (!open) return null;

  const totalAngle = normalizeAngle(base90 + fineAngle);

  const handleApply = async () => {
    setApplying(true);
    try {
      const rotatedDataUrl = await rotateImageDataUrl(originalDataUrl, totalAngle, mimeType);
      onApply({ angle: totalAngle, rotatedDataUrl });
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
      onClick={() => !applying && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xoay và chỉnh nghiêng ảnh minh chứng"
        className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#1D6FC2]" />
              Xoay &amp; Chỉnh thẳng ảnh trước khi phân tích AI
            </h3>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {fileName} · Chỉnh chữ nằm ngang chuẩn chiều đọc để OCR nhận diện chính xác nhất
            </p>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Preview Area with Alignment Grid */}
        <div className="relative flex-1 min-h-[340px] bg-slate-900 flex items-center justify-center overflow-hidden p-6 select-none">
          <img
            src={originalDataUrl}
            alt={fileName}
            style={{
              transform: `rotate(${totalAngle}deg)`,
              transition: 'transform 120ms ease-out',
            }}
            className="max-h-[52vh] max-w-[82%] object-contain rounded shadow-lg bg-white"
          />

          {/* Lưới căn dòng giúp người dùng nhìn mắt thường căn thẳng chữ */}
          {showGrid && (
            <div className="pointer-events-none absolute inset-0">
              <div className="h-full w-full grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <div key={idx} className="border border-sky-300/30" />
                ))}
              </div>
              <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-amber-300/75" />
            </div>
          )}

          <div className="absolute top-3 left-3 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-bold text-white border border-white/15">
            Góc hiện tại: {totalAngle > 0 ? `+${totalAngle}°` : `${totalAngle}°`}
          </div>

          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
              showGrid
                ? 'bg-sky-600 text-white border-sky-500'
                : 'bg-slate-900/75 text-slate-200 border-white/15 hover:bg-slate-800'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            {showGrid ? 'Đang bật lưới căn' : 'Bật lưới căn'}
          </button>
        </div>

        {/* Controls */}
        <div className="border-t border-slate-200 bg-white px-5 py-4 space-y-4">
          {/* Quick 90-degree buttons */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setBase90((prev) => normalizeAngle(prev - 90))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#1D6FC2]" />
              Xoay trái 90°
            </button>
            <button
              type="button"
              onClick={() => setBase90((prev) => normalizeAngle(prev + 90))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#1D6FC2]" />
              Xoay phải 90°
            </button>
            <button
              type="button"
              onClick={() => setBase90((prev) => normalizeAngle(prev + 180))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#1D6FC2]" />
              Xoay ngược 180°
            </button>
            <button
              type="button"
              onClick={() => {
                setBase90(0);
                setFineAngle(0);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
            >
              Đặt lại 0°
            </button>
          </div>

          {/* Fine Tilt Slider (-45 to +45 degrees) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Chỉnh độ nghiêng tinh chỉnh (-45° đến +45°)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFineAngle((v) => Math.max(-45, v - 1))}
                  className="h-6 w-6 rounded border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  title="Giảm 1°"
                >
                  −
                </button>
                <span className="min-w-[44px] text-center font-mono text-xs font-bold text-[#1D6FC2]">
                  {fineAngle > 0 ? `+${fineAngle}°` : `${fineAngle}°`}
                </span>
                <button
                  type="button"
                  onClick={() => setFineAngle((v) => Math.min(45, v + 1))}
                  className="h-6 w-6 rounded border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  title="Tăng 1°"
                >
                  +
                </button>
              </div>
            </div>
            <input
              type="range"
              min={-45}
              max={45}
              step={1}
              value={fineAngle}
              onChange={(e) => setFineAngle(Number(e.target.value))}
              className="w-full accent-[#1D6FC2] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>-45°</span>
              <span>-15°</span>
              <span>0°</span>
              <span>+15°</span>
              <span>+45°</span>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50 transition"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{applying ? 'Đang xử lý ảnh...' : 'Áp dụng góc xoay này'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
