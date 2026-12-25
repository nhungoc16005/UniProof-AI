import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BACKEND_DIR, SIM_PORT, SIM_WEB_PORT, getSimDbUrl } from '../lib/config.mjs';
import { dbExists, dbInit } from '../lib/db.mjs';
import { checkAiServiceHealth, getSimAiMode, getSimAiPipelineUrl, isHealthy, startServer, stopServer } from '../lib/server.mjs';
import { createSnapshot, listSnapshots, restoreSnapshot } from '../lib/snapshot.mjs';
import {
  SAMPLE_ACCOUNTS,
  actionAdminFacultySend,
  actionAdminFailedAiJobs,
  actionAdminLockStudent,
  actionAdminPrepareAppeals,
  actionAdminProfileIssue,
  actionAdminPumpBase,
  actionAdminPumpThreeBatches,
  actionAdminReadyToClose,
  actionResetBase,
  actionStaffPrepareAppeals,
  actionStaffPrepareQuickApprove,
  actionStaffPrepareRejectedAppeal,
  actionStaffPrepareReturnRejected,
  actionStaffPumpGrounding,
  actionStaffPumpMatrix18,
  actionStaffPumpStudents,
  actionStaffReviewDeadline,
  actionStudentDeadline,
  actionStudentDeductDefaultPass,
  actionStudentDraft,
  actionStudentFastPublish,
  actionStudentInit,
  actionStudentSubmitAndWaitAi,
  actionTermState,
  actionTermTimeline,
} from './actions.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));
const PANEL_PORT = Number(process.env.SIM_PANEL_PORT || 4100);

const state = {
  busy: false,
  currentAction: null,
  lastResult: null,
  logs: [],
};

function pushLog(msg) {
  const line = `[${new Date().toLocaleTimeString('vi-VN', { hour12: false })}] ${msg}`;
  state.logs.push(line);
  if (state.logs.length > 120) state.logs.shift();
}

async function readLiveStatus() {
  if (!(await dbExists())) return { ready: false };
  const { PrismaClient } = backendRequire('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: getSimDbUrl(), log: [] });
  try {
    const termRow = await prisma.term.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, name: true, status: true, workflowEnabled: true, submissionDeadline: true, reviewDeadline: true, appealDeadline: true },
    });
    let correctionOnly = false;
    if (termRow && termRow.status === 'REVIEWING' && termRow.workflowEnabled) {
      const reopened = await prisma.auditLog.findFirst({
        where: { entityType: 'Term', entityId: termRow.id, action: 'TERM_REOPENED' },
        select: { id: true },
      });
      correctionOnly = Boolean(reopened);
    }
    const term = termRow ? { ...termRow, correctionOnly } : null;
    const [
      studentCount,
      submittedCount,
      aiRunningCount,
      aiFailedCount,
      pendingAppealCount,
      sentHandoffCount,
      publishedCount,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'STUDENT', isActive: true } }),
      term ? prisma.assessmentSubmission.count({ where: { termId: term.id, status: 'SUBMITTED' } }) : 0,
      prisma.aiProcessingJob.count({ where: { status: { in: ['QUEUED', 'PROCESSING'] } } }),
      prisma.aiProcessingJob.count({ where: { status: 'FAILED' } }),
      term ? prisma.appeal.count({ where: { termId: term.id, status: 'PENDING' } }) : 0,
      term ? prisma.assessmentHandoff.count({ where: { termId: term.id, status: 'SENT' } }) : 0,
      term ? prisma.assessmentPublication.count({ where: { termId: term.id } }) : 0,
    ]);
    return {
      ready: true,
      term,
      studentCount,
      submittedCount,
      aiRunningCount,
      aiFailedCount,
      pendingAppealCount,
      sentHandoffCount,
      publishedCount,
    };
  } catch (err) {
    return { ready: false, error: err.message };
  } finally {
    await prisma.$disconnect();
  }
}

