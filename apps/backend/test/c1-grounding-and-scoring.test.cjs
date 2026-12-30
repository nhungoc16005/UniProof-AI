const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { evaluateRubricCriterion } = require('../src/criteria/rubric-scoring');
const { DUT_RUBRIC_CRITERIA } = require('../src/criteria/dut-rubric');
const { classification, sumCategory, roundScore } = require('../src/evaluation-workflow/evaluation-policy');
const {
  AssessmentsService,
  computeVersionTotalScore,
  summarizePublicAcademicGrounding,
} = require('../src/assessments/assessments.service');
const { ConductScoresService } = require('../src/conduct-scores/conduct-scores.service');
const { GroundingImportService } = require('../src/grounding-import/grounding-import.service');
const { aggregateStudentActivitySources } = require('../src/activities/activity-aggregator');

const getDutCriterion = (code) => DUT_RUBRIC_CRITERIA.find((c) => c.code === code);

test('1. CLB (TC4 & TC14) syncStudentGrounding auto-computes suggestedScore, exposes public groundings in getMine, and resets on removal', async () => {
  const tc4 = { id: 'c4', ...getDutCriterion('4') };
  const tc14 = { id: 'c14', ...getDutCriterion('14') };
  const tc1 = { id: 'c1', ...getDutCriterion('1') };

  const store = new Map();
  let activeClubs = [
    { id: 'cg-4', criterionCode: '4', organizationName: 'CLB AI DUT', roleTitle: 'Thành viên', source: 'CTSV' },
    { id: 'cg-14', criterionCode: '14', organizationName: 'Lớp 21TCLC_DT1', roleTitle: 'Lớp trưởng', source: 'Khoa CNTT' },
  ];
  const activeAcademics = [
    { id: 'ag-1', criterionCode: '1', data: { examBans: 1, classWarnings: 0, internalSecret: 'DO_NOT_LEAK' }, source: 'Phòng ĐT', note: 'Ghi chú nội bộ' },
  ];

  const prisma = {
    term: {
      findUnique: async () => ({
        id: 'term-1',
        name: 'HK1',
        status: 'ACTIVE',
        workflowEnabled: true,
        evidenceBasisWorkflowEnabled: true,
        submissionDeadline: new Date(Date.now() + 86400_000),
        reviewDeadline: new Date(Date.now() + 172800_000),
        appealDeadline: new Date(Date.now() + 259200_000),
      }),
    },
    rubricVersion: {
      findFirst: async () => ({
        id: 'rv-1',
        version: 1,
        status: 'PUBLISHED',
        source: 'DUT_DEFAULT',
        term: {
          id: 'term-1',
          name: 'HK1',
          status: 'ACTIVE',
          workflowEnabled: true,
          evidenceBasisWorkflowEnabled: true,
          submissionDeadline: new Date(Date.now() + 86400_000),
          reviewDeadline: new Date(Date.now() + 172800_000),
          appealDeadline: new Date(Date.now() + 259200_000),
        },
        criteria: [tc1, tc4, tc14],
        categories: [
          { code: 'KHUNG_I', name: 'Khung I', maxScore: 20, criteria: [tc1, tc4] },
          { code: 'KHUNG_V', name: 'Khung V', maxScore: 10, criteria: [tc14] },
        ],
      }),
      findUnique: async () => ({ id: 'rv-1', criteria: [tc1, tc4, tc14] }),
    },
    academicGrounding: { findMany: async () => activeAcademics },
    clubLeadershipGrounding: { findMany: async () => activeClubs },
    criterionAssessment: {
      findUnique: async ({ where }) => {
        if (where.studentId_termId_criterionId) {
          return store.get(where.studentId_termId_criterionId.criterionId) || null;
        }
        return [...store.values()].find((v) => v.id === where.id) || null;
      },
      findMany: async () => [...store.values()].map((v) => ({ ...v, evidences: [] })),
      upsert: async ({ where, create, update }) => {
        const cid = where.studentId_termId_criterionId.criterionId;
        const prev = store.get(cid);
        const next = prev ? { ...prev, ...update } : { id: `ca-${cid}`, ...create };
        store.set(cid, next);
        return next;
      },
      update: async ({ where, data }) => {
        const entry = [...store.entries()].find(([, v]) => v.id === where.id);
        const next = { ...entry[1], ...data };
        store.set(entry[0], next);
        return next;
      },
    },
    assessmentSubmission: { findUnique: async () => null },
    assessmentHandoff: { findUnique: async () => ({ status: 'WORKING', revision: 0 }) },
    activityParticipant: { findMany: async () => [] },
    auditLog: { findFirst: async () => null },
  };

  const workflow = { publication: async () => null };
  const deadlines = { resolve: async () => ({ deadline: new Date(Date.now() + 86400_000), source: 'TERM' }) };
  const service = new AssessmentsService(prisma, workflow, deadlines);

  // Khi có CLB ở TC4 và BCS ở TC14 -> tự động tính suggestedScore = 3 và 4, READY_FOR_REVIEW
  await service.syncStudentGrounding(prisma, 'stu-1', 'term-1', 'rv-1');
  assert.equal(store.get('c4').suggestedScore, 3);
  assert.equal(store.get('c4').status, 'READY_FOR_REVIEW');
  assert.deepEqual(store.get('c4').verifiedData, { eligibleMembership: true });
  assert.deepEqual(store.get('c4').clubGroundingIds, ['cg-4']);

  assert.equal(store.get('c14').suggestedScore, 4);
  assert.equal(store.get('c14').status, 'READY_FOR_REVIEW');
  assert.equal(store.get('c14').verifiedData.leadershipRole, true);

  // GET /assessments/me trả academicGroundings & clubGroundings công khai, không lộ internalSecret hay verificationNote
  const mine = await service.getMine('stu-1', 'term-1', false);
  const c1View = mine.categories[0].criteria.find((c) => c.id === 'c1');
  const c4View = mine.categories[0].criteria.find((c) => c.id === 'c4');
  assert.equal(c1View.academicGroundings.length, 1);
  assert.equal('internalSecret' in c1View.academicGroundings[0].data, false);
  assert.ok(c1View.academicGroundings[0].summaryItems.some((s) => s.includes('Cấm thi: 1 học phần')));
  assert.equal(c1View.assessment.verificationNote, null);

  assert.equal(c4View.clubGroundings.length, 1);
  assert.equal(c4View.clubGroundings[0].organizationName, 'CLB AI DUT');
  assert.equal(c4View.assessment.suggestedScore, 3);

  // Khi xóa/thu hồi CLB ở TC4 -> tự động reset suggestedScore = null và NEEDS_VERIFICATION
  activeClubs = [];
  await service.syncStudentGrounding(prisma, 'stu-1', 'term-1', 'rv-1');
  assert.equal(store.get('c4').suggestedScore, null);
  assert.equal(store.get('c4').status, 'NEEDS_VERIFICATION');
  assert.deepEqual(store.get('c4').clubGroundingIds, []);
  assert.equal(store.get('c14').suggestedScore, null);
  assert.equal(store.get('c14').status, 'NEEDS_VERIFICATION');
});

