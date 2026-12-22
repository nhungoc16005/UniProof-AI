const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { getAiMode, shouldQueueAi, isAiAssistActive } = require('../src/evidence/ai-mode');
const {
  AiMockAdapter,
  resolveMockScenario,
  MOCK_DUPLICATE_SHA256,
  MOCK_DUPLICATE_PHASH,
} = require('../src/evidence/ai-mock.adapter');
const { EvidenceProcessingWorker } = require('../src/evidence/evidence-processing.worker');

test('ai-mode helpers support OFF | SHADOW | ASSIST | MOCK consistently', () => {
  assert.equal(getAiMode('MOCK'), 'MOCK');
  assert.equal(getAiMode(' mock '), 'MOCK');
  assert.equal(shouldQueueAi('MOCK'), true);
  assert.equal(isAiAssistActive('MOCK'), true);
  assert.equal(isAiAssistActive('ASSIST'), true);
  assert.equal(isAiAssistActive('SHADOW'), false);
  assert.equal(isAiAssistActive('OFF'), false);
});

test('resolveMockScenario maps filenames case-insensitively and falls back to AI_MOCK_DEFAULT_SCENARIO', () => {
  assert.equal(resolveMockScenario(['MOCK_GREEN_certificate.png']), 'GREEN');
  assert.equal(resolveMockScenario(['sample_mock_yellow.jpg']), 'YELLOW_STRONG');
  assert.equal(resolveMockScenario(['scan_Mock_Red.pdf']), 'RED');
  assert.equal(resolveMockScenario(['file_mock_dup.png']), 'DUPLICATE');
  assert.equal(resolveMockScenario(['slow_mock_slow.png']), 'SLOW');
  assert.equal(resolveMockScenario(['mock_timeout.png']), 'TIMEOUT');
  assert.equal(resolveMockScenario(['mock_error.png']), 'ERROR');
  assert.equal(resolveMockScenario(['random_file.png'], 'YELLOW_STRONG'), 'YELLOW_STRONG');
  assert.equal(resolveMockScenario(['random_file.png'], undefined), 'GREEN');
});

test('AiMockAdapter returns valid health, inspect, compareOcr, and scenario outputs', async () => {
  const adapter = new AiMockAdapter(5);
  const health = adapter.getHealth();
  assert.equal(health.status, 'healthy');
  assert.equal(health.mode, 'MOCK');

  const green = await adapter.processEvidence({
    evidenceId: 'ev-g1',
    activityName: 'Mùa hè xanh',
    declaredStudent: { fullName: 'Nguyễn Văn A', studentCode: '102210001' },
    criterion: { id: 'c1', code: '8', name: 'Tình nguyện', maxScore: 5 },
    files: [{ fileName: 'mock_green.jpg' }],
  });
  assert.equal(green.analysis.schemaVersion, '1.0');
  assert.equal(green.analysis.tier, 'GREEN');
  assert.equal(green.suggestions[0].suggestedScore, 5);
  assert.equal(green.analysis.ocrExtraction.studentCodeExtracted, '102210001');

  const compare = await adapter.compareOcr({
    evidenceId: 'ev-cmp',
    declaredStudent: { fullName: 'Nguyễn Văn A', studentCode: '102210001' },
  });
  assert.equal(compare.success, true);
  assert.equal(compare.results.length, 2);
});

