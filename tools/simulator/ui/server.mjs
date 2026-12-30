import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  API_BASE, BACKEND_DIR, ROOT_DIR, SIM_PORT, SIM_WEB_PORT, getSimDbUrl,
} from '../lib/config.mjs';
import { dbExists, dbInit, dbReset, SIM_ADMIN } from '../lib/db.mjs';
import { isHealthy, startServer, stopServer } from '../lib/server.mjs';
import { stats } from '../lib/http.mjs';
import { allChecks } from '../lib/report.mjs';
import { runSimulation } from '../stages/run.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));
const UI_PORT = Number(process.env.SIM_UI_PORT || 3101);
const WEB_DIR = path.join(ROOT_DIR, 'apps', 'web');

let webChild = null;
const simRunner = {
  running: false,
  stage: 'idle',
  lastError: null,
  lastFinishedAt: null,
  logs: [],
  config: { count: 20, until: 'full', leavePending: 0 },
};

function pushLog(msg) {
  const line = `[${new Date().toLocaleTimeString('vi-VN', { hour12: false })}] ${msg}`;
  simRunner.logs.push(line);
  if (simRunner.logs.length > 150) simRunner.logs.shift();
}

async function isWebUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${SIM_WEB_PORT}/`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

export async function startSimWeb() {
  if (await isWebUp()) return { reused: true };
  webChild = spawn('npx', ['vite', '--port', String(SIM_WEB_PORT), '--host', '127.0.0.1'], {
    cwd: WEB_DIR,
    env: { ...process.env, VITE_API_URL: API_BASE },
    stdio: 'ignore',
    detached: true,
  });
  webChild.unref();
  for (let i = 0; i < 30; i++) {
    if (await isWebUp()) return { reused: false, pid: webChild.pid };
    await new Promise((r) => setTimeout(r, 500));
  }
  return { reused: false, warning: 'Vite chưa kịp sẵn sàng' };
}

export function stopSimWeb() {
  if (webChild?.pid) {
    try { process.kill(-webChild.pid, 'SIGTERM'); } catch {}
    try { process.kill(webChild.pid, 'SIGTERM'); } catch {}
    webChild = null;
  }
}

async function readDbSnapshot() {
  if (!(await dbExists())) {
    return { ready: false };
  }
  const { PrismaClient } = backendRequire('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: getSimDbUrl(), log: [] });
  try {
    const [
      terms,
      usersByRole,
      evidencesByStatus,
      jobsByStatus,
      handoffsByStatus,
      appealsByStatus,
      recentAudits,
      recentNotifs,
      sampleUsers,
    ] = await Promise.all([
      prisma.term.findMany({ orderBy: { createdAt: 'desc' }, take: 3, select: { id: true, code: true, name: true, status: true, workflowEnabled: true, evidenceBasisWorkflowEnabled: true } }),
      prisma.user.groupBy({ by: ['role'], _count: true }),
      prisma.evidence.groupBy({ by: ['status'], _count: true }),
      prisma.aiProcessingJob.groupBy({ by: ['status'], _count: true }),
      prisma.assessmentHandoff.groupBy({ by: ['status'], _count: true }),
      prisma.appeal.groupBy({ by: ['status'], _count: true }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, action: true, entityType: true, createdAt: true, user: { select: { email: true, role: true } } },
      }),
      prisma.notification.groupBy({ by: ['type'], _count: true }),
      prisma.user.findMany({
        where: { email: { in: [SIM_ADMIN.email, 'sim.staff.cntt@dut.udn.vn', 'sim.staff.dien@dut.udn.vn', 'sim.sv.0001@sv.dut.udn.vn', 'sim.sv.0002@sv.dut.udn.vn'] } },
        select: { email: true, role: true, fullName: true, studentCode: true },
      }),
    ]);

    const toMap = (rows, key) => Object.fromEntries(rows.map((r) => [r[key], r._count]));
    const passwordFor = (u) => u.role === 'ADMIN' ? SIM_ADMIN.password : u.role === 'STAFF' ? 'Sim@Staff123' : 'Sim@Student123';

    return {
      ready: true,
      terms,
      counts: {
        users: toMap(usersByRole, 'role'),
        evidences: toMap(evidencesByStatus, 'status'),
        aiJobs: toMap(jobsByStatus, 'status'),
        handoffs: toMap(handoffsByStatus, 'status'),
        appeals: toMap(appealsByStatus, 'status'),
        notifications: toMap(recentNotifs, 'type'),
      },
      recentAudits,
      accounts: sampleUsers.map((u) => ({
        role: u.role,
        email: u.email,
        password: passwordFor(u),
        label: u.studentCode ? `${u.fullName} (${u.studentCode})` : u.fullName,
      })),
    };
  } catch (err) {
    return { ready: false, error: err.message };
  } finally {
    await prisma.$disconnect();
  }
}

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

export async function startUiServer() {
  await dbInit((m) => pushLog(m));
  await startServer({ detached: true, log: (m) => pushLog(m) });
  await startSimWeb();

  const htmlPath = path.join(here, 'index.html');
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${UI_PORT}`);
    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(htmlPath, 'utf8'));
      return;
    }

    if (req.method === 'GET' && u.pathname === '/sim-api/state') {
      const [backendUp, webUp, db] = await Promise.all([isHealthy(), isWebUp(), readDbSnapshot()]);
      const checks = allChecks();
      return json(res, 200, {
        ports: { ui: UI_PORT, backend: SIM_PORT, web: SIM_WEB_PORT },
        aiMode: 'MOCK',
        backendUp,
        webUp,
        runner: simRunner,
        stats: { total: stats.total, byStatus: stats.byStatus, serverErrors: stats.serverErrors.length },
        checks: {
          passed: checks.filter((c) => c.pass).length,
          failed: checks.filter((c) => !c.pass).length,
          items: checks,
        },
        db,
      });
    }

    if (req.method === 'POST' && u.pathname === '/sim-api/run') {
      if (simRunner.running) return json(res, 409, { error: 'Đang có kịch bản giả lập chạy.' });
      const body = await readBody(req);
      const count = Math.max(4, Math.min(200, Number(body.count ?? 20)));
      const until = ['setup', 'students', 'staff', 'full'].includes(body.until) ? body.until : 'full';
      const leavePending = Math.max(0, Number(body.leavePending ?? 0));

      simRunner.running = true;
      simRunner.stage = until;
      simRunner.lastError = null;
      simRunner.config = { count, until, leavePending };
      pushLog(`Bắt đầu chạy giả lập: count=${count}, until=${until}, leavePending=${leavePending} (AI_MODE=MOCK)`);

      (async () => {
        try {
          const code = await runSimulation(
            { count, concurrency: 10, until, 'leave-pending': leavePending, 'keep-server': true },
            () => '',
          );
          simRunner.lastFinishedAt = new Date().toISOString();
          pushLog(code === 0 ? `Hoàn tất giả lập (${until}) — TẤT CẢ PASS!` : `Hoàn tất (${until}) — có mục FAIL, xem bảng kiểm toán.`);
        } catch (err) {
          simRunner.lastError = err.message;
          pushLog(`Lỗi giả lập: ${err.message}`);
        } finally {
          simRunner.running = false;
          simRunner.stage = 'idle';
        }
      })();

      return json(res, 202, { started: true });
    }

    if (req.method === 'POST' && u.pathname === '/sim-api/db/reset') {
      if (simRunner.running) return json(res, 409, { error: 'Đợi kịch bản đang chạy xong trước khi reset DB.' });
      stopServer((m) => pushLog(m));
      await dbReset((m) => pushLog(m));
      await startServer({ detached: true, log: (m) => pushLog(m) });
      return json(res, 200, { reset: true });
    }

    if (req.method === 'POST' && u.pathname === '/sim-api/server/start') {
      await startServer({ detached: true, log: (m) => pushLog(m) });
      return json(res, 200, { up: true });
    }

    if (req.method === 'POST' && u.pathname === '/sim-api/server/stop') {
      stopServer((m) => pushLog(m));
      return json(res, 200, { up: false });
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(UI_PORT, '127.0.0.1', resolve));
  console.log(`\n🎛️  EduPoint Simulator Control Panel: http://127.0.0.1:${UI_PORT}`);
  console.log(`   • App EduPoint (Mock DB + AI_MODE=MOCK): http://localhost:${SIM_WEB_PORT}`);
  console.log(`   • Backend Sim API: http://127.0.0.1:${SIM_PORT}/api`);
  console.log('   Nhấn Ctrl+C để dừng.');
}
