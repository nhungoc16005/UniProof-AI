const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { evaluateQuickApproveEvidence } = require('../src/reviews/quick-approve.policy');
const {
  AssessmentsService,
  resolveZeroSelfScoreDefault,
} = require('../src/assessments/assessments.service');

function makeCleanGreenEvidence(overrides = {}) {
  return {
    id: 'ev-clean',
    status: 'NEEDS_HUMAN_REVIEW',
    lockedById: null,
    lockedAt: null,
    declaredActivityName: 'Hội thảo AI',
    criterionAssessment: { criterionId: 'crit-9', criterion: { code: '9', name: 'Văn hóa thể thao' } },
    anomalyFlags: [],
    verificationResults: [{ confidenceScore: 0.92, status: 'VERIFIED' }],
    aiProcessingJobs: [
      {
        status: 'COMPLETED',
        pipelineRuns: [{ status: 'COMPLETED', output: { tier: 'GREEN', confidenceScore: 92, auditSampled: false } }],
      },
    ],
    ...overrides,
  };
}

test('1. evaluateQuickApproveEvidence rejects auditSampled, DUPLICATE, MISMATCH, confidence<0.85, Appeal PENDING, and foreign lock', () => {
  const officerId = 'staff-1';

  assert.equal(evaluateQuickApproveEvidence(makeCleanGreenEvidence(), officerId, new Set()).eligible, true);

  // auditSampled
  const sampled = makeCleanGreenEvidence({
    aiProcessingJobs: [{ status: 'COMPLETED', pipelineRuns: [{ output: { tier: 'GREEN', confidenceScore: 95, auditSampled: true } }] }],
  });
  assert.equal(evaluateQuickApproveEvidence(sampled, officerId, new Set()).eligible, false);

  // DUPLICATE flag
  const dup = makeCleanGreenEvidence({
    anomalyFlags: [{ flagType: 'DUPLICATE', severity: 'HIGH', description: 'Trùng ảnh' }],
  });
  assert.equal(evaluateQuickApproveEvidence(dup, officerId, new Set()).eligible, false);

  // AI_CRITERION_MISMATCH flag
  const mismatch = makeCleanGreenEvidence({
    anomalyFlags: [{ flagType: 'OTHER', severity: 'MEDIUM', description: '[AI_CRITERION_MISMATCH] Lệch tiêu chí' }],
  });
  assert.equal(evaluateQuickApproveEvidence(mismatch, officerId, new Set()).eligible, false);

  // confidence < 0.85
  const lowConf = makeCleanGreenEvidence({
    verificationResults: [{ confidenceScore: 0.84, status: 'VERIFIED' }],
    aiProcessingJobs: [{ status: 'COMPLETED', pipelineRuns: [{ output: { tier: 'GREEN', confidenceScore: 84 } }] }],
  });
  assert.equal(evaluateQuickApproveEvidence(lowConf, officerId, new Set()).eligible, false);

  // Appeal PENDING
  assert.equal(evaluateQuickApproveEvidence(makeCleanGreenEvidence(), officerId, new Set(['crit-9'])).eligible, false);
  assert.equal(evaluateQuickApproveEvidence(makeCleanGreenEvidence(), officerId, new Set(), new Set(['ev-clean'])).eligible, false);

  // Locked by another officer (< 15 min)
  const locked = makeCleanGreenEvidence({ lockedById: 'staff-2', lockedAt: new Date() });
  assert.equal(evaluateQuickApproveEvidence(locked, officerId, new Set()).eligible, false);

  // Locked by self is allowed
  const selfLocked = makeCleanGreenEvidence({ lockedById: officerId, lockedAt: new Date() });
  assert.equal(evaluateQuickApproveEvidence(selfLocked, officerId, new Set()).eligible, true);
});

