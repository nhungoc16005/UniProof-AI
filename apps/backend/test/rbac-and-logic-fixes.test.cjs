const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { assertValidTermWorkflowCombination } = require('../src/criteria/criteria.service');
const { resolveReopenedReviewScope } = require('../src/evaluation-workflow/workflow.service');
const { EvidenceService } = require('../src/evidence/evidence.service');
const { ConductScoresService } = require('../src/conduct-scores/conduct-scores.service');
const { AppealsService } = require('../src/appeals/appeals.service');

test('assertValidTermWorkflowCombination rejects workflowEnabled=false with evidenceBasisWorkflowEnabled=true', () => {
  assert.doesNotThrow(() => assertValidTermWorkflowCombination(true, false));
  assert.doesNotThrow(() => assertValidTermWorkflowCombination(true, true));
  assert.doesNotThrow(() => assertValidTermWorkflowCombination(false, false));
  assert.throws(() => assertValidTermWorkflowCombination(false, true), /workflowEnabled = false/);
});

test('resolveReopenedReviewScope unions Appeal and PublicationCorrectionRequest instead of locking correction criteria', () => {
  assert.deepEqual(
    resolveReopenedReviewScope({ isReturned: false, appealCriterionIds: ['c1'], hasOpenCorrection: true }),
    { label: null, appealCriteria: undefined },
  );
  assert.deepEqual(
    resolveReopenedReviewScope({ isReturned: true, appealCriterionIds: ['c1'], hasOpenCorrection: false }),
    { label: 'Đang xử lý phúc khảo', appealCriteria: ['c1'] },
  );
  assert.deepEqual(
    resolveReopenedReviewScope({ isReturned: true, appealCriterionIds: undefined, hasOpenCorrection: true }),
    { label: 'Đang hiệu chỉnh sau công bố', appealCriteria: undefined },
  );
  assert.deepEqual(
    resolveReopenedReviewScope({ isReturned: true, appealCriterionIds: ['c1'], hasOpenCorrection: true }),
    { label: 'Đang xử lý phúc khảo & hiệu chỉnh sau công bố', appealCriteria: undefined },
  );
});

test('EvidenceService.uploadDraftFile ignores forged client initialInspection payload', async () => {
  let createdOcr = false;
  let createdVerification = false;
  let createdSuggestion = false;
  let createdJob = false;

  const tx = {
    evidence: {
      findUnique: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'DRAFT',
        version: 1,
        declaredActivityName: 'Hội thảo',
        criterionAssessment: { criterionId: 'c-1', criterion: { rubricVersionId: 'rv-1' } },
      }),
    },
    evidenceFile: {
      create: async (args) => ({ id: 'file-1', ...args.data }),
    },
    ocrResult: { create: async () => { createdOcr = true; return {}; } },
    verificationResult: {
      deleteMany: async () => ({}),
      create: async () => { createdVerification = true; return {}; },
    },
    aiSuggestion: {
      deleteMany: async () => ({}),
      create: async () => { createdSuggestion = true; return {}; },
    },
    aiProcessingJob: {
      count: async () => 0,
      create: async () => { createdJob = true; return { id: 'job-1' }; },
    },
    aiPipelineRun: { create: async () => ({}) },
  };

  const prisma = {
    evidence: {
      findUnique: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'DRAFT',
      }),
    },
    evidenceFile: { findFirst: async () => null },
  };
  const workflow = {
    studentEdit: async (_s, _t, fn) => fn(tx),
  };

  const service = new EvidenceService(prisma, workflow);
  service.ensureEvidenceEditable = async () => {};
  service.uploadStorageObject = async (objectKey) => ({ storageUrl: `evidence/${objectKey}` });
  service.getFileUrl = async (url) => `https://signed.local/${url}`;

  const prevAllowDraft = process.env.AI_ALLOW_DRAFT_PROCESSING;
  process.env.AI_ALLOW_DRAFT_PROCESSING = 'false';
  try {
    const res = await service.uploadDraftFile(
      'ev-1',
      'stu-1',
      {
        fileName: 'fake.png',
        fileType: 'image/png',
        fileData: 'data:image/png;base64,' + Buffer.from('hello').toString('base64'),
        initialInspection: {
          tier: 'GREEN',
          ocrExtraction: { codeMatched: true, rawText: 'FAKE' },
        },
      },
    );
    assert.equal(res.id, 'file-1');
    assert.equal(createdOcr, false);
    assert.equal(createdVerification, false);
    assert.equal(createdSuggestion, false);
    assert.equal(createdJob, false);
  } finally {
    if (prevAllowDraft === undefined) delete process.env.AI_ALLOW_DRAFT_PROCESSING;
    else process.env.AI_ALLOW_DRAFT_PROCESSING = prevAllowDraft;
  }
});

