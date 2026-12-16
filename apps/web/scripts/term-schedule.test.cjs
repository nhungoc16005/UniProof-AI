const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('../node_modules/typescript');

function loadTermSchedule() {
  const file = path.resolve(__dirname, '../src/lib/termSchedule.ts');
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = new Module(file, module);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  mod._compile(compiled, file);
  return mod.exports;
}

describe('termSchedule — Gợi ý kỳ tiếp theo & tự điều chỉnh mốc thời gian', () => {
  const {
    TERM_DURATION_PRESETS,
    suggestNextTerm,
    buildTermIdentity,
    applyDurationPreset,
    cascadeTermDates,
    toVnStartIso,
    toVnEndOfDayIso,
  } = loadTermSchedule();

  test('gợi ý đúng HK2 từ 2026_1 và HK1 năm sau từ 2026_2, tự tránh mã trùng', () => {
    const nextAfterHk1 = suggestNextTerm([{ code: '2026_1' }, { code: '2025_2' }]);
    assert.deepEqual(nextAfterHk1, {
      semester: 2,
      academicYearStart: 2026,
      name: 'Học kỳ 2 (2026-2027)',
      code: '2026_2',
    });

    const nextAfterHk2 = suggestNextTerm([{ code: '2026_2' }, { code: '2026_1' }]);
    assert.deepEqual(nextAfterHk2, {
      semester: 1,
      academicYearStart: 2027,
      name: 'Học kỳ 1 (2027-2028)',
      code: '2027_1',
    });

    const fallbackFromDate = suggestNextTerm([], new Date('2026-09-10T00:00:00+07:00'));
    assert.deepEqual(fallbackFromDate, {
      semester: 1,
      academicYearStart: 2026,
      name: 'Học kỳ 1 (2026-2027)',
      code: '2026_1',
    });
  });

  test('buildTermIdentity chỉ dùng Học kỳ 1 và Học kỳ 2 chuẩn định dạng', () => {
    assert.deepEqual(buildTermIdentity(1, 2026), { name: 'Học kỳ 1 (2026-2027)', code: '2026_1' });
    assert.deepEqual(buildTermIdentity(2, 2026), { name: 'Học kỳ 2 (2026-2027)', code: '2026_2' });
  });

  test('applyDurationPreset tính chính xác 4 mốc từ Ngày bắt đầu', () => {
    const standard = applyDurationPreset('2026-12-17', TERM_DURATION_PRESETS[0]);
    assert.deepEqual(standard, {
      startDate: '2026-12-17',
      submissionDeadline: '2027-01-16',
      reviewDeadline: '2027-01-31',
      appealDeadline: '2027-02-10',
    });
  });

  test('cascadeTermDates tự tịnh tiến khi đổi ngày bắt đầu và tự đẩy các mốc sau khi bị vượt', () => {
    const base = {
      startDate: '2026-12-01',
      submissionDeadline: '2026-12-31',
      reviewDeadline: '2027-01-15',
      appealDeadline: '2027-01-25',
    };

    const shifted = cascadeTermDates(base, 'startDate', '2026-12-11', true);
    assert.deepEqual(shifted.dates, {
      startDate: '2026-12-11',
      submissionDeadline: '2027-01-10',
      reviewDeadline: '2027-01-25',
      appealDeadline: '2027-02-04',
    });
    assert.match(shifted.autoAdjustedNote, /Ngày bắt đầu mới/);

    const pushedSub = cascadeTermDates(base, 'submissionDeadline', '2027-01-20', false);
    assert.deepEqual(pushedSub.dates, {
      startDate: '2026-12-01',
      submissionDeadline: '2027-01-20',
      reviewDeadline: '2027-02-04',
      appealDeadline: '2027-02-14',
    });
    assert.match(pushedSub.autoAdjustedNote, /Hạn duyệt & Hạn phúc khảo/);
  });

  test('chuẩn hóa ISO theo đầu ngày và cuối ngày giờ Việt Nam (+07:00)', () => {
    assert.equal(toVnStartIso('2027-01-20'), '2027-01-19T17:00:00.000Z');
    assert.equal(toVnEndOfDayIso('2027-01-20'), '2027-01-20T16:59:59.000Z');
  });
});
