import { describe, expect, it } from 'vitest';
import { computeStudentEstimatedScores } from './studentEstimatedScore';
import type { Criterion, Evidence, RubricCategory } from '../types';

const TERM = {
  startDate: '2026-12-15T00:00:00.000Z',
  endDate: '2027-01-15T23:59:59.000Z',
};

function makeCriterion(overrides: Partial<Criterion> & { id: string; code: string; maxScore: number }): Criterion {
  return {
    name: `Tiêu chí ${overrides.code}`,
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<Evidence> & { id: string; criterionId: string }): Evidence {
  return {
    studentId: 'sv-1',
    termId: 'term-2026-1',
    evidenceType: 'GIAY_CHUNG_NHAN',
    status: 'DRAFT',
    declaredRole: 'PARTICIPANT',
    participationDate: '2026-12-20T00:00:00.000Z',
    files: [
      {
        id: `f-${overrides.id}`,
        fileUrl: 'local-evidence/test.png',
        fileType: 'image/png',
        fileName: 'test.png',
      },
    ],
    ...overrides,
  };
}

describe('computeStudentEstimatedScores', () => {
  it('(a) TC9: 1 HĐ xác nhận + 1 minh chứng nháp cổ vũ -> dự kiến 6đ (không phải 7.5đ)', () => {
    const tc9 = makeCriterion({
      id: 'c-9',
      code: '9',
      maxScore: 10,
      scoringConfig: {
        kind: 'activity_threshold',
        cheerleaderMultiplier: 0.5,
        tiers: [
          { min: 1, score: 5 },
          { min: 2, score: 7 },
          { min: 3, score: 10 },
        ],
      },
      confirmedActivities: [
        { id: 'act-1', name: 'Hội thao Khoa', organizer: 'Khoa CNTT', formRole: 'PARTICIPANT' },
      ],
      assessment: { id: 'a-9', selfScore: 5, suggestedScore: 5, status: 'READY_FOR_REVIEW' },
    });
    const categories: RubricCategory[] = [
      { key: 'III', name: 'Khung III', maxScore: 20, position: 3, criteria: [tc9] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-cheer',
        criterionId: 'c-9',
        declaredRole: 'CHEERLEADER',
        participationDate: '2026-12-22T00:00:00.000Z',
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-9'].confirmedSuggestedScore).toBe(5);
    expect(res.byCriterionId['c-9'].estimatedScore).toBe(6);
    expect(res.byCriterionId['c-9'].deltaFromConfirmed).toBe(1);
    expect(res.byCriterionId['c-9'].validDraftCount).toBe(1);
    // (e) Không ghi đè vào assessment.suggestedScore
    expect(tc9.assessment?.suggestedScore).toBe(5);
  });

  it('(b) minh chứng gắn trùng activityId với hoạt động đã xác nhận không bị cộng đôi', () => {
    const tc10 = makeCriterion({
      id: 'c-10',
      code: '10',
      maxScore: 10,
      scoringConfig: {
        kind: 'activity_threshold',
        tiers: [
          { min: 1, score: 4 },
          { min: 2, score: 7 },
          { min: 3, score: 10 },
        ],
      },
      confirmedActivities: [
        { id: 'act-blood', name: 'Hiến máu', organizer: 'Đoàn trường', formRole: 'PARTICIPANT' },
      ],
      assessment: { id: 'a-10', selfScore: 4, suggestedScore: 4, status: 'READY_FOR_REVIEW' },
    });
    const categories: RubricCategory[] = [
      { key: 'III', name: 'Khung III', maxScore: 20, position: 3, criteria: [tc10] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-dup-act',
        criterionId: 'c-10',
        activityId: 'act-blood',
        declaredRole: 'PARTICIPANT',
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-10'].estimatedScore).toBe(4);
    expect(res.byCriterionId['c-10'].deltaFromConfirmed).toBe(0);
    expect(res.byCriterionId['c-10'].duplicateActivityCount).toBe(1);
  });

  it('(c) minh chứng sai học kỳ -> 0đ và đánh dấu outOfTermCount', () => {
    const tc12 = makeCriterion({
      id: 'c-12',
      code: '12',
      maxScore: 10,
      scoringConfig: {
        kind: 'community_activity_tier',
        tiers: [
          { minCount: 1, minPoints: 2, score: 4 },
          { minCount: 2, minPoints: 4, score: 7 },
          { minCount: 3, minPoints: 6, score: 10 },
        ],
      },
      assessment: { id: 'a-12', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const categories: RubricCategory[] = [
      { key: 'IV', name: 'Khung IV', maxScore: 25, position: 4, criteria: [tc12] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-old',
        criterionId: 'c-12',
        participationDate: '2025-07-15T00:00:00.000Z',
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-12'].estimatedScore).toBe(0);
    expect(res.byCriterionId['c-12'].outOfTermCount).toBe(1);
    expect(res.byCriterionId['c-12'].validDraftCount).toBe(0);
    expect(res.totalOutOfTermCount).toBe(1);
    expect(tc12.assessment?.suggestedScore).toBeNull();
  });

  it('(d) minh chứng nháp chưa có file không được cộng điểm', () => {
    const tc5 = makeCriterion({
      id: 'c-5',
      code: '5',
      maxScore: 3,
      scoringConfig: {
        kind: 'award_tier',
        scores: { NONE: 0, PARTICIPATED: 2, CONSOLATION_OR_HIGHER: 3 },
      },
      assessment: { id: 'a-5', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const categories: RubricCategory[] = [
      { key: 'I', name: 'Khung I', maxScore: 20, position: 1, criteria: [tc5] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-no-file',
        criterionId: 'c-5',
        declaredRole: 'CONSOLATION_OR_HIGHER',
        files: [],
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-5'].estimatedScore).toBeNull();
    expect(res.byCriterionId['c-5'].missingFileCount).toBe(1);
    expect(res.byCriterionId['c-5'].validDraftCount).toBe(0);
  });

  it('(e) TC15 đối chiếu TC14 & kẹp trần theo Khung và tổng <= 100đ, không mutate input', () => {
    const tc14 = makeCriterion({
      id: 'c-14',
      code: '14',
      maxScore: 4,
      scoringConfig: { kind: 'verified_boolean', passScore: 4 },
      assessment: { id: 'a-14', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const tc15 = makeCriterion({
      id: 'c-15',
      code: '15',
      maxScore: 3,
      scoringConfig: { kind: 'verified_boolean', passScore: 3 },
      assessment: { id: 'a-15', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const tc16 = makeCriterion({
      id: 'c-16',
      code: '16',
      maxScore: 3,
      scoringConfig: { kind: 'verified_boolean', passScore: 3 },
      assessment: { id: 'a-16', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const categories: RubricCategory[] = [
      { key: 'V', name: 'Khung V', maxScore: 10, position: 5, criteria: [tc14, tc15, tc16] },
    ];
    const evidences = [
      makeEvidence({ id: 'ev-15', criterionId: 'c-15' }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-15'].estimatedScore).toBe(3);
    expect(res.byCriterionId['c-15'].warning).toContain('TC14');
    expect(res.categoryTotals['V']).toBe(3);
    expect(tc15.assessment?.suggestedScore).toBeNull();
  });

  it('(f) minh chứng bị AI 6 tầng đánh RED/INVALID -> 0đ, không cộng vào điểm dự kiến', () => {
    const tc5 = makeCriterion({
      id: 'c-5',
      code: '5',
      maxScore: 3,
      scoringConfig: {
        kind: 'award_tier',
        scores: { NONE: 0, PARTICIPATED: 2, CONSOLATION_OR_HIGHER: 3 },
      },
      assessment: { id: 'a-5', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const categories: RubricCategory[] = [
      { key: 'I', name: 'Khung I', maxScore: 20, position: 1, criteria: [tc5] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-red',
        criterionId: 'c-5',
        declaredRole: 'CONSOLATION_OR_HIGHER',
        aiProcessingJobs: [
          {
            id: 'j-1',
            status: 'COMPLETED',
            attempts: 1,
            createdAt: '2026-12-30T00:00:00.000Z',
            pipelineRuns: [{ id: 'r-1', status: 'COMPLETED', output: { tier: 'RED', confidenceScore: 50 } }],
          } as any,
        ],
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-5'].estimatedScore).toBe(0);
    expect(res.byCriterionId['c-5'].aiRejectedCount).toBe(1);
    expect(res.byEvidenceId['ev-red'].status).toBe('AI_REJECTED');
  });

  it('(g) minh chứng đang chạy AI (PROCESSING/QUEUED) -> chưa cộng điểm, báo AI_PROCESSING', () => {
    const tc12 = makeCriterion({
      id: 'c-12',
      code: '12',
      maxScore: 10,
      scoringConfig: {
        kind: 'community_activity_tier',
        tiers: [{ minCount: 1, minPoints: 2, score: 4 }],
      },
      assessment: { id: 'a-12', selfScore: 0, suggestedScore: null, status: 'NEEDS_VERIFICATION' },
    });
    const categories: RubricCategory[] = [
      { key: 'IV', name: 'Khung IV', maxScore: 25, position: 4, criteria: [tc12] },
    ];
    const evidences = [
      makeEvidence({
        id: 'ev-proc',
        criterionId: 'c-12',
        aiProcessingJobs: [
          { id: 'j-2', status: 'PROCESSING', attempts: 1, createdAt: '2026-12-30T00:00:00.000Z' } as any,
        ],
      }),
    ];

    const res = computeStudentEstimatedScores({ categories, evidences, term: TERM });
    expect(res.byCriterionId['c-12'].estimatedScore).toBeNull();
    expect(res.byCriterionId['c-12'].aiProcessingCount).toBe(1);
    expect(res.byEvidenceId['ev-proc'].status).toBe('AI_PROCESSING');
  });
});
