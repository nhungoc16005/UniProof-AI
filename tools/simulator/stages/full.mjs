import { check } from '../lib/report.mjs';
import { pngDataUrl } from '../lib/util.mjs';

export async function runFull(ctx) {
  const { admin, term, staffs, students, criteriaByCode, failedJobs, studentBuckets } = ctx;
  const staffByFac = new Map(staffs.map((s) => [s.facultyCode, s]));

  // 1. ADMIN test Retry job AI lỗi + AI proxy endpoints (MOCK)
  const aiHealth = await admin.get('/evidence/ai/health');
  const aiInspect = await admin.post('/evidence/ai/inspect', {
    evidenceType: 'GIAY_KHEN',
    declaredStudent: { fullName: students[0].fullName, studentCode: students[0].studentCode },
    fileName: 'mock_green_proxy.png',
    fileType: 'image/png',
    fileData: pngDataUrl('proxy-inspect'),
  });
  const aiCompare = await admin.post('/evidence/ai/compare-ocr', {
    evidenceType: 'GIAY_KHEN',
    declaredStudent: { fullName: students[0].fullName, studentCode: students[0].studentCode },
    fileData: pngDataUrl('proxy-compare'),
  });
  const retryOk = ctx.aiRetryOk ?? true;
  check(
    'Admin · AI Proxy & Retry',
    'AI health (MOCK), inspect, compare-ocr và retry job FAILED đều trả 200/201',
    aiHealth.ok && aiHealth.data?.mode === 'MOCK' && aiInspect.ok && aiCompare.ok && retryOk,
    `health=${aiHealth.status}(mode=${aiHealth.data?.mode}), inspect=${aiInspect.status}, compare=${aiCompare.status}, retry=${retryOk}`,
  );

  // 2. ADMIN Trả Khoa 2 SV -> Khoa gửi lại; Loại trừ & Khôi phục 1 SV
  const wfAll = await admin.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
  const sentItems = (wfAll.data?.items || []).filter((r) => r.state === 'SENT');
  const toReturn = sentItems.slice(0, 2);
  let returnAndResendOk = true;
  for (const row of toReturn) {
    const ret = await admin.post(`/evaluation-workflow/${term.id}/students/${row.studentId}/return`, {
      reason: 'SIM Admin trả lại Khoa kiểm tra lại minh chứng',
      revision: row.revision ?? 1,
    });
    if (!ret.ok) { returnAndResendOk = false; continue; }
    const stu = students.find((s) => s.id === row.studentId);
    const stf = staffByFac.get(stu.facultyCode);
    const wfAfterRet = await stf.api.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
    const retRow = (wfAfterRet.data?.items || []).find((x) => x.studentId === row.studentId);
    const resend = await stf.api.post(`/evaluation-workflow/${term.id}/send`, {
      studentIds: [row.studentId],
      replies: [{ studentId: row.studentId, revision: retRow?.revision ?? ((row.revision ?? 1) + 1), feedback: 'Khoa đã rà soát lại đầy đủ' }],
    });
    if (!resend.ok) returnAndResendOk = false;
  }
  check('Admin · Trả Khoa', 'ADMIN trả Khoa 2 SV và Khoa gửi lại thành công', toReturn.length > 0 && returnAndResendOk);

  // Loại trừ & Khôi phục 1 SV (tránh trùng rejectedEv để bảo toàn dữ liệu phúc khảo)
  const excludeCandidate = students.find((s) => s.id !== ctx.rejectedEvidenceItem?.student?.id && sentItems.some((x) => x.studentId === s.id))
    || studentBuckets.draft[1];
  let excludeRestoreOk = false;
  if (excludeCandidate) {
    const ex = await admin.post(`/evaluation-workflow/${term.id}/students/${excludeCandidate.id}/exclude`, {
      reason: 'SIM test loại trừ tạm thời sinh viên khỏi kỳ',
    });
    const rs = ex.ok ? await admin.post(`/evaluation-workflow/${term.id}/students/${excludeCandidate.id}/restore`, {}) : { ok: false };
    let resendAfterRestore = true;
    if (rs.ok) {
      const stf = staffByFac.get(excludeCandidate.facultyCode);
      const sRes = await stf.api.post(`/evaluation-workflow/${term.id}/send`, { studentIds: [excludeCandidate.id] });
      resendAfterRestore = sRes.ok;
    }
    excludeRestoreOk = ex.ok && rs.ok && resendAfterRestore;
  }
  check('Admin · Loại trừ & Khôi phục', 'Loại trừ và khôi phục sinh viên thành công', excludeRestoreOk);

  // 3. Kiểm tra không thể công bố lẻ theo filter & Công bố kết quả toàn trường (revision 1)
  const blockedFilterPublish = await admin.post(`/evaluation-workflow/${term.id}/publish`, { facultyId: ctx.faculties[0].id });
  const pub1 = await admin.post(`/evaluation-workflow/${term.id}/publish`, {});
  check(
    'Admin · Công bố (Rev 1)',
    'Chặn công bố lẻ theo filter (400) và công bố toàn trường thành công',
    blockedFilterPublish.status === 400 && pub1.ok,
    `filtered=${blockedFilterPublish.status}, pub1=${pub1.status}`,
  );

  // 4. Phúc khảo (Appeal): 3 SV gửi đơn kèm AppealAttachment (có 1 đơn minh chứng REJECTED), chặn gửi trùng, Admin nhắc Khoa, Khoa xử lý
  const rejectedEv = ctx.rejectedEvidenceItem;
  const appealCandidates = [];
  if (rejectedEv) appealCandidates.push({ student: rejectedEv.student, evidence: rejectedEv.evidence, isRejected: true });
  for (const ev of ctx.evidences) {
    if (appealCandidates.length >= 3) break;
    if (ev.scenario === 'GREEN' && !appealCandidates.some((c) => c.student.id === ev.student.id)) {
      appealCandidates.push({ student: ev.student, evidence: ev.evidence, isRejected: false });
    }
  }

  const createdAppeals = [];
  let dupAppealBlocked = false;
  let attachmentDownloadOk = false;
  for (let i = 0; i < appealCandidates.length; i++) {
    const c = appealCandidates[i];
    const dashRes = await c.student.api.get('/scores/dashboard', { query: { termId: term.id } });
    const pubRev = dashRes.data?.publicationRevision ?? 1;
    const apRes = await c.student.api.post('/appeals', {
      publicationRevision: pubRev,
      evidenceId: c.evidence.id,
      content: `SIM đơn phúc khảo số ${i + 1} đề nghị xem xét lại minh chứng`,
      requestedScore: 5,
      attachments: [{
        name: `appeal_${c.student.studentCode}.png`,
        mime: 'image/png',
        base64: pngDataUrl('').split(',')[1],
      }],
    });
    if (apRes.ok) {
      createdAppeals.push({ ...c, appeal: apRes.data });
      if (createdAppeals.length === 1) {
        const dup = await c.student.api.post('/appeals', {
          publicationRevision: pubRev,
          evidenceId: c.evidence.id,
          content: 'Thử gửi trùng đơn phúc khảo lần 2',
        });
        dupAppealBlocked = dup.status === 400 || dup.status === 409;
      }
      if (!attachmentDownloadOk) {
        const apList = await admin.get('/appeals');
        const found = (apList.data || []).find((a) => a.id === apRes.data.id);
        const fileId = found?.attachments?.[0]?.id;
        if (fileId) {
          const dl = await admin.get(`/appeals/${apRes.data.id}/attachments/${fileId}`, { raw: true });
          attachmentDownloadOk = dl.status === 200 && dl.buffer?.length > 0;
        }
      }
    }
  }

  // Admin Nhắc Khoa & Khoa giải quyết (2 ACCEPTED + 1 REJECTED) + mở lại & duyệt lại minh chứng REJECTED ngay sau Appeal(ACCEPTED)
  let remindOk = false;
  let reReviewDirectOk = false;
  for (let i = 0; i < createdAppeals.length; i++) {
    const item = createdAppeals[i];
    if (i === 0) {
      const rem = await admin.post(`/appeals/${item.appeal.id}/remind`, {});
      remindOk = rem.ok;
    }
    const stf = staffByFac.get(item.student.facultyCode);
    const accept = i < 2;
    const res = await stf.api.post(`/appeals/${item.appeal.id}/resolve`, {
      status: accept ? 'ACCEPTED' : 'REJECTED',
      resolutionNote: accept ? 'Khoa chấp thuận phúc khảo để xem xét lại' : 'Khoa bác đơn do minh chứng không đủ căn cứ',
    });
    if (accept && item.isRejected && res.ok) {
      const evNow = await stf.api.get(`/evidence/${item.evidence.id}`);
      if (evNow.data?.status === 'NEEDS_HUMAN_REVIEW') {
        await stf.api.post(`/evidence/${item.evidence.id}/claim`, {});
        const rr = await stf.api.post(`/evidence/${item.evidence.id}/review`, {
          action: 'APPROVED',
          comment: 'Đã đối chiếu hồ sơ gốc sau phúc khảo',
        });
        reReviewDirectOk = rr.ok;
      }
    }
  }

  // 5. Đính chính sau công bố (PublicationCorrectionRequest) + Union Scope với SV vừa Appeal(ACCEPTED) -> Khoa gửi lại -> ADMIN nhận thông báo -> Công bố Rev 2
  const unionTarget = createdAppeals[0]; // SV đã có Appeal(ACCEPTED) ở TC8
  let unionCorrectionOk = false;
  let adminGotCorrectionNotif = false;
  let unionDetail = '';
  if (unionTarget) {
    const corrReq = await admin.post(`/evaluation-workflow/${term.id}/students/${unionTarget.student.id}/correction`, {
      reason: 'SIM yêu cầu đính chính đồng thời với phúc khảo đã chấp thuận',
    });
    if (corrReq.ok) {
      const stf = staffByFac.get(unionTarget.student.facultyCode);
      const tc8 = criteriaByCode.get('8');
      const stAssess0 = await stf.api.get(`/assessments/students/${unionTarget.student.id}`, { query: { termId: term.id } });
      const tc8Item = (stAssess0.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '8');
      if (tc8Item?.assessment?.status === 'FINALIZED' && tc8Item.assessment.updatedAt) {
        await stf.api.post(`/assessments/students/${unionTarget.student.id}/${term.id}/${tc8.id}/reopen`, {
          reason: 'Mở lại TC8 sau duyệt lại minh chứng',
          updatedAt: tc8Item.assessment.updatedAt,
        });
      }
      await stf.api.put(`/assessments/students/${unionTarget.student.id}/${term.id}/${tc8.id}/verification`, {
        data: { verifiedActivityCount: 1 },
        note: 'Xác minh lại TC8 sau phúc khảo',
      });

      const tc15 = criteriaByCode.get('15');
      const stAssess = await stf.api.get(`/assessments/students/${unionTarget.student.id}`, { query: { termId: term.id } });
      const tc15Item = (stAssess.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '15');
      if (tc15Item?.assessment?.status === 'FINALIZED' && tc15Item.assessment.updatedAt) {
        await stf.api.post(`/assessments/students/${unionTarget.student.id}/${term.id}/${tc15.id}/reopen`, {
          reason: 'Mở lại tiêu chí 15 để đính chính theo yêu cầu CTSV',
          updatedAt: tc15Item.assessment.updatedAt,
        });
      }
      const ver15 = await stf.api.put(`/assessments/students/${unionTarget.student.id}/${term.id}/${tc15.id}/verification`, {
        data: { excellentDutyConfirmation: true, awardEvidence: true },
        note: 'Đính chính bổ sung thành tích cấp Trường',
      });
      const upd15 = await stf.api.put(`/assessments/students/${unionTarget.student.id}/${term.id}/${tc15.id}/final`, {
        score: tc15.maxScore,
        reason: 'Đính chính bổ sung điểm thành tích sau công bố',
      });
      const fin = await stf.api.post(`/assessments/students/${unionTarget.student.id}/${term.id}/finalize`, {});
      const resend = await stf.api.post(`/evaluation-workflow/${term.id}/send`, {
        studentIds: [unionTarget.student.id],
      });
      unionCorrectionOk = ver15.ok && upd15.ok && fin.ok && resend.ok;
      unionDetail = `ver=${ver15.status}, upd=${upd15.status}, fin=${fin.status}, send=${resend.status}(${resend.message})`;
      const aNotifs = (await admin.get('/notifications')).data?.items || [];
      adminGotCorrectionNotif = aNotifs.some((n) => n.type === 'FACULTY_RESUBMITTED' || n.type === 'APPEAL_RESUBMITTED');
    } else {
      unionDetail = `corrReq=${corrReq.status}(${corrReq.message})`;
    }
  }

  check(
    'F11 · Phúc khảo',
    'Gửi đơn kèm AppealAttachment (HTTP 200 khi tải), chặn gửi trùng, Nhắc Khoa & duyệt lại minh chứng REJECTED ngay sau Appeal(ACCEPTED)',
    createdAppeals.length >= 2 && dupAppealBlocked && attachmentDownloadOk && remindOk && (!rejectedEv || reReviewDirectOk),
    `appeals=${createdAppeals.length}, dupBlocked=${dupAppealBlocked}, dl=${attachmentDownloadOk}, remind=${remindOk}, reReview=${reReviewDirectOk}`,
  );

  // Khoa chốt riêng các tiêu chí còn mở & gửi lại mọi phiếu Appeal(ACCEPTED) khác còn ở RETURNED trước khi công bố Rev 2
  for (const stf of staffs) {
    const wfPending = await stf.api.get(`/evaluation-workflow/${term.id}`, { query: { pageSize: 100 } });
    for (const r of wfPending.data?.items || []) {
      if (['FACULTY_RETURNED', 'RETURNED', 'READY', 'REVIEWING'].includes(r.state)) {
        if (!r.canSend) {
          const stAssess = await stf.api.get(`/assessments/students/${r.studentId}`, { query: { termId: term.id } });
          for (const cat of stAssess.data?.categories || []) {
            for (const c of cat.criteria || []) {
              if (c.assessment?.status !== 'FINALIZED') {
                if (c.assessment?.status !== 'READY_FOR_REVIEW' || c.assessment?.suggestedScore == null) {
                  await stf.api.put(`/assessments/students/${r.studentId}/${term.id}/${c.id}/verification`, {
                    data: c.code === '8' ? { verifiedActivityCount: 1 } : {},
                    note: 'Khoa xác minh lại tiêu chí sau phúc khảo',
                  });
                }
                await stf.api.put(`/assessments/students/${r.studentId}/${term.id}/${c.id}/final`, {
                  score: c.assessment?.suggestedScore ?? c.maxScore ?? 0,
                  reason: 'Khoa chốt lại tiêu chí sau phúc khảo',
                });
              }
            }
          }
          await stf.api.post(`/assessments/students/${r.studentId}/${term.id}/finalize`, {});
        }
        await stf.api.post(`/evaluation-workflow/${term.id}/send`, {
          studentIds: [r.studentId],
          replies: [{ studentId: r.studentId, revision: r.revision ?? 1, feedback: 'Khoa hoàn tất xem xét sau phúc khảo' }],
        });
      }
    }
  }
  const pub2 = await admin.post(`/evaluation-workflow/${term.id}/publish`, {});
  check(
    'Admin · Đính chính & Công bố Rev 2',
    'Union scope phúc khảo + đính chính, Khoa gửi lại (ADMIN nhận thông báo) & công bố Revision 2',
    unionCorrectionOk && adminGotCorrectionNotif && pub2.ok,
    `union=${unionCorrectionOk}(${unionDetail}), notif=${adminGotCorrectionNotif}, pub2=${pub2.status}(${pub2.message})`,
  );

  // 6. Hết hạn chấm & phúc khảo -> Chốt kỳ CLOSED -> xác nhận chặn ghi -> Mở lại correctionOnly=true -> chặn tạo hoạt động/import/phúc khảo mới
  await admin.patch(`/terms/${term.id}`, {
    reviewDeadline: new Date(Date.now() - 10_000).toISOString(),
    appealDeadline: new Date(Date.now() - 5_000).toISOString(),
  });
  const closeRes = await admin.post(`/terms/${term.id}/close`, {});
  const writeWhileClosed = await staffs[0].api.post('/activities', {
    termId: term.id, criterionId: criteriaByCode.get('8').id,
    name: 'Thử tạo hoạt động khi kỳ CLOSED', organizer: 'Khoa', startDate: new Date().toISOString(),
  });
  const reopenCorr = await admin.post(`/terms/${term.id}/reopen`, { reason: 'SIM mở lại kỳ chỉ để hiệu chỉnh kết quả sau chốt' });
  const blockedActWhenCorrOnly = await staffs[0].api.post('/activities', {
    termId: term.id, criterionId: criteriaByCode.get('8').id,
    name: 'Thử tạo hoạt động khi correctionOnly', organizer: 'Khoa', startDate: new Date().toISOString(),
  });
  const blockedImportWhenCorrOnly = await admin.post('/grounding-import/confirm', {
    termId: term.id, previewTermId: term.id, type: 'ACADEMIC', source: 'Test.xlsx',
    validRows: [{ studentCode: students[0].studentCode, criterionCode: '1', data: { examBans: 0, classWarnings: 0 } }],
  });
  check(
    'Admin · Chốt kỳ & correctionOnly',
    'Kỳ CLOSED chặn ghi; reopen (correctionOnly=true) vẫn chặn tạo hoạt động & import mới',
    closeRes.ok && !writeWhileClosed.ok && reopenCorr.ok && !blockedActWhenCorrOnly.ok && !blockedImportWhenCorrOnly.ok,
    `close=${closeRes.status}(${closeRes.message}), closedWrite=${writeWhileClosed.status}, reopen=${reopenCorr.status}, corrAct=${blockedActWhenCorrOnly.status}, corrImp=${blockedImportWhenCorrOnly.status}`,
  );
  // Chốt lại kỳ về CLOSED sau kiểm thử
  await admin.post(`/evaluation-workflow/${term.id}/close`, {});

  // 7. Báo cáo & Xuất Excel (STAFF + ADMIN)
  const stuDash = await students[0].api.get('/scores/dashboard', { query: { termId: term.id } });
  const stuHist = await students[0].api.get('/scores/history');
  const logs = await admin.get('/audit-logs', { query: { pageSize: 20 } });
  const repRes = await admin.get('/reports/results', { query: { termId: term.id } });
  const repTrends = await admin.get('/reports/trends');
  const xlAdmin = await admin.get('/reports/results/export', { query: { termId: term.id }, raw: true });
  const xlStaff = await staffs[0].api.get(`/evaluation-workflow/${term.id}/export`, { raw: true });
  check(
    'Báo cáo & Xuất Excel',
    'GET /scores/dashboard, /history, /audit-logs, /reports/results, /trends và Excel STAFF/ADMIN đều HTTP 200',
    stuDash.ok && stuHist.ok && logs.ok && repRes.ok && repTrends.ok && xlAdmin.status === 200 && xlStaff.status === 200,
    `xlAdmin=${xlAdmin.status}, xlStaff=${xlStaff.status}`,
  );
}
