const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });
const { EvidenceProcessingWorker } = require('../src/evidence/evidence-processing.worker');
process.env.AI_MODE = 'ASSIST';

// Unit doubles only: no API or database is contacted.
function fixture(change = {}) {
  const writes = [];
  const evidence = {
    version: 2, status: 'PROCESSING', term: { status: 'ACTIVE' },
    criterionAssessment: { criterion: { rubricVersionId: 'rubric' } },
    ...change.evidence,
  };
  const tx = {
    $queryRaw: async () => { writes.push('lock'); },
    evidence: { findUniqueOrThrow: async () => evidence },
    aiProcessingJob: {
      findUnique: async () => ({ status: change.jobStatus ?? 'PROCESSING' }),
      updateMany: async (args) => { writes.push(['job', args]); },
    },
    assessmentSubmission: { findUnique: async () => ({ status: change.submissionStatus ?? 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: change.handoffStatus ?? 'WORKING' }) },
    aiPipelineRun: { update: async (args) => { writes.push(['run', args]); } },
    aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
  };
  return {
    writes,
    check: () => new EvidenceProcessingWorker({}, {}).acceptResult(tx,
      { id: 'job', evidenceId: 'evidence', evidence: { studentId: 'student', termId: 'term' } },
      { id: 'run', inputVersion: 2, rubricVersionId: 'rubric' }, 'step'),
  };
}

test('current submitted evidence accepts AI while holding the term lock', async () => {
  const f = fixture();
  assert.equal(await f.check(), true);
  assert.deepEqual(f.writes, ['lock']);
});

