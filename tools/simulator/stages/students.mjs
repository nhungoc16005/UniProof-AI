import { check } from '../lib/report.mjs';
import { asList, days, iso, pngDataUrl, pool, waitFor } from '../lib/util.mjs';

function scenarioForIndex(i, total) {
  const pct = (i / Math.max(1, total)) * 100;
  if (pct < 40) return 'GREEN';
  if (pct < 52) return 'YELLOW';
  if (pct < 62) return 'RED';
  if (pct < 70) return 'DUP';
  if (pct < 75) return 'SLOW';
  if (pct < 80) return i % 2 === 0 ? 'TIMEOUT' : 'ERROR';
  if (pct < 85) return 'MULTI_OR_AWARD';
  if (pct < 95) return 'NOT_SUBMITTED';
  return 'DRAFT';
}

function fileNameFor(scenario, idx) {
  switch (scenario) {
    case 'GREEN': return `mock_green_${idx}.png`;
    case 'YELLOW': return `mock_yellow_${idx}.png`;
    case 'RED': return `mock_red_${idx}.png`;
    case 'DUP': return `mock_dup_${idx}.png`;
    case 'SLOW': return `mock_slow_${idx}.png`;
    case 'TIMEOUT': return `mock_timeout_${idx}.png`;
    case 'ERROR': return `mock_error_${idx}.png`;
    case 'MULTI_OR_AWARD': return `mock_green_award_${idx}.png`;
    default: return `mock_green_draft_${idx}.png`;
  }
}

