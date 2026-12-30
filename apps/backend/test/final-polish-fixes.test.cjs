const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { AppealsService } = require('../src/appeals/appeals.service');
const { AssessmentsService } = require('../src/assessments/assessments.service');
const { GroundingImportService } = require('../src/grounding-import/grounding-import.service');
const { EvidenceService } = require('../src/evidence/evidence.service');
const { AiMockAdapter } = require('../src/evidence/ai-mock.adapter');

test('R2: AppealsService.resolve(ACCEPTED) reopens REJECTED/INVALID evidences when appeal only has criterionAssessmentId', async () => {
  const reopenedEvIds = [];
  const auditCalls = [];
  const appealRow = {
    id: 'app-1',
    studentId: 'sv-1',
    termId: 't-1',
    status: 'PENDING',
    evidenceId: null,
    criterionAssessmentId: 'ca-9',
    publicationRevision: 1,
    evidence: null,
    criterionAssessment: { criterionId: 'crit-9' },
  };
  const tx = {
    term: { findUniqueOrThrow: async () => ({ id: 't-1', status: 'REVIEWING', workflowEnabled: true }) },
    assessmentPublication: { findFirst: async () => ({ revision: 1 }) },
    appeal: { updateMany: async () => ({ count: 1 }), findUnique: async () => appealRow },
    assessmentHandoff: { update: async () => ({}) },
    criterionAssessment: { update: async () => ({}) },
    auditLog: { findFirst: async () => null },
    evidence: {
      findMany: async () => [{ id: 'ev-rej-1', status: 'REJECTED' }, { id: 'ev-inv-2', status: 'INVALID' }],
      update: async ({ where, data }) => {
        reopenedEvIds.push({ id: where.id, status: data.status });
        return {};
      },
    },
    notification: { create: async () => ({}) },
  };

  const svc = new AppealsService(
    {
      appeal: { findUnique: async () => appealRow },
      $transaction: async (fn) => fn(tx),
    },
    {
      scope: async () => {},
      lock: async () => ({ id: 't-1', status: 'REVIEWING', workflowEnabled: true }),
      edit: async (_o, _s, _t, fn) => fn(tx),
      audit: async (_tx, _uid, action, entityId) => auditCalls.push({ action, entityId }),
    },
  );

  await svc.resolve('app-1', { id: 'staff-1', role: 'STAFF' }, { status: 'ACCEPTED', resolutionNote: 'Đồng ý xem xét lại minh chứng' });
  assert.deepEqual(reopenedEvIds, [
    { id: 'ev-rej-1', status: 'NEEDS_HUMAN_REVIEW' },
    { id: 'ev-inv-2', status: 'NEEDS_HUMAN_REVIEW' },
  ]);
  assert.equal(auditCalls.filter((a) => a.action === 'APPEAL_REOPENED_EVIDENCE').length, 2);
});