test('a document with an OCR-detected student-code mismatch is automatically marked invalid', async () => {
  const writes = [];
  const evidence = {
    id: 'evidence',
    studentId: 'student',
    termId: 'term',
    version: 2,
    status: 'PROCESSING',
    declaredActivityName: 'DUT activity',
    description: null,
    declaredRole: 'PARTICIPANT',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: new Date('2026-01-01'),
    files: [{ id: 'file', fileUrl: 'evidence/file.png', fileType: 'image/png' }],
    student: { id: 'student', fullName: 'Nguyen Van A', studentCode: '102210002' },
    term: { id: 'term', status: 'ACTIVE' },
    criterionAssessment: {
      criterion: { id: 'criterion', code: '1', name: 'Activity', maxScore: 4, scoringConfig: {}, rubricVersionId: 'rubric' },
    },
  };
  const run = { id: 'run', attempt: 1, inputVersion: 2, rubricVersionId: 'rubric', steps: [{ id: 'step' }] };
  const tx = {
    $queryRaw: async () => {},
    evidence: {
      findUniqueOrThrow: async () => evidence,
      update: async (args) => { writes.push(['evidence', args]); },
    },
    aiProcessingJob: {
      findUnique: async () => ({ status: 'PROCESSING', attempts: 1 }),
      update: async (args) => { writes.push(['job', args]); },
    },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
    ocrResult: { create: async (args) => { writes.push(['ocr', args]); } },
    verificationResult: { create: async (args) => { writes.push(['verification', args]); } },
    anomalyFlag: { create: async (args) => { writes.push(['anomaly', args]); } },
    notification: { create: async (args) => { writes.push(['notification', args]); } },
    aiSuggestion: { create: async (args) => { writes.push(['suggestion', args]); } },
    aiPipelineRun: { update: async (args) => { writes.push(['run', args]); } },
    aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
  };
  const prisma = {
    aiProcessingJob: {
      findUnique: async (args) => args.include ? {
        id: 'job', attempts: 1, evidenceId: 'evidence', evidence,
      } : { status: 'PROCESSING' },
    },
    aiPipelineRun: { create: async () => run, findMany: async () => [] },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    criterion: { findMany: async () => [{ id: 'criterion', maxScore: 4 }] },
    $transaction: async (callback) => callback(tx),
  };
  const originalFetch = global.fetch;
  const originalPipelineUrl = process.env.AI_PIPELINE_URL;
  process.env.AI_PIPELINE_URL = 'http://ai-service.test';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      suggestions: [{ criterionId: 'criterion', suggestedScore: 0, reasoning: 'MSSV mismatch', confidenceScore: 1 }],
      analysis: {
        schemaVersion: '1.0',
        aiConfidenceScore: 0,
        tier: 'RED',
        pipelineMode: 'DOCUMENT_PIPELINE',
        recommendation: 'MSSV không khớp hồ sơ',
        qualityCheck: { passed: true },
        faceVerification: {
          status: 'NOT_CHECKED', facesDetected: 0, matchedFaceBoundingBox: null,
          statusMessage: 'Đã tắt xử lý khuôn mặt theo cấu hình.',
        },
        documentChecks: [{ key: 'identity', status: 'FAIL', details: 'MSSV đọc được không khớp hồ sơ.', message_vi: 'MSSV đọc được không khớp hồ sơ.', score_delta: 0, evidence: {} }],
        scoreBreakdown: [],
        ocrExtraction: {
          available: true,
          studentCodeExtracted: '102210001',
          codeMatched: false,
          codeMismatch: true,
        },
      },
    }),
    text: async () => '',
  });

  try {
    const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async () => 'https://storage.test/file.png' });
    await worker.processClaimed('job');

    assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'INVALID');
    assert.equal(writes.find(([kind]) => kind === 'verification')[1].data.status, 'INVALID');
    assert.equal(writes.find(([kind]) => kind === 'verification')[1].data.evidenceGap.systemInvalidated, true);
    assert.equal(writes.find(([kind]) => kind === 'anomaly')[1].data.severity, 'HIGH');
    assert.equal(writes.find(([kind]) => kind === 'notification')[1].data.type, 'EVIDENCE_INVALID');
    assert.notEqual(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'REJECTED');
    const runOutput = writes.find(([kind]) => kind === 'run')[1].data.output;
    assert.equal(runOutput.actorType, 'AI');
    assert.equal(runOutput.aiDecision, 'INVALID');
    assert.ok(runOutput.configVersion);
    assert.ok(runOutput.decisionReason);
    assert.deepEqual(runOutput.checkerResults, [{
      checker: 'identity', status: 'FAIL', score_delta: 0, evidence: {}, message_vi: 'MSSV đọc được không khớp hồ sơ.',
    }]);
    assert.equal(runOutput.faceVerification, null);
    assert.equal(JSON.stringify(writes).includes('embedding'), false);
    assert.equal(JSON.stringify(writes).includes('matchedFaceBoundingBox'), false);
    assert.equal(JSON.stringify(runOutput).includes('102210002'), false);
  } finally {
    global.fetch = originalFetch;
    if (originalPipelineUrl === undefined) delete process.env.AI_PIPELINE_URL;
    else process.env.AI_PIPELINE_URL = originalPipelineUrl;
  }
});

for (const [name, change] of [
  ['changed evidence version', { evidence: { version: 3 } }],
  ['changed rubric', { evidence: { criterionAssessment: { criterion: { rubricVersionId: 'other' } } } }],
  ['closed term', { evidence: { term: { status: 'CLOSED' } } }],
  ['upcoming term', { evidence: { term: { status: 'UPCOMING' } } }],
  ...['APPROVED', 'REJECTED', 'WITHDRAWN', 'NEEDS_SUPPLEMENT', 'APPEALING', 'DRAFT'].map(status => [status, { evidence: { status } }]),
  ...['SENT', 'EXCLUDED'].map(handoffStatus => [handoffStatus, { handoffStatus }]),
  ['returned submission', { submissionStatus: 'RETURNED' }],
  ['cancelled job', { jobStatus: 'CANCELLED' }],
]) {
  test(`late AI result is cancelled for ${name}`, async () => {
    const f = fixture(change);
    assert.equal(await f.check(), false);
    assert.equal(f.writes[0], 'lock');
    assert.deepEqual(f.writes.slice(1).map(([entity, args]) => [entity, args.data.status]),
      [['job', 'CANCELLED'], ['run', 'CANCELLED'], ['step', 'CANCELLED']]);
    assert.equal(f.writes[1][1].where.status, 'PROCESSING');
  });
}

