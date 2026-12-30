/**
 * Tiện ích xoay & chỉnh góc nghiêng ảnh phía trình duyệt bằng HTML5 Canvas.
 * Luôn xoay từ ảnh gốc (originalDataUrl) với tổng góc tích lũy để tránh mờ do nén JPEG lặp lại,
 * tự tính khung bao mới không cắt mất chữ ở góc và tô nền trắng sạch tối ưu cho OCR.
 */

const MAX_OUTPUT_EDGE = 2200;

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Math.round(a);
}

export async function rotateImageDataUrl(
  sourceDataUrl: string,
  degrees: number,
  mimeType = 'image/jpeg',
): Promise<string> {
  const angle = normalizeAngle(degrees);
  if (angle === 0) return sourceDataUrl;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không tải được ảnh để xoay.'));
    el.src = sourceDataUrl;
  });

  const rad = (angle * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  let srcW = img.naturalWidth || img.width;
  let srcH = img.naturalHeight || img.height;

  // Giới hạn kích thước đầu ra tối đa 2200px để đảm bảo sắc nét cho OCR mà vẫn gọn nhẹ (< 8 MB)
  let outW = Math.ceil(srcW * absCos + srcH * absSin);
  let outH = Math.ceil(srcW * absSin + srcH * absCos);
  let scale = 1;
  if (Math.max(outW, outH) > MAX_OUTPUT_EDGE) {
    scale = MAX_OUTPUT_EDGE / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D để xoay ảnh.');

  // Nền trắng sạch giúp OCR không bị nhiễu bởi tam giác đen ở góc khi chỉnh nghiêng nhẹ
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(rad);
  ctx.drawImage(
    img,
    (-srcW * scale) / 2,
    (-srcH * scale) / 2,
    srcW * scale,
    srcH * scale,
  );

  const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  return canvas.toDataURL(outMime, outMime === 'image/jpeg' ? 0.93 : undefined);
}