test('2. TC3 (academic_effort - 5đ) enforces strict AND: BELOW_AVERAGE && academicWarning -> 0đ; BELOW_AVERAGE without warning != 0đ', () => {
  const tc3 = getDutCriterion('3');

  // Yếu VÀ cảnh báo học tập -> 0đ
  const bothBad = evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
    academicTier: 'BELOW_AVERAGE',
    academicWarning: true,
    improvedFromPreviousTerm: false,
  });
  assert.equal(bothBad.suggestedScore, 0);

  // Yếu NHƯNG KHÔNG cảnh báo học tập -> không bị trừ hết về 0đ
  const belowNoWarn = evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
    academicTier: 'BELOW_AVERAGE',
    academicWarning: false,
    improvedFromPreviousTerm: false,
  });
  assert.ok(belowNoWarn.suggestedScore > 0);
  assert.equal(belowNoWarn.suggestedScore, 1);

  const belowImprovedNoWarn = evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
    academicTier: 'BELOW_AVERAGE',
    academicWarning: false,
    improvedFromPreviousTerm: true,
  });
  assert.equal(belowImprovedNoWarn.suggestedScore, 2);

  // Trung bình -> 3đ; Trung bình + cải thiện -> 4đ; Giỏi + cải thiện -> 5đ
  assert.equal(
    evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
      academicTier: 'AVERAGE',
      academicWarning: false,
      improvedFromPreviousTerm: false,
    }).suggestedScore,
    3,
  );
  assert.equal(
    evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
      academicTier: 'ABOVE_AVERAGE',
      academicWarning: false,
      improvedFromPreviousTerm: true,
    }).suggestedScore,
    4,
  );
  assert.equal(
    evaluateRubricCriterion(tc3.maxScore, tc3.scoringConfig, {
      academicTier: 'GOOD',
      academicWarning: false,
      improvedFromPreviousTerm: true,
    }).suggestedScore,
    5,
  );
});