// Drives one claimed job to its terminal outcome with in-memory doubles only (no DB, no AI service).
async function runClaimed({ attempts = 1, pipelineUrl = 'http://ai-service.test', fetchImpl, aiMode = 'ASSIST' } = {}) {
  const writes = [];
  const evidence = {
    id: 'evidence', studentId: 'student', termId: 'term', version: 2, status: 'PROCESSING',
    declaredActivityName: 'DUT activity', description: null, declaredRole: 'PARTICIPANT',
    evidenceType: 'GIAY_XAC_NHAN', participationDate: new Date('2026-01-01'),
    files: [{ id: 'file', fileUrl: 'evidence/file.png', fileType: 'image/png' }],
    student: { id: 'student', fullName: 'Nguyen Van A', studentCode: '102210001' },
    term: { id: 'term', status: 'ACTIVE' },
    criterionAssessment: {
      criterion: { id: 'criterion', code: '1', name: 'Activity', maxScore: 4, scoringConfig: {}, rubricVersionId: 'rubric' },
    },
  };
  const run = { id: 'run', attempt: attempts, inputVersion: 2, rubricVersionId: 'rubric', steps: [{ id: 'step' }] };
  const tx = {
    $queryRaw: async () => {},
    evidence: { findUniqueOrThrow: async () => evidence, update: async (args) => { writes.push(['evidence', args]); } },
    aiProcessingJob: {
      findUnique: async () => ({ status: 'PROCESSING', attempts }),
      update: async (args) => { writes.push(['job', args]); },
    },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
    ocrResult: { create: async (args) => { writes.push(['ocr', args]); } },
    verificationResult: { create: async (args) => { writes.push(['verification', args]); } },
    anomalyFlag: { create: async (args) => { writes.push(['anomaly', args]); } },
    notification: { create: async (args) => { writes.push(['notification', args]); } },
    aiSuggestion: { create: async (args) => { writes.push(['suggestion', args]); } },
    aiPipelineRun: { update: async (args) => { writes.push(['run', args]); } },
    aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
  };
  const prisma = {
    aiProcessingJob: {
      findUnique: async (args) => args.include
        ? { id: 'job', attempts, evidenceId: 'evidence', evidence }
        : { status: 'PROCESSING', attempts },
    },
    aiPipelineRun: { create: async () => run, findMany: async () => [] },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    criterion: { findMany: async () => [{ id: 'criterion', maxScore: 4 }] },
    $transaction: async (callback) => callback(tx),
  };
  const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async () => 'https://storage.test/file.png' });
  const originalFetch = global.fetch;
  const originalPipelineUrl = process.env.AI_PIPELINE_URL;
  const originalAiMode = process.env.AI_MODE;
  process.env.AI_MODE = aiMode;
  process.env.AI_PIPELINE_URL = pipelineUrl;
  if (fetchImpl) global.fetch = fetchImpl;
  try {
    await worker.processClaimed('job');
    return { writes };
  } finally {
    global.fetch = originalFetch;
    if (originalAiMode === undefined) delete process.env.AI_MODE; else process.env.AI_MODE = originalAiMode;
    if (originalPipelineUrl === undefined) delete process.env.AI_PIPELINE_URL;
    else process.env.AI_PIPELINE_URL = originalPipelineUrl;
  }
}

test('AI_MODE OFF preserves the evidence and does not call the service', async () => {
  let called = false;
  const { writes } = await runClaimed({ aiMode: 'OFF', fetchImpl: async () => { called = true; throw new Error('must not call'); } });
  assert.equal(called, false);
  assert.deepEqual(writes, []);
});