function sendJson(res, code, data) {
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

const ACTION_MAP = {
  reset: actionResetBase,
  'student/init': actionStudentInit,
  'student/draft': actionStudentDraft,
  'student/submit-ai': actionStudentSubmitAndWaitAi,
  'student/deadline': actionStudentDeadline,
  'term/state': actionTermState,
  'term/timeline': actionTermTimeline,
  'student/fast-publish': actionStudentFastPublish,
  'student/deduct-default-pass': actionStudentDeductDefaultPass,
  'staff/pump-students': actionStaffPumpStudents,
  'staff/pump-matrix-18': actionStaffPumpMatrix18,
  'staff/pump-grounding': actionStaffPumpGrounding,
  'staff/prepare-appeals': actionStaffPrepareAppeals,
  'staff/prepare-quick-approve': actionStaffPrepareQuickApprove,
  'staff/prepare-rejected-appeal': actionStaffPrepareRejectedAppeal,
  'staff/prepare-return-rejected': actionStaffPrepareReturnRejected,
  'staff/review-deadline': actionStaffReviewDeadline,
  'admin/pump-base': actionAdminPumpBase,
  'admin/faculty-send': actionAdminFacultySend,
  'admin/failed-ai': actionAdminFailedAiJobs,
  'admin/profile-issue': actionAdminProfileIssue,
  'admin/prepare-appeals': actionAdminPrepareAppeals,
  'admin/lock-student': actionAdminLockStudent,
  'admin/pump-three-batches': actionAdminPumpThreeBatches,
  'admin/ready-close': actionAdminReadyToClose,
};

export async function startPanelServer({ quiet = false } = {}) {
  // Đảm bảo DB sim & Backend sim (:3100, AI_MODE=MOCK, không dùng shim DI) sẵn sàng
  process.env.SIM_NO_DI_PATCH = '1';
  await dbInit((m) => pushLog(m));
  await startServer({ detached: true, log: (m) => pushLog(m) });

  const htmlPath = path.join(here, 'index.html');
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${PANEL_PORT}`);

    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(htmlPath, 'utf8'));
      return;
    }

    if (req.method === 'GET' && u.pathname === '/api/state') {
      const [backendUp, live] = await Promise.all([isHealthy(), readLiveStatus()]);
      return sendJson(res, 200, {
        ports: { panel: PANEL_PORT, backend: SIM_PORT, web: SIM_WEB_PORT },
        aiMode: getSimAiMode(),
        aiPipelineUrl: getSimAiPipelineUrl(),
        backendUp,
        busy: state.busy,
        currentAction: state.currentAction,
        lastResult: state.lastResult,
        logs: state.logs,
        accounts: SAMPLE_ACCOUNTS,
        snapshots: listSnapshots(),
        live,
      });
    }

    if (req.method === 'POST' && u.pathname === '/api/ai-mode') {
      if (state.busy) return sendJson(res, 409, { error: `Đang thực hiện "${state.currentAction}".` });
      const body = await readBody(req);
      const nextMode = String(body.mode || '').toUpperCase() === 'ASSIST' ? 'ASSIST' : 'MOCK';
      state.busy = true;
      state.currentAction = 'ai-mode';
      try {
        if (nextMode === 'ASSIST') {
          const aiUrl = getSimAiPipelineUrl();
          const up = await checkAiServiceHealth(aiUrl);
          if (!up) {
            throw new Error(`AI Service Python (${aiUrl}) chưa chạy. Hãy bật "uvicorn src.main:app --port 8000" ở apps/ai-service trước khi chuyển sang ASSIST.`);
          }
        }
        process.env.SIM_AI_MODE = nextMode;
        stopServer(pushLog);
        await startServer({ detached: true, log: pushLog });
        pushLog(`🤖 Đã chuyển Backend Sim sang AI_MODE=${nextMode}.`);
        return sendJson(res, 200, {
          ok: true,
          aiMode: nextMode,
          message: `Đã chuyển sang AI_MODE=${nextMode}${nextMode === 'ASSIST' ? ` (nối Python ${getSimAiPipelineUrl()})` : ' (giả lập nhanh)'}.`,
        });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Chuyển chế độ AI thất bại.' });
      } finally {
        state.busy = false;
        state.currentAction = null;
      }
    }

    if (req.method === 'POST' && u.pathname === '/api/snapshots') {
      if (state.busy) return sendJson(res, 409, { error: `Đang thực hiện "${state.currentAction}".` });
      const body = await readBody(req);
      state.busy = true;
      state.currentAction = 'snapshot/create';
      try {
        const snap = await createSnapshot(body.label || 'Mốc thủ công', pushLog);
        return sendJson(res, 200, { ok: true, message: `Đã lưu mốc "${snap.label}".`, snapshot: snap });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Lưu mốc thất bại.' });
      } finally {
        state.busy = false;
        state.currentAction = null;
      }
    }

    if (req.method === 'POST' && u.pathname === '/api/snapshots/undo') {
      if (state.busy) return sendJson(res, 409, { error: `Đang thực hiện "${state.currentAction}".` });
      const body = await readBody(req);
      state.busy = true;
      state.currentAction = 'snapshot/undo';
      try {
        const snap = await restoreSnapshot(body.snapshotId || null, pushLog);
        return sendJson(res, 200, { ok: true, message: `Đã khôi phục mốc "${snap.label}".`, snapshot: snap });
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Khôi phục thất bại.' });
      } finally {
        state.busy = false;
        state.currentAction = null;
      }
    }

    if (req.method === 'POST' && u.pathname.startsWith('/api/action/')) {
      const actionKey = u.pathname.slice('/api/action/'.length);
      const handler = ACTION_MAP[actionKey];
      if (!handler) return sendJson(res, 404, { error: `Không tìm thấy tác vụ "${actionKey}".` });
      if (state.busy) {
        return sendJson(res, 409, { error: `Đang thực hiện "${state.currentAction}". Vui lòng đợi hoàn tất.` });
      }
      const body = await readBody(req);
      state.busy = true;
      state.currentAction = actionKey;
      try {
        if (await dbExists()) {
          const actionLabels = {
            reset: 'Reset DB giả lập',
            'student/init': 'Khởi tạo Preset SV 16/16',
            'student/draft': 'Áp dụng chế độ minh chứng',
            'student/submit-ai': 'Nộp phiếu + Chờ AI',
            'student/deadline': 'Đổi hạn nộp SV',
            'term/state': 'Đổi trạng thái kỳ',
            'student/fast-publish': 'Đẩy nhanh ĐÃ CÔNG BỐ',
            'student/deduct-default-pass': 'Khoa trừ TC6/TC11 & Công bố',
            'staff/pump-students': `Bơm ${body.count || 20} SV`,
            'staff/pump-matrix-18': 'Bơm trọn bộ 18 SV ma trận',
            'staff/pump-grounding': 'Bơm hoạt động & căn cứ',
            'staff/prepare-appeals': 'Chuẩn bị Phúc khảo',
            'staff/prepare-quick-approve': 'Bơm ca Duyệt nhanh',
            'staff/prepare-rejected-appeal': 'Tạo ca Phúc khảo REJECTED',
            'staff/prepare-return-rejected': 'Tạo ca Trả SV REJECTED',
            'staff/review-deadline': 'Đổi hạn chấm Khoa',
            'admin/faculty-send': 'Khoa duyệt & bàn giao CTSV',
            'admin/failed-ai': 'Tạo job AI lỗi',
            'admin/profile-issue': 'SV báo sai hồ sơ',
            'admin/prepare-appeals': 'Phúc khảo chờ nhắc Khoa',
            'admin/lock-student': 'Khóa 1 SV giữa kỳ',
            'admin/pump-three-batches': 'Bơm đủ 3 lô Import',
            'admin/ready-close': 'Sẵn sàng chốt CLOSED',
          };
          await createSnapshot(`Trước khi bấm: ${actionLabels[actionKey] || actionKey}`, pushLog);
        }
        const result = await handler(body, pushLog);
        state.lastResult = { ok: true, action: actionKey, at: new Date().toISOString(), ...result };
        return sendJson(res, 200, state.lastResult);
      } catch (err) {
        const message = err?.message || 'Có lỗi xảy ra khi chuẩn bị dữ liệu.';
        pushLog(`❌ Lỗi (${actionKey}): ${message}`);
        state.lastResult = { ok: false, action: actionKey, at: new Date().toISOString(), message };
        return sendJson(res, 400, { error: message, ...state.lastResult });
      } finally {
        state.busy = false;
        state.currentAction = null;
      }
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(PANEL_PORT, '127.0.0.1', resolve));
  if (!quiet) {
    console.log(`\n🎛️  Bảng Điều Khiển Test EduPoint: http://127.0.0.1:${PANEL_PORT}`);
    console.log(`   • Backend Sim (AI_MODE=MOCK): http://127.0.0.1:${SIM_PORT}/api`);
    console.log(`   • Mở tab FE song song bằng lệnh:`);
    console.log(`     VITE_API_URL=http://127.0.0.1:${SIM_PORT}/api npm --prefix apps/web run dev -- --port ${SIM_WEB_PORT}`);
    console.log('   Nhấn Ctrl+C để dừng.\n');
  }
  return server;
}
