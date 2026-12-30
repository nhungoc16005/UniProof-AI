import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  API_BASE, BACKEND_DIR, BACKEND_MAIN, LOG_DIR, PID_FILE, SIM_PORT, SIM_WEB_PORT, UPLOAD_DIR,
  getAiPipelineTokenFallback, getSimDbUrl, protectedDbUrls,
} from './config.mjs';
import { assertSpawnEnvSafe } from './guard.mjs';
import { sleep } from './util.mjs';

export function getSimAiMode() {
  return String(process.env.SIM_AI_MODE || 'MOCK').toUpperCase() === 'ASSIST' ? 'ASSIST' : 'MOCK';
}

export function getSimAiPipelineUrl() {
  return String(process.env.SIM_AI_PIPELINE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
}

export async function checkAiServiceHealth(url = getSimAiPipelineUrl()) {
  for (const suffix of ['/health', '/api/v1/health']) {
    try {
      const res = await fetch(`${url}${suffix}`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) return true;
    } catch {}
  }
  return false;
}

export function serverEnv(url) {
  const aiMode = getSimAiMode();
  const pipelineUrl = aiMode === 'ASSIST' ? getSimAiPipelineUrl() : '';
  const pipelineToken = aiMode === 'ASSIST' ? getAiPipelineTokenFallback() : '';
  return {
    ...process.env,
    DATABASE_URL: url,
    DIRECT_URL: url,
    PORT: String(SIM_PORT),
    NODE_ENV: 'development',
    JWT_SECRET: 'sim-only-secret-not-for-real-use',
    AI_MODE: aiMode,
    AI_MOCK_DEFAULT_SCENARIO: 'GREEN',
    AI_ALLOW_DRAFT_PROCESSING: 'false',
    AI_PIPELINE_URL: pipelineUrl,
    AI_PIPELINE_TOKEN: pipelineToken,
    // Storage local (cwd = .uploads => ./uploads/evidence), không dùng Supabase.
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    BACKEND_PUBLIC_URL: `http://127.0.0.1:${SIM_PORT}`,
    CORS_ORIGINS: `http://localhost:${SIM_WEB_PORT},http://127.0.0.1:${SIM_WEB_PORT}`,
    ENABLE_SWAGGER: 'false',
    SIM_BACKEND_DIR: BACKEND_DIR,
  };
}

export async function isHealthy() {
  try {
    const res = await fetch(`${API_BASE}/health/live`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

function readPid() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

/** Bật backend sim. detached=true để giữ chạy sau khi CLI thoát (serve/--keep-server). */
export async function startServer({ detached = false, log = console.log } = {}) {
  if (await isHealthy()) {
    log(`• Backend sim đã chạy sẵn tại :${SIM_PORT} (dùng lại)`);
    return { reused: true, pid: readPid() };
  }
  if (!fs.existsSync(BACKEND_MAIN)) {
    throw new Error(`Chưa build backend: thiếu ${BACKEND_MAIN}. Hãy chạy "npm run build" trong apps/backend (không bị simulator sửa).`);
  }
  const url = getSimDbUrl();
  const env = serverEnv(url);
  assertSpawnEnvSafe(env, url, protectedDbUrls());
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFile = path.join(LOG_DIR, 'server.log');
  const out = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [BACKEND_MAIN], {
    cwd: UPLOAD_DIR, // upload local nằm trong tools/simulator/.uploads/uploads/evidence
    env,
    detached,
    stdio: ['ignore', out, out],
  });
  fs.writeFileSync(PID_FILE, String(child.pid));
  if (detached) child.unref();
  for (let i = 0; i < 90; i++) {
    if (await isHealthy()) {
      log(`• Backend sim chạy tại http://127.0.0.1:${SIM_PORT}/api (AI_MODE=${getSimAiMode()}, log: ${path.relative(process.cwd(), logFile)})`);
      return { reused: false, pid: child.pid, child };
    }
    if (child.exitCode !== null) break;
    await sleep(1000);
  }
  throw new Error(`Backend sim không khởi động được. Xem ${logFile}`);
}

export function stopServer(log = console.log) {
  const pid = readPid();
  if (!pid) {
    log('• Không có backend sim đang chạy.');
    return false;
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch {}
  fs.rmSync(PID_FILE, { force: true });
  log(`• Đã dừng backend sim (pid ${pid}).`);
  return true;
}

export const _unused = 0;