test('3. TC9 (activity_threshold with cheerleaderMultiplier=0.5) eliminates 7.5 > 7 paradox and stays monotonic', () => {
  const tc9 = getDutCriterion('9');
  const scoreFor = (total, cheer) =>
    evaluateRubricCriterion(tc9.maxScore, tc9.scoringConfig, {
      verifiedActivityCount: total,
      cheerleaderActivityCount: cheer,
    }).suggestedScore;

  // Tham gia chính thuần: 0 -> 0đ, 1 -> 5đ, 2 -> 7đ, 3 -> 10đ
  assert.equal(scoreFor(0, 0), 0);
  assert.equal(scoreFor(1, 0), 5);
  assert.equal(scoreFor(2, 0), 7);
  assert.equal(scoreFor(3, 0), 10);

  // Chỉ cổ vũ thuần: 50% bậc tương ứng (2.5, 3.5, 5)
  assert.equal(scoreFor(1, 1), 2.5);
  assert.equal(scoreFor(2, 2), 3.5);
  assert.equal(scoreFor(3, 3), 5);

  // 1 tham gia chính + 1 cổ vũ = 6đ < 2 tham gia chính (7đ) và > 1 tham gia chính (5đ)
  const onePartOneCheer = scoreFor(2, 1);
  assert.equal(onePartOneCheer, 6);
  assert.ok(onePartOneCheer > scoreFor(1, 0));
  assert.ok(onePartOneCheer < scoreFor(2, 0));

  // 2 tham gia chính + 1 cổ vũ = 8.5đ < 3 tham gia chính (10đ) và > 2 tham gia chính (7đ)
  assert.equal(scoreFor(3, 1), 8.5);
});

test('4. TC12 (community_activity_tier - 10đ) requires BOTH activity count AND converted community points', () => {
  const tc12 = getDutCriterion('12');
  const eval12 = (count, points) =>
    evaluateRubricCriterion(tc12.maxScore, tc12.scoringConfig, {
      verifiedActivityCount: count,
      convertedCommunityPoints: points,
    }).suggestedScore;

  assert.equal(eval12(0, 0), 0);
  assert.equal(eval12(1, 4.5), 0); // đủ 1 HĐ nhưng thiếu điểm quy đổi (<5) -> 0đ
  assert.equal(eval12(1, 5), 5);   // 1 HĐ & >=5đ -> 5đ
  assert.equal(eval12(1, 20), 5);  // điểm cao nhưng chỉ 1 HĐ -> vẫn kẹp bậc 5đ
  assert.equal(eval12(2, 9), 5);   // 2 HĐ nhưng <10đ -> chỉ đạt bậc 1 (5đ)
  assert.equal(eval12(2, 10), 7);  // 2 HĐ & >=10đ -> 7đ
  assert.equal(eval12(3, 14), 7);  // 3 HĐ nhưng <15đ -> chỉ đạt bậc 2 (7đ)
  assert.equal(eval12(3, 15), 10); // 3 HĐ & >=15đ -> 10đ
});

