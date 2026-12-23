const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { DeadlineExtensionsService } = require('../src/deadline-extensions/deadline-extensions.service');
const { EvidenceService } = require('../src/evidence/evidence.service');
const { WorkflowService } = require('../src/evaluation-workflow/workflow.service');
const { ProfileDataIssuesService } = require('../src/profile-data-issues/profile-data-issues.service');
const { EvidenceProcessingWorker } = require('../src/evidence/evidence-processing.worker');
const { GroundingImportService } = require('../src/grounding-import/grounding-import.service');
const { AssessmentsService } = require('../src/assessments/assessments.service');
const { DUT_RUBRIC_CRITERIA } = require('../src/criteria/dut-rubric');

test('1a. DeadlineExtensionsService sends REVIEW extension & revoke notifications to STAFF (not STUDENT)', async () => {
  const sentNotifications = [];
  const baseDeadline = new Date('2026-01-01T00:00:00Z');
  const newDeadline = new Date('2026-01-10T00:00:00Z');

  const tx = {
    $queryRaw: async () => [{ id: 'term-1' }],
    term: {
      findUnique: async () => ({
        id: 'term-1',
        status: 'ACTIVE',
        submissionDeadline: baseDeadline,
        reviewDeadline: baseDeadline,
        appealDeadline: baseDeadline,
      }),
    },
    auditLog: { findFirst: async () => null, create: async () => ({}) },
    assessmentHandoff: {
      findUnique: async () => ({ studentId: 'stu-1', termId: 'term-1', facultyId: 'fac-cntt', classId: 'cls-1' }),
      findMany: async () => [{ studentId: 'stu-1', facultyId: 'fac-cntt' }],
    },
    user: {
      findMany: async ({ where }) =>
        where.role === 'STAFF' && (where.facultyId === 'fac-cntt' || where.facultyId?.in?.includes('fac-cntt'))
          ? [{ id: 'staff-1' }]
          : [],
    },
    assessmentDeadlineExtension: {
      create: async ({ data }) => ({ id: 'ext-1', ...data }),
      findUnique: async () => ({ id: 'ext-1', termId: 'term-1', targetType: 'STUDENT', targetId: 'stu-1', type: 'REVIEW', reason: 'Bổ sung chấm', revokedAt: null }),
      findUniqueOrThrow: async () => ({ id: 'ext-1', termId: 'term-1', targetType: 'STUDENT', targetId: 'stu-1', type: 'REVIEW', reason: 'Bổ sung chấm', revokedAt: null }),
      update: async () => ({ id: 'ext-1', revokedAt: new Date() }),
    },
    notification: {
      createMany: async ({ data }) => {
        sentNotifications.push(...data);
        return { count: data.length };
      },
    },
  };

  const service = new DeadlineExtensionsService({ $transaction: async (fn) => fn(tx) });
  await service.create('admin-1', {
    termId: 'term-1',
    targetType: 'STUDENT',
    targetId: 'stu-1',
    type: 'REVIEW',
    deadline: newDeadline.toISOString(),
    reason: 'Gia hạn chấm cho Khoa',
  });
  await service.revoke('admin-1', 'ext-1');

  assert.equal(sentNotifications.length, 2);
  assert.equal(sentNotifications[0].userId, 'staff-1');
  assert.equal(sentNotifications[0].type, 'DEADLINE_EXTENDED');
  assert.match(sentNotifications[0].targetPath, /^\/officer\//);
  assert.equal(sentNotifications[1].userId, 'staff-1');
  assert.equal(sentNotifications[1].type, 'DEADLINE_EXTENSION_REVOKED');
});

test('1b. EvidenceService.supplement notifies STAFF of the student faculty', async () => {
  const sentNotifications = [];
  const tx = {
    evidence: {
      findUniqueOrThrow: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'NEEDS_SUPPLEMENT',
        version: 1,
        declaredActivityName: 'Hội thảo AI',
        description: 'Mô tả cũ',
        criterionAssessmentId: 'ca-1',
      }),
      update: async () => ({}),
    },
    supplementRequest: {
      findFirst: async () => ({ id: 'sr-1', deadline: new Date(Date.now() + 86400_000), resolvedAt: null }),
      updateMany: async () => ({ count: 1 }),
    },
    assessmentHandoff: { findUnique: async () => ({ facultyId: 'fac-1', status: 'WORKING' }) },
    assessmentSubmission: { count: async () => 0 },
    aiProcessingJob: { updateMany: async () => ({}), create: async () => ({}) },
    criterionAssessment: { update: async () => ({}) },
    user: { findMany: async () => [{ id: 'staff-1' }] },
    notification: {
      createMany: async ({ data }) => {
        sentNotifications.push(...data);
        return { count: data.length };
      },
    },
    auditLog: { create: async () => ({}) },
  };
  const prisma = {
    evidence: { findUniqueOrThrow: tx.evidence.findUniqueOrThrow },
    $transaction: async (fn) => fn(tx),
  };
  const workflow = {
    lock: async () => ({ id: 'term-1', status: 'ACTIVE', correctionOnly: false }),
    effectiveReviewOrAppeal: async () => ({ deadline: new Date(Date.now() + 86400_000) }),
  };

  const prevMode = process.env.AI_MODE;
  process.env.AI_MODE = 'OFF';
  try {
    const service = new EvidenceService(prisma, workflow);
    await service.supplement('ev-1', 'stu-1', { explanation: 'Đã bổ sung dấu đỏ rõ nét' });
  } finally {
    if (prevMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevMode;
  }

  assert.equal(sentNotifications.length, 1);
  assert.equal(sentNotifications[0].userId, 'staff-1');
  assert.equal(sentNotifications[0].type, 'EVIDENCE_SUPPLEMENTED');
  assert.match(sentNotifications[0].targetPath, /^\/officer\/review\/ev-1/);
});

