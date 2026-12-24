import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeSnapshotTarget } from '../lib/snapshot.mjs';
import { assignMatrix18Faculties } from '../panel/actions.mjs';

test('assertSafeSnapshotTarget chấp nhận edupoint_sim_db local', () => {
  const parsed = assertSafeSnapshotTarget(
    'postgresql://postgres:pass@127.0.0.1:5432/edupoint_sim_db',
    ['postgresql://postgres:pass@127.0.0.1:5432/edupoint_db'],
  );
  assert.equal(parsed.database, 'edupoint_sim_db');
});

test('assertSafeSnapshotTarget từ chối DB gốc edupoint_db trước khi dump/restore', () => {
  assert.throws(
    () =>
      assertSafeSnapshotTarget(
        'postgresql://postgres:pass@127.0.0.1:5432/edupoint_db',
        ['postgresql://postgres:pass@127.0.0.1:5432/edupoint_db'],
      ),
    /TỪ CHỐI/,
  );
});

test('assertSafeSnapshotTarget từ chối host remote / Supabase trước khi dump/restore', () => {
  assert.throws(
    () =>
      assertSafeSnapshotTarget(
        'postgresql://postgres:pass@db.abc.supabase.co:5432/edupoint_sim_db',
        [],
      ),
    /TỪ CHỐI/,
  );
});

test('assignMatrix18Faculties xếp đúng 17 SV Khoa CNTT (SV01..SV17) + 1 SV Khoa Điện (SV18)', () => {
  const pool = [];
  for (let i = 1; i <= 17; i++) pool.push({ id: `c-${i}`, facultyCode: 'CNTT' });
  pool.push({ id: 'd-1', facultyCode: 'DIEN' });
  pool.push({ id: 'd-2', facultyCode: 'DIEN' });

  const picked = assignMatrix18Faculties(pool);
  assert.equal(picked.length, 18);
  assert.equal(picked.slice(0, 17).every((s) => s.facultyCode === 'CNTT'), true);
  assert.equal(picked[17].facultyCode, 'DIEN');
});
