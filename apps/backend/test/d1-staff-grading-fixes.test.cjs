const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { DUT_RUBRIC_CRITERIA } = require('../src/criteria/dut-rubric');
const { evaluateRubricCriterion } = require('../src/criteria/rubric-scoring');
const {
  AssessmentsService,
  resolveZeroSelfScoreDefault,
  summarizeUnresolvedEvidences,
} = require('../src/assessments/assessments.service');
const { aggregateStudentActivitySources } = require('../src/activities/activity-aggregator');
const { ReviewsService } = require('../src/reviews/reviews.service');

test('1. TC5 award_tier supports NONE: 0 in DUT_RUBRIC_CRITERIA and evaluateRubricCriterion', () => {
  const tc5 = DUT_RUBRIC_CRITERIA.find((c) => c.code === '5');
  assert.ok(tc5);
  assert.equal(tc5.scoringConfig.scores.NONE, 0);

  const res = evaluateRubricCriterion(tc5.maxScore, tc5.scoringConfig, { awardTier: 'NONE' });
  assert.equal(res.status, 'READY_FOR_REVIEW');
  assert.equal(res.suggestedScore, 0);
  assert.match(res.reason, /0 điểm/);
});

test('2. resolveZeroSelfScoreDefault returns 0đ READY_FOR_REVIEW when selfScore=0 without grounding/evidence, and null when selfScore>0', () => {
  const c9 = { id: 'crit-9', code: '9' };
  const zeroRes = resolveZeroSelfScoreDefault(
    c9,
    { id: 'ca-9', selfScore: 0, suggestedScore: null, verifiedData: null, status: 'NEEDS_VERIFICATION' },
    { evidenceCount: 0, confirmedActivityCount: 0, clubGroundingCount: 0 },
  );
  assert.ok(zeroRes);
  assert.equal(zeroRes.suggestedScore, 0);
  assert.equal(zeroRes.status, 'READY_FOR_REVIEW');

  const nonZeroRes = resolveZeroSelfScoreDefault(
    c9,
    { id: 'ca-9', selfScore: 5, suggestedScore: null, verifiedData: null, status: 'NEEDS_VERIFICATION' },
    { evidenceCount: 0, confirmedActivityCount: 0, clubGroundingCount: 0 },
  );
  assert.equal(nonZeroRes, null);

  const hasEvidenceRes = resolveZeroSelfScoreDefault(
    c9,
    { id: 'ca-9', selfScore: 0, suggestedScore: null, verifiedData: null, status: 'NEEDS_VERIFICATION' },
    { evidenceCount: 1, confirmedActivityCount: 0, clubGroundingCount: 0 },
  );
  assert.equal(hasEvidenceRes, null);
});

test('3. activity-aggregator ignores DRAFT evidences in hasUnresolvedEvidence but blocks NEEDS_HUMAN_REVIEW', async () => {
  const makeTx = (evidences) => ({
    criterion: {
      findUniqueOrThrow: async () => ({
        id: 'crit-8',
        code: '8',
        maxScore: 5,
        scoringConfig: { kind: 'activity_threshold', requiredData: ['verifiedActivityCount'], tiers: [{ min: 1, score: 5 }] },
        rolesScore: null,
      }),
    },
    activityParticipant: { findMany: async () => [] },
    criterionAssessment: { findUnique: async () => ({ id: 'ca-8', verifiedData: null }) },
    evidence: { findMany: async () => evidences },
  });

  const withDraft = await aggregateStudentActivitySources(
    makeTx([{ id: 'ev-1', activityId: null, declaredRole: 'THAM_GIA_CHINH', status: 'DRAFT' }]),
    { studentId: 'sv-1', termId: 't-1', criterionId: 'crit-8' },
  );
  assert.equal(withDraft.hasUnresolvedEvidence, false);
  assert.equal(withDraft.evaluation.status, 'READY_FOR_REVIEW');
  assert.equal(withDraft.evaluation.suggestedScore, 0);

  const withPending = await aggregateStudentActivitySources(
    makeTx([{ id: 'ev-2', activityId: null, declaredRole: 'THAM_GIA_CHINH', status: 'NEEDS_HUMAN_REVIEW' }]),
    { studentId: 'sv-1', termId: 't-1', criterionId: 'crit-8' },
  );
  assert.equal(withPending.hasUnresolvedEvidence, true);
  assert.equal(withPending.evaluation.status, 'NEEDS_VERIFICATION');
  assert.equal(withPending.evaluation.suggestedScore, null);
});

