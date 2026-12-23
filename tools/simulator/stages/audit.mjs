import path from 'node:path';
import { createRequire } from 'node:module';
import { BACKEND_DIR } from '../lib/config.mjs';
import { stats } from '../lib/http.mjs';
import { check } from '../lib/report.mjs';
import { asList } from '../lib/util.mjs';

const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));

export async function runAudit(ctx) {
  const { admin, term, staffs, students, tc3Samples, until } = ctx;
  const cnttStaff = staffs.find((s) => s.facultyCode === 'CNTT');
  const dienStu = students.find((s) => s.facultyCode === 'DIEN');

  // 1. Bắt buộc HTTP 5xx = 0
  check('Kiểm toán · Độ ổn định', 'Tổng lỗi HTTP 5xx / lỗi mạng bắt buộc = 0', stats.serverErrors.length === 0, `serverErrors=${stats.serverErrors.length}`);

  // 2. IDOR xuyên Khoa: STAFF Khoa CNTT truy cập/thao tác SV Khoa DIEN -> chặn 403/404
  if (cnttStaff && dienStu) {
    const r1 = await cnttStaff.api.get(`/assessments/students/${dienStu.id}`, { query: { termId: term.id } });
    const r2 = await cnttStaff.api.get(`/scores/${dienStu.id}`, { query: { termId: term.id } });
    const s3 = ctx.clubIdorStatus ?? 0;
    const blocked = [r1.status, r2.status, s3].every((st) => st === 403 || st === 404);
    check('Kiểm toán · IDOR xuyên Khoa', 'STAFF Khoa A bị chặn (403/404) khi xem điểm hoặc thêm CLB cho SV Khoa B', blocked, `statuses=${[r1.status, r2.status, s3].join(',')}`);
  }

  // 3. Chống trộn TC4 vs TC14: GET /grounding-import/clubs (ADMIN) không chứa bản ghi TC14
  const clubsRes = await admin.get('/grounding-import/clubs', { query: { termId: term.id } });
  const clubRows = asList(clubsRes);
  const hasTc14InClubs = clubRows.some((r) => String(r.criterionCode) === '14');
  check('Kiểm toán · Phân vai TC4 vs TC14', 'GET /grounding-import/clubs (ADMIN) không chứa bản ghi TC14 (Ban cán sự lớp)', clubsRes.ok && !hasTc14InClubs, `count=${clubRows.length}`);

  // 4. Chống lộ dữ liệu nội bộ AI & cán bộ cho STUDENT
  const redItem = ctx.evidences?.find((e) => e.scenario === 'RED') || ctx.evidences?.[0];
  let evidenceSanitized = true;
  if (redItem) {
    const evDetail = await redItem.student.api.get(`/evidence/${redItem.evidence.id}`);
    const d = evDetail.data || {};
    if ((d.anomalyFlags?.length || 0) > 0 || d.pipelineRuns != null || d.forensicCheck != null) evidenceSanitized = false;
  }
  const dash = await students[0].api.get('/scores/dashboard', { query: { termId: term.id } });
  const dashJson = JSON.stringify(dash.data || {});
  const dashSanitized = !dashJson.includes('"verificationNote"') && !dashJson.includes('"verifiedData"') && !dashJson.includes('"finalReviewerId"');
  check('Kiểm toán · Bảo mật dữ liệu SV', 'GET /evidence/:id (RED) ẩn anomalyFlags/pipelineRuns và /scores/dashboard ẩn verificationNote/verifiedData/finalReviewerId', evidenceSanitized && dashSanitized, `ev=${evidenceSanitized}, dash=${dashSanitized}`);

  // 5. Kiểm chứng công thức ĐHBK (live API + rubric-scoring.js)
  if (tc3Samples?.belowNoWarn && tc3Samples?.belowWithWarn) {
    const a1 = await tc3Samples.belowNoWarn.api.get('/assessments/me', { query: { termId: term.id } });
    const a2 = await tc3Samples.belowWithWarn.api.get('/assessments/me', { query: { termId: term.id } });
    const getTc3 = (res) => (res.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '3')?.assessment?.suggestedScore;
    const s1 = getTc3(a1);
    const s2 = getTc3(a2);
    check('Kiểm toán · Công thức ĐHBK', 'TC3 (live API): (yếu, không cảnh báo) ≠ 0đ và (yếu, có cảnh báo) = 0đ', s1 !== null && s1 !== undefined && s1 > 0 && s2 === 0, `noWarn=${s1}, withWarn=${s2}`);
  }

  const { evaluateRubricCriterion } = backendRequire(path.join(BACKEND_DIR, 'dist', 'criteria', 'rubric-scoring.js'));
  const c9 = ctx.criteriaByCode.get('9');
  const r9_1p1c = evaluateRubricCriterion(c9.maxScore, c9.scoringConfig, { verifiedActivityCount: 2, cheerleaderActivityCount: 1 }).suggestedScore;
  const r9_2p = evaluateRubricCriterion(c9.maxScore, c9.scoringConfig, { verifiedActivityCount: 2, cheerleaderActivityCount: 0 }).suggestedScore;
  const r9_0p1c = evaluateRubricCriterion(c9.maxScore, c9.scoringConfig, { verifiedActivityCount: 1, cheerleaderActivityCount: 1 }).suggestedScore;
  check('Kiểm toán · Công thức ĐHBK', 'TC9: (1P+1C)=6đ < (2P)=7đ và (0P+1C)=2.5đ', r9_1p1c === 6 && r9_2p === 7 && r9_0p1c === 2.5, `1P1C=${r9_1p1c}, 2P=${r9_2p}, 0P1C=${r9_0p1c}`);

  const c12 = ctx.criteriaByCode.get('12');
  const r12_0 = evaluateRubricCriterion(c12.maxScore, c12.scoringConfig, { verifiedActivityCount: 1, convertedCommunityPoints: 4 }).suggestedScore;
  const r12_5 = evaluateRubricCriterion(c12.maxScore, c12.scoringConfig, { verifiedActivityCount: 1, convertedCommunityPoints: 5 }).suggestedScore;
  const r12_7 = evaluateRubricCriterion(c12.maxScore, c12.scoringConfig, { verifiedActivityCount: 2, convertedCommunityPoints: 10 }).suggestedScore;
  const r12_10 = evaluateRubricCriterion(c12.maxScore, c12.scoringConfig, { verifiedActivityCount: 3, convertedCommunityPoints: 15 }).suggestedScore;
  check('Kiểm toán · Công thức ĐHBK', 'TC12: (1,4đ)=0 · (1,5đ)=5 · (2,10đ)=7 · (3,15đ)=10', r12_0 === 0 && r12_5 === 5 && r12_7 === 7 && r12_10 === 10);

  if (until === 'full') {
    const rep = await admin.get('/reports/results', { query: { termId: term.id, pageSize: 100 } });
    const rows = asList(rep);
    const validRange = rows.every((r) => r.totalScore == null || (Number(r.totalScore) >= 0 && Number(r.totalScore) <= 100));
    check('Kiểm toán · Công thức ĐHBK', 'Mọi điểm tổng công bố nằm trong [0, 100]', rows.length > 0 && validRange, `rows=${rows.length}`);
  }

  // 6. Kiểm chứng Thông báo (Notification) trên 3 vai trò
  const seenTypes = new Set();
  const collectNotifs = async (api) => {
    const res = await api.get('/notifications', { query: { pageSize: 100 } });
    for (const n of res.data?.items || []) seenTypes.add(n.type);
  };
  await collectNotifs(admin);
  for (const s of staffs) await collectNotifs(s.api);
  for (const stu of students) await collectNotifs(stu.api);

  const expected = until === 'full'
    ? ['TERM_ACTIVATED', 'PROFILE_DATA_ISSUE_REPORTED', 'ATTENDANCE_CONFIRMED', 'ATTENDANCE_REVOKED', 'AI_JOB_FAILED', 'DEADLINE_EXTENDED', 'EVIDENCE_SUPPLEMENTED', 'FACULTY_RESUBMITTED', 'APPEAL', 'RESULT_PUBLISHED']
    : ['TERM_ACTIVATED', 'PROFILE_DATA_ISSUE_REPORTED', 'ATTENDANCE_CONFIRMED', 'ATTENDANCE_REVOKED'];
  const missing = expected.filter((prefix) => ![...seenTypes].some((t) => String(t).includes(prefix)));
  check('Kiểm toán · Thông báo', `Phủ đủ các loại Notification (${expected.join(', ')})`, missing.length === 0, missing.length ? `thiếu: ${missing.join(', ')}` : '');

  // 7. Kiểm chứng quick-approve (preview + chặn correctionOnly/CLOSED)
  const qaQueuePreview = await staffs[0].api.get('/reviews/quick-approve/preview', { query: { termId: term.id } });
  const qaStuPreview = await staffs[0].api.get(`/assessments/students/${students[0].id}/${term.id}/quick-approve/preview`);
  let qaBlockedOk = true;
  if (until === 'full') {
    const qaClosedPost = await staffs[0].api.post('/reviews/quick-approve', { termId: term.id });
    const reopened = await admin.post(`/terms/${term.id}/reopen`, { reason: 'SIM kiểm toán quick-approve khi correctionOnly' });
    const qaCorrPost = await staffs[0].api.post('/reviews/quick-approve', { termId: term.id });
    await admin.post(`/evaluation-workflow/${term.id}/close`, {});
    qaBlockedOk = !qaClosedPost.ok && reopened.ok && !qaCorrPost.ok;
  }
  check(
    'Kiểm toán · Quick-Approve',
    'Endpoint preview quick-approve không 5xx và POST bị chặn khi CLOSED / correctionOnly',
    qaQueuePreview.status < 500 && qaStuPreview.status < 500 && qaBlockedOk,
    `queuePreview=${qaQueuePreview.status}, stuPreview=${qaStuPreview.status}, blockedOk=${qaBlockedOk}`,
  );

  // 8. Kiểm chứng GET /grounding-import/batches/:id trả mảng chi tiết khác rỗng
  const batchesRes = await admin.get('/grounding-import/batches', { query: { termId: term.id, pageSize: 50 } });
  const batches = batchesRes.data?.items || batchesRes.data || [];
  const checkedTypes = [];
  let batchDetailOk = Array.isArray(batches) && batches.length > 0;
  for (const type of ['ACADEMIC', 'CLUB_LEADERSHIP', 'ACTIVITY']) {
    const b = batches.find((x) => x.type === type);
    if (!b) continue;
    checkedTypes.push(type);
    const det = await admin.get(`/grounding-import/batches/${b.id}`);
    const list = type === 'ACADEMIC'
      ? det.data?.academicGroundings
      : type === 'CLUB_LEADERSHIP'
        ? det.data?.clubLeadershipGroundings
        : det.data?.activityParticipants;
    if (!det.ok || !Array.isArray(list) || list.length === 0) {
      batchDetailOk = false;
    }
  }
  check(
    'Kiểm toán · Batch Details',
    'GET /grounding-import/batches/:id trả mảng chi tiết khác rỗng',
    batchDetailOk && checkedTypes.length > 0,
    `types=${checkedTypes.join(',')}`,
  );

  // 9. Kiểm chứng Appeal(ACCEPTED) tự mở lại minh chứng REJECTED
  if (until === 'full' && ctx.rejectedEvidenceItem?.evidence?.id) {
    const evAfter = await admin.get(`/evidence/${ctx.rejectedEvidenceItem.evidence.id}`);
    const reopenedStatus = evAfter.data?.status;
    check(
      'Kiểm toán · Appeal mở lại REJECTED',
      'Minh chứng REJECTED sau khi Appeal ACCEPTED không còn kẹt ở trạng thái REJECTED',
      evAfter.ok && reopenedStatus !== 'REJECTED',
      `status=${reopenedStatus}`,
    );
  }
}
