import { isCorrectionOnly } from '../evaluation-workflow/workflow-lock.helper';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';
import { CriterionAssessmentStatus, DeadlineExtensionType, EvidenceStatus, Prisma, Role, TermStatus } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { getAiMode, isAiAssistActive } from '../evidence/ai-mode';
import { WorkflowService } from '../evaluation-workflow/workflow.service';
import { WorkflowQueryDto } from '../evaluation-workflow/dto/workflow-query.dto';
import { evaluateRubricCriterion } from '../criteria/rubric-scoring';
import { DeadlineExtensionsService } from '../deadline-extensions/deadline-extensions.service';
import { aggregateStudentActivitySources, isActivitySupportedCriterion, recomputeAndSaveActivityCriterion } from '../activities/activity-aggregator';
import { isEvidenceBackedCriterionCode, syncEvidenceBackedCriterion } from '../criteria/evidence-criterion-sync';
import { assertF15Open, assertTermActiveOrReviewing } from '../grounding-import/f15-policy';
import { criterionReady, criterionComplete, roundScore, studentWindowOpen, sumCategory, unresolvedEvidenceStatuses } from '../evaluation-workflow/evaluation-policy';
import {
  evaluateQuickApproveEvidence,
  QUICK_APPROVE_CRITERION_REASON,
  QUICK_APPROVE_MIN_CONFIDENCE,
  QUICK_APPROVE_REASON,
} from '../reviews/quick-approve.policy';

const EVIDENCE_REQUIRED_SCORING_KINDS = new Set([
  'activity_threshold',
  'community_activity_tier',
  'verified_boolean',
  'award_tier',
  'leadership_duty',
]);

const EVIDENCE_REQUIRED_FALLBACK_CODES = new Set([
  '4', '5', '8', '9', '10', '12', '13', '14', '15', '16',
]);

const DEFAULT_PASS_KINDS = new Set(['group_penalty', 'manual_verified', 'all_conditions']);

export function buildDefaultPassData(
  criterion: { code?: string | null; maxScore: number; scoringConfig?: unknown },
): Record<string, unknown> | null {
  const config = criterion.scoringConfig as Record<string, unknown> | null | undefined;
  const kind = String(config?.kind || '');
  if (kind === 'group_penalty') {
    return { missedGroupDeadlines: 0, unexcusedAbsences: 0, excusedAbsences: 0 };
  }
  if (kind === 'manual_verified') {
    return { officialAssessment: 'Đạt theo mặc định không vi phạm', officialScore: criterion.maxScore };
  }
  if (kind === 'all_conditions') {
    return { healthInsurance: true, residenceDeclaration: true, communityViolations: 0 };
  }
  return null;
}

const DEFAULT_PASS_NOTE = 'Mặc định đạt tối đa theo quy chế (không ghi nhận vi phạm)';
const ZERO_SELF_SCORE_NOTE = 'Mặc định 0đ (SV không tham gia / không có căn cứ)';

function resolveFinalOfficialReason(
  ca: { officialReason?: string | null; verificationNote?: string | null },
  fallback: string,
): string {
  if (ca.officialReason?.trim()) return ca.officialReason.trim();
  const note = ca.verificationNote?.trim();
  if (note && note !== DEFAULT_PASS_NOTE && note !== ZERO_SELF_SCORE_NOTE) {
    return note;
  }
  return fallback;
}

function buildZeroFallbackVerifiedData(code: string): Record<string, unknown> {
  switch (code) {
    case '4':
      return { eligibleMembership: false };
    case '5':
      return { awardTier: 'NONE' };
    case '8':
    case '9':
    case '10':
      return { verifiedActivityCount: 0, cheerleaderActivityCount: 0 };
    case '12':
      return { verifiedActivityCount: 0, convertedCommunityPoints: 0 };
    case '13':
      return { organizerConfirmation: false };
    case '14':
      return { leadershipRole: false, collectiveApprovalPercent: 0, advisorConfirmation: false };
    case '15':
      return { excellentDutyConfirmation: false, awardEvidence: false };
    case '16':
      return { leadershipRole: false, institutionAwardEvidence: false };
    default:
      return {};
  }
}

export function resolveZeroSelfScoreDefault(
  criterion: { id: string; code: string },
  existing: any | undefined,
  counts: { evidenceCount: number; confirmedActivityCount: number; clubGroundingCount: number },
) {
  if (!EVIDENCE_REQUIRED_FALLBACK_CODES.has(criterion.code)) return null;
  if (existing?.status === CriterionAssessmentStatus.FINALIZED) return null;
  const isIncompleteAutoZero =
    Boolean(existing?.verifiedData?.autoZeroFromSelfScore || existing?.verifiedData?.autoZeroNoEvidence) &&
    (existing?.suggestedScore === null || existing?.suggestedScore === undefined);
  if (
    !isIncompleteAutoZero &&
    (existing?.verifiedData || (existing?.suggestedScore !== null && existing?.suggestedScore !== undefined))
  ) {
    return null;
  }
  if (counts.evidenceCount > 0 || counts.confirmedActivityCount > 0 || counts.clubGroundingCount > 0) {
    return null;
  }
  const selfScore = existing?.selfScore;
  if (selfScore === null || selfScore === undefined) return null;
  const defaultFields = buildZeroFallbackVerifiedData(criterion.code);
  if (selfScore === 0) {
    return {
      verifiedData: { ...defaultFields, autoZeroFromSelfScore: true },
      verificationNote: 'Mặc định 0đ (SV không tham gia / không có căn cứ)',
      suggestedScore: 0,
      suggestionReason: 'Sinh viên tự chấm 0đ và không có minh chứng hoặc hoạt động liên quan.',
      status: CriterionAssessmentStatus.READY_FOR_REVIEW,
    };
  }
  if (selfScore > 0) {
    return {
      verifiedData: { ...defaultFields, autoZeroNoEvidence: true, selfScoreAtFallback: selfScore },
      verificationNote: `Không có minh chứng/căn cứ xác minh (SV tự chấm ${selfScore}đ) — chốt 0đ`,
      suggestedScore: 0,
      suggestionReason: `SV tự chấm ${selfScore}đ nhưng không có minh chứng, hoạt động hay CLB xác minh — mặc định 0đ.`,
      status: CriterionAssessmentStatus.READY_FOR_REVIEW,
    };
  }
  return null;
}

export function summarizeUnresolvedEvidences(pendingEvidences: Array<{ status: string }>) {
  const counts = {
    needsHumanReview: 0,
    needsSupplement: 0,
    processing: 0,
    invalid: 0,
    otherUnresolved: 0,
  };
  for (const e of pendingEvidences) {
    if (e.status === EvidenceStatus.NEEDS_HUMAN_REVIEW) counts.needsHumanReview++;
    else if (e.status === EvidenceStatus.NEEDS_SUPPLEMENT) counts.needsSupplement++;
    else if (e.status === EvidenceStatus.PROCESSING) counts.processing++;
    else if (e.status === EvidenceStatus.INVALID) counts.invalid++;
    else counts.otherUnresolved++;
  }
  const parts: string[] = [];
  if (counts.needsHumanReview > 0) parts.push(`${counts.needsHumanReview} chờ xem xét`);
  if (counts.needsSupplement > 0) parts.push(`${counts.needsSupplement} cần bổ sung giấy tờ`);
  if (counts.processing > 0) parts.push(`${counts.processing} đang xử lý AI`);
  if (counts.invalid > 0) parts.push(`${counts.invalid} không hợp lệ/nghi vấn`);
  if (counts.otherUnresolved > 0) parts.push(`${counts.otherUnresolved} chờ hoàn tất xác minh/khiếu nại`);
  return {
    total: pendingEvidences.length,
    ...counts,
    message: `Còn ${pendingEvidences.length} minh chứng chưa giải quyết xong (${parts.join(', ')})`,
  };
}

function resolveDefaultPassPreview(
  criterion: { id: string; code: string; maxScore: number; scoringConfig: unknown },
  existing: any | undefined,
) {
  if (existing?.status === CriterionAssessmentStatus.FINALIZED) return existing;
  if (existing?.verifiedData || (existing?.suggestedScore !== null && existing?.suggestedScore !== undefined)) {
    return existing;
  }
  const defaultData = buildDefaultPassData(criterion);
  if (!defaultData) return existing;
  const evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, defaultData);
  if (evaluation.suggestedScore === null) return existing;
  return {
    ...(existing || {}),
    criterionId: criterion.id,
    verifiedData: defaultData,
    verificationNote: 'Mặc định đạt tối đa theo quy chế (không ghi nhận vi phạm)',
    suggestedScore: evaluation.suggestedScore,
    suggestionReason: evaluation.reason,
    status: evaluation.status,
  };
}

export function isEvidenceRequiredCriterion(criterion: { code?: string | null; scoringConfig?: unknown }): boolean {
  const config = criterion.scoringConfig as Record<string, unknown> | null | undefined;
  const kind = typeof config?.kind === 'string' ? config.kind : '';
  if (kind) return EVIDENCE_REQUIRED_SCORING_KINDS.has(kind);
  return criterion.code ? EVIDENCE_REQUIRED_FALLBACK_CODES.has(String(criterion.code).trim()) : false;
}

const PUBLIC_ACADEMIC_TIER_LABELS: Record<string, string> = {
  EXCELLENT: 'Xuất sắc',
  GOOD: 'Giỏi',
  ABOVE_AVERAGE: 'Khá',
  AVERAGE: 'Trung bình',
  BELOW_AVERAGE: 'Yếu / Kém',
};

export function buildClubVerifiedData(
  criterion: { code?: string | null; scoringConfig?: unknown },
  existingVerifiedData?: unknown,
): Record<string, unknown> {
  const config = criterion.scoringConfig as Record<string, unknown> | null | undefined;
  const kind = String(config?.kind || '');
  const prev =
    existingVerifiedData && typeof existingVerifiedData === 'object' && !Array.isArray(existingVerifiedData)
      ? (existingVerifiedData as Record<string, unknown>)
      : {};
  if (kind === 'leadership_duty') {
    const pct =
      typeof prev.collectiveApprovalPercent === 'number' && prev.collectiveApprovalPercent > 90
        ? prev.collectiveApprovalPercent
        : 100;
    return {
      leadershipRole: true,
      collectiveApprovalPercent: pct,
      advisorConfirmation: true,
    };
  }
  const req =
    Array.isArray(config?.requiredData) && config.requiredData.length > 0
      ? config.requiredData.map(String)
      : String(criterion.code || '').trim() === '13'
      ? ['organizerConfirmation']
      : ['eligibleMembership'];
  return Object.fromEntries(req.map((key) => [key, true]));
}

export function summarizePublicAcademicGrounding(row: {
  criterionCode: string;
  source?: string | null;
  data: unknown;
}) {
  const raw =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data)
      ? (row.data as Record<string, unknown>)
      : {};
  const allowedKeys = [
    'examBans',
    'classWarnings',
    'academicTier',
    'improvedFromPreviousTerm',
    'academicWarning',
    'tuitionCompliance',
    'studentWeekParticipation',
    'disciplinaryViolation',
    'requiredSurveyParticipation',
    'nonCauseAccountLocks',
    'classTaskFailures',
    'unexcusedClassMeetingAbsences',
    'excusedClassMeetingAbsences',
    'gpa',
  ];
  const publicData: Record<string, unknown> = {};
  for (const k of allowedKeys) {
    if (raw[k] !== undefined) publicData[k] = raw[k];
  }
  const summaryItems: string[] = [];
  if (typeof raw.examBans === 'number') {
    summaryItems.push(raw.examBans > 0 ? `Cấm thi: ${raw.examBans} học phần` : 'Không có học phần bị cấm thi');
  }
  if (typeof raw.classWarnings === 'number') {
    summaryItems.push(raw.classWarnings > 0 ? `Nhắc nhở trên lớp: ${raw.classWarnings} lần` : 'Không bị nhắc nhở trên lớp');
  }
  if (typeof raw.academicTier === 'string') {
    summaryItems.push(`Xếp loại học lực: ${PUBLIC_ACADEMIC_TIER_LABELS[raw.academicTier] || raw.academicTier}`);
  }
  if (typeof raw.gpa === 'number') {
    summaryItems.push(`GPA: ${raw.gpa}`);
  }
  if (typeof raw.improvedFromPreviousTerm === 'boolean') {
    summaryItems.push(raw.improvedFromPreviousTerm ? 'Có cải thiện so với học kỳ trước' : 'Chưa cải thiện so với học kỳ trước');
  }
  if (typeof raw.academicWarning === 'boolean') {
    summaryItems.push(raw.academicWarning ? 'Thuộc diện cảnh báo học tập' : 'Không thuộc diện cảnh báo học tập');
  }
  if (typeof raw.tuitionCompliance === 'boolean') {
    summaryItems.push(raw.tuitionCompliance ? 'Đóng học phí đúng hạn' : 'Chưa hoàn thành học phí đúng hạn');
  }
  if (typeof raw.studentWeekParticipation === 'boolean') {
    summaryItems.push(raw.studentWeekParticipation ? 'Đã tham gia Tuần SHCD' : 'Vắng Tuần sinh hoạt công dân');
  }
  if (typeof raw.disciplinaryViolation === 'boolean') {
    summaryItems.push(raw.disciplinaryViolation ? 'Có ghi nhận vi phạm nội quy / kỷ luật' : 'Không vi phạm nội quy / kỷ luật');
  }
  if (typeof raw.requiredSurveyParticipation === 'boolean') {
    summaryItems.push(raw.requiredSurveyParticipation ? 'Đã hoàn thành khảo sát bắt buộc' : 'Chưa hoàn thành khảo sát bắt buộc');
  }
  if (typeof raw.nonCauseAccountLocks === 'number' && raw.nonCauseAccountLocks > 0) {
    summaryItems.push(`Khóa tài khoản nguyên nhân khác: ${raw.nonCauseAccountLocks} lần`);
  }
  if (typeof raw.classTaskFailures === 'number' && raw.classTaskFailures > 0) {
    summaryItems.push(`Không hoàn thành nhiệm vụ lớp: ${raw.classTaskFailures} lần`);
  }
  if (typeof raw.unexcusedClassMeetingAbsences === 'number' && raw.unexcusedClassMeetingAbsences > 0) {
    summaryItems.push(`Vắng họp lớp không lý do: ${raw.unexcusedClassMeetingAbsences} lần`);
  }
  if (typeof raw.excusedClassMeetingAbsences === 'number' && raw.excusedClassMeetingAbsences > 0) {
    summaryItems.push(`Vắng họp lớp có lý do: ${raw.excusedClassMeetingAbsences} lần`);
  }
  return {
    criterionCode: row.criterionCode,
    source: row.source ?? null,
    data: publicData,
    summaryItems,
  };
}