test('AI_MODE SHADOW records run summary without touching evidence or reviewer artifacts', async () => {
  const payload = {
    suggestions: [{ criterionId: 'criterion', suggestedScore: 3, reasoning: 'Synthetic suggestion', confidenceScore: 0.8 }],
    analysis: {
      schemaVersion: '1.0', aiConfidenceScore: 80, pipelineMode: 'DOCUMENT_PIPELINE', tier: 'YELLOW_STRONG',
      recommendation: 'Cần cán bộ xem lại', scoreBreakdown: [{ component: 'quality', weight: 20, score: 20, source: 'qualityCheck', status: 'PASS' }],
      documentChecks: [{ key: 'quality', status: 'PASS', details: 'Đạt', message_vi: 'Đạt', score_delta: 20, evidence: {} }],
    },
  };
  const { writes } = await runClaimed({ aiMode: 'SHADOW', fetchImpl: async () => ({ ok: true, json: async () => payload }) });
  assert.deepEqual(writes.map(([kind]) => kind), ['job', 'run', 'step']);
  assert.equal(writes.some(([kind]) => ['evidence', 'ocr', 'verification', 'suggestion', 'notification', 'anomaly'].includes(kind)), false);
  assert.equal(writes.find(([kind]) => kind === 'run')[1].data.output.decision, 'REVIEW');
});

test('unknown AI schema version cannot be applied as a result', async () => {
  const { writes } = await runClaimed({ attempts: 3, fetchImpl: async () => ({ ok: true, json: async () => ({ suggestions: [], analysis: { schemaVersion: '99.0', documentChecks: [], scoreBreakdown: [] } }) }) });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'FAILED');
  assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
  assert.equal(writes.some(([, args]) => args?.data?.status === 'REJECTED'), false);
});

test('missing checker contract fields cannot be applied as a result', async () => {
  const { writes } = await runClaimed({ attempts: 3, fetchImpl: async () => ({ ok: true, json: async () => ({ suggestions: [], analysis: { schemaVersion: '1.0', scoreBreakdown: [] } }) }) });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'FAILED');
  assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
  assert.equal(writes.some(([, args]) => args?.data?.status === 'REJECTED'), false);
});

test('a transient AI pipeline HTTP failure is retried while attempts remain', async () => {
  const { writes } = await runClaimed({
    attempts: 1,
    fetchImpl: async () => ({ ok: false, status: 502, text: async () => 'bad gateway' }),
  });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'QUEUED');
  assert.equal(writes.find(([kind]) => kind === 'run')[1].data.status, 'RETRYING');
  assert.equal(writes.some(([kind]) => kind === 'evidence'), false);
  assert.equal(writes.some(([, args]) => args?.data?.status === 'REJECTED'), false);
});

test('an AI pipeline HTTP failure after the retry cap fails the job and sends evidence to human review', async () => {
  const { writes } = await runClaimed({
    attempts: 3,
    fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'server error' }),
  });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'FAILED');
  assert.equal(writes.find(([kind]) => kind === 'run')[1].data.status, 'FAILED');
  assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
  assert.equal(writes.some(([, args]) => args?.data?.status === 'REJECTED'), false);
});

test('an AI request timeout at the retry cap sends evidence to review, never rejection', async () => {
  const { writes } = await runClaimed({ attempts: 3, fetchImpl: async () => { throw new Error('request timeout'); } });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'FAILED');
  assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
  assert.equal(writes.some(([, args]) => args?.data?.status === 'REJECTED'), false);
});

test('a missing AI pipeline URL routes evidence to human review without auto-approving', async () => {
  const { writes } = await runClaimed({ attempts: 1, pipelineUrl: '' });
  assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'UNAVAILABLE');
  assert.equal(writes.find(([kind]) => kind === 'run')[1].data.status, 'UNAVAILABLE');
  assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
});

