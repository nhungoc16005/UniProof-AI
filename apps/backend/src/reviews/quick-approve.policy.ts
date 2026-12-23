import { EvidenceStatus } from '@prisma/client';

export const QUICK_APPROVE_MIN_CONFIDENCE = 0.85;
export const QUICK_APPROVE_REASON = '[QUICK_APPROVE] Duyệt nhanh theo ngoại lệ (AI GREEN, không có cờ cảnh báo)';
export const QUICK_APPROVE_CRITERION_REASON = '[QUICK_APPROVE] Duyệt nhanh theo ngoại lệ theo điểm gợi ý hệ thống';
const LOCK_TIMEOUT_MS = 15 * 60 * 1000;

export interface QuickApproveEvidenceInput {
  id: string;
  status: EvidenceStatus | string;
  lockedById?: string | null;
  lockedAt?: Date | string | null;
  declaredActivityName?: string | null;
  criterionAssessment?: { criterionId: string; criterion?: { code?: string; name?: string } | null } | null;
  anomalyFlags?: Array<{ flagType?: string; severity?: string; description?: string | null }> | null;
  verificationResults?: Array<{ confidence?: number | null; confidenceScore?: number | null; status?: string }> | null;
  aiProcessingJobs?: Array<{
    status?: string;
    pipelineRuns?: Array<{
      status?: string;
      output?: any;
    }> | null;
  }> | null;
}

export function normalizeAiConfidence(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return raw > 1 ? raw / 100 : raw;
}

export function evaluateQuickApproveEvidence(
  evidence: QuickApproveEvidenceInput,
  officerId: string,
  pendingAppealCriterionIds: Set<string>,
  pendingAppealEvidenceIds: Set<string> = new Set(),
): { eligible: boolean; confidence: number | null; reason: string } {
  if (!['NEEDS_HUMAN_REVIEW', 'VERIFIED'].includes(String(evidence.status))) {
    return { eligible: false, confidence: null, reason: `Trạng thái hiện tại là ${evidence.status}` };
  }

  if (
    evidence.lockedById &&
    evidence.lockedById !== officerId &&
    evidence.lockedAt &&
    Date.now() - new Date(evidence.lockedAt).getTime() < LOCK_TIMEOUT_MS
  ) {
    return { eligible: false, confidence: null, reason: 'Đang bị cán bộ khác khóa xử lý' };
  }

  const criterionId = evidence.criterionAssessment?.criterionId;
  if (pendingAppealEvidenceIds.has(evidence.id) || (criterionId && pendingAppealCriterionIds.has(criterionId))) {
    return { eligible: false, confidence: null, reason: 'Đang có đơn phúc khảo chờ xử lý' };
  }

  const flags = evidence.anomalyFlags || [];
  if (flags.length > 0) {
    const hasDup = flags.some((f) => f.flagType === 'DUPLICATE');
    const hasMismatch = flags.some((f) => typeof f.description === 'string' && f.description.includes('[AI_CRITERION_MISMATCH]'));
    return {
      eligible: false,
      confidence: null,
      reason: hasDup
        ? 'Có cờ trùng lặp (DUPLICATE)'
        : hasMismatch
          ? 'AI cảnh báo lệch tiêu chí'
          : 'Có cờ cảnh báo / kiểm tra ngẫu nhiên (AnomalyFlag)',
    };
  }

  const latestJob = evidence.aiProcessingJobs?.[0];
  const latestRun = latestJob?.pipelineRuns?.[0];
  const output = (latestRun?.output || {}) as Record<string, any>;

  if (!latestJob || latestJob.status !== 'COMPLETED' || !latestRun) {
    return { eligible: false, confidence: null, reason: `AI chưa hoàn tất (${latestJob?.status || 'NONE'})` };
  }

  if (output.auditSampled || output.isDuplicate || output.criterionMismatch) {
    return { eligible: false, confidence: null, reason: 'AI đánh dấu cần kiểm tra thủ công' };
  }

  if (output.tier !== 'GREEN') {
    return { eligible: false, confidence: null, reason: `Kết quả AI là ${output.tier || 'UNKNOWN'} (không phải GREEN)` };
  }

  const conf =
    normalizeAiConfidence(output.confidenceScore) ??
    normalizeAiConfidence(evidence.verificationResults?.[0]?.confidence ?? evidence.verificationResults?.[0]?.confidenceScore);

  if (conf === null || conf < QUICK_APPROVE_MIN_CONFIDENCE) {
    return {
      eligible: false,
      confidence: conf,
      reason: `Độ tin cậy AI (${conf !== null ? Math.round(conf * 100) : 0}%) thấp hơn ngưỡng ${Math.round(QUICK_APPROVE_MIN_CONFIDENCE * 100)}%`,
    };
  }

  return { eligible: true, confidence: conf, reason: 'AI GREEN sạch, độ tin cậy đạt chuẩn' };
}