export function computeVersionTotalScore(
  version: {
    categories?: Array<{ maxScore: number; criteria: Array<{ id: string }> }>;
    criteria: Array<{ id: string }>;
  },
  scoreByCriterionId: Map<string, number | null | undefined>,
): number {
  if (Array.isArray(version.categories) && version.categories.length > 0) {
    const sum = version.categories.reduce(
      (acc, cat) => acc + sumCategory(cat.maxScore, cat.criteria.map((c) => scoreByCriterionId.get(c.id))),
      0,
    );
    return roundScore(Math.min(100, Math.max(0, sum)));
  }
  const raw = version.criteria.reduce((acc, c) => acc + (scoreByCriterionId.get(c.id) ?? 0), 0);
  return roundScore(Math.min(100, Math.max(0, raw)));
}

export function validateVerifiedData(config: Record<string, unknown> | null, data: Record<string, unknown>, maxScore: number): void {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new BadRequestException({
      code: 'INVALID_VERIFICATION_DATA',
      message: 'Dữ liệu xác minh không hợp lệ',
      details: { fields: [{ field: 'data', message: 'Dữ liệu xác minh phải là một object' }] },
    });
  }

  const errors: Array<{ field: string; message: string }> = [];

  const counterFields = new Set([
    'attendanceViolations', 'classWarnings', 'examBans', 'unexcusedAbsences',
    'excusedAbsences', 'missedGroupDeadlines', 'nonCauseAccountLocks',
    'classTaskFailures', 'unexcusedClassMeetingAbsences', 'excusedClassMeetingAbsences',
    'communityViolations', 'verifiedActivityCount', 'cheerleaderActivityCount',
  ]);

  const booleanFields = new Set([
    'leadershipRole', 'improvedFromPreviousTerm', 'academicWarning', 'eligibleMembership',
    'tuitionCompliance', 'studentWeekParticipation', 'requiredSurveyParticipation',
    'disciplinaryViolation', 'healthInsurance', 'residenceDeclaration',
    'organizerConfirmation', 'advisorConfirmation', 'excellentDutyConfirmation',
    'awardEvidence', 'institutionAwardEvidence',
  ]);

  for (const [key, val] of Object.entries(data)) {
    if (val === undefined || val === null) continue;

    if (counterFields.has(key)) {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
        errors.push({ field: key, message: `Trường ${key} phải là số nguyên không âm` });
      }
    } else if (booleanFields.has(key)) {
      if (typeof val !== 'boolean') {
        errors.push({ field: key, message: `Trường ${key} phải có kiểu boolean` });
      }
    } else if (key === 'collectiveApprovalPercent') {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
        errors.push({ field: key, message: 'Tỷ lệ tập thể bình chọn phải là số từ 0 đến 100' });
      }
    } else if (key === 'convertedCommunityPoints') {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
        errors.push({ field: key, message: 'Điểm hoạt động cộng đồng quy đổi phải là số không âm' });
      }
    } else if (key === 'officialScore') {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > maxScore) {
        errors.push({ field: key, message: `Điểm chính thức phải là số từ 0 đến ${maxScore}` });
      }
    } else if (key === 'academicTier') {
      if (typeof val !== 'string' || !['BELOW_AVERAGE', 'AVERAGE', 'ABOVE_AVERAGE', 'GOOD', 'EXCELLENT'].includes(val)) {
        errors.push({ field: key, message: 'Xếp loại học tập không hợp lệ' });
      }
    } else if (key === 'awardTier') {
      const scores = config?.scores as Record<string, number> | undefined;
      if (typeof val !== 'string' || (scores && !Object.prototype.hasOwnProperty.call(scores, val))) {
        errors.push({ field: key, message: 'Mức thành tích không hợp lệ' });
      }
    } else if (key === 'officialAssessment') {
      if (typeof val !== 'string') {
        errors.push({ field: key, message: 'Kết luận xác minh chính thức phải là chuỗi' });
      }
    }
  }

  if (errors.length > 0) {
    throw new BadRequestException({
      code: 'INVALID_VERIFICATION_DATA',
      error: 'INVALID_VERIFICATION_DATA',
      message: 'Dữ liệu xác minh không hợp lệ',
      details: { fields: errors },
    });
  }
}

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: WorkflowService,
    private readonly deadlines: DeadlineExtensionsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async syncStudentGrounding(
    tx: Prisma.TransactionClient,
    studentId: string,
    termId: string,
    rubricVersionId?: string,
    options?: { allowWithoutF15ForClub?: boolean },
  ): Promise<void> {
    // All callers hold the Term lock in this transaction.
    const term = await tx.term.findUnique({ where: { id: termId } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    if (options?.allowWithoutF15ForClub) {
      assertTermActiveOrReviewing(term);
    } else {
      assertF15Open(term);
    }
    const version = rubricVersionId
      ? await tx.rubricVersion.findUnique({ where: { id: rubricVersionId }, include: { criteria: true } })
      : await tx.rubricVersion.findFirst({ where: { termId, status: 'PUBLISHED' }, orderBy: { version: 'desc' }, include: { criteria: true } });

    if (!version) return;

    const activeGroundings = term.evidenceBasisWorkflowEnabled && tx.academicGrounding
      ? await tx.academicGrounding.findMany({
          where: { studentId, termId, status: 'ACTIVE' },
        })
      : [];

    const activeByCode = new Map(activeGroundings.map((g) => [g.criterionCode, g]));

    const clubGroundings = tx.clubLeadershipGrounding
      ? await tx.clubLeadershipGrounding.findMany({
          where: { studentId, termId, status: 'ACTIVE' },
          select: { id: true, criterionCode: true, organizationName: true, roleTitle: true, source: true },
          orderBy: { id: 'asc' },
        })
      : [];

    const [activityAttendances, criterionEvidences] = await Promise.all([
      tx.activityParticipant
        ? tx.activityParticipant.findMany({
            where: { studentId, status: 'CONFIRMED', activity: { termId } },
            select: { activity: { select: { criterionId: true } } },
          })
        : Promise.resolve([]),
      tx.evidence
        ? tx.evidence.findMany({
            where: {
              studentId,
              termId,
              status: { in: [EvidenceStatus.APPROVED, ...unresolvedEvidenceStatuses] as any },
              criterionAssessmentId: { not: null },
            },
            select: { criterionAssessment: { select: { criterionId: true } } },
          })
        : Promise.resolve([]),
    ]);

    const confirmedActivityCountByCriterion = new Map<string, number>();
    for (const row of activityAttendances) {
      const cid = row.activity?.criterionId;
      if (cid) confirmedActivityCountByCriterion.set(cid, (confirmedActivityCountByCriterion.get(cid) || 0) + 1);
    }
    const evidenceCountByCriterion = new Map<string, number>();
    for (const ev of criterionEvidences) {
      const cid = ev.criterionAssessment?.criterionId;
      if (cid) evidenceCountByCriterion.set(cid, (evidenceCountByCriterion.get(cid) || 0) + 1);
    }

    for (const criterion of version.criteria) {
      const configKind = String((criterion.scoringConfig as Record<string, unknown> | null)?.kind || '');
      const isClubCriterion = ['4', '13', '14'].includes(criterion.code) || configKind === 'leadership_duty';
      const isAcademicCriterion = ['1', '3', '7'].includes(criterion.code);
      const isDefaultPassCriterion = DEFAULT_PASS_KINDS.has(configKind);
      const isZeroFallbackCandidate = term.evidenceBasisWorkflowEnabled && EVIDENCE_REQUIRED_FALLBACK_CODES.has(criterion.code);
      if (!isClubCriterion && !isAcademicCriterion && !isDefaultPassCriterion && !isZeroFallbackCandidate) continue;
      if ((isAcademicCriterion || isDefaultPassCriterion) && !term.evidenceBasisWorkflowEnabled) continue;

      const existing = await tx.criterionAssessment.findUnique({
        where: { studentId_termId_criterionId: { studentId, termId, criterionId: criterion.id } },
      });

      // Nếu tiêu chí ĐÃ được chốt chính thức (FINALIZED) thì không ghi đè
      if (existing?.status === CriterionAssessmentStatus.FINALIZED) {
        continue;
      }

      if (isDefaultPassCriterion) {
        if (existing?.verifiedData || existing?.suggestedScore !== null && existing?.suggestedScore !== undefined) {
          continue;
        }
        const defaultData = buildDefaultPassData(criterion);
        if (!defaultData) continue;
        const evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, defaultData);
        if (evaluation.suggestedScore !== null) {
          await tx.criterionAssessment.upsert({
            where: { studentId_termId_criterionId: { studentId, termId, criterionId: criterion.id } },
            create: {
              studentId,
              termId,
              criterionId: criterion.id,
              verifiedData: defaultData as Prisma.InputJsonValue,
              verificationNote: 'Mặc định đạt tối đa theo quy chế (không ghi nhận vi phạm)',
              suggestedScore: evaluation.suggestedScore,
              suggestionReason: evaluation.reason,
              status: evaluation.status,
            },
            update: {
              verifiedData: defaultData as Prisma.InputJsonValue,
              verificationNote: 'Mặc định đạt tối đa theo quy chế (không ghi nhận vi phạm)',
              suggestedScore: evaluation.suggestedScore,
              suggestionReason: evaluation.reason,
              status: evaluation.status,
            },
          });
        }
        continue;
      }

      if (isClubCriterion) {
        const matchingClubs = clubGroundings.filter((row) => row.criterionCode === criterion.code);
        const ids = matchingClubs.map((row) => row.id);
        const previous = existing?.clubGroundingIds ?? [];

        if (matchingClubs.length > 0) {
          // Bảo vệ căn cứ xác minh thủ công của cán bộ (khi cán bộ đã verify tay mà không gắn clubGroundingIds)
          if (existing?.verifiedData && previous.length === 0) {
            continue;
          }
          const clubData = buildClubVerifiedData(criterion, existing?.verifiedData);
          const evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, clubData);
          const orgSummary = matchingClubs
            .map((c) => [c.organizationName, c.roleTitle ? `(${c.roleTitle})` : ''].filter(Boolean).join(' ') || 'CLB/Đoàn thể')
            .join('; ');
          const note = `Căn cứ CLB/Đoàn thể đã xác nhận: ${orgSummary}`;

          await tx.criterionAssessment.upsert({
            where: { studentId_termId_criterionId: { studentId, termId, criterionId: criterion.id } },
            create: {
              studentId,
              termId,
              criterionId: criterion.id,
              clubGroundingIds: ids,
              verifiedData: clubData as Prisma.InputJsonValue,
              verificationNote: note,
              suggestedScore: evaluation.suggestedScore,
              suggestionReason: evaluation.reason,
              status: evaluation.status,
            },
            update: {
              clubGroundingIds: ids,
              verifiedData: clubData as Prisma.InputJsonValue,
              verificationNote: note,
              suggestedScore: evaluation.suggestedScore,
              suggestionReason: evaluation.reason,
              status: evaluation.status,
              officialScore: null,
              officialReason: null,
              finalReviewerId: null,
              finalizedAt: null,
            },
          });
        } else if (existing && previous.length > 0) {
          // Đã xóa/thu hồi hết căn cứ CLB của tiêu chí này -> kiểm tra nguồn hoạt động còn lại (nếu là TC13), nếu không có thì reset điểm gợi ý
          let recomputedFromActivity = false;
          if (isActivitySupportedCriterion(criterion) && tx.activityParticipant && tx.evidence) {
            const [confirmedAttCount, approvedEvCount] = await Promise.all([
              tx.activityParticipant.count({
                where: { studentId, status: 'CONFIRMED', activity: { termId, criterionId: criterion.id } },
              }),
              tx.evidence.count({
                where: { studentId, termId, criterionAssessmentId: existing.id, status: EvidenceStatus.APPROVED },
              }),
            ]);
            if (confirmedAttCount > 0 || approvedEvCount > 0) {
              await tx.criterionAssessment.update({
                where: { id: existing.id },
                data: { clubGroundingIds: [] },
              });
              await recomputeAndSaveActivityCriterion(tx, { studentId, termId, criterionId: criterion.id });
              recomputedFromActivity = true;
            }
          }
          if (!recomputedFromActivity) {
            await tx.criterionAssessment.update({
              where: { id: existing.id },
              data: {
                clubGroundingIds: [],
                verifiedData: Prisma.DbNull,
                verificationNote: null,
                suggestedScore: null,
                suggestionReason: null,
                status: CriterionAssessmentStatus.NEEDS_VERIFICATION,
                officialScore: null,
                officialReason: null,
                finalReviewerId: null,
                finalizedAt: null,
              },
            });
          }
        }
        if (matchingClubs.length > 0) {
          continue;
        }
      }

      if (!isAcademicCriterion) {
        const refreshed = isClubCriterion && existing
          ? await tx.criterionAssessment.findUnique({ where: { id: existing.id } })
          : existing;
        if (isZeroFallbackCandidate && refreshed) {
          const zeroDefault = resolveZeroSelfScoreDefault(criterion, refreshed, {
            evidenceCount: evidenceCountByCriterion.get(criterion.id) || 0,
            confirmedActivityCount: confirmedActivityCountByCriterion.get(criterion.id) || 0,
            clubGroundingCount: clubGroundings.filter((row) => row.criterionCode === criterion.code).length,
          });
          if (zeroDefault) {
            await tx.criterionAssessment.update({
              where: { id: existing.id },
              data: {
                verifiedData: zeroDefault.verifiedData as Prisma.InputJsonValue,
                verificationNote: zeroDefault.verificationNote,
                suggestedScore: zeroDefault.suggestedScore,
                suggestionReason: zeroDefault.suggestionReason,
                status: zeroDefault.status,
              },
            });
          }
        }
        continue;
      }

      // Nếu cán bộ đã xác minh thủ công (verifiedData đã có và không phải do hệ thống căn cứ tự sinh),
      // tuyệt đối KHÔNG ghi đè thay đổi thủ công của cán bộ
      if (existing?.verifiedData && !existing.academicGroundingId) {
        continue;
      }

      const grounding = activeByCode.get(criterion.code);
      if (grounding) {
        const evaluation = evaluateRubricCriterion(
          criterion.maxScore,
          criterion.scoringConfig,
          grounding.data as Record<string, unknown>,
        );

        await tx.criterionAssessment.upsert({
          where: { studentId_termId_criterionId: { studentId, termId, criterionId: criterion.id } },
          create: {
            studentId,
            termId,
            criterionId: criterion.id,
            verifiedData: grounding.data as Prisma.InputJsonValue,
            academicGroundingId: grounding.id,
            verificationNote: grounding.note || `Căn cứ học vụ từ ${grounding.source || 'Khoa import'}`,
            suggestedScore: evaluation.suggestedScore,
            suggestionReason: evaluation.reason,
            status: evaluation.status,
          },
          update: {
            verifiedData: grounding.data as Prisma.InputJsonValue,
            academicGroundingId: grounding.id,
            verificationNote: grounding.note || `Căn cứ học vụ từ ${grounding.source || 'Khoa import'}`,
            suggestedScore: evaluation.suggestedScore,
            suggestionReason: evaluation.reason,
            status: evaluation.status,
            officialScore: null,
            officialReason: null,
            finalReviewerId: null,
            finalizedAt: null,
          },
        });
      } else if (existing?.academicGroundingId) {
        // Lô cũ bị thu hồi -> reset điểm gợi ý và căn cứ
        await tx.criterionAssessment.update({
          where: { id: existing.id },
          data: {
            verifiedData: Prisma.DbNull,
            academicGroundingId: null,
            verificationNote: null,
            suggestedScore: null,
            suggestionReason: null,
            status: CriterionAssessmentStatus.NEEDS_VERIFICATION,
          },
        });
      }
    }
  }

  private async getCriterion(termId: string, criterionId: string) {
    const criterion = await this.prisma.criterion.findFirst({
      where: { id: criterionId, rubricVersion: { termId, status: 'PUBLISHED' } },
      include: { rubricCategory: true },
    });
    if (!criterion) throw new NotFoundException('Không tìm thấy tiêu chí thuộc phiên bản quy chế của kỳ này');
    return criterion;
  }

  private async ensureWritable(termId: string) {
    const term = await this.prisma.term.findUnique({ where: { id: termId }, select: { status: true } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    if (term.status === TermStatus.CLOSED) throw new BadRequestException('Kỳ đánh giá đã chốt, không thể thay đổi điểm');
    if (term.status === TermStatus.UPCOMING) throw new BadRequestException('Kỳ đánh giá chưa được mở');
  }

  private async ensureStudentSubmissionOpen(studentId: string, termId: string) {
    await this.prisma.$transaction(tx => this.workflow.assertStudentEditable(tx, studentId, termId));
  }

  private validateScore(score: number | null | undefined, maxScore: number, label: string) {
    if (score === null || score === undefined) return;
    if (!Number.isFinite(score) || score < 0 || score > maxScore) {
      throw new BadRequestException(`${label} phải nằm trong khoảng 0–${maxScore} điểm`);
    }
  }

  async getMine(studentId: string, termId: string, staffView = false) {
    const version = await this.prisma.rubricVersion.findFirst({
      where: { termId, status: 'PUBLISHED' },
      include: {
        term: { select: { id: true, name: true, status: true, workflowEnabled: true, evidenceBasisWorkflowEnabled: true, appealDeadline: true, submissionDeadline: true, reviewDeadline: true } },
        categories: {
          orderBy: { position: 'asc' },
          include: { criteria: true },
        },
      },
      orderBy: { version: 'desc' },
    });
    if (!version) {
      const term = await this.prisma.term.findUnique({ where: { id: termId }, select: { id: true, name: true, status: true, workflowEnabled: true, evidenceBasisWorkflowEnabled: true, appealDeadline: true, submissionDeadline: true, reviewDeadline: true } });
      if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
      return { rubricVersion: null, term, categories: [], submission: null };
    }

    const [assessments, submission, submissionWindow, reviewWindow, appealWindow] = await Promise.all([this.prisma.criterionAssessment.findMany({
      where: { studentId, termId, criterion: { rubricVersionId: version.id } },
      include: { evidences: { select: { id: true, declaredActivityName: true, status: true } } },
    }), this.prisma.assessmentSubmission.findUnique({ where: { studentId_termId_rubricVersionId: { studentId, termId, rubricVersionId: version.id } } }), this.deadlines.resolve(termId, studentId, DeadlineExtensionType.SUBMISSION), this.deadlines.resolve(termId, studentId, DeadlineExtensionType.REVIEW), this.deadlines.resolve(termId, studentId, DeadlineExtensionType.APPEAL)]);
    const handoff = await this.prisma.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
    const publication = version.term?.workflowEnabled ? await this.workflow.publication(studentId, termId) : null;
    const [confirmed, activeAcademicGroundings, activeClubGroundings] = await Promise.all([
      this.prisma.activityParticipant.findMany({
        where: { studentId, status: 'CONFIRMED', activity: { termId } },
        select: { formRole: true, activity: { select: { id: true, criterionId: true, name: true, organizer: true, startDate: true, facultyId: true } } },
        orderBy: { confirmedAt: 'desc' },
      }),
      this.prisma.academicGrounding
        ? this.prisma.academicGrounding.findMany({
            where: { studentId, termId, status: 'ACTIVE' },
            select: { criterionCode: true, data: true, source: true },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
      this.prisma.clubLeadershipGrounding
        ? this.prisma.clubLeadershipGrounding.findMany({
            where: { studentId, termId, status: 'ACTIVE' },
            select: { id: true, criterionCode: true, organizationName: true, roleTitle: true, source: true },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          })
        : Promise.resolve([]),
    ]);
    const correctionOnly = !!version.term && await isCorrectionOnly(this.prisma, { id: termId, status: version.term.status });
    const publishedSnapshot = publication?.snapshot as any;
    const applied = new Map<string, string>();
    if (publication && !staffView) {
      const relevantAppeals = await this.prisma.appeal.findMany({
        where: {
          termId,
          studentId,
          OR: [{ publicationRevision: publication.revision }, { status: 'PENDING' }],
        },
        select: { criterionAssessmentId: true, status: true },
      });
      for (const a of relevantAppeals) {
        if (!a.criterionAssessmentId) continue;
        const prev = applied.get(a.criterionAssessmentId);
        if (!prev || a.status === 'PENDING') {
          applied.set(a.criterionAssessmentId, a.status);
        }
      }
    }
    const aiMode = getAiMode();
    const byCriterion = new Map(assessments.map((assessment) => [assessment.criterionId, isAiAssistActive(aiMode) ? assessment : {
      ...assessment,
      evidences: assessment.evidences.map(evidence => ({ ...evidence, aiSuggestions: [] })),
    }]));
    return {
      rubricVersion: { id: version.id, version: version.version, status: version.status, source: version.source },
      term: version.term,
      submission,
      handoff: handoff ? { status: handoff.status, recordedAbsent: !!handoff.notSubmittedReason, returnReason: staffView ? handoff.returnReason : null, revision: handoff.revision } : null,
      publication: publication ? { revision: publication.revision, publishedAt: publication.publishedAt } : null,
      permissions: {
        canReview: staffView && version.term?.status !== 'CLOSED' && submission?.status === 'SUBMITTED' && !['SENT', 'EXCLUDED'].includes(handoff?.status ?? ''),
        canEdit: !correctionOnly && (!version.term?.workflowEnabled || !!handoff && !['SENT','EXCLUDED'].includes(handoff.status)) && submission?.status !== 'SUBMITTED' && studentWindowOpen(version.term?.status ?? '', submission?.status === 'RETURNED', submission?.status === 'RETURNED' ? reviewWindow.deadline : submissionWindow.deadline),
        canAppeal: !correctionOnly && !!publication && ['ACTIVE','REVIEWING'].includes(version.term?.status ?? '') && new Date() <= appealWindow.deadline,
        effectiveDeadlines: { submission: submissionWindow, review: reviewWindow, appeal: appealWindow },
      },
      categories: version.categories.map((category) => ({
        key: category.code,
        name: category.name,
        maxScore: category.maxScore,
        criteria: [...category.criteria].sort((left, right) => left.code.localeCompare(right.code, 'vi', { numeric: true })).map((criterion) => ({
          ...criterion,
          confirmedActivities: confirmed
            .filter((p) => p.activity?.criterionId === criterion.id)
            .map(({ formRole, activity }) => ({ ...activity, formRole })),
          academicGroundings: activeAcademicGroundings
            .filter((g) => g.criterionCode === criterion.code)
            .map((g) => summarizePublicAcademicGrounding(g)),
          clubGroundings: activeClubGroundings
            .filter((g) => g.criterionCode === criterion.code)
            .map((g) => ({
              id: g.id,
              criterionCode: g.criterionCode,
              organizationName: g.organizationName,
              roleTitle: g.roleTitle,
              source: g.source ?? null,
            })),
          assessment: (() => {
            const live = byCriterion.get(criterion.id) || null;
            if (staffView || !live) return live;
            const { clubGroundingIds: _clubGroundingIds, ...studentAssessment } = live;
            if (!version.term?.workflowEnabled) return studentAssessment;
            const published = publishedSnapshot?.categories?.flatMap((c: any) => c.criteria).find((c: any) => c.id === criterion.id)?.assessment;
            return { ...studentAssessment, appealPending: applied.get(live.id) === 'PENDING', appealFiled: applied.has(live.id), suggestedScore: applied.get(live.id) === 'ACCEPTED' ? (published?.suggestedScore ?? null) : studentAssessment.suggestedScore, verifiedData: null, verificationNote: null, suggestionReason: null, officialScore: published?.officialScore ?? null, officialReason: published?.officialReason ?? null, status: published ? 'FINALIZED' : 'NEEDS_VERIFICATION', finalizedAt: published?.finalizedAt ?? null, finalReviewerId: null };
          })(),
        })),
      })),
    };
  }

  async saveSelfAssessment(studentId: string, termId: string, criterionId: string, body: { score?: number | null; note?: string }) {
    await this.ensureStudentSubmissionOpen(studentId, termId);
    const criterion = await this.getCriterion(termId, criterionId);
    await this.ensureSubmissionEditable(studentId, termId, criterion.rubricVersionId!);
    this.validateScore(body.score, criterion.maxScore, 'Điểm tự đánh giá');
    const assessment = await this.workflow.studentEdit(studentId, termId, tx => tx.criterionAssessment.upsert({
      where: { studentId_termId_criterionId: { studentId, termId, criterionId } },
      create: {
        studentId,
        termId,
        criterionId,
        selfScore: body.score,
        selfNote: body.note?.trim() || null,
      },
      update: {
        selfScore: body.score,
        selfNote: body.note?.trim() || null,
      },
      include: { criterion: true },
    }));
    return assessment;
  }

  private async ensureSubmissionEditable(studentId: string, termId: string, rubricVersionId: string) {
    const submission = await this.prisma.assessmentSubmission.findUnique({ where: { studentId_termId_rubricVersionId: { studentId, termId, rubricVersionId } } });
    if (submission?.status === 'SUBMITTED') throw new BadRequestException('Phiếu đã nộp và đang chờ cán bộ xử lý; không thể chỉnh sửa');
  }

  private async ensureSubmittedForStaffReview(studentId: string, termId: string, rubricVersionId: string) {
    const submission = await this.prisma.assessmentSubmission.findUnique({ where: { studentId_termId_rubricVersionId: { studentId, termId, rubricVersionId } }, select: { status: true } });
    if (submission?.status !== 'SUBMITTED') throw new BadRequestException('Chỉ được xác minh và chốt điểm khi sinh viên đã nộp phiếu');
  }

  async saveSelfAssessmentBatch(studentId: string, termId: string, scores: Array<{ criterionId: string; score: number | null }>) {
    await this.ensureStudentSubmissionOpen(studentId, termId);
    const version = await this.prisma.rubricVersion.findFirst({ where: { termId, status: 'PUBLISHED' }, include: { criteria: true } });
    if (!version) throw new BadRequestException('Kỳ này chưa có rubric được ban hành');
    await this.ensureSubmissionEditable(studentId, termId, version.id);
    const criteriaById = new Map(version.criteria.map((criterion) => [criterion.id, criterion]));
    for (const item of scores) {
      const criterion = criteriaById.get(item.criterionId);
      if (!criterion) throw new BadRequestException(`Tiêu chí ${item.criterionId} không thuộc rubric đang áp dụng`);
      this.validateScore(item.score, criterion.maxScore, `Điểm tự đánh giá mục ${criterion.code}`);
    }
    await this.workflow.studentEdit(studentId, termId, async tx => { for (const item of scores) await tx.criterionAssessment.upsert({
      where: { studentId_termId_criterionId: { studentId, termId, criterionId: item.criterionId } },
      create: { studentId, termId, criterionId: item.criterionId, selfScore: item.score },
      update: { selfScore: item.score },
    }); });
    return this.getMine(studentId, termId);
  }

  private async checkSubmission(db: Prisma.TransactionClient, studentId: string, termId: string) {
    const version = await db.rubricVersion.findFirst({
      where: { termId, status: 'PUBLISHED' },
      include: { categories: { include: { criteria: true } } },
      orderBy: { version: 'desc' },
    });
    if (!version) {
      return { version, drafts: [], isNewWorkflow: false, result: { canSubmit: false, blockers: ['Kỳ chưa có bộ tiêu chí được ban hành'], warnings: [], completedCriteria: 0, totalCriteria: 0 } };
    }

    const term = await db.term.findUnique({ where: { id: termId }, select: { evidenceBasisWorkflowEnabled: true } });
    const isNewWorkflow = term?.evidenceBasisWorkflowEnabled ?? false;

    const submission = await db.assessmentSubmission.findUnique({
      where: { studentId_termId_rubricVersionId: { studentId, termId, rubricVersionId: version.id } },
    });
    const [assessments, allEvidences, effective, attendances, academicGroundings, clubGroundings] = await Promise.all([
      db.criterionAssessment.findMany({ where: { studentId, termId, criterion: { rubricVersionId: version.id } } }),
      db.evidence.findMany({ where: { studentId, termId }, include: { files: true } }),
      this.deadlines.resolve(termId, studentId, submission?.status === 'RETURNED' ? 'REVIEW' : 'SUBMISSION', db),
      db.activityParticipant.findMany({ where: { studentId, status: 'CONFIRMED', activity: { termId } }, include: { activity: true } }),
      isNewWorkflow ? db.academicGrounding.findMany({ where: { studentId, termId, status: 'ACTIVE' } }) : [],
      isNewWorkflow ? db.clubLeadershipGrounding.findMany({ where: { studentId, termId, status: 'ACTIVE' } }) : [],
    ]);
    const drafts = allEvidences.filter(evidence => evidence.status === EvidenceStatus.DRAFT);
    const byCriterion = new Map(assessments.map(row => [row.criterionId, row]));
    const blockers: string[] = [];
    const warnings: string[] = [];
    const missing = version.categories.flatMap(category => category.criteria).filter(criterion => byCriterion.get(criterion.id)?.selfScore == null);
    if (missing.length) blockers.push(`Còn ${missing.length} tiêu chí chưa tự đánh giá`);
    for (const category of version.categories) {
      const sum = category.criteria.reduce((total, criterion) => total + (byCriterion.get(criterion.id)?.selfScore ?? 0), 0);
      if (sum > category.maxScore) blockers.push(`${category.name}: tổng điểm ${sum} vượt trần ${category.maxScore}`);
    }

    const incompleteDrafts = drafts.filter(evidence => {
      if (evidence.files.length > 0) return false;
      if (isNewWorkflow && evidence.description && evidence.description.trim().length >= 10) return false;
      return true;
    });
    if (incompleteDrafts.length) {
      blockers.push(`Có ${incompleteDrafts.length} minh chứng nháp chưa có tệp hoặc thiếu mô tả chi tiết (tối thiểu 10 ký tự)`);
    }

    const inactiveEvidenceStatuses = new Set<EvidenceStatus>([
      EvidenceStatus.DRAFT,
      EvidenceStatus.WITHDRAWN,
      EvidenceStatus.REJECTED,
      EvidenceStatus.INVALID,
    ]);
    const evidenceCriterionIds = new Set(
      allEvidences
        .filter(evidence => {
          if (evidence.status === EvidenceStatus.DRAFT) {
            return evidence.files.length > 0 || (isNewWorkflow && (evidence.description?.trim().length ?? 0) >= 10);
          }
          return !inactiveEvidenceStatuses.has(evidence.status);
        })
        .flatMap(evidence => evidence.criterionAssessmentId ? [evidence.criterionAssessmentId] : []),
    );
    const confirmedActivityCriterionIds = new Set(attendances.map(a => a.activity?.criterionId).filter(Boolean) as string[]);
    const academicGroundingCodes = new Set(academicGroundings.map(g => g.criterionCode));
    const clubGroundingCodes = new Set(clubGroundings.map(g => g.criterionCode));

    const missingEvidenceCriteria = version.categories
      .flatMap(category => category.criteria)
      .filter(criterion => {
        const score = byCriterion.get(criterion.id)?.selfScore ?? 0;
        const assessmentId = byCriterion.get(criterion.id)?.id;
        if (score <= 0) return false;

        // Nếu đã có điểm danh xác nhận hoặc căn cứ học vụ / CLB tương ứng -> không cảnh báo thiếu minh chứng
        if (confirmedActivityCriterionIds.has(criterion.id)) return false;
        if (academicGroundingCodes.has(criterion.code)) return false;
        if (clubGroundingCodes.has(criterion.code)) return false;

        return isEvidenceRequiredCriterion(criterion) && (!assessmentId || !evidenceCriterionIds.has(assessmentId));
      })
      .sort((left, right) => left.code.localeCompare(right.code, 'vi', { numeric: true }));

    if (missingEvidenceCriteria.length) {
      const codes = missingEvidenceCriteria.map(criterion => `TC${criterion.code}`).join(', ');
      warnings.push(
        `${codes}: Tiêu chí này bắt buộc phải nộp minh chứng hoặc có xác nhận hoạt động để được xét duyệt (${missingEvidenceCriteria.length} tiêu chí chưa có minh chứng).`,
      );
    }
    const waiting = allEvidences.filter(e => e.status === EvidenceStatus.NEEDS_SUPPLEMENT);
    for (const item of waiting) warnings.push('Còn yêu cầu bổ sung riêng cho ' + (item.declaredActivityName || 'minh chứng') + '. Nộp lại phiếu không thay thế bước bổ sung.');
    const totalCriteria = version.categories.reduce((total, category) => total + category.criteria.length, 0);
    return {
      version, drafts, isNewWorkflow,
      result: { canSubmit: blockers.length === 0, blockers, warnings, completedCriteria: totalCriteria - missing.length, totalCriteria, effectiveDeadline: effective.deadline, deadlineSource: effective.source },
    };
  }

  async preflight(studentId: string, termId: string) {
    const { version, result } = await this.checkSubmission(this.prisma, studentId, termId);
    if (!version) return result;
    try {
      await this.ensureStudentSubmissionOpen(studentId, termId);
    } catch (error: any) {
      result.blockers.push(error?.message || 'Không còn quyền nộp phiếu');
      result.canSubmit = false;
    }
    return result;
  }

  async submitSelfAssessment(studentId: string, termId: string) {
    const result = await this.workflow.studentEdit(studentId, termId, async tx => {
      const { version, drafts: currentDrafts, isNewWorkflow, result } = await this.checkSubmission(tx, studentId, termId);
      if (!version || !result.canSubmit) {
        throw new BadRequestException({ message: result.blockers.join('; '), blockers: result.blockers, warnings: result.warnings });
      }

      const submission = await tx.assessmentSubmission.upsert({
        where: { studentId_termId_rubricVersionId: { studentId, termId, rubricVersionId: version.id } },
        create: { studentId, termId, rubricVersionId: version.id, status: 'SUBMITTED', submittedAt: new Date(), returnedAt: null, returnReason: null, returnedById: null },
        update: { status: 'SUBMITTED', submittedAt: new Date(), returnedAt: null, returnReason: null, returnedById: null },
      });

      if (isNewWorkflow) {
        await this.syncStudentGrounding(tx, studentId, termId, version.id);
        for (const category of version.categories || []) {
          for (const criterion of category.criteria || []) {
            if (isActivitySupportedCriterion(criterion)) {
              const [hasApprovedEvidence, hasConfirmedActivity] = await Promise.all([
                tx.evidence.count({
                  where: { studentId, termId, status: EvidenceStatus.APPROVED, criterionAssessment: { criterionId: criterion.id } },
                }),
                tx.activityParticipant.count({
                  where: { studentId, status: 'CONFIRMED', activity: { termId, criterionId: criterion.id } },
                }),
              ]);
              if (hasApprovedEvidence > 0 || hasConfirmedActivity > 0) {
                await recomputeAndSaveActivityCriterion(
                  tx,
                  { studentId, termId, criterionId: criterion.id },
                  'Tự động đồng bộ lại căn cứ hoạt động khi sinh viên nộp lại phiếu.',
                );
              }
            }
          }
        }
      }

      for (const evidence of currentDrafts) {
        const hasFiles = evidence.files.length > 0;
        const aiMode = getAiMode();
        if (hasFiles) {
          await tx.evidence.update({
            where: { id: evidence.id },
            data: { status: isAiAssistActive(aiMode) ? EvidenceStatus.PROCESSING : EvidenceStatus.NEEDS_HUMAN_REVIEW, submittedAt: new Date() },
          });
          if (aiMode !== 'OFF') await tx.aiProcessingJob.create({ data: { evidenceId: evidence.id } });
        } else {
          // Kỳ mới cho phép 0 file khi có mô tả: chuyển sang NEEDS_HUMAN_REVIEW, KHÔNG tạo AI job
          await tx.evidence.update({ where: { id: evidence.id }, data: { status: EvidenceStatus.NEEDS_HUMAN_REVIEW, submittedAt: new Date() } });
        }
      }

      if (isNewWorkflow) {
        const evidenceBackedCriteria = (version.categories || [])
          .flatMap((cat) => cat.criteria || [])
          .filter((c) => isEvidenceBackedCriterionCode(c.code))
          .sort((a, b) => Number(a.code) - Number(b.code));
        for (const criterion of evidenceBackedCriteria) {
          const existingAssessment = await tx.criterionAssessment.findUnique({
            where: { studentId_termId_criterionId: { studentId, termId, criterionId: criterion.id } },
            select: { id: true, status: true },
          });
          if (!existingAssessment || existingAssessment.status === 'FINALIZED') continue;
          const evCount = await tx.evidence.count({
            where: {
              studentId,
              termId,
              criterionAssessmentId: existingAssessment.id,
              status: { in: [EvidenceStatus.APPROVED, EvidenceStatus.REJECTED] },
            },
          });
          if (evCount > 0) {
            await syncEvidenceBackedCriterion(tx, {
              studentId,
              termId,
              criterionAssessmentId: existingAssessment.id,
              note: 'Tự động đồng bộ lại căn cứ minh chứng khi sinh viên nộp lại phiếu.',
            });
          }
        }
      }

      await tx.notification.create({ data: {
        userId: studentId, type: 'ASSESSMENT_SUBMITTED', eventKey: 'ASSESSMENT_SUBMITTED',
        dedupeKey: `submitted:${submission.id}:${submission.submittedAt?.getTime()}`,
        title: 'Đã nhận phiếu rèn luyện', content: 'Phiếu đã được chuyển đến Khoa. Bạn có thể theo dõi trạng thái tại trang điểm.',
        targetPath: `/student/scores?termId=${termId}`, metadata: { studentId, termId },
      } });
      await tx.auditLog.create({ data: { userId: studentId, action: 'ASSESSMENT_SUBMITTED', entityType: 'AssessmentSubmission', entityId: submission.id, newValue: { status: 'SUBMITTED', rubricVersionId: version.id, evidenceCount: currentDrafts.length } } });
      return { submission, submittedEvidenceCount: currentDrafts.length };
    });
    const studentFacultyId = (await this.prisma.user.findUnique({ where: { id: studentId }, select: { class: { select: { facultyId: true } } } }))?.class?.facultyId;
    this.realtime?.emit('ASSESSMENT_SUBMITTED', { userIds: [studentId], facultyIds: studentFacultyId ? [studentFacultyId] : undefined, roles: ['ADMIN'] }, { studentId, termId });
    this.realtime?.emit('NOTIFICATION_CREATED', { userIds: [studentId], facultyIds: studentFacultyId ? [studentFacultyId] : undefined }, { studentId, termId });
    return result;
  }

  async returnSelfAssessment(staff: { id: string; role: Role; facultyId?: string | null }, studentId: string, termId: string, reason: string) {
    await this.workflow.scope(staff, studentId, termId);
    if (!reason?.trim()) throw new BadRequestException('Cần ghi lý do trả phiếu cho sinh viên');
    const submission = await this.prisma.assessmentSubmission.findFirst({ where: { studentId, termId, status: 'SUBMITTED' } });
    if (!submission) throw new NotFoundException('Không tìm thấy phiếu đang chờ xử lý');
    return this.workflow.edit(staff, studentId, termId, async (tx) => {
      if (await tx.assessmentPublication.count({ where: { studentId, termId } })) {
        throw new BadRequestException('Hồ sơ đã công bố chỉ được xử lý lại tại Khoa');
      }
      await this.workflow.assertReviewWindow(tx, termId, [studentId], false);
      const current = await tx.assessmentSubmission.findUnique({ where: { id: submission.id } });
      if (current?.status !== 'SUBMITTED' || current.updatedAt.getTime() !== submission.updatedAt.getTime()) throw new ConflictException('Phiếu vừa thay đổi; hãy tải lại');
      await tx.notification.create({ data: { userId: studentId, type: 'ASSESSMENT_RETURNED', eventKey: 'ASSESSMENT_RETURNED', dedupeKey: `assessment-return:${submission.id}:${current?.updatedAt.toISOString()}`, title: 'Phiếu rèn luyện cần chỉnh sửa', content: reason.trim(), targetPath: `/student/scores?termId=${termId}`, metadata: { studentId, termId } } });
      await tx.criterionAssessment.updateMany({ where: { studentId, termId }, data: { status: 'NEEDS_VERIFICATION', officialScore: null, officialReason: null, finalReviewerId: null, finalizedAt: null, suggestedScore: null, suggestionReason: null } });
      await tx.criterionAssessment.updateMany({
        where: {
          studentId,
          termId,
          criterion: { code: { in: ['2', '6', '11'] } },
        },
        data: { verifiedData: Prisma.DbNull, verificationNote: null },
      });
      const returned = await tx.assessmentSubmission.update({ where: { id: submission.id }, data: { status: 'RETURNED', returnedAt: new Date(), returnReason: reason.trim(), returnedById: staff.id } });
      await tx.auditLog.create({ data: { userId: staff.id, action: 'ASSESSMENT_RETURNED', entityType: 'AssessmentSubmission', entityId: returned.id, oldValue: { status: 'SUBMITTED' }, newValue: { status: 'RETURNED', reason: reason.trim(), studentId, termId } } });
      const evidenceIds = (await tx.evidence.findMany({
        where: { studentId, termId, status: { notIn: ['APPROVED', 'REJECTED', 'WITHDRAWN', 'NEEDS_SUPPLEMENT'] },
          supplementRequests: { none: { resolvedAt: null } } }, select: { id: true },
      })).map(e => e.id);
      if (evidenceIds.length) {
        await tx.aiProcessingJob.updateMany({ where: { evidenceId: { in: evidenceIds }, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED', error: 'Hủy lượt xử lý để sinh viên bổ sung theo yêu cầu cán bộ.' } });
        await tx.evidence.updateMany({ where: { id: { in: evidenceIds } }, data: { status: EvidenceStatus.DRAFT, lockedById: null, lockedAt: null, version: { increment: 1 } } });
      }
      await tx.evidence.updateMany({ where: { studentId, termId, status: 'NEEDS_SUPPLEMENT' },
        data: { lockedById: null, lockedAt: null, version: { increment: 1 } } });
      return returned;
    });
  }

  private async ensureStaffScope(staff: { id: string; role: Role; facultyId?: string | null }, studentId: string) {
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, role: true, class: { select: { facultyId: true } } },
    });
    if (!student || student.role !== Role.STUDENT) throw new NotFoundException('Không tìm thấy sinh viên');
    if (staff.role === Role.STAFF && staff.facultyId !== student.class?.facultyId) {
      throw new ForbiddenException('Bạn chỉ được đánh giá sinh viên thuộc Khoa phụ trách');
    }
  }

  async getStudentAssessments(staff: { id: string; role: Role; facultyId?: string | null }, studentId: string, termId: string) {
    await this.workflow.scope(staff, studentId, termId);
    const result = await this.getMine(studentId, termId, true);
    const assessments = await this.prisma.criterionAssessment.findMany({
      where: { studentId, termId },
      include: {
        finalReviewer: { select: { id: true, fullName: true } },
        evidences: {
          select: {
            id: true, activityId:true, declaredActivityName: true, status: true,
            aiSuggestions: { orderBy: { createdAt: 'desc' }, take: 1 },
            reviews: { orderBy: { createdAt: 'desc' }, take: 1, select: { finalScore: true, reason: true } },
          },
        },
      },
    });
    const byCriterion = new Map(assessments.map((assessment) => [assessment.criterionId, assessment]));
    const handoff = staff.role === Role.ADMIN ? await this.prisma.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } }) : null;
    const sentSnapshot = handoff?.status === 'SENT' ? handoff.snapshot as any : null;
    const readiness = result.term?.workflowEnabled && staff.role === Role.STAFF ? await this.workflow.list(staff, termId, new WorkflowQueryDto(), true) : null;
    const row = readiness?.items.find(r => r.studentId === studentId);
    const legacyReview = !result.term?.workflowEnabled && staff.role === Role.STAFF && !!result.permissions?.canReview;
    const [clubGroundings, activityCountsForZero, evidenceCountsForZero] = sentSnapshot
      ? [[], [], []]
      : await Promise.all([
          this.prisma.clubLeadershipGrounding.findMany({
            where: { studentId, termId, status: 'ACTIVE' },
            select: { id: true, batchId: true, criterionCode: true, organizationName: true, roleTitle: true, source: true, note: true },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          }),
          this.prisma.activityParticipant.findMany({
            where: { studentId, status: 'CONFIRMED', activity: { termId } },
            select: { activity: { select: { criterionId: true } } },
          }),
          this.prisma.evidence.findMany({
            where: {
              studentId,
              termId,
              status: { in: [EvidenceStatus.APPROVED, ...unresolvedEvidenceStatuses] as any },
              criterionAssessmentId: { not: null },
            },
            select: { criterionAssessment: { select: { criterionId: true } } },
          }),
        ]);
    const actCountMap = new Map<string, number>();
    for (const r of activityCountsForZero) {
      if (r.activity?.criterionId) actCountMap.set(r.activity.criterionId, (actCountMap.get(r.activity.criterionId) || 0) + 1);
    }
    const evCountMap = new Map<string, number>();
    for (const e of evidenceCountsForZero) {
      if (e.criterionAssessment?.criterionId) evCountMap.set(e.criterionAssessment.criterionId, (evCountMap.get(e.criterionAssessment.criterionId) || 0) + 1);
    }

    return {
      ...result,
      permissions: { ...result.permissions, canReview: legacyReview || !!row?.canReview, canVerify: legacyReview || !!row?.canVerify, canFinalize: legacyReview || !!row?.canFinalize, reviewWindow: row?.reviewWindow, requiresFeedback: row?.requiresFeedback, canSend: row?.canSend ?? false, sendBlockers: row?.blockers ?? [] },
      resultSource: sentSnapshot ? 'HANDOFF_SNAPSHOT' : 'WORKING',
      handoffRevision: handoff?.revision ?? null,
      categories: sentSnapshot ? sentSnapshot.categories.map((category: any) => ({ ...category, criteria: category.criteria.map((criterion: any) => ({ ...criterion, assessment: criterion.assessment ? { ...criterion.assessment, evidences: byCriterion.get(criterion.id)?.evidences ?? [] } : null })) })) : result.categories.map((category) => ({
        ...category,
        criteria: category.criteria.map((criterion) => {
          const rawAssessment = byCriterion.get(criterion.id) || null;
          const clubsForCriterion = clubGroundings.filter(source => source.criterionCode === criterion.code);
          let assessment = result.term?.evidenceBasisWorkflowEnabled
            ? (resolveDefaultPassPreview(criterion, rawAssessment ?? undefined) ?? null)
            : rawAssessment;
          if (result.term?.evidenceBasisWorkflowEnabled && assessment) {
            const zeroFallback = resolveZeroSelfScoreDefault(criterion, assessment, {
              evidenceCount: evCountMap.get(criterion.id) || 0,
              confirmedActivityCount: actCountMap.get(criterion.id) || 0,
              clubGroundingCount: clubsForCriterion.length,
            });
            if (zeroFallback) assessment = { ...assessment, ...zeroFallback };
          }
          return {
            ...criterion,
            assessment,
            clubGroundings: clubsForCriterion,
          };
        }),
      })),
    };
  }

  async reopenCriterion(staff:{id:string;role:Role;facultyId?:string},studentId:string,termId:string,criterionId:string,body:{reason:string;updatedAt:string}){
    if(staff.role!==Role.STAFF)throw new ForbiddenException('Chỉ Khoa phụ trách được mở lại');
    const reason=body.reason.trim();
    if(!reason)throw new BadRequestException('Cần ghi lý do mở lại');
    return this.workflow.edit(staff,studentId,termId,async tx=>{
      const term=await tx.term.findUniqueOrThrow({where:{id:termId}});
      if(!term.workflowEnabled||term.status!=='ACTIVE'||await tx.assessmentPublication.count({where:{studentId,termId}}))
        throw new BadRequestException('Sau công bố cần dùng quy trình hiệu chỉnh');
      await this.workflow.assertReviewWindow(tx,termId,[studentId],false);
      const handoff=await tx.assessmentHandoff.findUniqueOrThrow({where:{studentId_termId:{studentId,termId}}});
      const current=await tx.criterionAssessment.findFirst({where:{studentId,termId,criterionId,criterion:{rubricVersionId:handoff.rubricVersionId}}});
      if(!current||current.status!=='FINALIZED'||current.updatedAt.toISOString()!==body.updatedAt)
        throw new ConflictException('Mục đã thay đổi, hãy tải lại phiếu');
      const result=await tx.criterionAssessment.update({where:{id:current.id},data:{status:'NEEDS_VERIFICATION',officialScore:null,officialReason:null,
        finalizedAt:null,finalReviewerId:null,suggestedScore:null,suggestionReason:null,verificationNote:null,verifiedData:Prisma.DbNull}});
      await tx.auditLog.create({data:{userId:staff.id,action:'CRITERION_REOPENED',entityType:'CriterionAssessment',entityId:current.id,
        oldValue:{officialScore:current.officialScore,officialReason:current.officialReason,finalReviewerId:current.finalReviewerId,finalizedAt:current.finalizedAt?.toISOString()??null},
        newValue:{studentId,termId,criterionId,reason,status:result.status}}});
      return result;
    });
  }

  async verifyCriterion(
    staff: { id: string; role: Role; facultyId?: string | null },
    studentId: string,
    termId: string,
    criterionId: string,
    body: { data: Record<string, unknown>; note: string },
  ) {
    await this.workflow.scope(staff, studentId, termId);
    await this.ensureWritable(termId);
    if (!body.note?.trim()) throw new BadRequestException('Cần ghi căn cứ xác minh');
    const criterion = await this.getCriterion(termId, criterionId);
    validateVerifiedData(criterion.scoringConfig as Record<string, unknown> | null, body.data, criterion.maxScore);
    await this.ensureSubmittedForStaffReview(studentId, termId, criterion.rubricVersionId!);
    return this.workflow.edit(staff, studentId, termId, async (tx) => {
    if (!await tx.assessmentSubmission.count({ where: { studentId, termId, status: 'SUBMITTED' } })) throw new BadRequestException('Sinh viên chưa nộp phiếu');
    const previous = await tx.criterionAssessment.findUnique({
      where: { studentId_termId_criterionId: { studentId, termId, criterionId } },
    });
    if (previous?.status === 'FINALIZED' && !(await tx.assessmentPublication.count({ where: { studentId, termId } }))) {
      throw new BadRequestException('Cần mở lại mục trước khi xác minh');
    }
    const config = criterion.scoringConfig as Record<string, unknown> | null;
    const verifiedData = { ...body.data };
    let evaluation: { status: 'READY_FOR_REVIEW' | 'NEEDS_VERIFICATION'; suggestedScore: number | null; reason: string };

    if (isActivitySupportedCriterion(criterion)) {
      const aggregation = await aggregateStudentActivitySources(tx, { studentId, termId, criterionId });
      const kind = String(config?.kind || '');
      const hasServerSources =
        aggregation.verifiedDataUpdates.verifiedActivityCount > 0 ||
        aggregation.verifiedDataUpdates.organizerConfirmation === true ||
        aggregation.hasRoleConflict ||
        aggregation.hasUnresolvedEvidence ||
        Boolean(aggregation.blockerReason);

      if (['activity_threshold', 'community_activity_tier'].includes(kind) || hasServerSources) {
        const manualAwardTier = verifiedData.awardTier;
        Object.assign(verifiedData, aggregation.verifiedDataUpdates);
        if (
          kind === 'award_tier' &&
          manualAwardTier === 'CONSOLATION_OR_HIGHER' &&
          !aggregation.hasRoleConflict &&
          !aggregation.hasUnresolvedEvidence &&
          !aggregation.blockerReason
        ) {
          verifiedData.awardTier = 'CONSOLATION_OR_HIGHER';
          evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, verifiedData);
        } else {
          evaluation = aggregation.evaluation;
        }
      } else {
        evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, verifiedData);
      }
    } else {
      evaluation = evaluateRubricCriterion(criterion.maxScore, criterion.scoringConfig, verifiedData);
    }
    const assessment = await tx.criterionAssessment.upsert({
      where: { studentId_termId_criterionId: { studentId, termId, criterionId } },
      create: {
        studentId,
        termId,
        criterionId,
        verifiedData: verifiedData as Prisma.InputJsonValue,
        academicGroundingId: null,
        clubGroundingIds: [],
        verificationNote: body.note.trim(),
        suggestedScore: evaluation.suggestedScore,
        suggestionReason: evaluation.reason,
        status: evaluation.status,
      },
      update: {
        verifiedData: verifiedData as Prisma.InputJsonValue,
        academicGroundingId: null,
        clubGroundingIds: [],
        verificationNote: body.note.trim(),
        suggestedScore: evaluation.suggestedScore,
        suggestionReason: evaluation.reason,
        status: evaluation.status,
        officialScore: null,
        officialReason: null,
        finalReviewerId: null,
        finalizedAt: null,
      },
    });
    await tx.auditLog.create({ data: { userId: staff.id, action: 'CRITERION_VERIFIED', entityType: 'CriterionAssessment', entityId: assessment.id, oldValue: null, newValue: { studentId, termId, criterionId, verifiedData: verifiedData as Prisma.InputJsonValue, suggestedScore: evaluation.suggestedScore, status: evaluation.status, note: body.note.trim() } } });
    return assessment;
    }, 'review', criterionId);
  }

  async finalizeCriterion(
    staff: { id: string; role: Role; facultyId?: string | null },
    studentId: string,
    termId: string,
    criterionId: string,
    body: { score?: number; reason?: string },
  ) {
    await this.workflow.scope(staff, studentId, termId);
    await this.ensureWritable(termId);
    const criterion = await this.getCriterion(termId, criterionId);
    await this.ensureSubmittedForStaffReview(studentId, termId, criterion.rubricVersionId!);
    const assessment = await this.prisma.criterionAssessment.findUnique({
      where: { studentId_termId_criterionId: { studentId, termId, criterionId } },
    });
    if (!assessment || !criterionReady(assessment) || assessment.suggestedScore === null) {
      throw new BadRequestException('Chưa có dữ liệu đã xác minh để đề xuất điểm');
    }
    const finalScore = body.score ?? assessment.suggestedScore;
    this.validateScore(finalScore, criterion.maxScore, 'Điểm chính thức');
    const adjusted = finalScore !== assessment.suggestedScore;
    if (adjusted && !body.reason?.trim()) throw new BadRequestException('Bắt buộc ghi lý do khi điều chỉnh điểm đề xuất');
    const finalized = await this.workflow.edit(staff, studentId, termId, async (tx) => {
      if (!await tx.assessmentSubmission.count({ where: { studentId, termId, status: 'SUBMITTED' } })) throw new BadRequestException('Sinh viên chưa nộp phiếu');
      if (await tx.evidence.count({ where: { studentId, termId, criterionAssessmentId: assessment.id, status: { in: [...unresolvedEvidenceStatuses] as any } } })
        || await tx.appeal.count({ where: { studentId, termId, status: 'PENDING' } })) {
        throw new BadRequestException('Còn minh chứng của tiêu chí hoặc khiếu nại chưa xử lý');
      }
      const changed = await tx.criterionAssessment.updateMany({
        where: { id: assessment.id, status: CriterionAssessmentStatus.READY_FOR_REVIEW, suggestedScore: assessment.suggestedScore, updatedAt: assessment.updatedAt },
        data: {
        officialScore: finalScore,
        officialReason: adjusted
          ? body.reason!.trim()
          : body.reason?.trim() || resolveFinalOfficialReason(assessment, 'Cán bộ xác nhận điểm đề xuất theo căn cứ đã xác minh.'),
        finalReviewerId: staff.id,
        status: CriterionAssessmentStatus.FINALIZED,
        finalizedAt: new Date(),
      },
      });
      if (!changed.count) throw new ConflictException('Tiêu chí vừa được cập nhật bởi một thao tác khác; hãy tải lại phiếu trước khi chốt điểm.');
      const result = await tx.criterionAssessment.findUniqueOrThrow({ where: { id: assessment.id }, include: { criterion: true } });
      await tx.auditLog.create({ data: { userId: staff.id, action: adjusted ? 'CRITERION_SCORE_ADJUSTED' : 'CRITERION_FINALIZED', entityType: 'CriterionAssessment', entityId: result.id, oldValue: { suggestedScore: assessment.suggestedScore, officialScore: assessment.officialScore }, newValue: { suggestedScore: assessment.suggestedScore, officialScore: finalScore, reason: result.officialReason, studentId, termId, criterionId } } });
      return result;
    }, 'finalize', criterionId);
    return finalized;
  }

  /**
   * Xem trước bảng chốt 16 tiêu chí của một phiếu sinh viên
   */
  async previewFinalizeStudent(
    staff: { id: string; role: Role; facultyId?: string | null },
    studentId: string,
    termId: string,
  ) {
    await this.workflow.scope(staff, studentId, termId);
    const term = await this.prisma.term.findUnique({ where: { id: termId } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    assertF15Open(term);
    if (await isCorrectionOnly(this.prisma, term)) {
      throw new BadRequestException('Kỳ đang ở chế độ Mở lại đính chính; không dùng Duyệt nhanh phần sạch.');
    }
    if (this.workflow.reviewWindows) {
      const windows = await this.workflow.reviewWindows(this.prisma, termId, [studentId], false);
      const win = windows.get(studentId);
      if (win?.finalizeReason) {
        throw new BadRequestException(win.finalizeReason);
      }
    } else if (this.workflow.assertReviewWindow) {
      await this.workflow.assertReviewWindow(this.prisma, termId, [studentId], false);
    }
    const version = await this.prisma.rubricVersion.findFirst({
      where: { termId, status: 'PUBLISHED' },
      include: { categories: { orderBy: { position: 'asc' }, include: { criteria: true } }, criteria: true },
      orderBy: { version: 'desc' },
    });
    if (!version) throw new NotFoundException('Kỳ này chưa có bộ tiêu chí được ban hành');

    const submission = await this.prisma.assessmentSubmission.findFirst({
      where: { studentId, termId, status: 'SUBMITTED' },
    });
    const handoff = await this.prisma.assessmentHandoff.findUnique({
      where: { studentId_termId: { studentId, termId } },
    });

    const blockers: string[] = [];
    const window = (await this.workflow.reviewWindows(this.prisma, termId, [studentId])).get(studentId);
    if (window?.finalizeReason) blockers.push(window.finalizeReason);

    if (!submission) {
      blockers.push('Sinh viên chưa nộp phiếu rèn luyện');
    }
    if (handoff?.status === 'SENT') {
      blockers.push('Phiếu sinh viên đã được gửi lên CTSV/Admin (SENT)');
    }
    if (handoff?.status === 'EXCLUDED') {
      blockers.push('Sinh viên đã bị ghi nhận không nộp hoặc loại trừ');
    }

    // Chặn tất cả trạng thái minh chứng chưa giải quyết xong (Point 3)
    const pendingEvidences = await this.prisma.evidence.findMany({
      where: {
        studentId,
        termId,
        status: { in: [...unresolvedEvidenceStatuses] as any },
      },
      select: {
        id: true,
        status: true,
        declaredActivityName: true,
        criterionAssessment: { select: { criterion: { select: { code: true } } } },
      },
    });

    if (pendingEvidences.length > 0) {
      blockers.push(summarizeUnresolvedEvidences(pendingEvidences).message);
    }

    const pendingAppeals = await this.prisma.appeal.count({
      where: { studentId, termId, status: 'PENDING' },
    });
    if (pendingAppeals > 0) {
      blockers.push(`Còn ${pendingAppeals} khiếu nại đang chờ xử lý`);
    }

    const [assessments, confirmedActs, activeClubs, criterionEvs] = await Promise.all([
      this.prisma.criterionAssessment.findMany({
        where: { studentId, termId, criterion: { rubricVersionId: version.id } },
        include: { criterion: true },
      }),
      this.prisma.activityParticipant.findMany({
        where: { studentId, status: 'CONFIRMED', activity: { termId } },
        select: { activity: { select: { criterionId: true } } },
      }),
      this.prisma.clubLeadershipGrounding.findMany({
        where: { studentId, termId, status: 'ACTIVE' },
        select: { criterionCode: true },
      }),
      this.prisma.evidence.findMany({
        where: {
          studentId,
          termId,
          status: { in: [EvidenceStatus.APPROVED, ...unresolvedEvidenceStatuses] as any },
          criterionAssessmentId: { not: null },
        },
        select: { criterionAssessment: { select: { criterionId: true } } },
      }),
    ]);
    const byCriterionId = new Map(assessments.map((a) => [a.criterionId, a]));
    const actCountMap = new Map<string, number>();
    for (const r of confirmedActs) {
      if (r.activity?.criterionId) actCountMap.set(r.activity.criterionId, (actCountMap.get(r.activity.criterionId) || 0) + 1);
    }
    const evCountMap = new Map<string, number>();
    for (const e of criterionEvs) {
      if (e.criterionAssessment?.criterionId) evCountMap.set(e.criterionAssessment.criterionId, (evCountMap.get(e.criterionAssessment.criterionId) || 0) + 1);
    }

    const criteriaSummary = version.criteria
      .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }))
      .map((criterion) => {
        const rawCa = byCriterionId.get(criterion.id);
        let ca = term.evidenceBasisWorkflowEnabled
          ? resolveDefaultPassPreview(criterion, rawCa)
          : rawCa;
        if (term.evidenceBasisWorkflowEnabled && ca) {
          const zeroFallback = resolveZeroSelfScoreDefault(criterion, ca, {
            evidenceCount: evCountMap.get(criterion.id) || 0,
            confirmedActivityCount: actCountMap.get(criterion.id) || 0,
            clubGroundingCount: activeClubs.filter((c) => c.criterionCode === criterion.code).length,
          });
          if (zeroFallback) ca = { ...ca, ...zeroFallback };
        }
        const isFinalized = criterionComplete(ca);
        const isReady = criterionReady(ca);
        const currentOfficial = ca?.officialScore ?? null;
        const suggested = ca?.suggestedScore ?? null;
        const projectedScore = isFinalized ? currentOfficial : isReady ? suggested : null;

        let statusText: 'ALREADY_FINALIZED' | 'READY_TO_FINALIZE' | 'BLOCKED';
        if (isFinalized) {
          statusText = 'ALREADY_FINALIZED';
        } else if (isReady) {
          statusText = 'READY_TO_FINALIZE';
        } else {
          statusText = 'BLOCKED';
          blockers.push(`Tiêu chí ${criterion.code} (${criterion.name}): Chưa có căn cứ xác minh để đề xuất điểm`);
        }

        return {
          criterionId: criterion.id,
          id: criterion.id,
          code: criterion.code,
          name: criterion.name,
          maxScore: criterion.maxScore,
          selfScore: ca?.selfScore ?? null,
          suggestedScore: suggested,
          officialScore: currentOfficial,
          projectedScore,
          status: statusText,
          canFinalize: isReady || isFinalized,
          reason: ca?.suggestionReason || ca?.verificationNote || (isFinalized ? 'Đã chốt' : 'Chưa có điểm gợi ý'),
          verificationNote: ca?.verificationNote ?? null,
        };
      });

    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, studentCode: true, fullName: true, class: { select: { code: true } } },
    });

    const projectedByCriterionId = new Map<string, number | null>(
      criteriaSummary.map((c) => [c.criterionId, c.projectedScore]),
    );

    return {
      student,
      canFinalize: blockers.length === 0,
      blockers,
      warnings: [],
      pendingEvidences: pendingEvidences.map((e) => ({
        id: e.id,
        status: e.status,
        declaredActivityName: e.declaredActivityName,
        criterionCode: e.criterionAssessment?.criterion?.code ?? null,
      })),
      criteria: criteriaSummary,
      criteriaSummary,
      totalProjectedScore: computeVersionTotalScore(version, projectedByCriterionId),
    };
  }

  /**
   * Chốt toàn bộ các tiêu chí đủ điều kiện của một phiếu sinh viên
   */
  async finalizeStudentAssessment(
    staff: { id: string; role: Role; facultyId?: string | null },
    studentId: string,
    termId: string,
  ) {
    await this.workflow.scope(staff, studentId, termId);
    await this.ensureWritable(termId);

    return this.workflow.edit(staff, studentId, termId, async (tx) => {
      const version = await tx.rubricVersion.findFirst({
        where: { termId, status: 'PUBLISHED' },
        include: { categories: { orderBy: { position: 'asc' }, include: { criteria: true } }, criteria: true },
        orderBy: { version: 'desc' },
      });
      if (!version) throw new NotFoundException('Kỳ này chưa có bộ tiêu chí');

      // Tự động đồng bộ căn cứ học vụ
      await this.syncStudentGrounding(tx, studentId, termId, version.id);

      const submission = await tx.assessmentSubmission.findFirst({
        where: { studentId, termId, status: 'SUBMITTED' },
      });
      if (!submission) throw new BadRequestException('Sinh viên chưa nộp phiếu rèn luyện');

      const handoff = await tx.assessmentHandoff.findUnique({
        where: { studentId_termId: { studentId, termId } },
      });
      if (handoff?.status === 'SENT') throw new BadRequestException('Phiếu đã được gửi lên CTSV/Admin; không thể chỉnh sửa');
      if (handoff?.status === 'EXCLUDED') throw new BadRequestException('Sinh viên đã bị loại trừ');

      // Chặn nếu còn minh chứng chưa giải quyết (chặn cả NEEDS_HUMAN_REVIEW và NEEDS_SUPPLEMENT)
      const pendingEvidences = await tx.evidence.count({
        where: {
          studentId,
          termId,
          status: { in: [...unresolvedEvidenceStatuses] as any },
        },
      });
      if (pendingEvidences > 0) {
        throw new BadRequestException(`Còn ${pendingEvidences} minh chứng đang chờ xử lý (chờ xem xét hoặc bổ sung); không thể chốt phiếu`);
      }

      const pendingAppeals = await tx.appeal.count({
        where: { studentId, termId, status: 'PENDING' },
      });
      if (pendingAppeals > 0) {
        throw new BadRequestException(`Còn ${pendingAppeals} khiếu nại đang chờ giải quyết; không thể chốt phiếu`);
      }

      const assessments = await tx.criterionAssessment.findMany({
        where: { studentId, termId, criterion: { rubricVersionId: version.id } },
      });
      const byCriterionId = new Map(assessments.map((a) => [a.criterionId, a]));

      const notReadyCriteria: string[] = [];
      for (const criterion of version.criteria) {
        const ca = byCriterionId.get(criterion.id);
        if (criterionComplete(ca)) continue;
        if (!criterionReady(ca)) {
          notReadyCriteria.push(criterion.code);
        }
      }

      if (notReadyCriteria.length > 0) {
        throw new BadRequestException(
          `Các tiêu chí [${notReadyCriteria.join(', ')}] chưa có điểm đề xuất hợp lệ để chốt`,
        );
      }

      // Chốt tất cả các tiêu chí READY_FOR_REVIEW
      let finalizedCount = 0;
      for (const criterion of version.criteria) {
        const ca = byCriterionId.get(criterion.id);
        if (ca && ca.status === CriterionAssessmentStatus.READY_FOR_REVIEW && ca.suggestedScore !== null) {
          await tx.criterionAssessment.update({
            where: { id: ca.id },
            data: {
              officialScore: ca.suggestedScore,
              officialReason: resolveFinalOfficialReason(ca, 'Cán bộ xác nhận điểm đề xuất theo căn cứ đã xác minh'),
              status: CriterionAssessmentStatus.FINALIZED,
              finalReviewerId: staff.id,
              finalizedAt: new Date(),
            },
          });
          finalizedCount++;
        }
      }

      await tx.auditLog.create({
        data: {
          userId: staff.id,
          action: 'STUDENT_ASSESSMENT_FINALIZED',
          entityType: 'AssessmentHandoff',
          entityId: handoff?.id || `${studentId}:${termId}`,
          oldValue: null,
          newValue: { studentId, termId, finalizedCount },
        },
      });

      const allAssessments = await tx.criterionAssessment.findMany({
        where: { studentId, termId, criterion: { rubricVersionId: version.id } },
        select: { criterionId: true, status: true, officialScore: true, verificationNote: true },
      });
      const officialByCriterionId = new Map<string, number | null>();
      for (const a of allAssessments) {
        if (a.status === CriterionAssessmentStatus.FINALIZED && a.officialScore !== null) {
          officialByCriterionId.set(a.criterionId, a.officialScore);
        }
      }
      const officialTotalScore = computeVersionTotalScore(version, officialByCriterionId);

      return {
        success: true,
        studentId,
        termId,
        finalizedCount,
        officialTotalScore,
        message: `Đã chốt thành công ${finalizedCount} tiêu chí của sinh viên`,
      };
    }, 'finalize');
  }

  /**
   * Chốt phiếu hàng loạt (Tối đa 100 phiếu, transaction riêng biệt từng phiếu)
   * TUYỆT ĐỐI KHÔNG TỰ ĐỘNG GỬI ADMIN HOẶC CÔNG BỐ
   */
  async batchFinalizeAssessments(
    staff: { id: string; role: Role; facultyId?: string | null },
    termId: string,
    studentIds: string[],
  ) {
    if (!studentIds || !studentIds.length) {
      throw new BadRequestException('Danh sách sinh viên không được rỗng');
    }
    if (studentIds.length > 100) {
      throw new BadRequestException('Chỉ được chọn tối đa 100 phiếu mỗi lần chốt hàng loạt');
    }

    await this.ensureWritable(termId);

    const uniqueIds = [...new Set(studentIds)];
    const results: Array<{
      studentId: string;
      studentCode?: string;
      fullName?: string;
      success: boolean;
      finalizedCount: number;
      blockers: string[];
    }> = [];

    let successCount = 0;
    let failureCount = 0;

    for (const studentId of uniqueIds) {
      let studentInfo: { studentCode: string | null; fullName: string } | null = null;
      try {
        studentInfo = await this.prisma.user.findUnique({
          where: { id: studentId },
          select: { studentCode: true, fullName: true },
        });

        // Mỗi phiếu xử lý trong một transaction độc lập (Rule 6)
        const outcome = await this.prisma.$transaction(
          async (tx) => {
            await this.workflow.assertEditable(tx, staff, studentId, termId, 'batch');

            const version = await tx.rubricVersion.findFirst({
              where: { termId, status: 'PUBLISHED' },
              include: { criteria: true },
              orderBy: { version: 'desc' },
            });
            if (!version) throw new NotFoundException('Kỳ này chưa có bộ tiêu chí được ban hành');

            const handoff = await tx.assessmentHandoff.findUnique({
              where: { studentId_termId: { studentId, termId } },
            });
            if (!handoff) throw new BadRequestException('Sinh viên không thuộc roster kỳ');
            if (handoff.status === 'SENT') throw new BadRequestException('Phiếu đã gửi CTSV');
            if (handoff.status === 'EXCLUDED') throw new BadRequestException('Sinh viên đã bị loại trừ');

            const submission = await tx.assessmentSubmission.findFirst({
              where: { studentId, termId, status: 'SUBMITTED' },
            });
            if (!submission) throw new BadRequestException('Sinh viên chưa nộp phiếu');

            // Đồng bộ grounding
            await this.syncStudentGrounding(tx, studentId, termId, version.id);

            // Kiểm tra minh chứng chờ (chặn cả NEEDS_HUMAN_REVIEW và NEEDS_SUPPLEMENT)
            const pendingEvidences = await tx.evidence.count({
              where: {
                studentId,
                termId,
                status: { in: [...unresolvedEvidenceStatuses] as any },
              },
            });
            if (pendingEvidences > 0) {
              throw new BadRequestException(`Còn ${pendingEvidences} minh chứng chưa giải quyết`);
            }

            const pendingAppeals = await tx.appeal.count({
              where: { studentId, termId, status: 'PENDING' },
            });
            if (pendingAppeals > 0) {
              throw new BadRequestException(`Còn ${pendingAppeals} khiếu nại chưa giải quyết`);
            }

            const assessments = await tx.criterionAssessment.findMany({
              where: { studentId, termId, criterion: { rubricVersionId: version.id } },
            });
            const byCriterionId = new Map(assessments.map((a) => [a.criterionId, a]));

            const notReady: string[] = [];
            for (const criterion of version.criteria) {
              const ca = byCriterionId.get(criterion.id);
              if (criterionComplete(ca)) continue;
              if (!criterionReady(ca)) {
                notReady.push(criterion.code);
              }
            }

            if (notReady.length > 0) {
              throw new BadRequestException(`Thiếu điểm đề xuất tiêu chí [${notReady.join(', ')}]`);
            }

            let finalizedCount = 0;
            for (const criterion of version.criteria) {
              const ca = byCriterionId.get(criterion.id);
              if (ca && ca.status === CriterionAssessmentStatus.READY_FOR_REVIEW && ca.suggestedScore !== null) {
                await tx.criterionAssessment.update({
                  where: { id: ca.id },
                  data: {
                    officialScore: ca.suggestedScore,
                    officialReason: resolveFinalOfficialReason(ca, 'Cán bộ xác nhận điểm đề xuất theo căn cứ đã xác minh'),
                    status: CriterionAssessmentStatus.FINALIZED,
                    finalReviewerId: staff.id,
                    finalizedAt: new Date(),
                  },
                });
                finalizedCount++;
              }
            }

            await tx.auditLog.create({
              data: {
                userId: staff.id,
                action: 'BATCH_STUDENT_ASSESSMENT_FINALIZED',
                entityType: 'AssessmentHandoff',
                entityId: handoff.id,
                oldValue: null,
                newValue: { studentId, termId, finalizedCount },
              },
            });

            return { finalizedCount };
          },
          { timeout: 15000 },
        );

        results.push({
          studentId,
          studentCode: studentInfo?.studentCode || undefined,
          fullName: studentInfo?.fullName || undefined,
          success: true,
          finalizedCount: outcome.finalizedCount,
          blockers: [],
        });
        successCount++;
      } catch (err: any) {
        results.push({
          studentId,
          studentCode: studentInfo?.studentCode || undefined,
          fullName: studentInfo?.fullName || undefined,
          success: false,
          finalizedCount: 0,
          blockers: [err.message || 'Lỗi khi chốt phiếu'],
        });
        failureCount++;
      }
    }

    return {
      totalRequested: uniqueIds.length,
      successCount,
      failureCount,
      results,
    };
  }

  async previewQuickApproveStudent(
    staff: { id: string; role: Role; facultyId?: string | null },
    studentId: string,
    termId: string,
    includeMissingEvidenceZero = true,
  ) {
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }
    await this.workflow.scope(staff, studentId, termId);
    const term = await this.prisma.term.findUnique({ where: { id: termId } });
    if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
    assertF15Open(term);
    if (await isCorrectionOnly(this.prisma, term)) {
      throw new BadRequestException('Kỳ đang ở chế độ Mở lại đính chính; không dùng Duyệt nhanh phần sạch.');
    }
    if (this.workflow.reviewWindows) {
      const windows = await this.workflow.reviewWindows(this.prisma, termId, [studentId], false);
      const win = windows.get(studentId);
      if (win?.finalizeReason) {
        throw new BadRequestException(win.finalizeReason);
      }
    } else if (this.workflow.assertReviewWindow) {
      await this.workflow.assertReviewWindow(this.prisma, termId, [studentId], false);
    }

    const version = await this.prisma.rubricVersion.findFirst({
      where: { termId, status: 'PUBLISHED' },
      include: { criteria: true },
      orderBy: { version: 'desc' },
    });
    if (!version) throw new NotFoundException('Kỳ này chưa có bộ tiêu chí được ban hành');

    const [submission, handoff, pendingAppeals, evidences, assessments, confirmedActs, activeClubs] = await Promise.all([
      this.prisma.assessmentSubmission.findFirst({ where: { studentId, termId, status: 'SUBMITTED' } }),
      this.prisma.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } }),
      this.prisma.appeal.findMany({
        where: { studentId, termId, status: 'PENDING' },
        select: { id: true, evidenceId: true, criterionAssessment: { select: { criterionId: true } } },
      }),
      this.prisma.evidence.findMany({
        where: { studentId, termId, status: { in: [...unresolvedEvidenceStatuses, EvidenceStatus.APPROVED] as any } },
        include: {
          criterionAssessment: { select: { criterionId: true, criterion: { select: { code: true, name: true } } } },
          anomalyFlags: { select: { flagType: true, severity: true, description: true } },
          aiProcessingJobs: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: { status: true, pipelineRuns: { take: 1, orderBy: { startedAt: 'desc' }, select: { status: true, output: true } } },
          },
        },
      }),
      this.prisma.criterionAssessment.findMany({
        where: { studentId, termId, criterion: { rubricVersionId: version.id } },
        include: { criterion: true },
      }),
      this.prisma.activityParticipant.findMany({
        where: { studentId, status: 'CONFIRMED', activity: { termId } },
        select: { activity: { select: { criterionId: true } } },
      }),
      this.prisma.clubLeadershipGrounding.findMany({
        where: { studentId, termId, status: 'ACTIVE' },
        select: { criterionCode: true },
      }),
    ]);

    if (!submission) throw new BadRequestException('Sinh viên chưa nộp phiếu rèn luyện');
    if (handoff?.status === 'SENT') throw new BadRequestException('Phiếu đã gửi CTSV');
    if (handoff?.status === 'EXCLUDED') throw new BadRequestException('Sinh viên đã bị loại trừ');

    const appealCritIds = new Set(pendingAppeals.map((a) => a.criterionAssessment?.criterionId).filter(Boolean) as string[]);
    const appealEvIds = new Set(pendingAppeals.map((a) => a.evidenceId).filter(Boolean) as string[]);

    const evidencesToApprove: Array<{ id: string; criterionCode: string | null; declaredActivityName: string; confidence: number | null }> = [];
    const evidencesToStop: Array<{ id: string; criterionCode: string | null; declaredActivityName: string; status: string; reason: string }> = [];
    const cleanEvidenceIdsByCriterion = new Map<string, number>();
    const blockedCriterionReasons = new Map<string, string[]>();

    for (const ev of evidences) {
      if (ev.status === EvidenceStatus.APPROVED) continue;
      const critId = ev.criterionAssessment?.criterionId || '';
      const critCode = ev.criterionAssessment?.criterion?.code ?? null;
      const check = evaluateQuickApproveEvidence(ev, staff.id, appealCritIds, appealEvIds);
      if (check.eligible) {
        evidencesToApprove.push({ id: ev.id, criterionCode: critCode, declaredActivityName: ev.declaredActivityName, confidence: check.confidence });
        if (critId) cleanEvidenceIdsByCriterion.set(critId, (cleanEvidenceIdsByCriterion.get(critId) || 0) + 1);
      } else {
        evidencesToStop.push({ id: ev.id, criterionCode: critCode, declaredActivityName: ev.declaredActivityName, status: ev.status, reason: check.reason });
        if (critId) {
          const list = blockedCriterionReasons.get(critId) || [];
          list.push(check.reason);
          blockedCriterionReasons.set(critId, list);
        }
      }
    }

    const byCriterionId = new Map(assessments.map((a) => [a.criterionId, a]));
    const actCountMap = new Map<string, number>();
    for (const r of confirmedActs) {
      if (r.activity?.criterionId) actCountMap.set(r.activity.criterionId, (actCountMap.get(r.activity.criterionId) || 0) + 1);
    }
    const evCountMap = new Map<string, number>();
    for (const ev of evidences) {
      const cid = ev.criterionAssessment?.criterionId;
      if (cid) evCountMap.set(cid, (evCountMap.get(cid) || 0) + 1);
    }

    const criteriaToFinalize: Array<{ criterionId: string; code: string; name: string; selfScore: number | null; suggestedScore: number | null; scoreDiffers: boolean; autoZeroNoEvidence?: boolean }> = [];
    const criteriaToStop: Array<{ criterionId: string; code: string; name: string; reason: string }> = [];

    for (const criterion of [...version.criteria].sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }))) {
      const rawCa = byCriterionId.get(criterion.id);
      let ca = term.evidenceBasisWorkflowEnabled ? resolveDefaultPassPreview(criterion, rawCa) : rawCa;
      if (ca && term.evidenceBasisWorkflowEnabled) {
        const zeroFallback = resolveZeroSelfScoreDefault(criterion, ca, {
          evidenceCount: evCountMap.get(criterion.id) || 0,
          confirmedActivityCount: actCountMap.get(criterion.id) || 0,
          clubGroundingCount: activeClubs.filter((c) => c.criterionCode === criterion.code).length,
        });
        if (zeroFallback) ca = { ...ca, ...zeroFallback };
      }

      if (criterionComplete(ca)) continue;
      if (appealCritIds.has(criterion.id)) {
        criteriaToStop.push({ criterionId: criterion.id, code: criterion.code, name: criterion.name, reason: 'Đang có đơn phúc khảo chờ xử lý' });
        continue;
      }
      const evReasons = blockedCriterionReasons.get(criterion.id);
      if (evReasons?.length) {
        criteriaToStop.push({ criterionId: criterion.id, code: criterion.code, name: criterion.name, reason: [...new Set(evReasons)].join('; ') });
        continue;
      }

      const isAutoZeroNoEvidence = Boolean((ca?.verifiedData as any)?.autoZeroNoEvidence);
      if (isAutoZeroNoEvidence && !includeMissingEvidenceZero) {
        const self = ca?.selfScore ?? null;
        criteriaToStop.push({
          criterionId: criterion.id,
          code: criterion.code,
          name: criterion.name,
          reason: `SV tự chấm ${self}đ nhưng chưa có căn cứ xác minh`,
        });
        continue;
      }

      const willApproveCleanActivity =
        (cleanEvidenceIdsByCriterion.get(criterion.id) || 0) > 0 &&
        (isActivitySupportedCriterion(criterion) || isEvidenceBackedCriterionCode(criterion.code));
      if (criterionReady(ca) || willApproveCleanActivity) {
        const suggested = ca?.suggestedScore ?? null;
        const self = ca?.selfScore ?? null;
        criteriaToFinalize.push({
          criterionId: criterion.id,
          code: criterion.code,
          name: criterion.name,
          selfScore: self,
          suggestedScore: suggested,
          scoreDiffers: self !== null && suggested !== null && self !== suggested,
          ...(isAutoZeroNoEvidence ? { autoZeroNoEvidence: true } : {}),
        });
      } else {
        const self = ca?.selfScore ?? null;
        criteriaToStop.push({
          criterionId: criterion.id,
          code: criterion.code,
          name: criterion.name,
          reason: self && self > 0 ? `SV tự chấm ${self}đ nhưng chưa có căn cứ xác minh` : 'Chưa có căn cứ xác minh để đề xuất điểm',
        });
      }
    }

    const missingEvidenceZeroCount = criteriaToFinalize.filter((c) => c.autoZeroNoEvidence).length;
    return {
      aiMode,
      minConfidence: QUICK_APPROVE_MIN_CONFIDENCE,
      canFinalizeAll: evidencesToStop.length === 0 && criteriaToStop.length === 0,
      missingEvidenceZeroCount,
      evidencesToApprove,
      evidencesToStop,
      criteriaToFinalize,
      criteriaToStop,
    };
  }

  async executeQuickApproveStudent(
    staff: { id: string; role: Role; facultyId?: string | null; fullName?: string },
    studentId: string,
    termId: string,
    includeMissingEvidenceZero = true,
  ) {
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }

    return this.workflow.edit(staff, studentId, termId, async (tx) => {
      const term = await tx.term.findUnique({ where: { id: termId } });
      if (!term) throw new NotFoundException('Không tìm thấy kỳ đánh giá');
      assertF15Open(term);
      if (await isCorrectionOnly(tx, term)) {
        throw new BadRequestException('Kỳ đang ở chế độ Mở lại đính chính; không dùng Duyệt nhanh phần sạch.');
      }
      if (this.workflow.assertReviewWindow) {
        await this.workflow.assertReviewWindow(tx, termId, [studentId], false);
      }

      const version = await tx.rubricVersion.findFirst({
        where: { termId, status: 'PUBLISHED' },
        include: { criteria: true },
        orderBy: { version: 'desc' },
      });
      if (!version) throw new NotFoundException('Kỳ này chưa có bộ tiêu chí được ban hành');

      const submission = await tx.assessmentSubmission.findFirst({ where: { studentId, termId, status: 'SUBMITTED' } });
      if (!submission) throw new BadRequestException('Sinh viên chưa nộp phiếu rèn luyện');
      const handoff = await tx.assessmentHandoff.findUnique({ where: { studentId_termId: { studentId, termId } } });
      if (handoff?.status === 'SENT') throw new BadRequestException('Phiếu đã gửi CTSV');
      if (handoff?.status === 'EXCLUDED') throw new BadRequestException('Sinh viên đã bị loại trừ');

      const pendingAppeals = await tx.appeal.findMany({
        where: { studentId, termId, status: 'PENDING' },
        select: { evidenceId: true, criterionAssessment: { select: { criterionId: true } } },
      });
      const appealCritIds = new Set(pendingAppeals.map((a) => a.criterionAssessment?.criterionId).filter(Boolean) as string[]);
      const appealEvIds = new Set(pendingAppeals.map((a) => a.evidenceId).filter(Boolean) as string[]);

      const unresolved = await tx.evidence.findMany({
        where: { studentId, termId, status: { in: [...unresolvedEvidenceStatuses] as any } },
        include: {
          criterionAssessment: { select: { id: true, status: true, criterionId: true, criterion: { select: { code: true, scoringConfig: true } } } },
          anomalyFlags: { select: { flagType: true, severity: true, description: true } },
          aiProcessingJobs: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: { status: true, pipelineRuns: { take: 1, orderBy: { startedAt: 'desc' }, select: { status: true, output: true } } },
          },
        },
      });

      let approvedEvidenceCount = 0;
      const stoppedEvidences: Array<{ id: string; reason: string }> = [];
      const touchedActivityCriterionIds = new Set<string>();
      const touchedEvidenceBacked = new Map<string, string>();

      for (const ev of unresolved) {
        const check = evaluateQuickApproveEvidence(ev, staff.id, appealCritIds, appealEvIds);
        if (!check.eligible) {
          stoppedEvidences.push({ id: ev.id, reason: check.reason });
          continue;
        }
        await tx.review.create({
          data: {
            evidenceId: ev.id,
            reviewerId: staff.id,
            decision: 'APPROVED',
            criterionId: ev.criterionAssessment?.criterionId || null,
            finalScore: null,
            rejectBasis: null,
            reason: QUICK_APPROVE_REASON,
          },
        });
        await tx.supplementRequest.updateMany({ where: { evidenceId: ev.id, resolvedAt: null }, data: { resolvedAt: new Date() } });
        await tx.evidence.update({
          where: { id: ev.id },
          data: { status: EvidenceStatus.APPROVED, version: { increment: 1 }, lockedById: null, lockedAt: null },
        });
        await tx.auditLog.create({
          data: {
            userId: staff.id,
            action: 'EVIDENCE_QUICK_APPROVE',
            entityType: 'Evidence',
            entityId: ev.id,
            oldValue: { status: ev.status },
            newValue: { status: EvidenceStatus.APPROVED, tag: 'QUICK_APPROVE', confidence: check.confidence },
          },
        });
        const linked = ev.criterionAssessment;
        if (linked?.criterion && isActivitySupportedCriterion(linked.criterion)) {
          touchedActivityCriterionIds.add(linked.criterionId);
        } else if (linked?.criterion && isEvidenceBackedCriterionCode(linked.criterion.code) && ev.criterionAssessmentId) {
          touchedEvidenceBacked.set(ev.criterionAssessmentId, String(linked.criterion.code));
        }
        approvedEvidenceCount++;
      }

      for (const critId of touchedActivityCriterionIds) {
        await recomputeAndSaveActivityCriterion(tx, { studentId, termId, criterionId: critId }, QUICK_APPROVE_REASON);
      }

      const sortedBacked = [...touchedEvidenceBacked.entries()].sort((a, b) => Number(a[1]) - Number(b[1]));
      for (const [assessmentId] of sortedBacked) {
        await syncEvidenceBackedCriterion(tx, {
          studentId,
          termId,
          criterionAssessmentId: assessmentId,
          note: QUICK_APPROVE_REASON,
        });
      }

      await this.syncStudentGrounding(tx, studentId, termId, version.id);

      const [remainingUnresolved, assessmentsAfter] = await Promise.all([
        tx.evidence.findMany({
          where: { studentId, termId, status: { in: [...unresolvedEvidenceStatuses] as any } },
          select: { criterionAssessment: { select: { criterionId: true } } },
        }),
        tx.criterionAssessment.findMany({
          where: { studentId, termId, criterion: { rubricVersionId: version.id } },
        }),
      ]);

      const blockedByUnresolved = new Set(
        remainingUnresolved.map((e) => e.criterionAssessment?.criterionId).filter(Boolean) as string[],
      );
      const byCrit = new Map(assessmentsAfter.map((a) => [a.criterionId, a]));

      let finalizedCriteriaCount = 0;
      const stoppedCriteria: Array<{ criterionId: string; code: string; reason: string }> = [];

      for (const criterion of version.criteria) {
        const ca = byCrit.get(criterion.id);
        if (criterionComplete(ca)) continue;
        if (appealCritIds.has(criterion.id)) {
          stoppedCriteria.push({ criterionId: criterion.id, code: criterion.code, reason: 'Đang có đơn phúc khảo chờ xử lý' });
          continue;
        }
        if (blockedByUnresolved.has(criterion.id)) {
          stoppedCriteria.push({ criterionId: criterion.id, code: criterion.code, reason: 'Còn minh chứng chưa duyệt' });
          continue;
        }
        if ((ca?.verifiedData as any)?.autoZeroNoEvidence && !includeMissingEvidenceZero) {
          stoppedCriteria.push({
            criterionId: criterion.id,
            code: criterion.code,
            reason: `SV tự chấm ${ca?.selfScore ?? 0}đ nhưng chưa có căn cứ xác minh`,
          });
          continue;
        }
        if (criterionReady(ca) && ca && ca.suggestedScore !== null) {
          await tx.criterionAssessment.update({
            where: { id: ca.id },
            data: {
              officialScore: ca.suggestedScore,
              officialReason: resolveFinalOfficialReason(ca, QUICK_APPROVE_CRITERION_REASON),
              status: CriterionAssessmentStatus.FINALIZED,
              finalReviewerId: staff.id,
              finalizedAt: new Date(),
            },
          });
          await tx.auditLog.create({
            data: {
              userId: staff.id,
              action: 'CRITERION_QUICK_FINALIZED',
              entityType: 'CriterionAssessment',
              entityId: ca.id,
              oldValue: { status: ca.status, suggestedScore: ca.suggestedScore },
              newValue: { officialScore: ca.suggestedScore, status: CriterionAssessmentStatus.FINALIZED, tag: 'QUICK_APPROVE' },
            },
          });
          finalizedCriteriaCount++;
        } else {
          stoppedCriteria.push({ criterionId: criterion.id, code: criterion.code, reason: 'Chưa đủ căn cứ để chốt tự động' });
        }
      }

      return {
        approvedEvidenceCount,
        finalizedCriteriaCount,
        stoppedCriteriaCount: stoppedCriteria.length,
        stoppedEvidences,
        stoppedCriteria,
      };
    }, 'finalize');
  }

  async previewBatchQuickApprove(
    staff: { id: string; role: Role; facultyId?: string | null },
    termId: string,
    studentIds: string[],
    includeMissingEvidenceZero = true,
  ) {
    if (staff.role !== Role.STAFF || !staff.facultyId) {
      throw new ForbiddenException('Chỉ cán bộ Khoa mới được duyệt nhanh hồ sơ');
    }
    const ids = [...new Set((studentIds || []).filter(Boolean))];
    if (!ids.length || ids.length > 100) {
      throw new BadRequestException('Chọn 1–100 sinh viên để duyệt nhanh phần sạch');
    }
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }

    const users = this.prisma.user?.findMany
      ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, studentCode: true } })
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));

    const students: Array<{
      studentId: string;
      studentName: string | null;
      studentCode: string | null;
      blocker: string | null;
      approvedEvidenceCount: number;
      finalizedCriteriaCount: number;
      missingEvidenceZeroCount: number;
      missingEvidenceZeroCriteria: Array<{ code: string; name: string; selfScore: number | null }>;
      stoppedCriteriaCount: number;
      stoppedCriteria: Array<{ code: string; name: string; reason: string }>;
    }> = [];

    for (const studentId of ids) {
      const user = userById.get(studentId);
      try {
        const preview = await this.previewQuickApproveStudent(staff, studentId, termId, includeMissingEvidenceZero);
        const zeroCriteria = preview.criteriaToFinalize.filter((c) => c.autoZeroNoEvidence);
        students.push({
          studentId,
          studentName: user?.fullName ?? null,
          studentCode: user?.studentCode ?? null,
          blocker: null,
          approvedEvidenceCount: preview.evidencesToApprove.length,
          finalizedCriteriaCount: preview.criteriaToFinalize.length,
          missingEvidenceZeroCount: zeroCriteria.length,
          missingEvidenceZeroCriteria: zeroCriteria.map((c) => ({ code: c.code, name: c.name, selfScore: c.selfScore })),
          stoppedCriteriaCount: preview.criteriaToStop.length,
          stoppedCriteria: preview.criteriaToStop.map((c) => ({ code: c.code, name: c.name, reason: c.reason })),
        });
      } catch (err: any) {
        students.push({
          studentId,
          studentName: user?.fullName ?? null,
          studentCode: user?.studentCode ?? null,
          blocker: err?.message || 'Không thể xem trước duyệt nhanh',
          approvedEvidenceCount: 0,
          finalizedCriteriaCount: 0,
          missingEvidenceZeroCount: 0,
          missingEvidenceZeroCriteria: [],
          stoppedCriteriaCount: 0,
          stoppedCriteria: [],
        });
      }
    }

    return {
      aiMode,
      minConfidence: QUICK_APPROVE_MIN_CONFIDENCE,
      totalStudents: ids.length,
      eligibleStudents: students.filter((s) => !s.blocker && (s.approvedEvidenceCount > 0 || s.finalizedCriteriaCount > 0)).length,
      totalApprovedEvidences: students.reduce((n, s) => n + s.approvedEvidenceCount, 0),
      totalFinalizedCriteria: students.reduce((n, s) => n + s.finalizedCriteriaCount, 0),
      totalMissingEvidenceZeroCriteria: students.reduce((n, s) => n + s.missingEvidenceZeroCount, 0),
      totalStoppedCriteria: students.reduce((n, s) => n + s.stoppedCriteriaCount, 0),
      students,
    };
  }

  async executeBatchQuickApprove(
    staff: { id: string; role: Role; facultyId?: string | null; fullName?: string },
    termId: string,
    studentIds: string[],
    includeMissingEvidenceZero = true,
  ) {
    if (staff.role !== Role.STAFF || !staff.facultyId) {
      throw new ForbiddenException('Chỉ cán bộ Khoa mới được duyệt nhanh hồ sơ');
    }
    const ids = [...new Set((studentIds || []).filter(Boolean))];
    if (!ids.length || ids.length > 100) {
      throw new BadRequestException('Chọn 1–100 sinh viên để duyệt nhanh phần sạch');
    }
    const aiMode = getAiMode();
    if (aiMode === 'OFF') {
      throw new BadRequestException('AI đang ở chế độ OFF; không thể dùng Duyệt nhanh theo ngoại lệ.');
    }

    const users = this.prisma.user?.findMany
      ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, studentCode: true } })
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));

    const results: Array<{
      studentId: string;
      studentName: string | null;
      studentCode: string | null;
      blocker: string | null;
      approvedEvidenceCount: number;
      finalizedCriteriaCount: number;
      stoppedCriteriaCount: number;
    }> = [];

    for (const studentId of ids) {
      const user = userById.get(studentId);
      try {
        const res = await this.executeQuickApproveStudent(staff, studentId, termId, includeMissingEvidenceZero);
        results.push({
          studentId,
          studentName: user?.fullName ?? null,
          studentCode: user?.studentCode ?? null,
          blocker: null,
          approvedEvidenceCount: res.approvedEvidenceCount,
          finalizedCriteriaCount: res.finalizedCriteriaCount,
          stoppedCriteriaCount: res.stoppedCriteriaCount,
        });
      } catch (err: any) {
        results.push({
          studentId,
          studentName: user?.fullName ?? null,
          studentCode: user?.studentCode ?? null,
          blocker: err?.message || 'Không thể duyệt nhanh sinh viên này',
          approvedEvidenceCount: 0,
          finalizedCriteriaCount: 0,
          stoppedCriteriaCount: 0,
        });
      }
    }

    return {
      totalStudents: ids.length,
      processedStudents: results.filter((r) => !r.blocker && (r.approvedEvidenceCount > 0 || r.finalizedCriteriaCount > 0)).length,
      totalApprovedEvidences: results.reduce((n, r) => n + r.approvedEvidenceCount, 0),
      totalFinalizedCriteria: results.reduce((n, r) => n + r.finalizedCriteriaCount, 0),
      totalStoppedCriteria: results.reduce((n, r) => n + r.stoppedCriteriaCount, 0),
      results,
    };
  }
}