test('BL-008: timeout applies through response.json() body read so worker never hangs on stalled body', async () => {
  const prevTimeout = process.env.AI_PIPELINE_TIMEOUT_MS;
  process.env.AI_PIPELINE_TIMEOUT_MS = '40';
  let aborted = false;
  // Timer của worker dùng unref. Giả lập socket còn mở và chặn test treo nếu timeout hỏng.
  let bodyGuard;
  try {
    const { writes } = await runClaimed({
      attempts: 3,
      fetchImpl: async (_url, init) => {
        init?.signal?.addEventListener('abort', () => { aborted = true; });
        return {
          ok: true,
          json: () => new Promise((_, reject) => {
            bodyGuard = setTimeout(() => reject(new Error('Worker did not abort stalled body')), 3000);
          }),
        };
      },
    });
    assert.equal(aborted, true, 'AbortController phải được abort khi body treo quá timeout');
    assert.equal(writes.find(([kind]) => kind === 'job')[1].data.status, 'FAILED');
    assert.equal(writes.find(([kind]) => kind === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
  } finally {
    clearTimeout(bodyGuard);
    if (prevTimeout === undefined) delete process.env.AI_PIPELINE_TIMEOUT_MS;
    else process.env.AI_PIPELINE_TIMEOUT_MS = prevTimeout;
  }
});

test('BL-022: ReviewsService.addSource cancels active AI job and moves PROCESSING evidence to NEEDS_HUMAN_REVIEW', async () => {
  const { ReviewsService } = require('../src/reviews/reviews.service');
  const updates = [];
  const current = {
    id: 'ev-1',
    studentId: 'sv-1',
    termId: 'term-1',
    status: 'PROCESSING',
    lockedById: null,
    lockedAt: null,
    version: 1,
  };
  const tx = {
    evidence: {
      findUniqueOrThrow: async () => current,
      update: async (args) => { updates.push(['evidence', args]); return { ...current, version: 2, status: 'NEEDS_HUMAN_REVIEW' }; },
    },
    verificationResult: {
      create: async (args) => { updates.push(['verification', args]); return { id: 'ver-1', ...args.data }; },
    },
    aiProcessingJob: {
      updateMany: async (args) => { updates.push(['job', args]); return { count: 1 }; },
    },
    auditLog: {
      create: async (args) => { updates.push(['audit', args]); },
    },
  };
  const prisma = {
    evidence: { findUniqueOrThrow: async () => current },
  };
  const workflow = {
    edit: async (_officer, _sid, _tid, fn) => fn(tx),
  };
  const service = new ReviewsService(prisma, workflow);
  await service.addSource('ev-1', { id: 'staff-1', role: 'STAFF' }, {
    level: 2,
    sourceName: 'Danh sách Khoa',
    confirmedActivity: true,
    confirmedStudent: true,
    note: 'Đã đối chiếu danh sách gốc',
  });
  const evUpdate = updates.find(([kind]) => kind === 'evidence');
  const jobUpdate = updates.find(([kind]) => kind === 'job');
  assert.equal(evUpdate[1].data.status, 'NEEDS_HUMAN_REVIEW', 'Evidence PROCESSING phải chuyển sang NEEDS_HUMAN_REVIEW khi hủy job AI');
  assert.equal(jobUpdate[1].data.status, 'CANCELLED');
});

test('worker queries indexed EvidenceFile hashes, persists sha256/pHash, and writes compact step metadata', async () => {
  const writes = [];
  let queriedEvidenceFile = false;
  let queriedAiPipelineRunFindMany = false;
  const evidence = {
    id: 'evidence',
    studentId: 'student',
    termId: 'term',
    version: 2,
    status: 'PROCESSING',
    declaredActivityName: 'DUT activity',
    description: null,
    declaredRole: 'PARTICIPANT',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: new Date('2026-01-01'),
    files: [{ id: 'file-1', fileUrl: 'evidence/file.png', fileType: 'image/png' }],
    student: { id: 'student', fullName: 'Nguyen Van A', studentCode: '102210002' },
    term: { id: 'term', status: 'ACTIVE' },
    criterionAssessment: {
      criterion: { id: 'criterion', code: '1', name: 'Activity', maxScore: 4, scoringConfig: {}, rubricVersionId: 'rubric' },
    },
  };
  const run = { id: 'run', attempt: 1, inputVersion: 2, rubricVersionId: 'rubric', steps: [{ id: 'step' }] };
  const tx = {
    $queryRaw: async () => {},
    evidence: { findUniqueOrThrow: async () => evidence, update: async (args) => { writes.push(['evidence', args]); } },
    evidenceFile: { update: async (args) => { writes.push(['evidenceFile', args]); } },
    aiProcessingJob: { findUnique: async () => ({ status: 'PROCESSING', attempts: 1 }), update: async () => {} },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
    verificationResult: { create: async () => {} },
    anomalyFlag: { create: async () => {} },
    aiSuggestion: { create: async () => {} },
    aiPipelineRun: { update: async (args) => { writes.push(['run', args]); } },
    aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
  };
  const prisma = {
    evidenceFile: {
      findMany: async () => {
        queriedEvidenceFile = true;
        return [{ sha256: 'existing-sha', pHash: 'existing-phash' }];
      },
    },
    aiProcessingJob: {
      findUnique: async (args) => (args && args.include ? { id: 'job', attempts: 1, evidenceId: 'evidence', evidence } : { status: 'PROCESSING' }),
      updateMany: async () => {},
    },
    aiPipelineRun: {
      create: async () => run,
      findMany: async () => { queriedAiPipelineRunFindMany = true; return []; },
    },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    criterion: { findMany: async () => [{ id: 'criterion', maxScore: 4 }] },
    $transaction: async (cb) => cb(tx),
  };
  const originalFetch = global.fetch;
  const originalUrl = process.env.AI_PIPELINE_URL;
  process.env.AI_PIPELINE_URL = 'http://ai-service.test';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      suggestions: [{ criterionId: 'criterion', suggestedScore: 4, reasoning: 'Hợp lệ', confidenceScore: 0.95 }],
      analysis: {
        schemaVersion: '1.0',
        aiConfidenceScore: 95,
        tier: 'GREEN',
        pipelineMode: 'DOCUMENT_PIPELINE',
        recommendation: 'Hợp lệ',
        forensicCheck: { isTampered: false, sha256: 'new-sha256', pHash: 'new-phash', warnings: [] },
        documentChecks: [{ key: 'quality', status: 'PASS', details: 'OK', message_vi: 'OK', score_delta: 0, evidence: {} }],
        scoreBreakdown: [],
      },
    }),
    text: async () => '',
  });
  try {
    const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async () => 'https://storage.test/file.png' });
    await worker.processClaimed('job');
    assert.equal(queriedEvidenceFile, true);
    assert.equal(queriedAiPipelineRunFindMany, false);
    const fileUpdate = writes.find(([k]) => k === 'evidenceFile');
    assert.deepEqual(fileUpdate[1], { where: { id: 'file-1' }, data: { sha256: 'new-sha256', pHash: 'new-phash' } });
    const stepUpdate = writes.find(([k]) => k === 'step')[1].data;
    assert.equal(stepUpdate.output.status, 'COMPLETED');
    assert.equal(stepUpdate.output.errorCode, null);
    assert.equal(typeof stepUpdate.output.latencyMs, 'number');
    assert.equal('checkerResults' in stepUpdate.output, false);
  } finally {
    global.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.AI_PIPELINE_URL;
    else process.env.AI_PIPELINE_URL = originalUrl;
  }
});

