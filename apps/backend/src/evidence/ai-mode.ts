export type AiMode = 'OFF' | 'SHADOW' | 'ASSIST' | 'MOCK';

export function getAiMode(value = process.env.AI_MODE): AiMode {
  const normalized = (value || 'OFF').trim().toUpperCase();
  if (normalized === 'SHADOW' || normalized === 'ASSIST' || normalized === 'MOCK') {
    return normalized;
  }
  return 'OFF';
}

export function shouldQueueAi(value = process.env.AI_MODE): boolean {
  return getAiMode(value) !== 'OFF';
}

export function isAiAssistActive(value = process.env.AI_MODE): boolean {
  const mode = getAiMode(value);
  return mode === 'ASSIST' || mode === 'MOCK';
}
