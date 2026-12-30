export const DEFAULT_MOCK_TERM_CODE = 'TEST_MOCK_FLOW';

export function assertTestTermCode(termCode: string): string {
  const normalized = (termCode || '').trim();
  if (!normalized.startsWith('TEST_')) {
    throw new Error(
      `TỪ CHỐI CHẠY: termCode "${termCode}" phải bắt đầu bằng tiền tố "TEST_" để bảo vệ dữ liệu thật.`,
    );
  }
  return normalized;
}

export function parseMockTermArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--term=')) {
      return arg.slice('--term='.length);
    }
    if (arg === '--term' && argv[i + 1]) {
      return argv[i + 1];
    }
  }
  return DEFAULT_MOCK_TERM_CODE;
}
