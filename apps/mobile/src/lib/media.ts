import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MiB

/**
 * Chuẩn hóa URL file/ảnh từ Backend (local-evidence hoặc localhost)
 * sang đúng origin LAN của server mà điện thoại đang kết nối.
 */
export function resolveMediaUrl(rawUrl: string | null | undefined, apiBaseUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  const origin = apiBaseUrl.replace(/\/api\/?$/i, '');

  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, origin);
  }
  return trimmed;
}

/**
 * Tạo đối tượng file chuẩn cho React Native FormData (không tự set boundary).
 */
export function buildMultipartFile(file: { uri: string; name?: string; mimeType?: string }) {
  const fallbackName = file.uri.split('/').pop() || `evidence_${Date.now()}.jpg`;
  return {
    uri: file.uri,
    name: file.name || fallbackName,
    type: file.mimeType || 'image/jpeg',
  };
}

/**
 * Nén ảnh chụp điện thoại để upload nhanh và luôn dưới trần 8 MiB.
 */
export async function compressImageIfNeeded(uri: string, maxWidth = 1600): Promise<string> {
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: maxWidth } }],
    { compress: 0.78, format: ImageManipulator.SaveFormat.JPEG },
  );
  return result.uri;
}

/**
 * Kiểm tra dung lượng file (bytes) và đọc thành Data URL (data:<mime>;base64,...)
 * để gửi lên Backend JSON endpoint.
 */
export async function readFileAsDataUrl(
  uri: string,
  mimeType: string,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<{ dataUrl: string; sizeBytes: number }> {
  const { base64, sizeBytes } = await readFileAsRawBase64(uri, maxBytes);
  return {
    dataUrl: `data:${mimeType};base64,${base64}`,
    sizeBytes,
  };
}

export async function readFileAsRawBase64(
  uri: string,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<{ base64: string; sizeBytes: number }> {
  const file = new File(uri);
  const info = file.info();
  const sizeBytes = typeof info?.size === 'number' ? info.size : 0;
  if (sizeBytes > maxBytes) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
    throw new Error(`Tệp có dung lượng ${mb} MB, vượt giới hạn tối đa 8 MB.`);
  }
  const base64 = await file.base64();
  return { base64, sizeBytes };
}
