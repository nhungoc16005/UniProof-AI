import { API_BASE } from './config.mjs';

export const stats = { total: 0, byStatus: {}, serverErrors: [], startedAt: Date.now() };

export function resetStats() {
  stats.total = 0;
  stats.byStatus = {};
  stats.serverErrors = [];
  stats.startedAt = Date.now();
}

export class Api {
  constructor(label = 'anon') {
    this.label = label;
    this.token = null;
    this.user = null;
  }

  async request(method, path, { body, query, headers, raw } = {}) {
    let url = `${API_BASE}${path}`;
    if (query) {
      const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''));
      if ([...qs].length) url += `?${qs}`;
    }
    const init = {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(90000),
    };
    let res;
    try {
      res = await fetch(url, init);
    } catch (err) {
      stats.total++;
      stats.byStatus.NETWORK = (stats.byStatus.NETWORK || 0) + 1;
      stats.serverErrors.push({ who: this.label, method, path, status: 'NETWORK', message: String(err?.message || err) });
      return { status: 0, ok: false, data: null, body: null, message: String(err?.message || err) };
    }
    stats.total++;
    stats.byStatus[res.status] = (stats.byStatus[res.status] || 0) + 1;
    if (raw) {
      const buffer = Buffer.from(await res.arrayBuffer());
      if (res.status >= 500) stats.serverErrors.push({ who: this.label, method, path, status: res.status, message: 'raw' });
      return { status: res.status, ok: res.ok, buffer, headers: res.headers };
    }
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    const message = parsed?.error?.message || parsed?.message || '';
    if (res.status >= 500) {
      stats.serverErrors.push({ who: this.label, method, path, status: res.status, message: String(message).slice(0, 200) });
    }
    const data = parsed && typeof parsed === 'object' && 'data' in parsed ? parsed.data : parsed;
    return { status: res.status, ok: res.ok, data, body: parsed, message: Array.isArray(message) ? message.join('; ') : String(message || ''), meta: parsed?.meta };
  }

  get(path, opts) { return this.request('GET', path, opts); }
  post(path, body, opts = {}) { return this.request('POST', path, { ...opts, body: body ?? {} }); }
  put(path, body, opts = {}) { return this.request('PUT', path, { ...opts, body: body ?? {} }); }
  patch(path, body, opts = {}) { return this.request('PATCH', path, { ...opts, body: body ?? {} }); }
  delete(path, opts) { return this.request('DELETE', path, opts); }

  async login(email, password) {
    const res = await this.post('/auth/login', { email, password });
    if (res.ok && res.data?.accessToken) {
      this.token = res.data.accessToken;
      this.user = res.data.user;
    }
    return res;
  }

  /** Đăng nhập; nếu là lần đầu thì đổi mật khẩu rồi đăng nhập lại để lấy token mới. */
  async loginReady(email, password, newPassword) {
    let res = await this.login(email, password);
    if (!res.ok) return res;
    if (res.data?.user?.isFirstLogin && newPassword) {
      const ch = await this.post('/auth/change-password', { currentPassword: password, newPassword });
      if (!ch.ok) return ch;
      res = await this.login(email, newPassword);
    }
    return res;
  }
}

/** Gom mọi mã HTTP 5xx đã gặp. */
export function serverErrorCount() {
  return stats.serverErrors.length;
}
