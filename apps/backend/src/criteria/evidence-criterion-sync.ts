import { BadRequestException } from '@nestjs/common';
import { EvidenceStatus, Prisma } from '@prisma/client';
import { evaluateRubricCriterion } from './rubric-scoring';
import { unresolvedEvidenceStatuses } from '../evaluation-workflow/evaluation-policy';

const EVIDENCE_BACKED_CODES = new Set(['4', '14', '15', '16']);

export function isEvidenceBackedCriterionCode(code?: string | null): boolean {
  return EVIDENCE_BACKED_CODES.has(String(code || '').trim());
}

export interface SyncEvidenceBackedCriterionParams {
  studentId: string;
  termId: string;
  criterionAssessmentId: string;
  note?: string;
}

/**
 * Tự đồng bộ verifiedData và suggestedScore cho các tiêu chí TC4, TC14, TC15, TC16
 * sau khi cán bộ duyệt/từ chối minh chứng hoặc sinh viên nộp lại phiếu.
 * Trả về true nếu tiêu chí thuộc nhóm TC4/14/15/16 và đã được xử lý.
 */
export async function syncEvidenceBackedCriterion(
  tx: Prisma.TransactionClient,
  params: SyncEvidenceBackedCriterionParams,
): Promise<boolean> {
  const { studentId, termId, criterionAssessmentId, note } = params;

  const assessment = await tx.criterionAssessment.findUnique({
    where: { id: criterionAssessmentId },
    select: {
      id: true,
      status: true,
      criterionId: true,
      verifiedData: true,
      criterion: {
        select: { id: true, code: true, maxScore: true, scoringConfig: true },
      },
    },
  });

  const code = String(assessment?.criterion?.code || '').trim();
  if (!assessment?.criterion || !isEvidenceBackedCriterionCode(code)) {
    return false;
  }

  // Không ghi đè tiêu chí đã FINALIZED (trừ khi đã được mở lại trước đó về trạng thái khác FINALIZED)
  if (assessment.status === 'FINALIZED') {
    const pubCount = await tx.assessmentPublication.count({ where: { studentId, termId } });
    if (!pubCount) {
      throw new BadRequestException('Khoa cần mở lại mục trước khi sửa minh chứng');
    }
    return true;
  }

  const evidences = await tx.evidence.findMany({
    where: { studentId, termId, criterionAssessmentId },
    select: { id: true, status: true },
  });

  const hasUnresolvedEvidence = evidences.some((e) =>
    (unresolvedEvidenceStatuses as readonly string[]).includes(e.status),
  );

  if (hasUnresolvedEvidence) {
    await tx.criterionAssessment.update({
      where: { id: criterionAssessmentId },
      data: {
        status: 'NEEDS_VERIFICATION',
        suggestedScore: null,
        suggestionReason: 'Còn minh chứng chưa xử lý xong — cần hoàn tất duyệt minh chứng trước.',
        officialScore: null,
        officialReason: null,
        finalizedAt: null,
        finalReviewerId: null,
      },
    });
    return true;
  }

  const existingVerified =
    assessment.verifiedData && typeof assessment.verifiedData === 'object' && !Array.isArray(assessment.verifiedData)
      ? { ...(assessment.verifiedData as Record<string, any>) }
      : {};

  const approvedCount = evidences.filter((e) => e.status === EvidenceStatus.APPROVED).length;
  const clubGrounding = await tx.clubLeadershipGrounding.findFirst({
    where: { studentId, termId, criterionCode: code, status: 'ACTIVE' },
    select: { id: true, organizationName: true, roleTitle: true },
  });

  // Trường hợp 1: Không còn minh chứng APPROVED và không có ClubLeadershipGrounding -> gợi ý 0đ
  if (approvedCount === 0 && !clubGrounding) {
    const nextVerified: Record<string, any> = { ...existingVerified };
    if (code === '4') nextVerified.eligibleMembership = false;
    if (code === '14') {
      nextVerified.leadershipRole = false;
      nextVerified.advisorConfirmation = false;
    }
    if (code === '15') nextVerified.awardEvidence = false;
    if (code === '16') nextVerified.institutionAwardEvidence = false;

    await tx.criterionAssessment.update({
      where: { id: criterionAssessmentId },
      data: {
        verifiedData: nextVerified,
        suggestedScore: 0,
        status: 'READY_FOR_REVIEW',
        suggestionReason: 'Minh chứng không được duyệt — gợi ý 0đ',
        officialScore: null,
        officialReason: null,
        finalizedAt: null,
        finalReviewerId: null,
      },
    });
    return true;
  }

  // Trường hợp 2: Có ít nhất 1 minh chứng APPROVED (hoặc ClubLeadershipGrounding hợp lệ)
  const maxScore = Number(assessment.criterion.maxScore || 0);

  if (code === '4') {
    const nextVerified = { ...existingVerified, eligibleMembership: true };
    const evaluated = evaluateRubricCriterion(maxScore, assessment.criterion.scoringConfig, nextVerified);
    await tx.criterionAssessment.update({
      where: { id: criterionAssessmentId },
      data: {
        verifiedData: nextVerified,
        suggestedScore: evaluated.suggestedScore ?? maxScore,
        status: evaluated.status,
        suggestionReason: note || 'Đã duyệt minh chứng tham gia CLB/nhóm NCKH hợp lệ.',
        officialScore: null,
        officialReason: null,
        finalizedAt: null,
        finalReviewerId: null,
      },
    });
    return true;
  }

  if (code === '14') {
    const hasExplicitManualNegative =
      approvedCount === 0 &&
      (existingVerified.leadershipRole === false || existingVerified.advisorConfirmation === false);
    const nextVerified = hasExplicitManualNegative
      ? existingVerified
      : {
          ...existingVerified,
          leadershipRole: true,
          collectiveApprovalPercent:
            typeof existingVerified.collectiveApprovalPercent === 'number'
              ? existingVerified.collectiveApprovalPercent
              : 95,
          advisorConfirmation: true,
        };
    const evaluated = evaluateRubricCriterion(maxScore, assessment.criterion.scoringConfig, nextVerified);
    await tx.criterionAssessment.update({
      where: { id: criterionAssessmentId },
      data: {
        verifiedData: nextVerified,
        suggestedScore: evaluated.suggestedScore,
        status: evaluated.status,
        suggestionReason:
          evaluated.suggestedScore !== null
            ? note || 'Đã duyệt minh chứng / căn cứ Ban cán sự lớp, Đoàn, Hội, CLB hợp lệ.'
            : evaluated.reason,
        officialScore: null,
        officialReason: null,
        finalizedAt: null,
        finalReviewerId: null,
      },
    });
    return true;
  }

  // TC15 & TC16: Đối chiếu chéo với TC14 của cùng SV trong cùng kỳ
  const [tc14Club, tc14Assessment] = await Promise.all([
    tx.clubLeadershipGrounding.findFirst({
      where: { studentId, termId, criterionCode: '14', status: 'ACTIVE' },
      select: { id: true },
    }),
    tx.criterionAssessment.findFirst({
      where: { studentId, termId, criterion: { code: '14' } },
      select: { verifiedData: true, officialScore: true, suggestedScore: true },
    }),
  ]);

  const tc14Verified =
    tc14Assessment?.verifiedData && typeof tc14Assessment.verifiedData === 'object' && !Array.isArray(tc14Assessment.verifiedData)
      ? (tc14Assessment.verifiedData as Record<string, any>)
      : {};

  const hasTc14Role =
    Boolean(tc14Club) ||
    tc14Verified.leadershipRole === true ||
    Number(tc14Assessment?.officialScore || 0) > 0 ||
    Number(tc14Assessment?.suggestedScore || 0) > 0;

  const nextVerified: Record<string, any> = { ...existingVerified };
  if (code === '15') {
    nextVerified.awardEvidence = true;
    if (hasTc14Role && nextVerified.excellentDutyConfirmation === undefined) {
      nextVerified.excellentDutyConfirmation = true;
    }
  } else if (code === '16') {
    nextVerified.institutionAwardEvidence = true;
    if (hasTc14Role && nextVerified.leadershipRole === undefined) {
      nextVerified.leadershipRole = true;
    }
  }

  const evaluated = evaluateRubricCriterion(maxScore, assessment.criterion.scoringConfig, nextVerified);
  const missingTc14Reason =
    'Đã duyệt minh chứng khen thưởng nhưng SV chưa có xác nhận vai trò cán bộ lớp/Đoàn thể ở TC14 — cần cán bộ kiểm tra tay.';
  const syncedTc14Reason = 'Đã duyệt giấy khen & đối chiếu có vai trò cán bộ lớp/Đoàn thể (TC14)';

  await tx.criterionAssessment.update({
    where: { id: criterionAssessmentId },
    data: {
      verifiedData: nextVerified,
      suggestedScore: evaluated.suggestedScore,
      status: evaluated.status,
      suggestionReason:
        evaluated.status === 'READY_FOR_REVIEW'
          ? hasTc14Role
            ? syncedTc14Reason
            : evaluated.reason
          : missingTc14Reason,
      officialScore: null,
      officialReason: null,
      finalizedAt: null,
      finalReviewerId: null,
    },
  });
  return true;
}