test('5. Category/100 caps, 2-decimal rounding, ConductScores verificationNote check, and activity:<id> deduplication', async () => {
  // Chống lỗi float IEEE-754 trượt bậc xếp loại (0.1 + 0.2 = 0.30000000000000004; 89.99999999999999 -> 90 -> Xuất sắc)
  assert.equal(roundScore(89.99999999999999), 90);
  assert.equal(classification(roundScore(89.99999999999999)), 'Xuất sắc');
  assert.equal(sumCategory(20, [12, 15]), 20);

  const version = {
    categories: [
      { maxScore: 60, criteria: [{ id: 'a1' }, { id: 'a2' }] },
      { maxScore: 60, criteria: [{ id: 'b1' }] },
    ],
    criteria: [{ id: 'a1' }, { id: 'a2' }, { id: 'b1' }],
  };
  const map = new Map([
    ['a1', 40],
    ['a2', 35], // tổng khung 1 = 75 -> kẹp về 60
    ['b1', 55], // tổng 2 khung = 115 -> kẹp tổng về 100
  ]);
  assert.equal(computeVersionTotalScore(version, map), 100);

  // ConductScoresService.getDashboard đồng bộ yêu cầu verificationNote không rỗng
  const scoresService = new ConductScoresService(
    {
      rubricVersion: {
        findFirst: async () => ({
          id: 'rv-1',
          version: 1,
          categories: [{ code: 'I', name: 'Khung I', maxScore: 20, criteria: [{ id: 'c1', code: '1', maxScore: 6 }] }],
        }),
      },
      term: { findUnique: async () => ({ id: 'term-legacy', status: 'ACTIVE', workflowEnabled: false }) },
      criterionAssessment: {
        findMany: async () => [
          { criterionId: 'c1', status: 'FINALIZED', officialScore: 6, verificationNote: '   ' },
        ],
      },
      evidence: { findMany: async () => [] },
    },
    {},
  );
  const dash = await scoresService.getDashboard('stu-1', 'term-legacy', true);
  assert.equal(dash.officialScore, null, 'Thiếu verificationNote hợp lệ thì chưa được coi là hoàn tất');
  assert.equal(dash.status, 'IN_PROGRESS');

  // Khử trùng activity:<id> khi SV nộp minh chứng gắn đúng activityId đã điểm danh CONFIRMED
  const aggTx = {
    criterion: {
      findUniqueOrThrow: async () => ({
        id: 'crit-9',
        code: '9',
        maxScore: 10,
        scoringConfig: getDutCriterion('9').scoringConfig,
        rolesScore: null,
      }),
    },
    activityParticipant: {
      findMany: async () => [{ id: 'ap-1', activityId: 'act-1', formRole: 'PARTICIPANT' }],
    },
    criterionAssessment: {
      findUnique: async () => ({ id: 'ca-9', verifiedData: null }),
    },
    evidence: {
      findMany: async () => [
        { id: 'ev-dup', activityId: 'act-1', declaredRole: 'PARTICIPANT', status: 'APPROVED' },
      ],
    },
  };
  const agg = await aggregateStudentActivitySources(aggTx, {
    studentId: 'stu-1',
    termId: 'term-1',
    criterionId: 'crit-9',
  });
  assert.equal(agg.verifiedDataUpdates.verifiedActivityCount, 1);
  assert.equal(agg.evaluation.suggestedScore, 5);
});