function buildWorkerTestHarness({ fileName, existingFileHashes = [] }) {
  const writes = [];
  const evidence = {
    id: 'evidence-1',
    studentId: 'student-1',
    termId: 'term-1',
    version: 2,
    status: 'PROCESSING',
    declaredActivityName: 'Ngày hội hiến máu',
    description: null,
    declaredRole: 'PARTICIPANT',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: new Date('2026-01-01'),
    files: [{ id: 'file-1', fileName, fileUrl: `evidence/${fileName}`, fileType: 'image/png' }],
    student: { id: 'student-1', fullName: 'Trần Thị B', studentCode: '102220002' },
    term: { id: 'term-1', status: 'ACTIVE' },
    criterionAssessment: {
      criterion: { id: 'crit-1', code: '10', name: 'Hoạt động XH', maxScore: 4, scoringConfig: {}, rubricVersionId: 'rubric-1' },
    },
  };
  const run = { id: 'run-1', attempt: 1, inputVersion: 2, rubricVersionId: 'rubric-1', steps: [{ id: 'step-1' }] };
  const tx = {
    $queryRaw: async () => {},
    evidence: {
      findUniqueOrThrow: async () => evidence,
      update: async (args) => { writes.push(['evidence', args]); },
    },
    evidenceFile: {
      update: async (args) => { writes.push(['evidenceFile', args]); },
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
    evidenceFile: {
      findMany: async () => existingFileHashes,
    },
    aiProcessingJob: {
      findUnique: async (args) => (args && args.include ? { id: 'job-1', attempts: 1, evidenceId: 'evidence-1', evidence } : { status: 'PROCESSING' }),
      updateMany: async () => {},
    },
    aiPipelineRun: { create: async () => run },
    assessmentSubmission: { findUnique: async () => ({ status: 'SUBMITTED' }) },
    criterion: { findMany: async () => [{ id: 'crit-1', maxScore: 4 }] },
    $transaction: async (cb) => cb(tx),
  };
  return { writes, prisma };
}

test('EvidenceProcessingWorker in AI_MODE=MOCK executes full pipeline for GREEN, RED, DUPLICATE, TIMEOUT, and HTTP_5XX', async () => {
  const prevMode = process.env.AI_MODE;
  const prevUrl = process.env.AI_PIPELINE_URL;
  process.env.AI_MODE = 'MOCK';
  delete process.env.AI_PIPELINE_URL; // Confirm MOCK works without AI_PIPELINE_URL

  try {
    // 1. GREEN
    {
      const { writes, prisma } = buildWorkerTestHarness({ fileName: 'mock_green.png' });
      const worker = new EvidenceProcessingWorker(prisma, {}, new AiMockAdapter(5));
      await worker.processClaimed('job-1');
      assert.equal(writes.find(([k]) => k === 'evidence')[1].data.status, 'NEEDS_HUMAN_REVIEW');
      assert.equal(writes.find(([k]) => k === 'suggestion')[1].data.suggestedScore, 4);
      assert.equal(writes.find(([k]) => k === 'ocr')[1].data.studentCodeExtracted, '102220002');
      assert.ok(writes.find(([k]) => k === 'evidenceFile')[1].data.sha256);
      assert.equal(writes.find(([k]) => k === 'step')[1].data.output.status, 'COMPLETED');
    }

    // 2. RED
    {
      const { writes, prisma } = buildWorkerTestHarness({ fileName: 'mock_red.jpg' });
      const worker = new EvidenceProcessingWorker(prisma, {}, new AiMockAdapter(5));
      await worker.processClaimed('job-1');
      assert.equal(writes.find(([k]) => k === 'evidence')[1].data.status, 'INVALID');
      assert.equal(writes.find(([k]) => k === 'suggestion')[1].data.suggestedScore, 0);
      assert.equal(writes.find(([k]) => k === 'anomaly')[1].data.severity, 'HIGH');
    }

    // 3. DUPLICATE (via EvidenceFile indexed hashes)
    {
      const { writes, prisma } = buildWorkerTestHarness({
        fileName: 'mock_dup.png',
        existingFileHashes: [{ sha256: MOCK_DUPLICATE_SHA256, pHash: MOCK_DUPLICATE_PHASH }],
      });
      const worker = new EvidenceProcessingWorker(prisma, {}, new AiMockAdapter(5));
      await worker.processClaimed('job-1');
      assert.equal(writes.find(([k]) => k === 'evidence')[1].data.status, 'INVALID');
      assert.equal(writes.find(([k]) => k === 'anomaly')[1].data.flagType, 'DUPLICATE');
      assert.equal(writes.find(([k]) => k === 'suggestion')[1].data.suggestedScore, 0);
    }

    // 4. TIMEOUT -> AiPipelineStep.output.errorCode === 'TIMEOUT'
    {
      const { writes, prisma } = buildWorkerTestHarness({ fileName: 'mock_timeout.png' });
      const worker = new EvidenceProcessingWorker(prisma, {}, new AiMockAdapter(5));
      await worker.processClaimed('job-1');
      const stepOut = writes.find(([k]) => k === 'step')[1].data.output;
      assert.equal(stepOut.errorCode, 'TIMEOUT');
      assert.equal(stepOut.status, 'RETRYING');
    }

    // 5. ERROR -> AiPipelineStep.output.errorCode === 'HTTP_5XX'
    {
      const { writes, prisma } = buildWorkerTestHarness({ fileName: 'mock_error.png' });
      const worker = new EvidenceProcessingWorker(prisma, {}, new AiMockAdapter(5));
      await worker.processClaimed('job-1');
      const stepOut = writes.find(([k]) => k === 'step')[1].data.output;
      assert.equal(stepOut.errorCode, 'HTTP_5XX');
      assert.equal(stepOut.status, 'RETRYING');
    }
  } finally {
    if (prevMode === undefined) delete process.env.AI_MODE;
    else process.env.AI_MODE = prevMode;
    if (prevUrl === undefined) delete process.env.AI_PIPELINE_URL;
    else process.env.AI_PIPELINE_URL = prevUrl;
  }
});
