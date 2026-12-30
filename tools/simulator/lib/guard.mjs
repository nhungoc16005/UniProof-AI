// Khóa bảo vệ cứng: simulator CHỈ được phép đụng DB có tên bắt đầu bằng "edupoint_sim",
// chạy trên máy local và KHÔNG trùng DB của dự án gốc (edupoint_db / Supabase remote).
export const SIM_PREFIX = 'edupoint_sim';
export const DEFAULT_SIM_DB = 'edupoint_sim_db';
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function parseDbUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw new Error('URL cơ sở dữ liệu không hợp lệ.');
  }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('Chỉ hỗ trợ PostgreSQL (postgresql://).');
  return {
    host: u.hostname,
    port: u.port || '5432',
    user: decodeURIComponent(u.username),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')),
  };
}

export function maskUrl(url) {
  try {
    const u = new URL(String(url));
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '<url không hợp lệ>';
  }
}

/**
 * Ném lỗi nếu simUrl không an toàn. Trả về thông tin đã parse nếu hợp lệ.
 * @param {string} simUrl
 * @param {Array<string|undefined|null>} protectedUrls các URL DB gốc (apps/backend/.env, process.env...)
 */
export function assertSafeSimDatabase(simUrl, protectedUrls = []) {
  if (!simUrl) throw new Error('Thiếu SIM_DATABASE_URL.');
  const sim = parseDbUrl(simUrl);
  if (!/^edupoint_sim[a-z0-9_]*$/.test(sim.database) || !sim.database.startsWith(SIM_PREFIX)) {
    throw new Error(`TỪ CHỐI: tên DB "${sim.database}" không bắt đầu bằng "${SIM_PREFIX}" (hoặc chứa ký tự không hợp lệ).`);
  }
  if (/supabase/i.test(sim.host) || !LOCAL_HOSTS.has(sim.host)) {
    throw new Error(`TỪ CHỐI: host "${sim.host}" không phải PostgreSQL local (cấm đụng Supabase/remote).`);
  }
  for (const raw of protectedUrls) {
    if (!raw) continue;
    let prot;
    try {
      prot = parseDbUrl(raw);
    } catch {
      continue;
    }
    if (prot.database === sim.database) {
      throw new Error(`TỪ CHỐI: SIM DB "${sim.database}" trùng với DB của dự án gốc.`);
    }
  }
  return sim;
}

/** Kiểm tra env sẽ truyền cho tiến trình con (prisma/backend) thực sự trỏ vào DB sim. */
export function assertSpawnEnvSafe(env, simUrl, protectedUrls = []) {
  assertSafeSimDatabase(simUrl, protectedUrls);
  for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
    if (env[key] !== simUrl) throw new Error(`TỪ CHỐI: ${key} của tiến trình con không trỏ vào DB sim.`);
  }
}

/** Dựng URL DB sim từ URL gốc (chỉ đổi tên DB), giữ nguyên thông tin kết nối. */
export function deriveSimUrl(originalUrl, dbName = DEFAULT_SIM_DB) {
  const u = new URL(originalUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}

/** URL tới DB quản trị `postgres` để CREATE/DROP DATABASE (đã qua kiểm tra sim). */
export function adminUrlFor(simUrl, protectedUrls = []) {
  assertSafeSimDatabase(simUrl, protectedUrls);
  const u = new URL(simUrl);
  u.pathname = '/postgres';
  u.search = '';
  return u.toString();
}