test('worker classifies HTTP_5XX and CONTRACT_MISMATCH error codes into AiPipelineStep.output', async () => {
  for (const [mockResp, expectedCode] of [
    [{ ok: false, status: 503 }, 'HTTP_5XX'],
    [{ ok: true, json: async () => ({ suggestions: [] }) }, 'CONTRACT_MISMATCH'],
  ]) {
    const writes = [];
    const evidence = {
      id: 'evidence', studentId: 'student', termId: 'term', version: 2, status: 'PROCESSING',
      files: [], student: { id: 'student', fullName: 'A', studentCode: '1' }, term: { id: 'term', status: 'ACTIVE' },
      criterionAssessment: { criterion: { id: 'c1', rubricVersionId: 'rubric' } },
    };
    const run = { id: 'run', attempt: 1, inputVersion: 2, rubricVersionId: 'rubric', steps: [{ id: 'step' }] };
    const tx = {
      $queryRaw: async () => {},
      evidence: { findUniqueOrThrow: async () => evidence, update: async () => {} },
      aiProcessingJob: { findUnique: async () => ({ status: 'PROCESSING', attempts: 1 }), update: async () => {} },
      assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
      assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
      aiPipelineRun: { update: async () => {} },
      aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
    };
    const prisma = {
      evidenceFile: { findMany: async () => [] },
      aiProcessingJob: {
        findUnique: async (args) => (args && args.include ? { id: 'job', attempts: 1, evidenceId: 'evidence', evidence } : { status: 'PROCESSING' }),
        updateMany: async () => {},
      },
      aiPipelineRun: { create: async () => run },
      assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
      $transaction: async (cb) => cb(tx),
    };
    const originalFetch = global.fetch;
    const originalUrl = process.env.AI_PIPELINE_URL;
    process.env.AI_PIPELINE_URL = 'http://ai-service.test';
    global.fetch = async () => mockResp;
    try {
      const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async () => '' });
      await worker.processClaimed('job');
      const stepOut = writes.find(([k]) => k === 'step')[1].data.output;
      assert.equal(stepOut.status, 'RETRYING');
      assert.equal(stepOut.errorCode, expectedCode);
      assert.equal(typeof stepOut.latencyMs, 'number');
    } finally {
      global.fetch = originalFetch;
      if (originalUrl === undefined) delete process.env.AI_PIPELINE_URL;
      else process.env.AI_PIPELINE_URL = originalUrl;
    }
  }
});