test('1c. WorkflowService.send notifies ADMIN after PublicationCorrectionRequest even when publication exists', async () => {
  const sentNotifications = [];
  const tx = {
    assessmentHandoff: {
      findUnique: async () => ({
        id: 'hf-1',
        studentId: 'stu-1',
        termId: 'term-1',
        rubricVersionId: 'rv-1',
        status: 'RETURNED',
        revision: 1,
        snapshot: { totalScore: 80, categories: [] },
        returnReason: 'Điều chỉnh sau công bố',
      }),
      update: async () => ({}),
    },
    assessmentPublication: { count: async () => 1 },
    assessmentSubmission: { findFirst: async () => ({ id: 'sub-1', status: 'SUBMITTED' }) },
    evidence: { count: async () => 0 },
    appeal: { count: async () => 0 },
    publicationCorrectionRequest: { updateMany: async () => ({ count: 1 }) },
    rubricVersion: {
      findUniqueOrThrow: async () => ({
        id: 'rv-1',
        categories: [{ code: 'I', name: 'Mục I', maxScore: 20, criteria: [{ id: 'c1', code: '1', name: 'TC1', maxScore: 6 }] }],
      }),
    },
    criterionAssessment: {
      findMany: async () => [{ criterionId: 'c1', status: 'FINALIZED', officialScore: 6, verificationNote: 'OK' }],
    },
    user: { findMany: async ({ where }) => (where.role === 'ADMIN' ? [{ id: 'admin-1' }] : []) },
    notification: {
      createMany: async ({ data }) => {
        sentNotifications.push(...data);
        return { count: data.length };
      },
    },
    auditLog: { create: async () => ({}) },
  };
  const prisma = { $transaction: async (fn) => fn(tx) };
  const service = new WorkflowService(prisma, {});
  service.lock = async () => ({ id: 'term-1', status: 'REVIEWING', workflowEnabled: true, correctionOnly: true });
  service.scope = async () => ({});
  service.reviewWindows = async () => new Map([['stu-1', { finalizeReason: null, appealCriteria: undefined }]]);
  service.audit = async () => {};

  const res = await service.send({ id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' }, 'term-1', ['stu-1']);
  assert.equal(res.sent, 1);
  assert.equal(sentNotifications.length, 1);
  assert.equal(sentNotifications[0].userId, 'admin-1');
  assert.equal(sentNotifications[0].type, 'FACULTY_RESUBMITTED');
  assert.match(sentNotifications[0].targetPath, /^\/admin\/results\/stu-1/);
});

test('1d. ProfileDataIssuesService.create notifies ADMIN', async () => {
  const sentNotifications = [];
  const tx = {
    profileDataIssue: { create: async ({ data }) => ({ id: 'iss-1', ...data }) },
    user: { findMany: async () => [{ id: 'admin-1' }] },
    notification: {
      createMany: async ({ data }) => {
        sentNotifications.push(...data);
        return { count: data.length };
      },
    },
    auditLog: { create: async () => ({}) },
  };
  const service = new ProfileDataIssuesService({ $transaction: async (fn) => fn(tx) });
  await service.create({ id: 'stu-1', fullName: 'Nguyễn Văn A' }, { category: 'MSSV', content: 'Sai MSSV trên hồ sơ' });
  assert.equal(sentNotifications.length, 1);
  assert.equal(sentNotifications[0].userId, 'admin-1');
  assert.equal(sentNotifications[0].type, 'PROFILE_DATA_ISSUE_REPORTED');
  assert.equal(sentNotifications[0].targetPath, '/admin/users');
});

test('2. EvidenceService.create blocks AUTO_SYNC criteria (TC1, TC3, TC7, TC11)', async () => {
  const tc1 = DUT_RUBRIC_CRITERIA.find((c) => c.code === '1');
  const tc11 = DUT_RUBRIC_CRITERIA.find((c) => c.code === '11');
  for (const tc of [tc1, tc11]) {
    const prisma = {
      term: { findUnique: async () => ({ id: 'term-1', status: 'ACTIVE' }) },
      criterion: { findUnique: async () => ({ id: `id-${tc.code}`, rubricVersionId: 'rv-1', code: tc.code, scoringConfig: tc.scoringConfig }) },
      rubricVersion: {
        findFirst: async () => ({ id: 'rv-1' }),
        findUnique: async () => ({ id: 'rv-1', termId: 'term-1', status: 'PUBLISHED' }),
      },
      assessmentSubmission: { findFirst: async () => null },
      $transaction: async (fn) => fn(prisma),
    };
    const service = new EvidenceService(prisma, { assertStudentEditable: async () => {} });
    await assert.rejects(
      () => service.create('stu-1', { termId: 'term-1', criterionId: `id-${tc.code}`, evidenceType: 'GIAY_XAC_NHAN' }),
      /không cần nộp minh chứng/,
    );
  }
});

test('3. EvidenceProcessingWorker creates AnomalyFlag on AI criterion mismatch (>= 0.65) and notifies ADMIN on FAILED', async () => {
  const createdFlags = [];
  const sentAdminNotifs = [];

  const workerTx = {
    $queryRaw: async () => [{ id: 'term-1' }],
    evidence: {
      findUniqueOrThrow: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'PROCESSING',
        version: 1,
        term: { id: 'term-1', status: 'ACTIVE' },
        criterionAssessment: { criterion: { id: 'c8', code: '8', rubricVersionId: 'rv-1' } },
      }),
      update: async () => ({}),
    },
    aiProcessingJob: {
      findUnique: async () => ({ status: 'PROCESSING', attempts: 1 }),
      update: async () => ({}),
      updateMany: async () => ({ count: 1 }),
    },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
    verificationResult: { create: async () => ({}) },
    anomalyFlag: {
      create: async ({ data }) => {
        createdFlags.push(data);
        return data;
      },
    },
    aiSuggestion: { create: async () => ({}) },
    aiPipelineRun: { update: async () => ({}) },
    aiPipelineStep: { update: async () => ({}) },
    user: { findMany: async () => [{ id: 'admin-1' }] },
    notification: {
      createMany: async ({ data }) => {
        sentAdminNotifs.push(...data);
        return { count: data.length };
      },
    },
  };

  const prisma = {
    evidenceFile: { findMany: async () => [] },
    aiProcessingJob: {
      findUnique: async () => ({
        id: 'job-1',
        evidenceId: 'ev-1',
        status: 'PROCESSING',
        attempts: 1,
        evidence: {
          id: 'ev-1',
          studentId: 'stu-1',
          termId: 'term-1',
          status: 'PROCESSING',
          version: 1,
          declaredActivityName: 'Giải văn nghệ',
          evidenceType: 'GIAY_KHEN',
          student: { fullName: 'Nguyễn A', studentCode: '102210001' },
          term: { id: 'term-1', name: 'HK1', startDate: new Date(), endDate: new Date() },
          files: [{ id: 'f1', fileUrl: 'https://x.local/a.png', fileType: 'image/png', fileName: 'a.png' }],
          criterionAssessment: { criterion: { id: 'c8', code: '8', name: 'TC8', description: '', maxScore: 5, rubricVersionId: 'rv-1', scoringConfig: {} } },
        },
      }),
    },
    criterion: { findMany: async () => [{ id: 'c8', code: '8', maxScore: 5, rubricVersionId: 'rv-1' }] },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    aiPipelineRun: { create: async ({ data }) => ({ id: 'run-1', attempt: data?.attempt ?? 1, inputVersion: data?.inputVersion ?? 1, rubricVersionId: data?.rubricVersionId ?? 'rv-1', configVersion: 'v1', steps: [{ id: 'step-1' }] }), update: async () => ({}) },
    aiPipelineStep: { create: async () => ({ id: 'step-1' }) },
    $transaction: async (fn) => fn(workerTx),
  };

  const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async (u) => u });
  const prevEnv = { AI_MODE: process.env.AI_MODE, AI_PIPELINE_URL: process.env.AI_PIPELINE_URL, fetch: global.fetch };
  process.env.AI_MODE = 'ASSIST';
  process.env.AI_PIPELINE_URL = 'http://ai.local';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      schemaVersion: '1.0',
      suggestions: [{ criterionId: 'c8', suggestedScore: 3, reasoning: 'AI dự đoán mục khác', confidenceScore: 0.9 }],
      analysis: {
        schemaVersion: '1.0',
        pipelineMode: 'DOCUMENT_PIPELINE',
        tier: 'YELLOW_STRONG',
        aiConfidenceScore: 80,
        documentChecks: [{ key: 'quality', label: 'Ảnh', status: 'PASS', score_delta: 0, message_vi: 'Ảnh rõ nét', evidence: {} }],
        scoreBreakdown: [],
        criterionAssessment: {
          mlPrediction: { predictedCriterionCode: '9', predictedLabelName: 'Mục 9: Văn nghệ - Thể thao', confidence: 0.92 },
        },
      },
    }),
  });

  try {
    await worker.processClaimed('job-1');
    assert.ok(createdFlags.some((f) => f.description.includes('[AI_CRITERION_MISMATCH]') && f.description.includes('TC9')));

    // Test FAILED after 3 attempts notifies ADMIN
    workerTx.aiProcessingJob.findUnique = async () => ({ status: 'PROCESSING', attempts: 3 });
    prisma.aiProcessingJob.findUnique = async () => ({
      id: 'job-2',
      evidenceId: 'ev-1',
      status: 'PROCESSING',
      attempts: 3,
      evidence: {
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'PROCESSING',
        version: 1,
        files: [{ id: 'f1', fileUrl: 'https://x.local/a.png', fileType: 'image/png', fileName: 'a.png' }],
        student: { fullName: 'Nguyễn A', studentCode: '102210001' },
        term: { id: 'term-1', name: 'HK1', startDate: new Date(), endDate: new Date() },
        criterionAssessment: { criterion: { id: 'c8', code: '8', rubricVersionId: 'rv-1' } },
      },
    });
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    await worker.processClaimed('job-2');
    assert.equal(sentAdminNotifs.length, 1);
    assert.equal(sentAdminNotifs[0].userId, 'admin-1');
    assert.equal(sentAdminNotifs[0].type, 'AI_JOB_FAILED');
    assert.equal(sentAdminNotifs[0].targetPath, '/admin/monitoring?tab=ai-jobs');
  } finally {
    if (prevEnv.AI_MODE === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevEnv.AI_MODE;
    if (prevEnv.AI_PIPELINE_URL === undefined) delete process.env.AI_PIPELINE_URL;
    else process.env.AI_PIPELINE_URL = prevEnv.AI_PIPELINE_URL;
    global.fetch = prevEnv.fetch;
  }
});

