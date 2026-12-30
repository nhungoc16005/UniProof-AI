#!/usr/bin/env node
import { dbInit, dbReset, dbDrop } from './lib/db.mjs';
import { startServer, stopServer } from './lib/server.mjs';
import { SIM_PORT, SIM_WEB_PORT, API_BASE } from './lib/config.mjs';
import { sleep } from './lib/util.mjs';

function parseArgs(argv) {
  const opts = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) opts[m[1]] = m[2] === undefined ? true : m[2];
  }
  return opts;
}

function webHint() {
  return [
    '',
    'Mở giao diện song song (không đụng bản gốc :5173/:3000):',
    `  cd apps/web && VITE_API_URL=${API_BASE} npx vite --port ${SIM_WEB_PORT}`,
    `  → http://localhost:${SIM_WEB_PORT}   (Backend sim: http://127.0.0.1:${SIM_PORT}/api)`,
  ].join('\n');
}

const [command, ...rest] = process.argv.slice(2);
const opts = parseArgs(rest);

async function main() {
  switch (command) {
    case 'db:init':
      await dbInit();
      break;
    case 'db:reset':
      await dbReset();
      break;
    case 'db:drop':
      await dbDrop();
      break;
    case 'stop':
      stopServer();
      break;
    case 'serve': {
      await dbInit();
      await startServer({ detached: false });
      console.log(webHint());
      console.log('\nNhấn Ctrl+C để dừng backend sim.');
      const shutdown = () => { stopServer(); process.exit(0); };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      process.on('uncaughtException', (err) => { console.error(err); stopServer(); process.exit(1); });
      process.on('unhandledRejection', (err) => { console.error(err); stopServer(); process.exit(1); });
      while (true) await sleep(60000);
    }
    case 'panel': {
      const { startPanelServer } = await import('./panel/server.mjs');
      await startPanelServer();
      const shutdown = () => { stopServer(); process.exit(0); };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      process.on('uncaughtException', (err) => { console.error(err); stopServer(); process.exit(1); });
      process.on('unhandledRejection', (err) => { console.error(err); stopServer(); process.exit(1); });
      while (true) await sleep(60000);
    }
    case 'ui': {
      const { startUiServer, stopSimWeb } = await import('./ui/server.mjs');
      await startUiServer();
      const shutdown = () => { stopSimWeb(); stopServer(); process.exit(0); };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      process.on('uncaughtException', (err) => { console.error(err); shutdown(); });
      process.on('unhandledRejection', (err) => { console.error(err); shutdown(); });
      while (true) await sleep(60000);
    }
    case 'run': {
      const { runSimulation } = await import('./stages/run.mjs');
      const code = await runSimulation(opts, webHint);
      process.exit(code);
    }
    default:
      console.log(`Lệnh: db:init | db:reset | db:drop | serve | stop | run [--count=100 --concurrency=10 --until=setup|students|staff|full --leave-pending=5 --keep-server]`);
      process.exit(command ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(`\n❌ ${err.message}`);
  process.exit(1);
});