test('AI integration: webVerification.yearMismatch creates HIGH AnomalyFlag and marks evidenceGap.webYearMismatch', async () => {
  const payload = {
    suggestions: [{ criterionId: 'criterion', suggestedScore: 3, reasoning: 'Web check', confidenceScore: 0.7 }],
    analysis: {
      schemaVersion: '1.0',
      aiConfidenceScore: 65,
      pipelineMode: 'DOCUMENT_PIPELINE',
      tier: 'YELLOW_WEAK',
      recommendation: 'Cần kiểm tra năm trên minh chứng',
      scoreBreakdown: [{ component: 'web', weight: 20, score: 0, source: 'webVerification', status: 'FAIL' }],
      documentChecks: [{ key: 'web', status: 'FAIL', details: 'Lệch năm', message_vi: 'Lệch năm', score_delta: -20, evidence: {} }],
      ocrExtraction: {
        available: true,
        rawText: 'Giấy chứng nhận 2026',
        studentNameExtracted: 'Student',
        nameMatchRatio: 95,
        codeMatched: true,
        codeMismatch: false,
        ocrBoxes: [{ text: 'Giấy chứng nhận', confidence: 0.96, bbox: [10, 20, 200, 60] }],
      },
      webVerification: {
        articleTitle: 'Sự kiện năm 2024',
        articleUrl: 'https://dut.udn.vn/tin-2024',
        confidenceBoost: 0,
        yearMismatch: true,
        yearUnverified: false,
        matchedYears: ['2024'],
        warning: 'Năm trên giấy (2026) không khớp nguồn đối chứng (2024).',
      },
    },
  };
  const { writes } = await runClaimed({
    aiMode: 'ASSIST',
    fetchImpl: async () => ({ ok: true, json: async () => payload }),
  });
  const anomaly = writes.find(([k]) => k === 'anomaly');
  assert.ok(anomaly, 'Expected AnomalyFlag for yearMismatch');
  assert.equal(anomaly[1].data.severity, 'HIGH');
  assert.match(anomaly[1].data.description, /2026|2024|Lệch năm|không khớp/i);
  const verif = writes.find(([k]) => k === 'verification');
  assert.equal(verif[1].data.evidenceGap.webYearMismatch, true);
  assert.equal(verif[1].data.activityExistsVerified, false);
  const ocr = writes.find(([k]) => k === 'ocr');
  assert.equal(Array.isArray(ocr[1].data.extractedFieldsJson.ocrBoxes), true);
  assert.equal(ocr[1].data.extractedFieldsJson.ocrBoxes.length, 1);
});