test('4. Separation of TC4 (CLB) and TC14 (BCS lop): listClubMembers filters criterionCode=4 while confirm accepts TC14', async () => {
  let queriedWhere = null;
  let syncedTermId = null;
  const prisma = {
    term: { findUnique: async () => ({ id: 'term-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }) },
    clubLeadershipGrounding: {
      findMany: async ({ where }) => {
        queriedWhere = where;
        return [];
      },
    },
    rubricVersion: {
      findFirst: async () => ({
        id: 'rv-1',
        criteria: [
          { id: 'c4', code: '4', maxScore: 3, scoringConfig: DUT_RUBRIC_CRITERIA.find((c) => c.code === '4').scoringConfig },
          { id: 'c14', code: '14', maxScore: 4, scoringConfig: DUT_RUBRIC_CRITERIA.find((c) => c.code === '14').scoringConfig },
        ],
      }),
    },
    $transaction: async (fn) =>
      fn({
        $queryRaw: async () => [{ id: 'term-1' }],
        term: {
          findUnique: async () => ({ id: 'term-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }),
          findUniqueOrThrow: async () => ({ id: 'term-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }),
        },
        auditLog: { findFirst: async () => null, create: async () => ({}) },
        importBatch: { findUnique: async () => null, create: async ({ data }) => ({ id: 'batch-14', ...data }) },
        rubricVersion: {
          findFirst: async () => ({
            id: 'rv-1',
            criteria: [{ id: 'c14', code: '14', maxScore: 4, scoringConfig: DUT_RUBRIC_CRITERIA.find((c) => c.code === '14').scoringConfig }],
          }),
        },
        user: { findMany: async () => [{ id: 'stu-1', studentCode: '102210001', role: 'STUDENT', class: { facultyId: 'fac-1' } }] },
        assessmentHandoff: { findMany: async () => [{ studentId: 'stu-1', facultyId: 'fac-1', status: 'WORKING' }] },
        assessmentPublication: { findMany: async () => [] },
        criterionAssessment: { findMany: async () => [] },
        clubLeadershipGrounding: { createMany: async () => ({ count: 1 }) },
        notification: { createMany: async () => ({ count: 1 }) },
      }),
  };

  const assessments = {
    syncStudentGrounding: async (_tx, _sid, termId) => {
      syncedTermId = termId;
    },
  };
  const service = new GroundingImportService(prisma, { assertReviewWindow: async () => {} }, {}, assessments);

  await service.listClubMembers({ id: 'admin-1', role: 'ADMIN' }, 'term-1');
  assert.equal(queriedWhere.criterionCode, '4');

  const res = await service.confirm(
    { id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' },
    {
      termId: 'term-1',
      previewTermId: 'term-1',
      type: 'CLUB_LEADERSHIP',
      source: 'BCS_21TCLC.xlsx',
      rows: [{ studentCode: '102210001', criterionCode: '14', organizationName: 'Lớp 21TCLC_DT1', roleTitle: 'Lớp trưởng' }],
    },
  );
  assert.equal(res.success, true);
  assert.equal(syncedTermId, 'term-1');
});

test('5. AssessmentsService.syncStudentGrounding auto-populates DEFAULT_PASS for TC2, TC6, TC11 when unverified', async () => {
  const tc2 = { id: 'c2', ...DUT_RUBRIC_CRITERIA.find((c) => c.code === '2') };
  const tc6 = { id: 'c6', ...DUT_RUBRIC_CRITERIA.find((c) => c.code === '6') };
  const tc11 = { id: 'c11', ...DUT_RUBRIC_CRITERIA.find((c) => c.code === '11') };

  const store = new Map();
  const tx = {
    term: { findUnique: async () => ({ id: 'term-1', status: 'ACTIVE', evidenceBasisWorkflowEnabled: true }) },
    rubricVersion: { findUnique: async () => ({ id: 'rv-1', criteria: [tc2, tc6, tc11] }) },
    academicGrounding: { findMany: async () => [] },
    clubLeadershipGrounding: { findMany: async () => [] },
    criterionAssessment: {
      findUnique: async ({ where }) => store.get(where.studentId_termId_criterionId.criterionId) || null,
      upsert: async ({ where, create, update }) => {
        const cid = where.studentId_termId_criterionId.criterionId;
        const next = store.has(cid) ? { ...store.get(cid), ...update } : { id: `ca-${cid}`, ...create };
        store.set(cid, next);
        return next;
      },
    },
  };

  const service = new AssessmentsService(tx, {}, {});
  await service.syncStudentGrounding(tx, 'stu-1', 'term-1', 'rv-1');

  assert.equal(store.get('c2').suggestedScore, 3);
  assert.equal(store.get('c2').status, 'READY_FOR_REVIEW');
  assert.equal(store.get('c6').suggestedScore, 5);
  assert.equal(store.get('c6').status, 'READY_FOR_REVIEW');
  assert.equal(store.get('c11').suggestedScore, 10);
  assert.equal(store.get('c11').status, 'READY_FOR_REVIEW');
});

test('6. ReviewsService.submitDecision passes evidence criterionId to workflow.edit for Appeal(ACCEPTED) scope', async () => {
  const { ReviewsService } = require('../dist/reviews/reviews.service');
  let capturedOperation;
  let capturedCriterionId;

  const tx = {
    evidence: {
      findUniqueOrThrow: async () => ({ id: 'ev-1', status: 'NEEDS_HUMAN_REVIEW', version: 1, lockedById: null, lockedAt: null }),
      update: async () => ({ id: 'ev-1', version: 2, status: 'APPROVED', reviews: [], supplementRequests: [] }),
    },
    assessmentSubmission: { count: async () => 1 },
    review: { create: async () => ({ id: 'rev-1' }) },
    aiProcessingJob: { updateMany: async () => ({ count: 0 }) },
    supplementRequest: { updateMany: async () => ({ count: 0 }) },
    criterionAssessment: {
      findUnique: async () => ({ status: 'FINALIZED', criterionId: 'crit-8', criterion: { scoringConfig: { kind: 'verified_boolean' } } }),
      update: async () => ({}),
    },
    auditLog: { create: async () => ({}) },
    notification: { create: async () => ({}) },
  };

  const prisma = {
    evidence: {
      findUnique: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'NEEDS_HUMAN_REVIEW',
        version: 1,
        declaredActivityName: 'Hoạt động X',
        criterionAssessmentId: 'ca-8',
        term: { id: 'term-1', status: 'REVIEWING' },
        student: { id: 'stu-1', fullName: 'Nguyễn A' },
        criterionAssessment: { criterionId: 'crit-8' },
      }),
    },
    rubricVersion: { findFirst: async () => ({ id: 'rv-1' }) },
  };

  const workflow = {
    scope: async () => {},
    edit: async (_actor, _studentId, _termId, fn, operation, criterionId) => {
      capturedOperation = operation;
      capturedCriterionId = criterionId;
      // Chỉ cho phép nếu criterionId khớp mục được chấp thuận phúc khảo
      assert.equal(criterionId, 'crit-8');
      return fn(tx);
    },
  };

  const service = new ReviewsService(prisma, workflow);
  const res = await service.submitDecision(
    'ev-1',
    { id: 'staff-1', fullName: 'Cán bộ Khoa', role: 'STAFF', facultyId: 'fac-1' },
    { action: 'APPROVED', comment: 'Duyệt lại sau phúc khảo' },
  );

  assert.equal(res.status, 'APPROVED');
  assert.equal(capturedOperation, 'review');
  assert.equal(capturedCriterionId, 'crit-8');
});