test('2. executeQuickApproveStudent finalizes strictly by suggestedScore (even if selfScore > suggestedScore) and logs Review + AuditLog with staff.id', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'MOCK';
  try {
    const reviewsCreated = [];
    const auditsCreated = [];
    const updatedCriteria = [];

    const c9 = {
      id: 'crit-9',
      code: '9',
      name: 'Văn hóa thể thao',
      maxScore: 10,
      scoringConfig: { kind: 'activity_threshold', requiredData: ['verifiedActivityCount'], tiers: [{ min: 1, score: 5 }, { min: 2, score: 7 }, { min: 3, score: 10 }] },
      rolesScore: null,
    };

    const ca9 = {
      id: 'ca-9',
      studentId: 'sv-1',
      termId: 't-1',
      criterionId: c9.id,
      selfScore: 10,
      suggestedScore: 5,
      verificationNote: 'Dữ liệu được cập nhật tự động sau khi minh chứng có quyết định xét duyệt.',
      status: 'READY_FOR_REVIEW',
      officialScore: null,
    };

    const cleanEv = makeCleanGreenEvidence({
      id: 'ev-9',
      studentId: 'sv-1',
      termId: 't-1',
      criterionAssessmentId: ca9.id,
      criterionAssessment: { id: ca9.id, status: 'NEEDS_VERIFICATION', criterionId: c9.id, criterion: c9 },
    });

    let evidenceApproved = false;

    const tx = {
      term: { findUnique: async () => ({ id: 't-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }) },
      rubricVersion: { findFirst: async () => ({ id: 'rv-1', criteria: [c9] }), findUnique: async () => ({ id: 'rv-1', criteria: [c9] }) },
      assessmentSubmission: { findFirst: async () => ({ id: 'sub-1', status: 'SUBMITTED' }) },
      assessmentHandoff: { findUnique: async () => ({ id: 'ho-1', status: 'WORKING' }) },
      appeal: { findMany: async () => [] },
      evidence: {
        findMany: async ({ where }) => {
          if (evidenceApproved) return [];
          if (where?.status?.in?.includes('NEEDS_HUMAN_REVIEW')) return [cleanEv];
          return [{ id: 'ev-9', activityId: null, declaredRole: 'THAM_GIA_CHINH', status: 'APPROVED' }];
        },
        update: async () => {
          evidenceApproved = true;
          return { ...cleanEv, status: 'APPROVED' };
        },
      },
      review: {
        create: async ({ data }) => {
          reviewsCreated.push(data);
          return data;
        },
      },
      supplementRequest: { updateMany: async () => ({ count: 0 }) },
      auditLog: {
        create: async ({ data }) => {
          auditsCreated.push(data);
          return data;
        },
      },
      criterion: { findUniqueOrThrow: async () => c9 },
      activityParticipant: { findMany: async () => [] },
      academicGrounding: { findMany: async () => [] },
      clubLeadershipGrounding: { findMany: async () => [] },
      criterionAssessment: {
        findUnique: async () => ca9,
        findMany: async () => [ca9],
        upsert: async () => ca9,
        update: async ({ data }) => {
          updatedCriteria.push(data);
          return { ...ca9, ...data };
        },
      },
    };

    const svc = new AssessmentsService(
      {},
      { edit: async (_s, _st, _t, fn) => fn(tx), scope: async () => {} },
      {},
    );

    const res = await svc.executeQuickApproveStudent(
      { id: 'staff-99', role: 'STAFF', fullName: 'Cán bộ Khoa' },
      'sv-1',
      't-1',
    );

    assert.equal(res.approvedEvidenceCount, 1);
    assert.equal(res.finalizedCriteriaCount, 1);
    assert.equal(reviewsCreated.length, 1);
    assert.equal(reviewsCreated[0].reviewerId, 'staff-99');
    assert.match(reviewsCreated[0].reason, /QUICK_APPROVE/);

    // Must finalize with suggestedScore (5), NEVER selfScore (10)
    assert.equal(updatedCriteria.length, 1);
    assert.equal(updatedCriteria[0].officialScore, 5);
    assert.equal(updatedCriteria[0].finalReviewerId, 'staff-99');
    assert.equal(updatedCriteria[0].status, 'FINALIZED');

    assert.ok(auditsCreated.some((a) => a.action === 'EVIDENCE_QUICK_APPROVE' && a.userId === 'staff-99'));
    assert.ok(auditsCreated.some((a) => a.action === 'CRITERION_QUICK_FINALIZED' && a.userId === 'staff-99'));
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('3. Quick approve throws clear error when AI_MODE is OFF', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'OFF';
  try {
    const svc = new AssessmentsService({}, {}, {});
    await assert.rejects(
      () => svc.previewQuickApproveStudent({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1'),
      /AI đang ở chế độ OFF/,
    );
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('4. previewQuickApproveStudent blocks before submissionDeadline via window.finalizeReason', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'MOCK';
  try {
    const prismaMock = {
      term: { findUnique: async () => ({ id: 't-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }) },
      auditLog: { findFirst: async () => null },
    };
    const workflowMock = {
      scope: async () => {},
      reviewWindows: async () => new Map([
        ['sv-1', { finalizeReason: 'Chưa hết hạn nộp hiệu lực của sinh viên. Chỉ được duyệt và xác minh.' }],
      ]),
    };
    const svc = new AssessmentsService(prismaMock, workflowMock, {});
    await assert.rejects(
      () => svc.previewQuickApproveStudent({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1'),
      /Chưa hết hạn nộp hiệu lực/,
    );
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('5. previewBatchQuickApprove & executeBatchQuickApprove aggregates clean items and per-student blockers', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'MOCK';
  try {
    const prismaMock = {
      user: {
        findMany: async () => [
          { id: 'sv-1', fullName: 'Nguyễn Văn A', studentCode: '102220001' },
          { id: 'sv-2', fullName: 'Trần Thị B', studentCode: '102220002' },
        ],
      },
    };
    const svc = new AssessmentsService(prismaMock, {}, {});
    svc.previewQuickApproveStudent = async (_staff, studentId) => {
      if (studentId === 'sv-2') throw new Error('Sinh viên chưa nộp phiếu');
      return {
        evidencesToApprove: [{ evidenceId: 'ev-1' }],
        criteriaToFinalize: [{ criterionId: 'c-1', code: '1' }, { criterionId: 'c-2', code: '2' }],
        criteriaToStop: [{ criterionId: 'c-10', code: '10', name: 'Hoạt động', reason: 'AI YELLOW_STRONG' }],
      };
    };
    svc.executeQuickApproveStudent = async (_staff, studentId) => {
      if (studentId === 'sv-2') throw new Error('Sinh viên chưa nộp phiếu');
      return { approvedEvidenceCount: 1, finalizedCriteriaCount: 2, stoppedCriteriaCount: 1 };
    };

    const staff = { id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' };
    const preview = await svc.previewBatchQuickApprove(staff, 't-1', ['sv-1', 'sv-2']);
    assert.equal(preview.totalStudents, 2);
    assert.equal(preview.eligibleStudents, 1);
    assert.equal(preview.totalApprovedEvidences, 1);
    assert.equal(preview.totalFinalizedCriteria, 2);
    assert.equal(preview.totalStoppedCriteria, 1);
    assert.equal(preview.students[1].blocker, 'Sinh viên chưa nộp phiếu');

    const exec = await svc.executeBatchQuickApprove(staff, 't-1', ['sv-1', 'sv-2']);
    assert.equal(exec.processedStudents, 1);
    assert.equal(exec.totalApprovedEvidences, 1);
    assert.equal(exec.totalFinalizedCriteria, 2);
    assert.equal(exec.totalStoppedCriteria, 1);
    assert.equal(exec.results[1].blocker, 'Sinh viên chưa nộp phiếu');
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('6. resolveZeroSelfScoreDefault defaults selfScore>0 without evidence/activity/club to 0đ with clear reason, keeping TC1/3/7 untouched', () => {
  const tc8 = resolveZeroSelfScoreDefault(
    { id: 'c-8', code: '8' },
    { selfScore: 5, status: 'NEEDS_VERIFICATION', verifiedData: null, suggestedScore: null },
    { evidenceCount: 0, confirmedActivityCount: 0, clubGroundingCount: 0 },
  );
  assert.equal(tc8.suggestedScore, 0);
  assert.equal(tc8.verifiedData.autoZeroNoEvidence, true);
  assert.equal(tc8.verificationNote, 'Không có minh chứng/căn cứ xác minh (SV tự chấm 5đ) — chốt 0đ');

  const tc1 = resolveZeroSelfScoreDefault(
    { id: 'c-1', code: '1' },
    { selfScore: 10, status: 'NEEDS_VERIFICATION', verifiedData: null, suggestedScore: null },
    { evidenceCount: 0, confirmedActivityCount: 0, clubGroundingCount: 0 },
  );
  assert.equal(tc1, null);
});
