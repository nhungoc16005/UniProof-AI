import { Criterion, Evidence, RubricCategory } from '../types';

export interface TermDateWindow {
  startDate?: string | null;
  endDate?: string | null;
}

export interface StagedEvidenceEstimateInput {
  localId: string;
  criterionId: string;
  activityId?: string;
  declaredRole?: string | null;
  participationDate?: string | null;
  hasFile?: boolean;
  rejected?: boolean;
  aiTier?: string | null;
  aiTermMismatch?: boolean;
}

export type EvidenceEstimateStatus =
  | 'APPROVED'
  | 'AI_PASSED'
  | 'AI_PROCESSING'
  | 'AI_OUT_OF_TERM'
  | 'AI_REJECTED'
  | 'MISSING_FILE'
  | 'DUPLICATE_ACTIVITY'
  | 'EXCLUDED';

export interface EvidenceEstimateVerdict {
  evidenceId: string;
  criterionId?: string;
  criterionCode?: string;
  status: EvidenceEstimateStatus;
  reason?: string;
  confidencePct?: number | null;
  tier?: string | null;
}

export interface CriterionEstimateResult {
  criterionId: string;
  criterionCode: string;
  maxScore: number;
  confirmedSuggestedScore: number | null;
  estimatedScore: number | null;
  deltaFromConfirmed: number;
  validDraftCount: number;
  aiProcessingCount: number;
  aiRejectedCount: number;
  outOfTermCount: number;
  missingFileCount: number;
  duplicateActivityCount: number;
  aiRejectedReason?: string;
  warning?: string;
}

export interface StudentAssessmentEstimateSummary {
  byCriterionId: Record<string, CriterionEstimateResult>;
  byEvidenceId: Record<string, EvidenceEstimateVerdict>;
  categoryTotals: Record<string, number>;
  confirmedTotal: number;
  estimatedTotal: number;
  totalDraftEvidenceCount: number;
  totalAiProcessingCount: number;
  totalAiRejectedCount: number;
  totalOutOfTermCount: number;
  hasAnyDraftEstimate: boolean;
}

const EXCLUDED_EVIDENCE_STATUSES = new Set(['REJECTED', 'WITHDRAWN', 'INVALID']);
const EVIDENCE_CRITERION_CODES = new Set(['4', '5', '8', '9', '10', '12', '13', '14', '15', '16']);

const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export function normalizeEstimatedActivityRole(role?: string | null): string {
  if (!role) return 'PARTICIPANT';
  const upper = String(role).trim().toUpperCase();
  if (['CO_VU', 'CHEERLEADER', 'CỔ VŨ'].includes(upper)) return 'CHEERLEADER';
  if (['BAN_TO_CHUC', 'BTC', 'ORGANIZER', 'BAN TỔ CHỨC', 'CTV', 'CONG_TAC_VIEN', 'CỘNG TÁC VIÊN'].includes(upper)) {
    return 'ORGANIZER';
  }
  if (['PARTICIPATED', 'THAM_DU', 'THAM DỰ'].includes(upper)) return 'PARTICIPATED';
  if (
    [
      'CONSOLATION_OR_HIGHER',
      'DAT_GIAI',
      'ĐẠT GIẢI',
      'KHUYEN_KHICH',
      'GIAI_KHUYEN_KHICH',
      'GIẢI KHUYẾN KHÍCH',
      'DAT_GIAI_KK_TRO_LEN',
      'ĐẠT GIẢI TỪ KK TRỞ LÊN',
    ].includes(upper)
  ) {
    return 'CONSOLATION_OR_HIGHER';
  }
  if (['THAM_GIA', 'THAM_GIA_CHINH', 'PARTICIPANT', ''].includes(upper)) return 'PARTICIPANT';
  return upper;
}

