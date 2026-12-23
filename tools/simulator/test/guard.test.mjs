import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeSimDatabase, assertSpawnEnvSafe, deriveSimUrl } from '../lib/guard.mjs';

test('Chấp nhận DB sim hợp lệ trên PostgreSQL local', () => {
  const res = assertSafeSimDatabase(
    'postgresql://postgres:secret@127.0.0.1:5432/edupoint_sim_db?schema=public',
    ['postgresql://postgres:secret@127.0.0.1:5432/edupoint_db?schema=public'],
  );
  assert.equal(res.database, 'edupoint_sim_db');
  assert.equal(res.host, '127.0.0.1');
});

test('Từ chối DB gốc edupoint_db hoặc tên không có tiền tố edupoint_sim', () => {
  assert.throws(
    () => assertSafeSimDatabase('postgresql://postgres:secret@127.0.0.1:5432/edupoint_db'),
    /TỪ CHỐI/,
  );
  assert.throws(
    () => assertSafeSimDatabase('postgresql://postgres:secret@localhost:5432/postgres'),
    /TỪ CHỐI/,
  );
  assert.throws(
    () => assertSafeSimDatabase(
      'postgresql://postgres:secret@127.0.0.1:5432/edupoint_sim_db',
      ['postgresql://postgres:secret@127.0.0.1:5432/edupoint_sim_db'],
    ),
    /trùng với DB của dự án gốc/,
  );
});

test('Từ chối Supabase / host remote kể cả khi tên DB bắt đầu bằng edupoint_sim', () => {
  assert.throws(
    () => assertSafeSimDatabase('postgresql://postgres:secret@db.abcxyz.supabase.co:5432/edupoint_sim_db'),
    /Supabase\/remote/,
  );
  assert.throws(
    () => assertSafeSimDatabase('postgresql://postgres:secret@10.0.0.5:5432/edupoint_sim_db'),
    /PostgreSQL local/,
  );
});

test('assertSpawnEnvSafe bắt buộc DATABASE_URL và DIRECT_URL của tiến trình con phải là SIM URL', () => {
  const sim = 'postgresql://postgres:secret@127.0.0.1:5432/edupoint_sim_db';
  const orig = 'postgresql://postgres:secret@127.0.0.1:5432/edupoint_db';
  assert.throws(() => assertSpawnEnvSafe({ DATABASE_URL: orig, DIRECT_URL: sim }, sim, [orig]), /DATABASE_URL/);
  assert.throws(() => assertSpawnEnvSafe({ DATABASE_URL: sim, DIRECT_URL: orig }, sim, [orig]), /DIRECT_URL/);
  assert.doesNotThrow(() => assertSpawnEnvSafe({ DATABASE_URL: sim, DIRECT_URL: sim }, sim, [orig]));
});

test('deriveSimUrl chỉ đổi tên database, giữ nguyên thông số kết nối', () => {
  const derived = deriveSimUrl('postgresql://postgres:pass@127.0.0.1:5432/edupoint_db?schema=public');
  assert.equal(derived, 'postgresql://postgres:pass@127.0.0.1:5432/edupoint_sim_db?schema=public');
});