test('6. revokeBatch(ACADEMIC) blocks handoff.status === EXCLUDED and ADMIN confirm sets facultyId = null', async () => {
  let createdBatchData = null;
  const tx = {
    $queryRaw: async () => [{ id: 'term-1' }],
    term: {
      findUnique: async () => ({
        id: 'term-1',
        status: 'ACTIVE',
        workflowEnabled: true,
        evidenceBasisWorkflowEnabled: true,
      }),
      findUniqueOrThrow: async () => ({
        id: 'term-1',
        status: 'ACTIVE',
        workflowEnabled: true,
        evidenceBasisWorkflowEnabled: true,
      }),
    },
    auditLog: { findFirst: async () => null, create: async () => ({}) },
    importBatch: {
      findUnique: async () => null,
      findUniqueOrThrow: async () => ({ id: 'batch-1', termId: 'term-1', type: 'ACADEMIC', status: 'ACTIVE' }),
      create: async ({ data }) => {
        createdBatchData = data;
        return { id: 'batch-new', ...data };
      },
      update: async () => ({}),
    },
    academicGrounding: {
      findMany: async () => [
        {
          id: 'ag-1',
          batchId: 'batch-1',
          termId: 'term-1',
          studentId: 'stu-excluded',
          criterionCode: '1',
          status: 'ACTIVE',
          student: { id: 'stu-excluded', studentCode: '102210099', fullName: 'Trần B' },
        },
      ],
      createMany: async () => ({ count: 1 }),
    },
    clubLeadershipGrounding: { findMany: async () => [], createMany: async () => ({ count: 1 }) },
    assessmentHandoff: {
      findMany: async () => [
        {
          studentId: 'stu-excluded',
          termId: 'term-1',
          facultyId: 'fac-1',
          status: 'EXCLUDED',
          student: { studentCode: '102210099', fullName: 'Trần B' },
        },
      ],
    },
    assessmentPublication: { findMany: async () => [], count: async () => 0 },
    criterion: { findFirst: async () => null },
    criterionAssessment: { findFirst: async () => null, findMany: async () => [] },
    rubricVersion: {
      findFirst: async () => ({
        id: 'rv-1',
        criteria: [{ id: 'c4', code: '4', maxScore: 3, scoringConfig: getDutCriterion('4').scoringConfig }],
      }),
    },
    user: {
      findMany: async () => [{ id: 'stu-1', studentCode: '102210001', role: 'STUDENT', class: { facultyId: 'fac-1' } }],
    },
  };

  const prisma = {
    importBatch: {
      findUniqueOrThrow: async () => ({
        id: 'batch-1',
        termId: 'term-1',
        facultyId: null,
        type: 'ACADEMIC',
        status: 'ACTIVE',
        importedBy: { role: 'ADMIN' },
      }),
      findUnique: async () => null,
    },
    term: {
      findUnique: async () => ({
        id: 'term-1',
        status: 'ACTIVE',
        workflowEnabled: true,
        evidenceBasisWorkflowEnabled: true,
      }),
    },
    rubricVersion: tx.rubricVersion,
    $transaction: async (fn) => fn(tx),
  };

  const workflow = { assertReviewWindow: async () => {} };
  const assessments = { syncStudentGrounding: async () => {} };
  const activities = {};
  const service = new GroundingImportService(prisma, workflow, activities, assessments);

  // revokeBatch(ACADEMIC) phải chặn EXCLUDED
  await assert.rejects(
    () => service.revokeBatch({ id: 'admin-1', role: 'ADMIN' }, 'batch-1', 'Thu hồi thử'),
    (err) => {
      const blockers = err?.response?.blockers || [];
      return blockers.some((b) => String(b).includes('EXCLUDED'));
    },
  );

  // ADMIN confirm Excel không gán bừa tx.faculty.findFirst(), mà gán facultyId = null
  tx.assessmentHandoff.findMany = async () => [{ studentId: 'stu-1', termId: 'term-1', facultyId: 'fac-1', status: 'WORKING' }];
  await service.confirm(
    { id: 'admin-1', role: 'ADMIN' },
    {
      termId: 'term-1',
      previewTermId: 'term-1',
      type: 'CLUB_LEADERSHIP',
      source: 'CLB_ToanTruong.xlsx',
      rows: [{ studentCode: '102210001', criterionCode: '4', organizationName: 'CLB Tin học', roleTitle: 'Thành viên' }],
    },
  );
  assert.ok(createdBatchData);
  assert.equal(createdBatchData.facultyId, null);
});