test('EvidenceService.findOne and ConductScoresService.dashboard strip internal fields for STUDENT', async () => {
  const prisma = {
    evidence: {
      findUnique: async () => ({
        id: 'ev-1',
        studentId: 'stu-1',
        termId: 'term-1',
        status: 'REJECTED',
        version: 1,
        lockedById: 'staff-1',
        lockedBy: { id: 'staff-1', fullName: 'Cán bộ A' },
        term: { id: 'term-1', status: 'ACTIVE', workflowEnabled: true },
        files: [],
        anomalyFlags: [{ id: 'af-1', flagType: 'DUPLICATE', severity: 'HIGH' }],
        verificationResults: [{
          id: 'vr-1',
          verificationLevel: 2,
          status: 'SUSPICIOUS',
          activityExistsVerified: false,
          studentParticipationVerified: false,
          sourceDescription: 'Nguồn công khai',
          evidenceGap: { internalNote: 'SECRET_GAP' },
          createdAt: new Date(),
        }],
        ocrResults: [],
        aiSuggestions: [],
        aiProcessingJobs: [{
          id: 'job-1',
          status: 'COMPLETED',
          createdAt: new Date(),
          pipelineRuns: [{ id: 'run-1', status: 'COMPLETED', inputVersion: 1, rubricVersionId: 'rv-1', output: { forensicCheck: { secret: true } } }],
        }],
        reviews: [{
          id: 'rev-1',
          decision: 'REJECTED',
          finalScore: 0,
          reason: 'Không hợp lệ',
          rejectBasis: 'MISSING_SIGNATURE',
          reviewerId: 'staff-1',
          reviewer: { id: 'staff-1', fullName: 'Cán bộ A', role: 'STAFF' },
          createdAt: new Date(),
        }],
        supplementRequests: [],
        appeals: [],
        criterionAssessment: { criterion: { rubricVersionId: 'rv-1' } },
        activity: null,
      }),
    },
    assessmentHandoff: { findUnique: async () => ({ status: 'RETURNED' }) },
    assessmentSubmission: { count: async () => 1 },
    term: { findUnique: async () => ({ id: 'term-1', status: 'ACTIVE', workflowEnabled: true, appealDeadline: new Date() }) },
    rubricVersion: {
      findFirst: async () => ({
        id: 'rv-1',
        version: 1,
        categories: [{ code: 'I', name: 'Mục I', maxScore: 20, criteria: [] }],
      }),
    },
  };
  const workflow = {
    scope: async () => ({}),
    publication: async () => ({
      revision: 1,
      publishedAt: new Date(),
      snapshot: {
        totalScore: 80,
        classification: 'Tốt',
        categories: [{
          key: 'I',
          criteria: [{
            id: 'c-1',
            assessment: {
              id: 'ca-1',
              officialScore: 10,
              verificationNote: 'INTERNAL_NOTE',
              verifiedData: { secret: 1 },
              suggestionReason: 'INTERNAL_AI',
              clubGroundingIds: ['cg-1'],
              academicGroundingId: 'ag-1',
              finalReviewerId: 'staff-1',
            },
          }],
        }],
      },
    }),
    effectiveReviewOrAppeal: async () => ({ deadline: new Date(Date.now() + 86400000) }),
    reviewWindows: async () => new Map(),
  };

  const evidenceService = new EvidenceService(prisma, workflow);
  const ev = await evidenceService.findOne('ev-1', { id: 'stu-1', role: 'STUDENT' });
  assert.deepEqual(ev.anomalyFlags, []);
  assert.equal(ev.lockedBy, undefined);
  assert.equal(ev.lockedById, null);
  assert.equal('evidenceGap' in ev.verificationResults[0], false);
  assert.equal('pipelineRuns' in ev.aiProcessingJobs[0], false);
  assert.equal('reviewer' in ev.reviews[0], false);
  assert.equal(ev.reviews[0].reason, 'Không hợp lệ');

  const scoresService = new ConductScoresService(prisma, workflow);
  const dash = await scoresService.getDashboard('stu-1', 'term-1', false);
  const assessment = dash.categories[0].criteria[0].assessment;
  assert.equal(assessment.officialScore, 10);
  assert.equal('verificationNote' in assessment, false);
  assert.equal('verifiedData' in assessment, false);
  assert.equal('suggestionReason' in assessment, false);
  assert.equal('clubGroundingIds' in assessment, false);
  assert.equal('academicGroundingId' in assessment, false);
  assert.equal('finalReviewerId' in assessment, false);
});

test('AppealsService.resolve reopens REJECTED/INVALID evidence when ACCEPTED in workflowEnabled term', async () => {
  let updatedEvidence = null;
  const auditedActions = [];

  const tx = {
    assessmentPublication: { findFirst: async () => ({ revision: 1 }) },
    appeal: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({
        id: 'app-1',
        criterionAssessment: { criterion: { code: '2', name: 'Mục 2' } },
      }),
    },
    assessmentHandoff: { update: async () => ({}) },
    criterionAssessment: { update: async () => ({}) },
    evidence: {
      update: async (args) => { updatedEvidence = args; return {}; },
    },
    notification: {
      create: async () => ({}),
    },
  };
  const prisma = {
    appeal: {
      findUnique: async () => ({
        id: 'app-1',
        studentId: 'stu-1',
        termId: 'term-1',
        criterionAssessmentId: 'ca-1',
        evidenceId: 'ev-1',
        publicationRevision: 1,
        evidence: { id: 'ev-1', termId: 'term-1', status: 'REJECTED' },
      }),
    },
    $transaction: async (fn) => fn(tx),
  };
  const workflow = {
    lock: async () => ({ id: 'term-1', status: 'REVIEWING', workflowEnabled: true, correctionOnly: false }),
    scope: async () => ({}),
    audit: async (_tx, _actor, action, entityId, meta) => { auditedActions.push({ action, entityId, meta }); },
  };

  const service = new AppealsService(prisma, workflow);
  await service.resolve('app-1', { id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' }, {
    status: 'ACCEPTED',
    resolutionNote: 'Minh chứng hợp lệ sau kiểm tra lại',
  });

  assert.deepEqual(updatedEvidence, {
    where: { id: 'ev-1' },
    data: { status: 'NEEDS_HUMAN_REVIEW' },
  });
  assert.ok(auditedActions.some((a) => a.action === 'APPEAL_REOPENED_EVIDENCE' && a.entityId === 'ev-1'));
  assert.ok(auditedActions.some((a) => a.action === 'APPEAL_RESOLVED' && a.entityId === 'app-1'));
});