test('R3: returnSelfAssessment excludes REJECTED from DRAFT reset and clears DEFAULT_PASS verifiedData', async () => {
  let evidenceNotIn = null;
  let clearedDefaultPassCodes = null;
  const sub = { id: 'sub-1', status: 'SUBMITTED', updatedAt: new Date('2026-01-01T00:00:00Z') };
  const tx = {
    assessmentPublication: { count: async () => 0 },
    assessmentSubmission: {
      findUnique: async () => sub,
      update: async () => ({ ...sub, status: 'RETURNED' }),
    },
    notification: { create: async () => ({}) },
    criterionAssessment: {
      updateMany: async ({ where }) => {
        if (where?.criterion?.code?.in) clearedDefaultPassCodes = where.criterion.code.in;
        return { count: 1 };
      },
    },
    auditLog: { create: async () => ({}) },
    evidence: {
      findMany: async ({ where }) => {
        evidenceNotIn = where.status.notIn;
        return [];
      },
      updateMany: async () => ({ count: 0 }),
    },
  };

  const svc = new AssessmentsService(
    { assessmentSubmission: { findFirst: async () => sub } },
    {
      scope: async () => {},
      edit: async (_s, _st, _t, fn) => fn(tx),
      assertReviewWindow: async () => {},
    },
    {},
  );

  await svc.returnSelfAssessment({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1', 'Bổ sung minh chứng TC9');
  assert.ok(evidenceNotIn.includes('REJECTED'));
  assert.deepEqual(clearedDefaultPassCodes, ['2', '6', '11']);
});

test('R4 & M1: executeQuickApproveStudent passes operation=finalize, blocks correctionOnly, and inherits verificationNote into officialReason', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'MOCK';
  try {
    let capturedOp = null;
    let savedOfficialReason = null;
    const c11 = {
      id: 'crit-11',
      code: '11',
      name: 'BHYT & Cư trú',
      maxScore: 10,
      scoringConfig: { kind: 'all_conditions', requiredData: ['healthInsurance', 'residenceDeclaration', 'communityViolations'], passScore: 10, failScore: 0 },
    };
    const ca11 = {
      id: 'ca-11',
      studentId: 'sv-1',
      termId: 't-1',
      criterionId: c11.id,
      selfScore: 10,
      suggestedScore: 0,
      verificationNote: 'Không tham gia BHYT: trừ hết 10đ',
      verifiedData: { healthInsurance: false, residenceDeclaration: true, communityViolations: 0 },
      status: 'READY_FOR_REVIEW',
      officialScore: null,
      officialReason: null,
    };
    const tx = {
      term: { findUnique: async () => ({ id: 't-1', status: 'ACTIVE', workflowEnabled: true, evidenceBasisWorkflowEnabled: true }) },
      auditLog: { findFirst: async () => null, create: async () => ({}) },
      rubricVersion: { findFirst: async () => ({ id: 'rv-1', criteria: [c11] }), findUnique: async () => ({ id: 'rv-1', criteria: [c11] }) },
      assessmentSubmission: { findFirst: async () => ({ id: 'sub-1', status: 'SUBMITTED' }) },
      assessmentHandoff: { findUnique: async () => ({ id: 'ho-1', status: 'WORKING' }) },
      appeal: { findMany: async () => [] },
      evidence: { findMany: async () => [] },
      activityParticipant: { findMany: async () => [] },
      academicGrounding: { findMany: async () => [] },
      clubLeadershipGrounding: { findMany: async () => [] },
      criterionAssessment: {
        findUnique: async () => ca11,
        findMany: async () => [ca11],
        update: async ({ data }) => {
          savedOfficialReason = data.officialReason;
          return { ...ca11, ...data };
        },
      },
    };

    const svc = new AssessmentsService(
      {},
      {
        edit: async (_s, _st, _t, fn, op) => {
          capturedOp = op;
          return fn(tx);
        },
        assertReviewWindow: async () => {},
      },
      {},
    );

    await svc.executeQuickApproveStudent({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1');
    assert.equal(capturedOp, 'finalize');
    assert.equal(savedOfficialReason, 'Không tham gia BHYT: trừ hết 10đ');

    // Blocks correctionOnly
    tx.term.findUnique = async () => ({ id: 't-1', status: 'REVIEWING', workflowEnabled: true, evidenceBasisWorkflowEnabled: true });
    tx.auditLog.findFirst = async () => ({ id: 'log-reopen', action: 'TERM_REOPENED' });
    await assert.rejects(
      () => svc.executeQuickApproveStudent({ id: 'staff-1', role: 'STAFF' }, 'sv-1', 't-1'),
      /Mở lại đính chính/,
    );
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('R5: GroundingImportService locks TC14 finalized and blocks cross-role batch revocation', async () => {
  let capturedCodes = null;
  const mockDb = {
    assessmentPublication: { findMany: async () => [] },
    criterionAssessment: {
      findMany: async ({ where }) => {
        capturedCodes = where.criterion.code.in;
        return [{ studentId: 'sv-1', criterion: { code: '14' } }];
      },
    },
    importBatch: {
      findUniqueOrThrow: async ({ where }) =>
        where.id === 'batch-staff'
          ? { id: 'batch-staff', termId: 't-1', facultyId: 'fac-1', type: 'CLUB_LEADERSHIP', status: 'CONFIRMED', importedBy: { role: 'STAFF' }, term: { status: 'ACTIVE' } }
          : { id: 'batch-admin', termId: 't-1', facultyId: null, type: 'ACADEMIC', status: 'CONFIRMED', importedBy: { role: 'ADMIN' }, term: { status: 'ACTIVE' } },
    },
  };
  const svc = new GroundingImportService(mockDb, {}, {});

  const isLocked = await svc.clubImportLocks(mockDb, 't-1', ['sv-1']);
  assert.ok(capturedCodes.includes('14'));
  assert.equal(isLocked('sv-1', '14'), true);

  await assert.rejects(
    () => svc.revokeBatch({ id: 'admin-1', role: 'ADMIN' }, 'batch-staff', { reason: 'Thu hồi nhầm' }),
    /Admin không được thu hồi lô dữ liệu do Khoa trực tiếp nhập/,
  );

  await assert.rejects(
    () => svc.revokeBatch({ id: 'staff-1', role: 'STAFF', facultyId: 'fac-1' }, 'batch-admin', { reason: 'Thu hồi nhầm' }),
    /Lô import không thuộc Khoa quản lý/,
  );
});

test('R6: EvidenceService.inspectAi & sanitizeAiAnalysisForStudent strip forensicCheck/ELA for STUDENT but keep for STAFF', async () => {
  const prevAiMode = process.env.AI_MODE;
  process.env.AI_MODE = 'MOCK';
  try {
    const mockPrisma = { criterion: { findFirst: async () => null } };
    const svc = new EvidenceService(mockPrisma, {}, {}, {}, new AiMockAdapter());
    const dto = {
      activityName: 'Hiến máu tình nguyện',
      evidenceType: 'GIAY_CHUNG_NHAN',
      fileData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      fileName: 'cert.png',
      fileType: 'image/png',
      declaredStudent: { fullName: 'Nguyễn Văn A', studentCode: '102210001' },
    };

    const studentRes = await svc.inspectAi(dto, { uploadOnly: true, viewerRole: 'STUDENT' });
    assert.equal(studentRes.forensicCheck, undefined);
    assert.ok(studentRes.qualityCheck && typeof studentRes.qualityCheck.passed === 'boolean');
    assert.ok(
      (studentRes.documentChecks || []).every((c) => !/(forensic|ela|tamper)/i.test(String(c.key || ''))),
    );

    const staffRes = await svc.inspectAi(dto, { uploadOnly: true, viewerRole: 'STAFF' });
    assert.ok(staffRes.forensicCheck && typeof staffRes.forensicCheck.elaAnomalyScore === 'number');
  } finally {
    if (prevAiMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevAiMode;
  }
});

test('R7: sanitizeEvidenceForStudent strips ocrResults[].extractedFieldsJson.forensicCheck and internal penalty rows from scoreBreakdown', () => {
  const svc = new EvidenceService({}, {}, {}, {}, new AiMockAdapter());
  const rawEvidence = {
    id: 'ev-1',
    anomalyFlags: ['TAMPER_SUSPECT'],
    ocrResults: [
      {
        id: 'ocr-1',
        extractedFieldsJson: {
          aiConfidenceScore: 88,
          qualityCheck: { passed: true, blurScore: 210 },
          forensicCheck: { isTampered: true, elaAnomalyScore: 0.42 },
          scoreBreakdown: [
            { component: 'base', score: 25, source: 'system', status: 'PASS' },
            { component: 'quality', score: 15, source: 'quality', status: 'PASS' },
            { component: 'tamper_penalty', score: -25, source: 'forensics', status: 'FAIL' },
            { component: 'duplicate_penalty', score: -20, source: 'duplicate_check', status: 'FAIL' },
            { component: 'forensic_check', score: 0, source: 'forensics', status: 'REVIEW' },
          ],
        },
      },
    ],
    verificationResults: [],
    aiProcessingJobs: [],
    reviews: [],
  };

  const sanitized = svc.sanitizeEvidenceForStudent(rawEvidence);
  const extra = sanitized.ocrResults[0].extractedFieldsJson;
  assert.equal(extra.forensicCheck, undefined);
  assert.equal(extra.aiConfidenceScore, 88);
  assert.deepEqual(
    extra.scoreBreakdown.map((r) => r.component),
    ['base', 'quality'],
  );
});