test('4. ReviewsService.submitDecision recomputes TC13 (verified_boolean) and blocks generic APPROVE on severe AnomalyFlag', async () => {
  let updatedCriterionData = null;
  const makeTx = ({ flags, criterion }) => ({
    evidence: {
      findUniqueOrThrow: async () => ({
        id: 'ev-1',
        status: 'NEEDS_HUMAN_REVIEW',
        version: 1,
        lockedById: null,
        lockedAt: null,
      }),
      update: async () => ({ id: 'ev-1', status: 'APPROVED', reviews: [], supplementRequests: [] }),
      findMany: async () => [{ id: 'ev-1', activityId: null, declaredRole: 'BTC', status: 'APPROVED' }],
    },
    anomalyFlag: { findMany: async () => flags },
    assessmentSubmission: { count: async () => 1 },
    review: { create: async () => ({ id: 'rev-1' }) },
    supplementRequest: { updateMany: async () => ({ count: 0 }) },
    criterionAssessment: {
      findUnique: async () => ({
        id: 'ca-13',
        status: 'NEEDS_VERIFICATION',
        criterionId: criterion.id,
        verifiedData: null,
        criterion,
      }),
      update: async ({ data }) => {
        updatedCriterionData = data;
        return data;
      },
      upsert: async ({ update }) => {
        updatedCriterionData = update;
        return update;
      },
    },
    assessmentPublication: { count: async () => 0 },
    criterion: { findUnique: async () => criterion, findUniqueOrThrow: async () => criterion },
    activityParticipant: { findMany: async () => [] },
    clubLeadershipGrounding: { count: async () => 0 },
    notification: { create: async () => ({}) },
    auditLog: { create: async () => ({}) },
  });

  const tc13 = {
    id: 'crit-13',
    code: '13',
    maxScore: 5,
    scoringConfig: { kind: 'verified_boolean', requiredData: ['organizerConfirmation'], passScore: 5 },
    rolesScore: null,
  };

  // 4a: Reject generic comment when DUPLICATE / MISMATCH flag is present
  const svcBlocked = new ReviewsService(
    {
      evidence: {
        findUnique: async () => ({
          id: 'ev-1',
          studentId: 'sv-1',
          termId: 't-1',
          status: 'NEEDS_HUMAN_REVIEW',
          version: 1,
          term: { status: 'ACTIVE' },
          student: {},
          criterionAssessmentId: 'ca-13',
          criterionAssessment: { criterionId: tc13.id },
        }),
      },
      rubricVersion: { findFirst: async () => ({ id: 'rv-1' }) },
    },
    {
      scope: async () => {},
      edit: async (_o, _s, _t, fn) =>
        fn(makeTx({ flags: [{ flagType: 'DUPLICATE', severity: 'HIGH', description: 'Trùng ảnh' }], criterion: tc13 })),
    },
  );
  await assert.rejects(
    () =>
      svcBlocked.submitDecision('ev-1', { id: 'staff-1', role: 'STAFF' }, {
        action: 'APPROVED',
        comment: 'Đã đối chiếu khớp minh chứng hợp lệ.',
      }),
    /cảnh báo nghiêm trọng/,
  );

  // 4b: Recomputes TC13 suggestedScore immediately when approved cleanly
  const svcOk = new ReviewsService(
    {
      evidence: {
        findUnique: async () => ({
          id: 'ev-1',
          studentId: 'sv-1',
          termId: 't-1',
          status: 'NEEDS_HUMAN_REVIEW',
          version: 1,
          term: { status: 'ACTIVE' },
          student: {},
          criterionAssessmentId: 'ca-13',
          criterionAssessment: { criterionId: tc13.id },
        }),
      },
      rubricVersion: { findFirst: async () => ({ id: 'rv-1' }) },
    },
    {
      scope: async () => {},
      edit: async (_o, _s, _t, fn) => fn(makeTx({ flags: [], criterion: tc13 })),
    },
  );
  await svcOk.submitDecision('ev-1', { id: 'staff-1', role: 'STAFF' }, {
    action: 'APPROVED',
    comment: 'Đã kiểm tra giấy xác nhận BTC hợp lệ.',
  });
  assert.ok(updatedCriterionData);
  assert.equal(updatedCriterionData.suggestedScore, 5);
  assert.equal(updatedCriterionData.status, 'READY_FOR_REVIEW');
});

