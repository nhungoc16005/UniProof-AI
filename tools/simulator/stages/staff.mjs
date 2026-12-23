import { check } from '../lib/report.mjs';
import { asList, days, iso, pngDataUrl, pool, waitFor } from '../lib/util.mjs';

export async function runStaff(ctx) {
  const { admin, term, staffs, students, cleanStudents, studentBuckets, concurrency, leavePending } = ctx;
  const staffByFac = new Map(staffs.map((s) => [s.facultyCode, s]));

  // 1. Gia hạn REVIEW -> thông báo phải gửi cho STAFF (không gửi cho SV!) -> thu hồi gia hạn
  const targetStu = students[0];
  const targetStaff = staffByFac.get(targetStu.facultyCode);
  const revExt = await admin.post('/deadline-extensions', {
    termId: term.id,
    targetType: 'STUDENT',
    targetId: targetStu.id,
    type: 'REVIEW',
    deadline: iso(Date.now() + days(40)),
    reason: 'SIM kiểm tra thông báo gia hạn REVIEW cho cán bộ Khoa',
  });
  let staffGotExt = false;
  let stuDidNotGetExt = false;
  if (revExt.ok) {
    const stfNotifs = (await targetStaff.api.get('/notifications')).data?.items || [];
    const stuNotifs = (await targetStu.api.get('/notifications')).data?.items || [];
    staffGotExt = stfNotifs.some((n) => n.type === 'DEADLINE_EXTENDED' && n.metadata?.extensionId === revExt.data?.id);
    stuDidNotGetExt = !stuNotifs.some((n) => n.metadata?.extensionId === revExt.data?.id);
    await admin.delete(`/deadline-extensions/${revExt.data.id}`);
  }
  check('Khoa · Gia hạn REVIEW', 'Gia hạn REVIEW gửi thông báo cho STAFF (không gửi cho STUDENT)', staffGotExt && stuDidNotGetExt);

  // 2. Xác định danh sách SV cần chừa lại ở hàng đợi nếu có --leave-pending
  const leaveIds = new Set();
  if (leavePending > 0) {
    for (const ev of ctx.evidences) {
      if (leaveIds.size >= leavePending) break;
      if (ev.scenario === 'GREEN') leaveIds.add(ev.student.id);
    }
  }
  ctx.leftPendingStudentIds = [...leaveIds];

  // 3. Yêu cầu bổ sung NEEDS_SUPPLEMENT cho tối đa 2 SV GREEN (không nằm trong leaveIds) -> SV bổ sung -> STAFF nhận thông báo -> Khoa duyệt
  const supplementEvidences = ctx.evidences
    .filter((e) => e.scenario === 'GREEN' && !leaveIds.has(e.student.id))
    .slice(0, 2);
  let staffGotSupplementNotif = false;
  let supDetail = '';
  for (const item of supplementEvidences) {
    const stf = staffByFac.get(item.student.facultyCode);
    await stf.api.post(`/evidence/${item.evidence.id}/claim`, {});
    const reqSup = await stf.api.post(`/evidence/${item.evidence.id}/review`, {
      action: 'SUPPLEMENT_REQUESTED',
      comment: 'SIM yêu cầu bổ sung ảnh rõ hơn',
      missingItem: 'Ảnh mặt trước có dấu mộc',
      supplementDeadline: iso(Date.now() + days(5)),
    });
    if (reqSup.ok) {
      const supRes = await item.student.api.post(`/evidence/${item.evidence.id}/supplement`, {
        explanation: 'Em đã chụp lại bản rõ nét đầy đủ dấu mộc',
        fileName: `mock_green_sup_${item.student.studentCode}.png`,
        fileType: 'image/png',
        fileData: pngDataUrl(`sup-${item.student.studentCode}`),
      });
      supDetail = `reqSup=${reqSup.status}, sup=${supRes.status}(${supRes.message})`;
      if (supRes.ok) {
        const stfNotifs = (await stf.api.get('/notifications')).data?.items || [];
        if (stfNotifs.some((n) => n.type === 'EVIDENCE_SUPPLEMENTED' && n.relatedEvidenceId === item.evidence.id)) {
          staffGotSupplementNotif = true;
        }
      }
    } else {
      supDetail = `reqSup=${reqSup.status}(${reqSup.message})`;
    }
  }
  check('Khoa · Bổ sung minh chứng', 'SV nộp bổ sung -> STAFF Khoa nhận thông báo EVIDENCE_SUPPLEMENTED', supplementEvidences.length === 0 || staffGotSupplementNotif, supDetail);

  // Chờ AI worker xử lý xong các hồ sơ vừa nộp bổ sung trước khi Khoa duyệt
  if (supplementEvidences.length > 0) {
    await waitFor(async () => {
      const q = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'QUEUED', pageSize: 100 } });
      const p = await admin.get('/ai-jobs', { query: { termId: term.id, status: 'PROCESSING', pageSize: 100 } });
      return asList(q).length + asList(p).length === 0;
    }, { timeoutMs: 30000, intervalMs: 1000, label: 'AI worker xử lý hồ sơ bổ sung' });
  }

  // 4. Khoa duyệt toàn bộ minh chứng còn lại (trừ leaveIds): GREEN/YELLOW/SLOW/MULTI/TIMEOUT/ERROR -> APPROVE, RED/DUP -> REJECT
  const toReview = ctx.evidences.filter((e) => !leaveIds.has(e.student.id));
  await pool(toReview, concurrency, async (item) => {
    const stf = staffByFac.get(item.student.facultyCode);
    const evDetail = await stf.api.get(`/evidence/${item.evidence.id}`);
    if (evDetail.data?.status === 'APPROVED' || evDetail.data?.status === 'REJECTED') return;
    await stf.api.post(`/evidence/${item.evidence.id}/claim`, {});
    const isReject = item.scenario === 'RED' || item.scenario === 'DUP';
    const action = isReject ? 'REJECTED' : 'APPROVED';
    const rev = await stf.api.post(`/evidence/${item.evidence.id}/review`, {
      action,
      ...(isReject
        ? { comment: 'SIM từ chối do không khớp/trùng lặp', rejectBasis: 'INCONSISTENT_OR_DUPLICATE' }
        : { comment: 'SIM xác nhận minh chứng hợp lệ' }),
    });
    if (!rev.ok && rev.status !== 400) throw new Error(`Duyệt ${item.evidence.id} thất bại: ${rev.message}`);
  });

  // Lưu 1 minh chứng REJECTED để test phúc khảo mở lại ở giai đoạn full
  ctx.rejectedEvidenceItem = ctx.evidences.find((e) => e.scenario === 'RED' && !leaveIds.has(e.student.id)) || null;

  // 5. Kiểm tra DEFAULT_PASS (TC2=3, TC6=5, TC11=10) trên SV sạch trơn qua GET /assessments/students/:id
  const cleanStu = cleanStudents[0];
  const cleanStaff = staffByFac.get(cleanStu.facultyCode);
  const cleanAssess = await cleanStaff.api.get(`/assessments/students/${cleanStu.id}`, { query: { termId: term.id } });
  const cleanCriteria = (cleanAssess.data?.categories || []).flatMap((c) => c.criteria);
  const dp2 = cleanCriteria.find((c) => c.code === '2')?.assessment?.suggestedScore;
  const dp6 = cleanCriteria.find((c) => c.code === '6')?.assessment?.suggestedScore;
  const dp11 = cleanCriteria.find((c) => c.code === '11')?.assessment?.suggestedScore;
  check('Khoa · DEFAULT_PASS', 'SV sạch trơn tự đạt gợi ý tối đa TC2=3đ, TC6=5đ, TC11=10đ', dp2 === 3 && dp6 === 5 && dp11 === 10, `TC2=${dp2}, TC6=${dp6}, TC11=${dp11}`);

  // Nếu dừng ở staff với --leave-pending > 0 thì dừng trước bước ghi nhận không nộp / chốt / gửi CTSV
  if (leaveIds.size > 0 && ctx.until === 'staff') return;

  // Chuyển kỳ sang giai đoạn Khoa chốt (hạn nộp SV đã qua) để được phép ghi nhận không nộp, batch-finalize & send CTSV
  await admin.patch(`/terms/${term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });

  // 6. Ghi nhận không nộp cho toàn bộ SV chưa nộp phiếu (NOT_SUBMITTED)
  for (const stf of staffs) {
    const wfNotSub = await stf.api.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
    for (const r of wfNotSub.data?.items || []) {
      if (r.state === 'NOT_SUBMITTED' && !leaveIds.has(r.studentId)) {
        await stf.api.post(`/evaluation-workflow/${term.id}/students/${r.studentId}/not-submitted`, {
          reason: 'SIM ghi nhận sinh viên không nộp phiếu đúng hạn',
        });
      }
    }
  }

function defaultVerificationData(c) {
  const cfg = c.scoringConfig || {};
  switch (cfg.kind) {
    case 'attendance_penalty': return { examBans: 0, classWarnings: 0 };
    case 'group_penalty': return { missedGroupDeadlines: 0, unexcusedAbsences: 0, excusedAbsences: 0 };
    case 'academic_effort': return { academicTier: 'AVERAGE', improvedFromPreviousTerm: false, academicWarning: false };
    case 'conduct_penalty': return {
      tuitionCompliance: true, studentWeekParticipation: true, disciplinaryViolation: false,
      nonCauseAccountLocks: 0, classTaskFailures: 0, unexcusedClassMeetingAbsences: 0,
      excusedClassMeetingAbsences: 0, requiredSurveyParticipation: true,
    };
    case 'activity_threshold': return { verifiedActivityCount: 0, ...(cfg.cheerleaderMultiplier ? { cheerleaderActivityCount: 0 } : {}) };
    case 'community_activity_tier': return { verifiedActivityCount: 0, convertedCommunityPoints: 0 };
    case 'leadership_duty': return { leadershipRole: false, collectiveApprovalPercent: 0, advisorConfirmation: false };
    case 'award_tier': return { awardTier: 'PARTICIPATED' };
    case 'verified_boolean': {
      const out = {};
      for (const k of cfg.requiredData || []) out[k] = false;
      return out;
    }
    case 'manual_verified': return { officialAssessment: 'Đạt theo mặc định không vi phạm', officialScore: c.maxScore };
    default: return {};
  }
}

  // 7. Khoa xác minh các mục chưa có gợi ý, rồi batch-finalize & test reopen 1 tiêu chí
  let reopenOk = false;
  for (const stf of staffs) {
    const wf = await stf.api.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
    const readyToFinalize = (wf.data?.items || [])
      .filter((r) => ['TO_FINALIZE', 'REVIEWING'].includes(r.state) && !leaveIds.has(r.studentId))
      .map((r) => r.studentId);

    // Xác minh các tiêu chí chưa có suggestedScore trước khi batch-finalize
    await pool(readyToFinalize, concurrency, async (sid) => {
      const stAssess = await stf.api.get(`/assessments/students/${sid}`, { query: { termId: term.id } });
      const criteria = (stAssess.data?.categories || []).flatMap((c) => c.criteria || []);
      for (const c of criteria) {
        if (c.assessment?.status !== 'FINALIZED' && (c.assessment?.suggestedScore === null || c.assessment?.suggestedScore === undefined)) {
          await stf.api.put(`/assessments/students/${sid}/${term.id}/${c.id}/verification`, {
            data: defaultVerificationData(c),
            note: 'SIM Khoa xác minh mặc định cho mục không có hoạt động/căn cứ',
          });
          if (c.scoringConfig?.kind === 'award_tier') {
            await stf.api.put(`/assessments/students/${sid}/${term.id}/${c.id}/final`, {
              score: 0,
              reason: 'Không có thành tích NCKH/Olympic trong kỳ',
            });
          }
        }
      }
    });

    if (readyToFinalize.length) {
      const bf = await stf.api.post('/assessments/batch-finalize', { termId: term.id, studentIds: readyToFinalize });
      if (!bf.ok) throw new Error(`batch-finalize Khoa ${stf.facultyCode} thất bại: ${bf.message}`);

      // Test reopen 1 tiêu chí TC8 rồi finalize lại
      if (!reopenOk) {
        const testId = readyToFinalize[0];
        const stAssess = await stf.api.get(`/assessments/students/${testId}`, { query: { termId: term.id } });
        const tc8Item = (stAssess.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '8');
        if (tc8Item?.assessment?.status === 'FINALIZED' && tc8Item.assessment.updatedAt) {
          const ro = await stf.api.post(`/assessments/students/${testId}/${term.id}/${tc8Item.id}/reopen`, {
            reason: 'SIM kiểm tra mở lại tiêu chí sau chốt',
            updatedAt: tc8Item.assessment.updatedAt,
          });
          const verRe = ro.ok ? await stf.api.put(`/assessments/students/${testId}/${term.id}/${tc8Item.id}/verification`, {
            data: defaultVerificationData(tc8Item),
            note: 'SIM xác minh lại sau khi mở lại tiêu chí',
          }) : { ok: false };
          const reFin = verRe.ok ? await stf.api.post(`/assessments/students/${testId}/${term.id}/finalize`, {}) : { ok: false };
          reopenOk = ro.ok && verRe.ok && reFin.ok;
        }
      }
    }

    // 8. Bàn giao lên CTSV (send) các phiếu READY
    const wf2 = await stf.api.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
    const readySend = (wf2.data?.items || []).filter((r) => r.canSend && !leaveIds.has(r.studentId)).map((r) => r.studentId);
    if (readySend.length) {
      const sendRes = await stf.api.post(`/evaluation-workflow/${term.id}/send`, { studentIds: readySend });
      if (!sendRes.ok) throw new Error(`Send CTSV Khoa ${stf.facultyCode} thất bại: ${sendRes.message}`);
    }
  }
  check('Khoa · Chốt & Mở lại', 'Mở lại tiêu chí (reopen) và chốt lại thành công', reopenOk);
}
