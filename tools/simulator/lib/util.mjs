export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Chạy fn cho từng phần tử với tối đa `concurrency` tác vụ song song. */
export async function pool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        results[i] = { __error: err };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export async function waitFor(fn, { timeoutMs = 90000, intervalMs = 1500, label = '' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await sleep(intervalMs);
  }
  throw new Error(`Hết thời gian chờ ${label}`);
}

// PNG 1x1 hợp lệ; thêm byte đuôi duy nhất để mỗi tệp có SHA-256 riêng khi cần.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export function pngDataUrl(uniqueTag = '') {
  const buf = uniqueTag ? Buffer.concat([PNG_1X1, Buffer.from(`\n#${uniqueTag}`)]) : PNG_1X1;
  return `data:image/png;base64,${buf.toString('base64')}`;
}

export const pick = (arr, i) => arr[i % arr.length];
export const iso = (d) => new Date(d).toISOString();
export const days = (n) => n * 24 * 3600 * 1000;
export const asList = (res) => (Array.isArray(res?.data) ? res.data : (res?.data?.items || res?.data?.members || []));
