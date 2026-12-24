import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeSimDatabase, deriveSimUrl } from './guard.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SIM_DIR = path.resolve(here, '..');
export const ROOT_DIR = path.resolve(SIM_DIR, '..', '..');
export const BACKEND_DIR = path.join(ROOT_DIR, 'apps', 'backend');
export const BACKEND_MAIN = path.join(BACKEND_DIR, 'dist', 'main.js');
export const SCHEMA_PATH = path.join(BACKEND_DIR, 'prisma', 'schema.prisma');
export const UPLOAD_DIR = path.join(SIM_DIR, '.uploads');
export const LOG_DIR = path.join(SIM_DIR, '.logs');
export const PID_FILE = path.join(SIM_DIR, '.sim-server.pid');

export const SIM_PORT = Number(process.env.SIM_PORT || 3100);
export const SIM_WEB_PORT = Number(process.env.SIM_WEB_PORT || 5174);
export const API_BASE = `http://127.0.0.1:${SIM_PORT}/api`;

/** Đọc các khóa cần thiết từ file .env (chỉ đọc, không sửa, không in giá trị). */
function readEnvFile(file, keys) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || !keys.includes(m[1])) continue;
    out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

/** Các URL DB của dự án gốc — chỉ dùng để (1) mượn thông tin kết nối, (2) khóa bảo vệ. */
export function protectedDbUrls() {
  const fromEnvFile = readEnvFile(path.join(BACKEND_DIR, '.env'), ['DATABASE_URL', 'DIRECT_URL']);
  return [fromEnvFile.DATABASE_URL, fromEnvFile.DIRECT_URL, process.env.DATABASE_URL, process.env.DIRECT_URL].filter(Boolean);
}

function readComposeConnection() {
  // Dự phòng: dựng URL từ docker-compose.yml nếu apps/backend/.env không có DATABASE_URL.
  const file = path.join(ROOT_DIR, 'docker-compose.yml');
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const user = text.match(/POSTGRES_USER:\s*(\S+)/)?.[1];
  const pass = text.match(/POSTGRES_PASSWORD:\s*(\S+)/)?.[1];
  const port = text.match(/'(\d+):5432'/)?.[1] || '5432';
  if (!user || !pass) return null;
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@127.0.0.1:${port}/postgres?schema=public`;
}

export function readEnvValue(file, key) {
  return readEnvFile(file, [key])[key] || '';
}

export function getAiPipelineTokenFallback() {
  return (
    process.env.SIM_AI_PIPELINE_TOKEN ||
    readEnvValue(path.join(SIM_DIR, '.env'), 'SIM_AI_PIPELINE_TOKEN') ||
    readEnvValue(path.join(ROOT_DIR, 'apps', 'ai-service', '.env'), 'AI_PIPELINE_TOKEN') ||
    readEnvValue(path.join(BACKEND_DIR, '.env'), 'AI_PIPELINE_TOKEN') ||
    ''
  );
}

export function getSimDbUrl() {
  const simEnv = readEnvFile(path.join(SIM_DIR, '.env'), ['SIM_DATABASE_URL']);
  let url = process.env.SIM_DATABASE_URL || simEnv.SIM_DATABASE_URL;
  if (!url) {
    const base = protectedDbUrls()[0] || readComposeConnection();
    if (!base) throw new Error('Không tìm thấy thông tin kết nối PostgreSQL. Hãy đặt SIM_DATABASE_URL.');
    url = deriveSimUrl(base);
  }
  assertSafeSimDatabase(url, protectedDbUrls());
  return url;
}
