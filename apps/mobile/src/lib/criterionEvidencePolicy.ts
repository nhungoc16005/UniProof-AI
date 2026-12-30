import { Criterion } from '../types';

export interface EvidenceRequirementPolicy {
  kind: 'AUTO_SYNC' | 'DEFAULT_PASS' | 'REQUIRED';
  badgeLabel: string;
  hint: string;
  required: boolean;
}

const AUTO_SYNC_SCORING_KINDS = new Set([
  'attendance_penalty',
  'academic_effort',
  'conduct_penalty',
]);

const DEFAULT_PASS_SCORING_KINDS = new Set([
  'group_penalty',
  'manual_verified',
  'all_conditions',
]);

const AUTO_SYNC_FALLBACK_CODES = new Set(['1', '3', '7']);
const DEFAULT_PASS_FALLBACK_CODES = new Set(['2', '6', '11']);

export function getCriterionEvidencePolicy(
  criterion: Pick<Criterion, 'code' | 'scoringConfig'>,
): EvidenceRequirementPolicy {
  const kind = typeof criterion.scoringConfig?.kind === 'string' ? criterion.scoringConfig.kind : '';
  const code = String(criterion.code ?? '').trim();

  if (AUTO_SYNC_SCORING_KINDS.has(kind) || (!kind && AUTO_SYNC_FALLBACK_CODES.has(code))) {
    return {
      kind: 'AUTO_SYNC',
      badgeLabel: 'Học vụ tự động',
      hint: 'Dữ liệu nhà trường đồng bộ, không cần nộp file',
      required: false,
    };
  }
  if (DEFAULT_PASS_SCORING_KINDS.has(kind) || (!kind && DEFAULT_PASS_FALLBACK_CODES.has(code))) {
    return {
      kind: 'DEFAULT_PASS',
      badgeLabel: 'Mặc định đạt',
      hint: 'Lớp tự quản / mặc định, không cần nộp file',
      required: false,
    };
  }
  return {
    kind: 'REQUIRED',
    badgeLabel: 'Cần minh chứng',
    hint: 'Bắt buộc nộp minh chứng hoặc có xác nhận hoạt động',
    required: true,
  };
}
