const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json') });

const { syncEvidenceBackedCriterion } = require('../src/criteria/evidence-criterion-sync');

function createTxMock({
  code,
  maxScore,
  scoringConfig,
  evidences = [],
  clubGrounding = null,
  tc14Club = null,
  tc14Assessment = null,
  initialStatus = 'NEEDS_VERIFICATION',
  initialVerifiedData = null,
}) {
  let updatedData = null;
  const tx = {
    criterionAssessment: {
      findUnique: async () => ({
        id: 'ca-1',
        status: initialStatus,
        criterionId: `crit-${code}`,
        verifiedData: initialVerifiedData,
        criterion: { id: `crit-${code}`, code, maxScore, scoringConfig },
      }),
      findFirst: async () => tc14Assessment,
      update: async ({ data }) => {
        updatedData = data;
        return { id: 'ca-1', ...data };
      },
    },
    assessmentPublication: { count: async () => 0 },
    evidence: {
      findMany: async () => evidences,
    },
    clubLeadershipGrounding: {
      findFirst: async ({ where }) => {
        if (where?.criterionCode === '14') return tc14Club;
        return clubGrounding;
      },
    },
  };
  return { tx, getUpdated: () => updatedData };
}

test('Case 1: SV có TC14 + duyệt APPROVED minh chứng TC15/TC16 -> tự ra suggestedScore = 3đ (READY_FOR_REVIEW)', async () => {
  for (const [code, awardKey, roleKey] of [
    ['15', 'awardEvidence', 'excellentDutyConfirmation'],
    ['16', 'institutionAwardEvidence', 'leadershipRole'],
  ]) {
    const reqKeys = code === '15' ? ['excellentDutyConfirmation', 'awardEvidence'] : ['leadershipRole', 'institutionAwardEvidence'];
    const { tx, getUpdated } = createTxMock({
      code,
      maxScore: 3,
      scoringConfig: { kind: 'verified_boolean', requiredData: reqKeys, passScore: 3 },
      evidences: [{ id: 'ev-1', status: 'APPROVED' }],
      tc14Club: { id: 'clg-14' },
    });

    const handled = await syncEvidenceBackedCriterion(tx, {
      studentId: 'stu-1',
      termId: 'term-1',
      criterionAssessmentId: 'ca-1',
    });

    assert.equal(handled, true);
    const updated = getUpdated();
    assert.equal(updated.status, 'READY_FOR_REVIEW');
    assert.equal(updated.suggestedScore, 3);
    assert.equal(updated.verifiedData[awardKey], true);
    assert.equal(updated.verifiedData[roleKey], true);
    assert.match(updated.suggestionReason, /TC14/);
  }
});

test('Case 2: SV KHÔNG có TC14 + duyệt APPROVED minh chứng TC15/TC16 -> vế giấy khen true nhưng dừng NEEDS_VERIFICATION kèm cảnh báo', async () => {
  for (const [code, awardKey, roleKey] of [
    ['15', 'awardEvidence', 'excellentDutyConfirmation'],
    ['16', 'institutionAwardEvidence', 'leadershipRole'],
  ]) {
    const reqKeys = code === '15' ? ['excellentDutyConfirmation', 'awardEvidence'] : ['leadershipRole', 'institutionAwardEvidence'];
    const { tx, getUpdated } = createTxMock({
      code,
      maxScore: 3,
      scoringConfig: { kind: 'verified_boolean', requiredData: reqKeys, passScore: 3 },
      evidences: [{ id: 'ev-1', status: 'APPROVED' }],
      tc14Club: null,
      tc14Assessment: null,
    });

    const handled = await syncEvidenceBackedCriterion(tx, {
      studentId: 'stu-1',
      termId: 'term-1',
      criterionAssessmentId: 'ca-1',
    });

    assert.equal(handled, true);
    const updated = getUpdated();
    assert.equal(updated.status, 'NEEDS_VERIFICATION');
    assert.equal(updated.suggestedScore, null);
    assert.equal(updated.verifiedData[awardKey], true);
    assert.equal(updated.verifiedData[roleKey], undefined);
    assert.match(updated.suggestionReason, /TC14/);
  }
});

test('Case 3: Duyệt REJECTED minh chứng duy nhất ở TC15/TC16 -> tự gợi ý 0đ (READY_FOR_REVIEW)', async () => {
  for (const [code, awardKey] of [
    ['15', 'awardEvidence'],
    ['16', 'institutionAwardEvidence'],
  ]) {
    const reqKeys = code === '15' ? ['excellentDutyConfirmation', 'awardEvidence'] : ['leadershipRole', 'institutionAwardEvidence'];
    const { tx, getUpdated } = createTxMock({
      code,
      maxScore: 3,
      scoringConfig: { kind: 'verified_boolean', requiredData: reqKeys, passScore: 3 },
      evidences: [{ id: 'ev-1', status: 'REJECTED' }],
    });

    const handled = await syncEvidenceBackedCriterion(tx, {
      studentId: 'stu-1',
      termId: 'term-1',
      criterionAssessmentId: 'ca-1',
    });

    assert.equal(handled, true);
    const updated = getUpdated();
    assert.equal(updated.status, 'READY_FOR_REVIEW');
    assert.equal(updated.suggestedScore, 0);
    assert.equal(updated.verifiedData[awardKey], false);
    assert.match(updated.suggestionReason, /0đ/);
  }
});

test('Case 4: Duyệt APPROVED minh chứng ở TC4 -> tự gợi ý 3đ (READY_FOR_REVIEW)', async () => {
  const { tx, getUpdated } = createTxMock({
    code: '4',
    maxScore: 3,
    scoringConfig: { kind: 'verified_boolean', requiredData: ['eligibleMembership'], passScore: 3 },
    evidences: [{ id: 'ev-4', status: 'APPROVED' }],
  });

  const handled = await syncEvidenceBackedCriterion(tx, {
    studentId: 'stu-1',
    termId: 'term-1',
    criterionAssessmentId: 'ca-1',
  });

  assert.equal(handled, true);
  const updated = getUpdated();
  assert.equal(updated.status, 'READY_FOR_REVIEW');
  assert.equal(updated.suggestedScore, 3);
  assert.equal(updated.verifiedData.eligibleMembership, true);
});
