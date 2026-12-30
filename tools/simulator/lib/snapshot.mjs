import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { SIM_DIR, UPLOAD_DIR, getSimDbUrl, protectedDbUrls } from './config.mjs';
import { assertSafeSimDatabase } from './guard.mjs';
import { isHealthy, startServer, stopServer } from './server.mjs';

export const SNAPSHOT_DIR = path.join(SIM_DIR, '.snapshots');
export const MANIFEST_PATH = path.join(SNAPSHOT_DIR, 'manifest.json');
export const MAX_SNAPSHOTS = 10;

/**
 * Luôn kiểm tra khóa bảo vệ guard.mjs trước mọi thao tác dump / restore.
 * Không bao giờ chạm edupoint_db hoặc Supabase.
 */
export function assertSafeSnapshotTarget(simUrl = getSimDbUrl(), protectedUrls = protectedDbUrls()) {
  return assertSafeSimDatabase(simUrl, protectedUrls);
}

function loadManifest() {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return [];
    const data = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveManifest(items) {
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(items, null, 2));
}

export function listSnapshots() {
  const items = loadManifest().filter((item) => item?.file && fs.existsSync(path.join(SNAPSHOT_DIR, item.file)));
  saveManifest(items);
  return items;
}

function hasLocalBinary(bin) {
  try {
    execFileSync('which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function findPostgresContainer(port = '5432') {
  try {
    const out = execFileSync('docker', ['ps', '--filter', `publish=${port}`, '--format', '{{.Names}}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first) return first;
  } catch {
    // ignore
  }
  return process.env.SIM_PG_CONTAINER || 'edupoint-postgres';
}

function resolvePgPassword(simUrl) {
  try {
    const u = new URL(simUrl);
    return decodeURIComponent(u.password || '');
  } catch {
    return '';
  }
}

function runDumpToFile(simUrl, simInfo, outFile) {
  const password = resolvePgPassword(simUrl);
  const useLocal = hasLocalBinary('pg_dump');

  return new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(outFile);
    let stderr = '';

    let child;
    if (useLocal) {
      child = spawn(
        'pg_dump',
        ['-Fc', '-h', simInfo.host, '-p', simInfo.port, '-U', simInfo.user, '-d', simInfo.database],
        { env: { ...process.env, PGPASSWORD: password }, stdio: ['ignore', 'pipe', 'pipe'] },
      );
    } else {
      const container = findPostgresContainer(simInfo.port);
      child = spawn(
        'docker',
        ['exec', '-i', '-e', `PGPASSWORD=${password}`, container, 'pg_dump', '-Fc', '-U', simInfo.user, '-d', simInfo.database],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
    }

    child.stdout.pipe(outStream);
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      outStream.close();
      reject(new Error(`Không chạy được pg_dump: ${err.message}`));
    });
    child.on('close', (code) => {
      outStream.close(() => {
        if (code === 0) resolve();
        else reject(new Error(`pg_dump thất bại (mã ${code}): ${stderr.trim()}`));
      });
    });
  });
}

function runRestoreFromFile(simUrl, simInfo, inFile) {
  const password = resolvePgPassword(simUrl);
  const useLocal = hasLocalBinary('pg_restore');

  return new Promise((resolve, reject) => {
    const inStream = fs.createReadStream(inFile);
    let stderr = '';

    let child;
    if (useLocal) {
      child = spawn(
        'pg_restore',
        ['--clean', '--if-exists', '--no-owner', '--no-privileges', '-h', simInfo.host, '-p', simInfo.port, '-U', simInfo.user, '-d', simInfo.database],
        { env: { ...process.env, PGPASSWORD: password }, stdio: ['pipe', 'ignore', 'pipe'] },
      );
    } else {
      const container = findPostgresContainer(simInfo.port);
      child = spawn(
        'docker',
        [
          'exec', '-i', '-e', `PGPASSWORD=${password}`, container,
          'pg_restore', '--clean', '--if-exists', '--no-owner', '--no-privileges', '-U', simInfo.user, '-d', simInfo.database,
        ],
        { stdio: ['pipe', 'ignore', 'pipe'] },
      );
    }

    inStream.pipe(child.stdin);
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => reject(new Error(`Không chạy được pg_restore: ${err.message}`)));
    child.on('close', (code) => {
      // pg_restore có thể trả code 1 nếu có warning nhẹ khi drop object chưa tồn tại, nhưng nếu có ERROR: thì fail
      if (code === 0 || (code === 1 && !/ERROR:/i.test(stderr))) resolve();
      else reject(new Error(`pg_restore thất bại (mã ${code}): ${stderr.trim()}`));
    });
  });
}

export async function createSnapshot(label = 'Mốc thủ công', log = () => {}) {
  const simUrl = getSimDbUrl();
  const simInfo = assertSafeSnapshotTarget(simUrl, protectedDbUrls());
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });

  const id = `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const snapDir = path.join(SNAPSHOT_DIR, id);
  fs.mkdirSync(snapDir, { recursive: true });
  const file = path.join(id, 'db.dump');
  const fullPath = path.join(SNAPSHOT_DIR, file);
  const uploadsBackupDir = path.join(snapDir, 'uploads');

  await runDumpToFile(simUrl, simInfo, fullPath);
  if (fs.existsSync(UPLOAD_DIR)) {
    fs.cpSync(UPLOAD_DIR, uploadsBackupDir, { recursive: true });
  }
  const stat = fs.statSync(fullPath);

  const items = listSnapshots();
  items.unshift({
    id,
    label: String(label || 'Mốc thủ công'),
    createdAt: new Date().toISOString(),
    file,
    hasUploads: fs.existsSync(uploadsBackupDir),
    sizeBytes: stat.size,
    dbName: simInfo.database,
  });

  while (items.length > MAX_SNAPSHOTS) {
    const dropped = items.pop();
    if (dropped?.id) {
      try { fs.rmSync(path.join(SNAPSHOT_DIR, dropped.id), { recursive: true, force: true }); } catch {}
    }
    if (dropped?.file) {
      try { fs.rmSync(path.join(SNAPSHOT_DIR, dropped.file), { force: true }); } catch {}
    }
  }
  saveManifest(items);
  log(`💾 Đã chụp snapshot "${label}" (${Math.round(stat.size / 1024)} KB, kèm .uploads).`);
  return items[0];
}

export async function restoreSnapshot(snapshotId = null, log = () => {}) {
  const simUrl = getSimDbUrl();
  const simInfo = assertSafeSnapshotTarget(simUrl, protectedDbUrls());
  const items = listSnapshots();
  if (!items.length) {
    throw new Error('Chưa có snapshot nào để quay lại (Undo).');
  }
  const target = snapshotId ? items.find((x) => x.id === snapshotId) : items[0];
  if (!target) {
    throw new Error(`Không tìm thấy snapshot "${snapshotId}".`);
  }
  const fullPath = path.join(SNAPSHOT_DIR, target.file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Tệp snapshot "${target.file}" không tồn tại.`);
  }
  const uploadsBackupDir = path.join(SNAPSHOT_DIR, target.id, 'uploads');

  const wasRunning = await isHealthy();
  if (wasRunning) {
    stopServer(log);
  }
  try {
    await runRestoreFromFile(simUrl, simInfo, fullPath);
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    if (fs.existsSync(uploadsBackupDir)) {
      fs.cpSync(uploadsBackupDir, UPLOAD_DIR, { recursive: true });
    }
    log(`↩️ Đã khôi phục snapshot "${target.label}" (${target.dbName} + .uploads).`);
  } finally {
    if (wasRunning) {
      await startServer({ detached: true, log });
    }
  }
  return target;
}
