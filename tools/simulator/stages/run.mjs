import { dbReset } from '../lib/db.mjs';
import { startServer, stopServer } from '../lib/server.mjs';
import { stats, resetStats } from '../lib/http.mjs';
import { allChecks, printReport, resetChecks } from '../lib/report.mjs';
import { runSetup } from './setup.mjs';
import { runStudents } from './students.mjs';
import { runStaff } from './staff.mjs';
import { runFull } from './full.mjs';
import { runAudit } from './audit.mjs';

const VALID_UNTIL = new Set(['setup', 'students', 'staff', 'full']);

export async function runSimulation(opts, webHint) {
  const count = Math.max(4, Number(opts.count ?? 100));
  const concurrency = Math.max(1, Number(opts.concurrency ?? 10));
  const until = String(opts.until || 'full');
  const leavePending = Math.max(0, Number(opts['leave-pending'] ?? 0));
  const keepServer = Boolean(opts['keep-server']);

  if (!VALID_UNTIL.has(until)) {
    throw new Error(`--until="${until}" không hợp lệ (chỉ nhận setup|students|staff|full).`);
  }

  resetStats();
  resetChecks();
  console.log(`\n🚀 EduPoint Simulator — count=${count}, concurrency=${concurrency}, until=${until}, leave-pending=${leavePending}, keep-server=${keepServer}`);
  stopServer(() => {});
  await dbReset();
  const srv = await startServer({ detached: keepServer });

  const ctx = { count, concurrency, until, leavePending, keepServer, startedAt: Date.now() };
  let runError = null;
  try {
    await runSetup(ctx);
    if (until === 'students' || until === 'staff' || until === 'full') {
      await runStudents(ctx);
    }
    if (until === 'staff' || until === 'full') {
      await runStaff(ctx);
    }
    if (until === 'full') {
      await runFull(ctx);
    }
    await runAudit(ctx);
  } catch (err) {
    runError = err;
    console.error(`\n❌ Lỗi trong quá trình giả lập: ${err.message}`);
  } finally {
    if (!keepServer && !srv.reused) {
      stopServer();
    }
  }

  const summary = printReport({
    stats,
    students: count,
    startedAt: ctx.startedAt,
    accounts: ctx.accountsSummary || [],
    notes: [...(ctx.notes || []), ...(keepServer ? [webHint()] : [])],
  });

  if (runError || summary.failed > 0 || allChecks().length === 0) return 1;
  return 0;
}
