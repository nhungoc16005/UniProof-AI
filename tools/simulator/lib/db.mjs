import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import {
  BACKEND_DIR, SCHEMA_PATH, UPLOAD_DIR, LOG_DIR, getSimDbUrl, protectedDbUrls,
} from './config.mjs';
import { adminUrlFor, assertSafeSimDatabase, assertSpawnEnvSafe, maskUrl, parseDbUrl } from './guard.mjs';

const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));

export const SIM_ADMIN = {
  email: 'sim.admin@dut.udn.vn',
  password: 'Sim@Admin123',
  fullName: 'SIM Quản trị CTSV',
};

function prismaFor(url) {
  const { PrismaClient } = backendRequire('@prisma/client');
  return new PrismaClient({ datasourceUrl: url, log: [] });
}

function guarded() {
  const url = getSimDbUrl(); // đã chạy assertSafeSimDatabase
  const protectedUrls = protectedDbUrls();
  assertSafeSimDatabase(url, protectedUrls);
  return { url, protectedUrls, name: parseDbUrl(url).database };
}

export async function dbExists() {
  const { url, protectedUrls, name } = guarded();
  const admin = prismaFor(adminUrlFor(url, protectedUrls));
  try {
    const rows = await admin.$queryRawUnsafe('SELECT 1 AS ok FROM pg_database WHERE datname = $1', name);
    return rows.length > 0;
  } finally {
    await admin.$disconnect();
  }
}

async function createDb() {
  const { url, protectedUrls, name } = guarded();
  if (await dbExists()) return false;
  const admin = prismaFor(adminUrlFor(url, protectedUrls));
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    return true;
  } finally {
    await admin.$disconnect();
  }
}

export async function dropDb() {
  const { url, protectedUrls, name } = guarded();
  const admin = prismaFor(adminUrlFor(url, protectedUrls));
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.$disconnect();
  }
  return name;
}

function runPrismaDbPush(url, protectedUrls) {
  const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
  assertSpawnEnvSafe(env, url, protectedUrls);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFile = path.join(LOG_DIR, 'db-push.log');
  return new Promise((resolve, reject) => {
    const child = spawn(
      'npx',
      ['prisma', 'db', 'push', `--schema=${SCHEMA_PATH}`, '--skip-generate', '--accept-data-loss'],
      { cwd: BACKEND_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      fs.writeFileSync(logFile, output.replaceAll(url, maskUrl(url)));
      if (code === 0) resolve();
      else reject(new Error(`prisma db push thất bại (mã ${code}). Xem ${logFile}`));
    });
  });
}

/** Seed bắt buộc tối thiểu: bộ chuẩn rubric DUT_DEFAULT (vốn đến từ migration) + tài khoản ADMIN đầu tiên. */
export async function seedBase() {
  const { url } = guarded();
  const prisma = prismaFor(url);
  try {
    const { DUT_RUBRIC_CATEGORIES, DUT_RUBRIC_CRITERIA } = backendRequire(path.join(BACKEND_DIR, 'dist', 'criteria', 'dut-rubric.js'));
    const bcrypt = backendRequire('bcryptjs');
    const definition = {
      categories: DUT_RUBRIC_CATEGORIES.map((category) => ({
        code: category.code,
        name: category.name,
        maxScore: category.maxScore,
        position: category.position,
        criteria: DUT_RUBRIC_CRITERIA.filter((c) => c.category === category.code).map((c) => ({
          code: c.code, name: c.name, description: c.description, maxScore: c.maxScore, scoringConfig: c.scoringConfig,
          ...(c.code === '12' ? { rolesScore: { PARTICIPANT: 5, ORGANIZER: 7, CHEERLEADER: 2.5 } } : {}),
        })),
      })),
    };
    const template = await prisma.rubricTemplate.upsert({
      where: { code: 'DUT_DEFAULT' },
      update: {},
      create: { code: 'DUT_DEFAULT', name: 'Bộ tiêu chí ĐHBK Đà Nẵng' },
    });
    const published = await prisma.rubricTemplateVersion.findFirst({ where: { templateId: template.id, status: 'PUBLISHED' } });
    if (!published) {
      await prisma.rubricTemplateVersion.create({
        data: {
          templateId: template.id, version: 1, status: 'PUBLISHED', definition,
          sourceDescription: 'SIM: bộ chuẩn DUT_DEFAULT', publishedAt: new Date(),
        },
      });
    }
    const users = await prisma.user.count();
    if (users === 0) {
      await prisma.user.create({
        data: {
          email: SIM_ADMIN.email,
          password: await bcrypt.hash(SIM_ADMIN.password, 10),
          fullName: SIM_ADMIN.fullName,
          role: 'ADMIN',
          isActive: true,
          isFirstLogin: false,
        },
      });
      return { adminCreated: true };
    }
    return { adminCreated: false };
  } finally {
    await prisma.$disconnect();
  }
}

export async function dbInit(log = console.log) {
  const { url, protectedUrls, name } = guarded();
  log(`• DB sim: ${maskUrl(url)}`);
  const created = await createDb();
  log(created ? `• Đã tạo database ${name}` : `• Database ${name} đã tồn tại`);
  await runPrismaDbPush(url, protectedUrls);
  log('• Đã dựng schema từ prisma/schema.prisma (db push)');
  const seeded = await seedBase();
  log(`• Seed nền: bộ chuẩn DUT_DEFAULT${seeded.adminCreated ? ` + ADMIN ${SIM_ADMIN.email}` : ' (đã có tài khoản, giữ nguyên)'}`);
}

export async function dbReset(log = console.log) {
  const { name } = guarded();
  await dropDb();
  log(`• Đã xóa database ${name}`);
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  log('• Đã xóa tools/simulator/.uploads');
  await dbInit(log);
}

export async function dbDrop(log = console.log) {
  const name = await dropDb();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  log(`• Đã xóa hẳn database ${name}`);
}