test('AI integration: issuedDateExtracted outside term startDate..endDate triggers termDateMismatch HIGH AnomalyFlag', async () => {
  const writes = [];
  const evidence = {
    id: 'evidence',
    studentId: 'student',
    termId: 'term',
    version: 2,
    status: 'PROCESSING',
    declaredActivityName: 'Hội thảo',
    files: [{ id: 'file-1', fileUrl: 'evidence/a.png', fileType: 'image/png', fileName: 'a.png' }],
    student: { id: 'student', fullName: 'Nguyen Van A', studentCode: '102220001' },
    term: { id: 'term', status: 'ACTIVE', startDate: new Date('2026-09-01'), endDate: new Date('2026-12-31') },
    criterionAssessment: { criterion: { id: 'criterion', code: '8', maxScore: 5, rubricVersionId: 'rubric' } },
  };
  const run = { id: 'run', attempt: 1, inputVersion: 2, rubricVersionId: 'rubric', steps: [{ id: 'step' }] };
  const tx = {
    $queryRaw: async () => {},
    evidence: { findUniqueOrThrow: async () => evidence, update: async (args) => { writes.push(['evidence', args]); } },
    evidenceFile: { update: async () => {} },
    ocrResult: { create: async (args) => { writes.push(['ocr', args]); } },
    verificationResult: { create: async (args) => { writes.push(['verification', args]); } },
    anomalyFlag: { create: async (args) => { writes.push(['anomaly', args]); } },
    aiSuggestion: { create: async (args) => { writes.push(['suggestion', args]); } },
    notification: { create: async (args) => { writes.push(['notification', args]); } },
    aiProcessingJob: { findUnique: async () => ({ status: 'PROCESSING', attempts: 1 }), update: async (args) => { writes.push(['job', args]); } },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING' }) },
    aiPipelineRun: { update: async (args) => { writes.push(['run', args]); } },
    aiPipelineStep: { update: async (args) => { writes.push(['step', args]); } },
  };
  const prisma = {
    evidenceFile: { findMany: async () => [] },
    criterion: { findMany: async () => [{ id: 'criterion', maxScore: 5 }] },
    aiProcessingJob: {
      findUnique: async (args) => (args && args.include ? { id: 'job', attempts: 1, evidenceId: 'evidence', evidence } : { status: 'PROCESSING' }),
      updateMany: async () => {},
    },
    aiPipelineRun: { create: async () => run },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    $transaction: async (cb) => cb(tx),
  };
  const payload = {
    suggestions: [{ criterionId: 'criterion', suggestedScore: 5, reasoning: 'Date outside term', confidenceScore: 0.9 }],
    analysis: {
      schemaVersion: '1.0',
      aiConfidenceScore: 90,
      pipelineMode: 'DOCUMENT_PIPELINE',
      tier: 'GREEN',
      recommendation: 'Hợp lệ',
      scoreBreakdown: [{ component: 'quality', weight: 20, score: 20, source: 'qualityCheck', status: 'PASS' }],
      documentChecks: [{ key: 'quality', status: 'PASS', details: 'Đạt', message_vi: 'Đạt', score_delta: 20, evidence: {} }],
      ocrExtraction: {
        available: true,
        rawText: 'Ngày cấp 15/03/2025',
        studentNameExtracted: 'Nguyen Van A',
        nameMatchRatio: 98,
        codeMatched: true,
        codeMismatch: false,
        issuedDateExtracted: '15/03/2025',
      },
    },
  };
  const originalFetch = global.fetch;
  const originalUrl = process.env.AI_PIPELINE_URL;
  const originalMode = process.env.AI_MODE;
  process.env.AI_MODE = 'ASSIST';
  process.env.AI_PIPELINE_URL = 'http://ai-service.test';
  global.fetch = async () => ({ ok: true, json: async () => payload });
  try {
    const worker = new EvidenceProcessingWorker(prisma, { getFileUrl: async () => 'http://file.test/a.png' });
    await worker.processClaimed('job');
    const anomaly = writes.find(([k]) => k === 'anomaly');
    assert.ok(anomaly, 'Expected HIGH AnomalyFlag for issuedDate outside term');
    assert.equal(anomaly[1].data.severity, 'HIGH');
    assert.match(anomaly[1].data.description, /ngoài khoảng ngày học kỳ/i);
    const verif = writes.find(([k]) => k === 'verification');
    assert.equal(verif[1].data.status, 'INVALID');
    assert.equal(verif[1].data.evidenceGap.termDateMismatch, true);
  } finally {
    global.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.AI_PIPELINE_URL; else process.env.AI_PIPELINE_URL = originalUrl;
    if (originalMode === undefined) delete process.env.AI_MODE; else process.env.AI_MODE = originalMode;
  }
});