export async function runStudents(ctx) {
  const { admin, term, students, cleanStudents, criteriaByCode, concurrency } = ctx;
  const cleanIds = new Set(cleanStudents.map((s) => s.id));
  const tc8 = criteriaByCode.get('8');
  const tc9 = criteriaByCode.get('9');
  const tc15 = criteriaByCode.get('15');
  const tc1 = criteriaByCode.get('1');

  ctx.studentBuckets = {
    green: [], yellow: [], red: [], dup: [], slow: [], timeout: [], error: [],
    multi: [], notSubmitted: [], draft: [], clean: cleanStudents,
  };
  ctx.evidences = []; // { student, evidence, scenario }

  // 1. Kiểm tra cạnh biên trên students[0]: preflight, chặn AUTO_SYNC, chống giả mạo initialInspection, gắn activityId
  const s0 = students[0];
  const preflight = await s0.api.get('/assessments/me/preflight', { query: { termId: term.id } });
  check('SV · Cạnh biên', 'GET /assessments/me/preflight trả trạng thái hợp lệ trước khi nộp', preflight.ok);

  const blockAutoSync = await s0.api.post('/evidence', {
    termId: term.id,
    criterionId: tc1.id,
    declaredActivityName: 'Thử nộp vào mục AUTO_SYNC TC1',
    evidenceType: 'GIAY_XAC_NHAN',
    draft: true,
  });
  check('SV · Cạnh biên', 'Chặn nộp minh chứng vào tiêu chí AUTO_SYNC (TC1 -> 400)', blockAutoSync.status === 400);

  // Thử giả mạo initialInspection trên uploadDraftFile -> BE phải bỏ qua
  const link = ctx.confirmedActivityLink;
  const spoofCriterionId = link && link.studentId === s0.id
    ? (criteriaByCode.get(link.criterionCode)?.id || tc9.id)
    : tc9.id;
  const spoofEv = await s0.api.post('/evidence', {
    termId: term.id,
    criterionId: spoofCriterionId,
    ...(link && link.studentId === s0.id ? { activityId: link.activityId } : {}),
    declaredActivityName: '[SIM] Minh chứng test chống giả mạo initialInspection',
    declaredRole: 'THAM_GIA_CHINH',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: iso(Date.now() - days(2)),
    draft: true,
  });
  let spoofIgnored = false;
  if (spoofEv.ok) {
    await s0.api.post(`/evidence/${spoofEv.data.id}/files/upload`, {
      fileName: 'mock_red_spoof.png',
      fileType: 'image/png',
      fileData: pngDataUrl(`spoof-${s0.id}`),
      initialInspection: { tier: 'GREEN', aiConfidenceScore: 99, ocrExtraction: { studentCodeExtracted: s0.studentCode } },
    });
    const detailAfterUpload = await s0.api.get(`/evidence/${spoofEv.data.id}`);
    spoofIgnored = detailAfterUpload.ok
      && (detailAfterUpload.data?.aiSuggestions?.length || 0) === 0
      && (detailAfterUpload.data?.verificationResults?.length || 0) === 0;
    await s0.api.delete(`/evidence/${spoofEv.data.id}`);
  }
  check('SV · Bảo mật AI', 'BE bỏ qua dto.initialInspection giả từ client khi uploadDraftFile', spoofIgnored, `create=${spoofEv.status}`);

  // 2. Nộp minh chứng & chấm điểm song song cho N sinh viên
  let withdrawTested = false;
  await pool(students, concurrency, async (student, i) => {
    const isClean = cleanIds.has(student.id);
    const scenario = isClean ? 'CLEAN' : scenarioForIndex(i, students.length - cleanIds.size);
    if (scenario === 'CLEAN') {
      // SV sạch trơn vẫn tự chấm & nộp phiếu để test DEFAULT_PASS TC2/6/11
      const mine = await student.api.get('/assessments/me', { query: { termId: term.id } });
      const scores = [];
      for (const cat of mine.data?.categories || []) {
        for (const c of cat.criteria || []) {
          scores.push({ criterionId: c.id, score: ['2', '6', '11'].includes(c.code) ? c.maxScore : 0 });
        }
      }
      await student.api.post('/assessments/me/save', { scores }, { query: { termId: term.id } });
      await student.api.post('/assessments/me/submit', {}, { query: { termId: term.id } });
      return;
    }

    if (scenario === 'NOT_SUBMITTED') {
      ctx.studentBuckets.notSubmitted.push(student);
      return;
    }

    // Tự chấm các tiêu chí cơ bản (rải điểm các mức Xuất sắc / Tốt / Khá / TB / Yếu)
    const mine = await student.api.get('/assessments/me', { query: { termId: term.id } });
    const targetLevel = i % 5; // 0: cao -> 4: thấp
    const scores = [];
    for (const cat of mine.data?.categories || []) {
      for (const c of cat.criteria || []) {
        let s = Math.max(0, c.maxScore - targetLevel);
        if (['2', '6', '11'].includes(c.code)) s = c.maxScore;
        scores.push({ criterionId: c.id, score: Math.min(c.maxScore, s) });
      }
    }
    await student.api.post('/assessments/me/save', { scores }, { query: { termId: term.id } });

    if (scenario === 'DRAFT') {
      ctx.studentBuckets.draft.push(student);
      // Test rút & xóa nháp ở SV DRAFT đầu tiên
      if (!withdrawTested) {
        withdrawTested = true;
        const dEv = await student.api.post('/evidence', {
          termId: term.id, criterionId: tc8.id,
          declaredActivityName: '[SIM] Minh chứng nháp để test rút & xóa',
          evidenceType: 'GIAY_XAC_NHAN', draft: true,
        });
        if (dEv.ok) {
          await student.api.post(`/evidence/${dEv.data.id}/withdraw`, {});
          await student.api.delete(`/evidence/${dEv.data.id}`);
        }
      }
      return;
    }

    // Tạo minh chứng cho tiêu chí TC8 hoặc TC15 (MULTI_OR_AWARD)
    const useAward = scenario === 'MULTI_OR_AWARD';
    const criterion = useAward ? tc15 : tc8;
    const evRes = await student.api.post('/evidence', {
      termId: term.id,
      criterionId: criterion.id,
      declaredActivityName: `[SIM:${scenario}] Minh chứng ${student.studentCode}`,
      declaredRole: 'THAM_GIA_CHINH',
      evidenceType: useAward ? 'GIAY_KHEN' : 'GIAY_XAC_NHAN',
      participationDate: iso(Date.now() - days(4)),
      draft: true,
    });
    if (!evRes.ok) throw new Error(`Tạo minh chứng ${student.studentCode} thất bại: ${evRes.message}`);

    const fName = fileNameFor(scenario, i);
    // Dùng cùng tag cho DUP để sinh cùng SHA-256 giữa các SV DUP
    const imgTag = scenario === 'DUP' ? 'SHARED_DUP_IMAGE' : `${scenario}-${student.studentCode}`;
    const up = await student.api.post(`/evidence/${evRes.data.id}/files/upload`, {
      fileName: fName,
      fileType: 'image/png',
      fileData: pngDataUrl(imgTag),
    });
    if (!up.ok) throw new Error(`Upload tệp ${student.studentCode} thất bại: ${up.message}`);

    if (scenario === 'MULTI_OR_AWARD') {
      await student.api.post(`/evidence/${evRes.data.id}/files/upload`, {
        fileName: `mock_green_${i}_extra.png`,
        fileType: 'image/png',
        fileData: pngDataUrl(`extra-${student.studentCode}`),
      });
    }

    const sub = await student.api.post('/assessments/me/submit', {}, { query: { termId: term.id } });
    if (!sub.ok) throw new Error(`Nộp phiếu ${student.studentCode} thất bại: ${sub.message}`);

    const bucketKey = {
      GREEN: 'green', YELLOW: 'yellow', RED: 'red', DUP: 'dup',
      SLOW: 'slow', TIMEOUT: 'timeout', ERROR: 'error', MULTI_OR_AWARD: 'multi',
    }[scenario];
    if (bucketKey) ctx.studentBuckets[bucketKey].push(student);
    ctx.evidences.push({ student, evidence: evRes.data, scenario });
  });

  // 3. Test hết hạn & gia hạn SUBMISSION cho 1 SV DRAFT đầu tiên (nếu có) -> hết hạn bị chặn, gia hạn xong nộp được
  const expiredStudent = ctx.studentBuckets.draft[0];
  let expiredBlocked = false;
  let extendedAllowed = false;
  if (expiredStudent) {
    // Tạm lùi hạn nộp về quá khứ, test nộp -> 400/403, rồi gia hạn SUBMISSION cho SV đó, nộp lại -> 200/201, rồi khôi phục hạn gốc
    const origDeadline = term.submissionDeadline;
    await admin.patch(`/terms/${term.id}`, { submissionDeadline: iso(Date.now() - days(1)) });
    const tryBlocked = await expiredStudent.api.post('/assessments/me/submit', {}, { query: { termId: term.id } });
    expiredBlocked = !tryBlocked.ok && (tryBlocked.status === 400 || tryBlocked.status === 403);

    const ext = await admin.post('/deadline-extensions', {
      termId: term.id,
      targetType: 'STUDENT',
      targetId: expiredStudent.id,
      type: 'SUBMISSION',
      deadline: iso(Date.now() + days(10)),
      reason: 'SIM kiểm tra gia hạn SUBMISSION cho sinh viên quá hạn',
    });
    if (ext.ok) {
      const tryAfter = await expiredStudent.api.post('/assessments/me/submit', {}, { query: { termId: term.id } });
      extendedAllowed = tryAfter.ok;
      // Giữ lại ít nhất 1 SV DRAFT cho giai đoạn Exclude/Restore nếu có > 1 SV DRAFT
      await admin.delete(`/deadline-extensions/${ext.data.id}`);
    }
    await admin.patch(`/terms/${term.id}`, { submissionDeadline: origDeadline });
  }
  check('SV · Hạn nộp & Gia hạn', 'Hết hạn SUBMISSION bị chặn nộp; có gia hạn SUBMISSION thì nộp được', expiredStudent ? (expiredBlocked && extendedAllowed) : true);

  // 4. Poll GET /ai-jobs cho tới khi worker AI_MODE=MOCK xử lý xong hết (không còn QUEUED / PROCESSING)
  await waitFor(async () => {
    const q = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'QUEUED', pageSize: 100 } });
    const p = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'PROCESSING', pageSize: 100 } });
    const remaining = asList(q).length + asList(p).length;
    return remaining === 0;
  }, { timeoutMs: Math.max(90000, students.length * 4000), intervalMs: 2000, label: 'AI worker hoàn tất tất cả job MOCK' });

  // Kiểm tra AI_JOB_FAILED notification cho ADMIN khi có ca TIMEOUT/ERROR
  const failedJobs = asList(await admin.get('/ai-jobs', { query: { termId: term.id, status: 'FAILED', pageSize: 50 } }));
  const adminNotifs = (await admin.get('/notifications')).data?.items || [];
  check(
    'AI Worker (MOCK)',
    'Các job mock_timeout / mock_error chuyển FAILED và gửi thông báo AI_JOB_FAILED cho ADMIN',
    failedJobs.length > 0 && adminNotifs.some((n) => n.type === 'AI_JOB_FAILED'),
    `failedJobs=${failedJobs.length}`,
  );
  ctx.failedJobs = failedJobs;

  // Test ADMIN retry job AI FAILED trước khi Khoa duyệt minh chứng
  ctx.aiRetryOk = true;
  if (failedJobs.length) {
    const ret = await admin.post(`/ai-jobs/${failedJobs[0].id}/retry`, {});
    ctx.aiRetryOk = ret.ok;
    await waitFor(async () => {
      const q = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'QUEUED', pageSize: 100 } });
      const p = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'PROCESSING', pageSize: 100 } });
      return asList(q).length + asList(p).length === 0;
    }, { timeoutMs: 30000, intervalMs: 1000, label: 'AI worker xử lý lại job sau retry' });
  }
}