function toIsoDateOnly(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const direct = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (direct) return `${direct[1]}-${direct[2]}-${direct[3]}`;
  const vn = trimmed.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (vn) return `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function isParticipationDateOutOfTerm(
  participationDate?: string | null,
  term?: TermDateWindow | null,
): boolean {
  const partDay = toIsoDateOnly(participationDate);
  if (!partDay || !term) return false;
  const startDay = toIsoDateOnly(term.startDate);
  const endDay = toIsoDateOnly(term.endDate);
  if (startDay && partDay < startDay) return true;
  if (endDay && partDay > endDay) return true;
  return false;
}

function evidenceCriterionIdOf(evidence: Evidence): string | undefined {
  return (
    evidence.criterionAssessment?.criterion?.id ||
    evidence.criterionAssessment?.criterionId ||
    evidence.criterionId ||
    evidence.criterion?.id
  );
}

function inspectEvidenceAiSignals(
  evidence: Evidence,
  term?: TermDateWindow | null,
): {
  status: 'PROCESSING' | 'OUT_OF_TERM' | 'REJECTED' | 'PASSED';
  reason?: string;
  tier?: string | null;
  confidencePct?: number | null;
} {
  const anyEv = evidence as any;
  const latestJob = evidence.aiProcessingJobs?.[0];
  if (
    evidence.status === 'PROCESSING' ||
    latestJob?.status === 'QUEUED' ||
    latestJob?.status === 'PROCESSING'
  ) {
    return { status: 'PROCESSING', reason: 'Đang chạy AI xác thực 6 tầng…' };
  }

  const latestRun = latestJob?.pipelineRuns?.[0];
  const latestRunOutput = (latestRun?.output || null) as Record<string, any> | null;
  const latestVr = anyEv.verificationResults?.[0];
  const latestOcrFields = anyEv.ocrResults?.[0]?.extractedFieldsJson || null;
  const latestSuggestion = evidence.aiSuggestions?.[0];
  const gap = (latestVr?.evidenceGap || {}) as Record<string, any>;

  const tier: string | null =
    latestRunOutput?.tier ??
    latestOcrFields?.tier ??
    null;

  const rawConf =
    latestRunOutput?.confidenceScore ??
    latestOcrFields?.aiConfidenceScore ??
    (latestSuggestion?.confidenceScore != null ? Math.round(latestSuggestion.confidenceScore * 100) : null);
  const confidencePct = typeof rawConf === 'number' && Number.isFinite(rawConf) ? Math.round(rawConf) : null;

  const termMismatch =
    isParticipationDateOutOfTerm(evidence.participationDate, term) ||
    gap.termDateMismatch === true ||
    latestOcrFields?.termMismatch === true;

  if (termMismatch) {
    return {
      status: 'OUT_OF_TERM',
      reason: 'Ngày trên minh chứng nằm ngoài học kỳ đang xét',
      tier,
      confidencePct,
    };
  }

  if (gap.isDuplicate === true || latestRunOutput?.isDuplicate === true) {
    return {
      status: 'REJECTED',
      reason: 'Minh chứng trùng lặp',
      tier: tier || 'RED',
      confidencePct,
    };
  }

  if (gap.syntheticGraphicMismatch === true) {
    return {
      status: 'REJECTED',
      reason: 'Ảnh đồ họa không phải bản gốc',
      tier: tier || 'RED',
      confidencePct,
    };
  }

  if (gap.studentCodeMismatch === true) {
    return {
      status: 'REJECTED',
      reason: 'MSSV không khớp hồ sơ',
      tier: tier || 'RED',
      confidencePct,
    };
  }

  if (gap.studentNameMismatch === true) {
    return {
      status: 'REJECTED',
      reason: 'Họ tên không khớp hồ sơ',
      tier: tier || 'RED',
      confidencePct,
    };
  }

  if (latestVr?.status === 'INVALID' || tier === 'RED') {
    return {
      status: 'REJECTED',
      reason: 'AI cảnh báo mức ĐỎ',
      tier: tier || 'RED',
      confidencePct,
    };
  }

  return { status: 'PASSED', tier, confidencePct };
}

function resolveCommunityRolePoints(criterion: Criterion, role: string | null): number {
  const normRole = normalizeEstimatedActivityRole(role);
  const rawScores = (criterion as any).rolesScore;
  if (rawScores && typeof rawScores === 'object' && !Array.isArray(rawScores)) {
    const normalizedMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawScores)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        normalizedMap[normalizeEstimatedActivityRole(k)] = v;
        normalizedMap[k.trim().toUpperCase()] = v;
      }
    }
    if (normalizedMap[normRole] !== undefined) return normalizedMap[normRole];
  }
  if (normRole === 'ORGANIZER') return 3;
  if (normRole === 'CHEERLEADER') return 1;
  return 2;
}

function evaluateEstimatedCriterionScore(
  criterion: Criterion,
  sources: Array<{ role: string | null }>,
  hasClubOrLeadershipBasis: boolean,
  hasTc14Basis: boolean,
): { score: number | null; warning?: string } {
  const config = (criterion.scoringConfig || {}) as Record<string, any>;
  const kind = String(config.kind || '');
  const code = String(criterion.code || '').trim();

  if (kind === 'award_tier' || code === '5') {
    if (sources.length === 0) return { score: 0 };
    const scores = (config.scores && typeof config.scores === 'object' ? config.scores : {}) as Record<string, number>;
    const hasAward = sources.some((s) => normalizeEstimatedActivityRole(s.role) === 'CONSOLATION_OR_HIGHER');
    const raw = hasAward
      ? Number(scores.CONSOLATION_OR_HIGHER ?? 3)
      : Number(scores.PARTICIPATED ?? 2);
    return { score: round2(Math.min(criterion.maxScore, Math.max(0, raw))) };
  }

  if (kind === 'activity_threshold' || ['8', '9', '10'].includes(code)) {
    const activityCount = sources.length;
    if (activityCount === 0) return { score: 0 };
    const tiers = Array.isArray(config.tiers) && config.tiers.length > 0
      ? (config.tiers as Array<{ min: number; score: number }>)
      : code === '8'
        ? [{ min: 1, score: 5 }]
        : code === '9'
          ? [{ min: 1, score: 5 }, { min: 2, score: 7 }, { min: 3, score: 10 }]
          : [{ min: 1, score: 4 }, { min: 2, score: 7 }, { min: 3, score: 10 }];
    const sortedTiers = [...tiers].sort((a, b) => b.min - a.min);
    const lookupTier = (count: number) => sortedTiers.find((t) => count >= t.min)?.score || 0;
    const totalTierScore = lookupTier(activityCount);
    const multiplier = config.cheerleaderMultiplier !== undefined
      ? Number(config.cheerleaderMultiplier)
      : code === '9'
        ? 0.5
        : 0;
    if (multiplier > 0) {
      const cheerleaderCount = Math.min(
        activityCount,
        sources.filter((s) => normalizeEstimatedActivityRole(s.role) === 'CHEERLEADER').length,
      );
      const participantCount = Math.max(0, activityCount - cheerleaderCount);
      const participantScore = lookupTier(participantCount);
      const raw = participantScore + (totalTierScore - participantScore) * multiplier;
      return { score: round2(Math.min(criterion.maxScore, Math.max(0, raw))) };
    }
    return { score: round2(Math.min(criterion.maxScore, Math.max(0, totalTierScore))) };
  }

  if (kind === 'community_activity_tier' || code === '12') {
    const activityCount = sources.length;
    if (activityCount === 0) return { score: 0 };
    const convertedPoints = sources.reduce((sum, s) => sum + resolveCommunityRolePoints(criterion, s.role), 0);
    const tiers = Array.isArray(config.tiers) && config.tiers.length > 0
      ? (config.tiers as Array<{ minCount: number; minPoints: number; score: number }>)
      : [
          { minCount: 1, minPoints: 2, score: 4 },
          { minCount: 2, minPoints: 4, score: 7 },
          { minCount: 3, minPoints: 6, score: 10 },
        ];
    const matched = [...tiers]
      .sort((a, b) => b.score - a.score)
      .find((t) => activityCount >= t.minCount && convertedPoints >= t.minPoints);
    const raw = matched?.score ?? 0;
    return { score: round2(Math.min(criterion.maxScore, Math.max(0, raw))) };
  }

  if (code === '13') {
    const passScore = Number(config.passScore ?? criterion.maxScore);
    return { score: sources.length > 0 ? round2(Math.min(criterion.maxScore, passScore)) : 0 };
  }

  if (code === '4' || code === '14') {
    const passScore = Number(config.passScore ?? criterion.maxScore);
    return { score: hasClubOrLeadershipBasis ? round2(Math.min(criterion.maxScore, passScore)) : 0 };
  }

  if (code === '15' || code === '16') {
    const passScore = Number(config.passScore ?? criterion.maxScore);
    if (sources.length === 0) return { score: 0 };
    const score = round2(Math.min(criterion.maxScore, passScore));
    if (!hasTc14Basis) {
      return {
        score,
        warning: 'Cần có xác nhận vai trò Ban cán sự / Chi đoàn (TC14) khi Khoa thẩm định',
      };
    }
    return { score };
  }

  if (kind === 'verified_boolean' || kind === 'leadership_duty') {
    const passScore = Number(config.passScore ?? criterion.maxScore);
    return { score: sources.length > 0 || hasClubOrLeadershipBasis ? round2(Math.min(criterion.maxScore, passScore)) : 0 };
  }

  return { score: null };
}

/**
 * Tính điểm ước tính tạm (read-only phía FE) đồng nhất giữa `/student/scores`, `/student/evidences`
 * và `BatchEvidenceUploadModal`, tôn trọng kết quả xác thực 6 tầng AI + công thức chuẩn ĐHBK.
 * KHÔNG ghi gì xuống DB `CriterionAssessment.suggestedScore`.
 */
export function computeStudentEstimatedScores(params: {
  categories: RubricCategory[];
  evidences: Evidence[];
  term?: TermDateWindow | null;
  stagedItems?: StagedEvidenceEstimateInput[];
}): StudentAssessmentEstimateSummary {
  const { categories, evidences, term, stagedItems = [] } = params;
  const allCriteria = categories.flatMap((c) => c.criteria);

  const tc14Criterion = allCriteria.find((c) => String(c.code || '').trim() === '14');
  let hasTc14Basis = Boolean(
    tc14Criterion &&
      ((tc14Criterion.clubGroundings?.length ?? 0) > 0 ||
        (tc14Criterion.assessment?.suggestedScore ?? 0) > 0),
  );
  if (!hasTc14Basis && tc14Criterion) {
    const hasTc14Evidence = evidences.some((ev) => {
      if (evidenceCriterionIdOf(ev) !== tc14Criterion.id) return false;
      if (EXCLUDED_EVIDENCE_STATUSES.has(ev.status)) return false;
      if (ev.status !== 'APPROVED' && !ev.files?.length) return false;
      return ev.status === 'APPROVED' || inspectEvidenceAiSignals(ev, term).status === 'PASSED';
    });
    const hasTc14Staged = stagedItems.some(
      (st) =>
        st.criterionId === tc14Criterion.id &&
        !st.rejected &&
        st.hasFile !== false &&
        st.aiTier !== 'RED' &&
        !st.aiTermMismatch &&
        !isParticipationDateOutOfTerm(st.participationDate, term),
    );
    hasTc14Basis = hasTc14Evidence || hasTc14Staged;
  }

  const byCriterionId: Record<string, CriterionEstimateResult> = {};
  const byEvidenceId: Record<string, EvidenceEstimateVerdict> = {};
  let totalDraftEvidenceCount = 0;
  let totalAiProcessingCount = 0;
  let totalAiRejectedCount = 0;
  let totalOutOfTermCount = 0;
  let hasAnyDraftEstimate = false;

  for (const criterion of allCriteria) {
    const code = String(criterion.code || '').trim();
    const confirmedSuggestedScore = criterion.assessment?.suggestedScore ?? null;
    const isEvidenceBased = EVIDENCE_CRITERION_CODES.has(code);

    if (!isEvidenceBased) {
      byCriterionId[criterion.id] = {
        criterionId: criterion.id,
        criterionCode: code,
        maxScore: criterion.maxScore,
        confirmedSuggestedScore,
        estimatedScore: confirmedSuggestedScore,
        deltaFromConfirmed: 0,
        validDraftCount: 0,
        aiProcessingCount: 0,
        aiRejectedCount: 0,
        outOfTermCount: 0,
        missingFileCount: 0,
        duplicateActivityCount: 0,
      };
      continue;
    }

    const sourceMap = new Map<string, { role: string | null }>();
    for (const act of criterion.confirmedActivities || []) {
      sourceMap.set(`activity:${act.id}`, { role: act.formRole ?? 'PARTICIPANT' });
    }

    let validDraftCount = 0;
    let aiProcessingCount = 0;
    let aiRejectedCount = 0;
    let outOfTermCount = 0;
    let missingFileCount = 0;
    let duplicateActivityCount = 0;
    let firstRejectedReason: string | undefined;

    const critEvidences = evidences.filter((ev) => evidenceCriterionIdOf(ev) === criterion.id);
    for (const ev of critEvidences) {
      if (EXCLUDED_EVIDENCE_STATUSES.has(ev.status)) {
        byEvidenceId[ev.id] = {
          evidenceId: ev.id,
          criterionId: criterion.id,
          criterionCode: code,
          status: 'EXCLUDED',
        };
        continue;
      }

      const isApproved = ev.status === 'APPROVED';
      if (!isApproved && (!ev.files || ev.files.length === 0)) {
        missingFileCount += 1;
        byEvidenceId[ev.id] = {
          evidenceId: ev.id,
          criterionId: criterion.id,
          criterionCode: code,
          status: 'MISSING_FILE',
          reason: 'Chưa đính kèm tệp minh chứng',
        };
        continue;
      }

      if (!isApproved) {
        const aiSignal = inspectEvidenceAiSignals(ev, term);
        if (aiSignal.status === 'PROCESSING') {
          aiProcessingCount += 1;
          byEvidenceId[ev.id] = {
            evidenceId: ev.id,
            criterionId: criterion.id,
            criterionCode: code,
            status: 'AI_PROCESSING',
            reason: aiSignal.reason,
          };
          continue;
        }
        if (aiSignal.status === 'OUT_OF_TERM') {
          outOfTermCount += 1;
          byEvidenceId[ev.id] = {
            evidenceId: ev.id,
            criterionId: criterion.id,
            criterionCode: code,
            status: 'AI_OUT_OF_TERM',
            reason: aiSignal.reason,
            tier: aiSignal.tier,
            confidencePct: aiSignal.confidencePct,
          };
          continue;
        }
        if (aiSignal.status === 'REJECTED') {
          aiRejectedCount += 1;
          if (!firstRejectedReason) firstRejectedReason = aiSignal.reason;
          byEvidenceId[ev.id] = {
            evidenceId: ev.id,
            criterionId: criterion.id,
            criterionCode: code,
            status: 'AI_REJECTED',
            reason: aiSignal.reason,
            tier: aiSignal.tier,
            confidencePct: aiSignal.confidencePct,
          };
          continue;
        }

        const key = ev.activityId ? `activity:${ev.activityId}` : `evidence:${ev.id}`;
        if (sourceMap.has(key)) {
          duplicateActivityCount += 1;
          byEvidenceId[ev.id] = {
            evidenceId: ev.id,
            criterionId: criterion.id,
            criterionCode: code,
            status: 'DUPLICATE_ACTIVITY',
            reason: 'Trùng hoạt động đã điểm danh xác nhận',
            tier: aiSignal.tier,
            confidencePct: aiSignal.confidencePct,
          };
          continue;
        }
        sourceMap.set(key, { role: ev.declaredRole ?? 'PARTICIPANT' });
        validDraftCount += 1;
        byEvidenceId[ev.id] = {
          evidenceId: ev.id,
          criterionId: criterion.id,
          criterionCode: code,
          status: 'AI_PASSED',
          tier: aiSignal.tier,
          confidencePct: aiSignal.confidencePct,
        };
      } else {
        const key = ev.activityId ? `activity:${ev.activityId}` : `evidence:${ev.id}`;
        if (!sourceMap.has(key)) {
          sourceMap.set(key, { role: ev.declaredRole ?? 'PARTICIPANT' });
        }
        byEvidenceId[ev.id] = {
          evidenceId: ev.id,
          criterionId: criterion.id,
          criterionCode: code,
          status: 'APPROVED',
        };
      }
    }

    const critStaged = stagedItems.filter((st) => st.criterionId === criterion.id);
    for (const st of critStaged) {
      if (st.rejected) continue;
      if (st.hasFile === false) {
        missingFileCount += 1;
        continue;
      }
      if (st.aiTermMismatch || isParticipationDateOutOfTerm(st.participationDate, term)) {
        outOfTermCount += 1;
        continue;
      }
      if (st.aiTier === 'RED') {
        aiRejectedCount += 1;
        if (!firstRejectedReason) firstRejectedReason = 'AI đánh giá mức ĐỎ (0 đ)';
        continue;
      }
      const key = st.activityId ? `activity:${st.activityId}` : `staged:${st.localId}`;
      if (sourceMap.has(key)) {
        duplicateActivityCount += 1;
        continue;
      }
      sourceMap.set(key, { role: st.declaredRole ?? 'PARTICIPANT' });
      validDraftCount += 1;
    }

    const hasClubBasis = (criterion.clubGroundings?.length ?? 0) > 0 || sourceMap.size > 0;
    const evaluated = evaluateEstimatedCriterionScore(
      criterion,
      [...sourceMap.values()],
      hasClubBasis,
      hasTc14Basis,
    );

    let estimatedScore = validDraftCount > 0 ? evaluated.score : confirmedSuggestedScore;
    if (confirmedSuggestedScore != null) {
      estimatedScore = estimatedScore != null
        ? Math.max(confirmedSuggestedScore, estimatedScore)
        : confirmedSuggestedScore;
    } else if (validDraftCount === 0 && (outOfTermCount > 0 || aiRejectedCount > 0)) {
      estimatedScore = 0;
    } else if (validDraftCount === 0 && sourceMap.size === 0 && !hasClubBasis) {
      estimatedScore = null;
    }

    const baseScore = confirmedSuggestedScore ?? 0;
    const deltaFromConfirmed =
      validDraftCount > 0 && estimatedScore != null
        ? round2(Math.max(0, estimatedScore - baseScore))
        : 0;

    if (validDraftCount > 0) totalDraftEvidenceCount += validDraftCount;
    if (aiProcessingCount > 0) totalAiProcessingCount += aiProcessingCount;
    if (aiRejectedCount > 0) totalAiRejectedCount += aiRejectedCount;
    if (outOfTermCount > 0) totalOutOfTermCount += outOfTermCount;
    if (
      deltaFromConfirmed > 0 ||
      ((outOfTermCount > 0 || aiRejectedCount > 0) && confirmedSuggestedScore == null)
    ) {
      hasAnyDraftEstimate = true;
    }

    byCriterionId[criterion.id] = {
      criterionId: criterion.id,
      criterionCode: code,
      maxScore: criterion.maxScore,
      confirmedSuggestedScore,
      estimatedScore,
      deltaFromConfirmed,
      validDraftCount,
      aiProcessingCount,
      aiRejectedCount,
      outOfTermCount,
      missingFileCount,
      duplicateActivityCount,
      aiRejectedReason: firstRejectedReason,
      warning: evaluated.warning,
    };
  }

  const categoryTotals: Record<string, number> = {};
  let confirmedTotalRaw = 0;
  let estimatedTotalRaw = 0;

  for (const cat of categories) {
    const catConfirmed = round2(
      Math.min(
        cat.maxScore,
        cat.criteria.reduce((sum, c) => sum + (c.assessment?.suggestedScore ?? 0), 0),
      ),
    );
    const catEstimated = round2(
      Math.min(
        cat.maxScore,
        cat.criteria.reduce((sum, c) => {
          const est = byCriterionId[c.id];
          const val = est?.estimatedScore ?? c.assessment?.suggestedScore ?? 0;
          return sum + val;
        }, 0),
      ),
    );
    categoryTotals[cat.key] = catEstimated;
    confirmedTotalRaw += catConfirmed;
    estimatedTotalRaw += catEstimated;
  }

  return {
    byCriterionId,
    byEvidenceId,
    categoryTotals,
    confirmedTotal: round2(Math.min(100, confirmedTotalRaw)),
    estimatedTotal: round2(Math.min(100, estimatedTotalRaw)),
    totalDraftEvidenceCount,
    totalAiProcessingCount,
    totalAiRejectedCount,
    totalOutOfTermCount,
    hasAnyDraftEstimate,
  };
}