test('5. verifyCriterion blocks overwriting FINALIZED on non-activity criteria (e.g. TC6) before publication', async () => {
  const tc6 = {
    id: 'crit-6',
    code: '6',
    maxScore: 5,
    rubricVersionId: 'rv-1',
    scoringConfig: { kind: 'manual_verified', requiredData: ['officialAssessment'] },
  };
  const prismaMock = {
    term: { findUnique: async () => ({ id: 't-1', status: 'ACTIVE', workflowEnabled: true }) },
    criterion: { findFirst: async () => tc6 },
    rubricVersion: { findFirst: async () => ({ id: 'rv-1' }) },
    assessmentSubmission: { count: async () => 1, findUnique: async () => ({ status: 'SUBMITTED' }) },
  };
  const workflowMock = {
    scope: async () => {},
    edit: async (_s, _st, _t, fn) =>
      fn({
        assessmentSubmission: { count: async () => 1 },
        criterionAssessment: {
          findUnique: async () => ({ id: 'ca-6', status: 'FINALIZED', officialScore: 5 }),
        },
        assessmentPublication: { count: async () => 0 },
      }),
  };
  const svc = new AssessmentsService(prismaMock, workflowMock, {});
  await assert.rejects(
    () =>
      svc.verifyCriterion({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1', tc6.id, {
        data: { officialAssessment: 'Điều chỉnh', officialScore: 2 },
        note: 'Cập nhật lại điểm',
      }),
    /Cần mở lại mục trước khi xác minh/,
  );
});

test('6. getQueue includes VERIFIED and anomalyFlags.description; releaseEvidence allows ADMIN force-unlock', async () => {
  let capturedFindMany = null;
  let released = false;
  const prismaMock = {
    term: { findUnique: async () => ({ workflowEnabled: true }) },
    evidence: {
      findMany: async (args) => {
        capturedFindMany = args;
        return [];
      },
      count: async () => 0,
      groupBy: async () => [],
      findUnique: async () => ({
        id: 'ev-1',
        studentId: 'sv-1',
        termId: 't-1',
        lockedById: 'other-staff',
        student: { class: { facultyId: 'fac-1' } },
      }),
      update: async ({ data }) => {
        released = data.lockedById === null && data.lockedAt === null;
        return { id: 'ev-1', ...data };
      },
    },
  };
  const svc = new ReviewsService(prismaMock, { scope: async () => {}, evidenceScope: async () => ({}) });
  await svc.getQueue({ id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' }, { termId: 't-1' });
  assert.ok(capturedFindMany.where.status.in.includes('VERIFIED'));
  assert.equal(capturedFindMany.include.anomalyFlags.select.description, true);

  await svc.releaseEvidence('ev-1', { id: 'admin-1', role: 'ADMIN' });
  assert.equal(released, true);
});

test('7. summarizeUnresolvedEvidences component counts always equal total N', () => {
  const sample = [
    { status: 'NEEDS_HUMAN_REVIEW' },
    { status: 'NEEDS_HUMAN_REVIEW' },
    { status: 'NEEDS_SUPPLEMENT' },
    { status: 'PROCESSING' },
    { status: 'INVALID' },
    { status: 'VERIFIED' },
    { status: 'PLAUSIBLE' },
    { status: 'APPEALING' },
  ];
  const s = summarizeUnresolvedEvidences(sample);
  assert.equal(s.total, sample.length);
  assert.equal(
    s.needsHumanReview + s.needsSupplement + s.processing + s.invalid + s.otherUnresolved,
    s.total,
  );
  assert.match(s.message, /Còn 8 minh chứng chưa giải quyết xong/);
});
