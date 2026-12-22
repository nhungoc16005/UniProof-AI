const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const {
  DEFAULT_MOCK_TERM_CODE,
  assertTestTermCode,
  parseMockTermArg,
} = require('../prisma/scripts/mock-term-guard');

test('assertTestTermCode accepts TEST_ prefixed codes and rejects real/empty term codes', () => {
  assert.equal(assertTestTermCode('TEST_MOCK_FLOW'), 'TEST_MOCK_FLOW');
  assert.equal(assertTestTermCode('  TEST_DEMO_2026  '), 'TEST_DEMO_2026');

  for (const unsafe of ['', '   ', '2026_1', '2025_2', 'test_lower', 'PROD_TEST_1', 'MOCK_FLOW']) {
    assert.throws(() => assertTestTermCode(unsafe), /TỪ CHỐI CHẠY/);
  }
});

test('parseMockTermArg resolves --term=..., --term ..., or defaults to TEST_MOCK_FLOW', () => {
  assert.equal(parseMockTermArg([]), DEFAULT_MOCK_TERM_CODE);
  assert.equal(parseMockTermArg(['--term=TEST_CUSTOM']), 'TEST_CUSTOM');
  assert.equal(parseMockTermArg(['--term', 'TEST_NEXT']), 'TEST_NEXT');
  assert.equal(parseMockTermArg(['--term=2026_1']), '2026_1');
  assert.throws(() => assertTestTermCode(parseMockTermArg(['--term=2026_1'])), /TỪ CHỐI CHẠY/);
});
