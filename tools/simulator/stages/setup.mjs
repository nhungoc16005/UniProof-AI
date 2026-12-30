import { Api } from '../lib/http.mjs';
import { SIM_ADMIN } from '../lib/db.mjs';
import { check } from '../lib/report.mjs';
import { asList, days, iso, pool } from '../lib/util.mjs';

export async function runSetup(ctx) {
  const { count, concurrency } = ctx;
  const admin = new Api('ADMIN');
  const loginRes = await admin.login(SIM_ADMIN.email, SIM_ADMIN.password);
  if (!loginRes.ok) throw new Error(`ADMIN đăng nhập thất bại: ${loginRes.message}`);
  ctx.admin = admin;

  // 1. Tạo 2 Khoa (CNTT & Điện-Điện tử) + 4 lớp (mỗi Khoa 2 lớp)
  const facDefs = [
    { code: 'CNTT', name: 'Khoa Công nghệ Thông tin' },
    { code: 'DIEN', name: 'Khoa Điện - Điện tử' },
  ];
  const faculties = [];
  const existingFacs = (await admin.get('/faculties')).data || [];
  for (const def of facDefs) {
    let f = existingFacs.find((x) => x.code === def.code);
    if (!f) {
      const r = await admin.post('/faculties', def);
      if (!r.ok) throw new Error(`Tạo khoa ${def.code} thất bại: ${r.message}`);
      f = r.data;
    }
    faculties.push(f);
  }
  ctx.faculties = faculties;

  const existingClasses = (await admin.get('/classes')).data || [];
  const classes = [];
  for (const f of faculties) {
    for (const suffix of ['22T1', '22T2']) {
      const code = `${f.code}_${suffix}`;
      let c = existingClasses.find((x) => x.code === code);
      if (!c) {
        const r = await admin.post('/classes', {
          code,
          name: `Lớp ${code}`,
          cohort: 'K22',
          facultyId: f.id,
        });
        if (!r.ok) throw new Error(`Tạo lớp ${code} thất bại: ${r.message}`);
        c = r.data;
      }
      classes.push({ ...c, facultyCode: f.code });
    }
  }
  ctx.classes = classes;

  // 2. Tạo 2 STAFF (CNTT & DIEN)
  const staffDefs = [
    { email: 'sim.staff.cntt@dut.udn.vn', fullName: 'SIM Cán bộ Khoa CNTT', faculty: faculties[0] },
    { email: 'sim.staff.dien@dut.udn.vn', fullName: 'SIM Cán bộ Khoa Điện', faculty: faculties[1] },
  ];
  const staffs = [];
  for (const s of staffDefs) {
    const r = await admin.post('/users', {
      email: s.email,
      fullName: s.fullName,
      role: 'STAFF',
      facultyId: s.faculty.id,
      password: 'Sim@User123',
    });
    if (!r.ok) throw new Error(`Tạo STAFF ${s.email} thất bại: ${r.message}`);
    const api = new Api(`STAFF:${s.faculty.code}`);
    const l = await api.loginReady(s.email, 'Sim@User123', 'Sim@Staff123');
    if (!l.ok) throw new Error(`STAFF ${s.email} đăng nhập thất bại: ${l.message}`);
    staffs.push({ ...r.data.user, facultyCode: s.faculty.code, password: 'Sim@Staff123', api });
  }
  ctx.staffs = staffs;

  // 3. Test isFirstLogin=true (chặn API -> đổi MK -> token cũ bị thu hồi do authVersion)
  const firstLoginEmail = 'sim.firstlogin@dut.udn.vn';
  const flCreate = await admin.post('/users', {
    email: firstLoginEmail,
    fullName: 'SIM First Login Test',
    role: 'STUDENT',
    studentCode: '102299001',
    facultyId: faculties[0].id,
    classId: classes[0].id,
  });
  const tempPwd = flCreate.data?.temporaryPassword;
  const flApi = new Api('FIRST_LOGIN');
  let flBlocked = false;
  let flRevoked = false;
  if (flCreate.ok && tempPwd) {
    const l1 = await flApi.login(firstLoginEmail, tempPwd);
    const oldToken = l1.data?.accessToken;
    const blockedRes = await flApi.get('/terms');
    flBlocked = blockedRes.status === 403;
    const ch = await flApi.post('/auth/change-password', {
      currentPassword: tempPwd,
      newPassword: 'Sim@Changed123',
    });
    if (ch.ok && oldToken) {
      const oldApi = new Api('OLD_TOKEN');
      oldApi.token = oldToken;
      const after = await oldApi.get('/auth/me');
      flRevoked = after.status === 401;
    }
    // Khóa lại để không lọt vào roster kỳ ACTIVE làm lệch số N sinh viên
    await admin.patch(`/users/${flCreate.data.user.id}`, { isActive: false });
  }
  check('F01 · Auth & Tài khoản', 'isFirstLogin=true bị chặn API khác (403) và token cũ bị thu hồi sau đổi MK (401)', flBlocked && flRevoked, `blocked=${flBlocked}, revoked=${flRevoked}`);

  // 4. Test tài khoản bị khóa (isActive=false) -> đăng nhập bị chặn
  const lockedEmail = 'sim.locked@dut.udn.vn';
  const lockedRes = await admin.post('/users', {
    email: lockedEmail,
    fullName: 'SIM Locked Account',
    role: 'STUDENT',
    studentCode: '102299002',
    facultyId: faculties[1].id,
    classId: classes[2].id,
    password: 'Sim@User123',
  });
  let lockedBlocked = false;
  if (lockedRes.ok) {
    await admin.patch(`/users/${lockedRes.data.user.id}`, { isActive: false });
    const l = await new Api('LOCKED').login(lockedEmail, 'Sim@User123');
    lockedBlocked = l.status === 401;
  }
  check('F01 · Auth & Tài khoản', 'Tài khoản bị khóa (isActive=false) bị chặn đăng nhập (401)', lockedBlocked);

  // 5. Tạo N sinh viên chia đều 2 Khoa qua POST /users/import
  const importRows = [];
  for (let i = 0; i < count; i++) {
    const cls = classes[i % classes.length];
    const num = String(i + 1).padStart(4, '0');
    importRows.push({
      fullName: `SIM Sinh Viên ${num}`,
      email: `sim.sv.${num}@sv.dut.udn.vn`,
      studentCode: `10222${num}`,
      role: 'STUDENT',
      classId: cls.id,
      facultyId: cls.facultyId,
    });
  }
  const importedCreds = [];
  for (let off = 0; off < importRows.length; off += 500) {
    const chunk = importRows.slice(off, off + 500);
    const imp = await admin.post('/users/import', { users: chunk });
    if (!imp.ok) throw new Error(`Import sinh viên thất bại: ${imp.message}`);
    importedCreds.push(...(imp.data?.temporaryCredentials || []));
  }
  const credMap = new Map(importedCreds.map((c) => [c.email, c.temporaryPassword]));

  // Lấy lại danh sách user IDs + đăng nhập đổi MK lần đầu song song
  const studentsList = [];
  let page = 1;
  while (true) {
    const uRes = await admin.get('/users', { query: { role: 'STUDENT', page, pageSize: 100 } });
    const items = uRes.data?.items || uRes.data || [];
    for (const u of items) {
      if (u.email?.startsWith('sim.sv.') && u.isActive) studentsList.push(u);
    }
    const totalPages = uRes.meta?.pagination?.totalPages || 1;
    if (page >= totalPages || !items.length) break;
    page++;
  }
  studentsList.sort((a, b) => a.studentCode.localeCompare(b.studentCode));

  const studentPass = 'Sim@Student123';
  const students = await pool(studentsList, concurrency, async (u) => {
    const temp = credMap.get(u.email);
    const api = new Api(u.studentCode);
    const ok = await api.loginReady(u.email, temp, studentPass);
    if (!ok.ok) throw new Error(`SV ${u.studentCode} loginReady thất bại: ${ok.message}`);
    return {
      ...u,
      password: studentPass,
      api,
      facultyCode: faculties.find((f) => f.id === u.facultyId)?.code || 'CNTT',
    };
  });
  ctx.students = students;

  // Test ProfileDataIssue: SV báo sai -> ADMIN nhận thông báo -> xử lý -> SV nhận thông báo
  const issueCreator = students[0];
  const issueCreate = await issueCreator.api.post('/profile-data-issues', {
    category: 'CLASS_MISMATCH',
    content: 'SIM kiểm tra luồng báo sai thông tin hồ sơ sinh viên',
  });
  const issueId = issueCreate.data?.id;
  let adminGotIssueNotif = false;
  let studentGotResolveNotif = false;
  if (issueId) {
    const aNotifs = (await admin.get('/notifications')).data?.items || [];
    adminGotIssueNotif = aNotifs.some((n) => n.type === 'PROFILE_DATA_ISSUE_REPORTED');
    const resIssue = await admin.patch(`/profile-data-issues/${issueId}/resolve`, {
      status: 'RESOLVED',
      resolution: 'Đã kiểm tra và xác nhận thông tin chính xác.',
    });
    if (resIssue.ok) {
      const sNotifs = (await issueCreator.api.get('/notifications')).data?.items || [];
      studentGotResolveNotif = sNotifs.some((n) => n.type === 'PROFILE_DATA_ISSUE_RESOLVED');
    }
  }
  check('F01 · Auth & Tài khoản', 'Báo sai hồ sơ: SV gửi -> ADMIN nhận thông báo -> xử lý -> SV nhận thông báo', adminGotIssueNotif && studentGotResolveNotif);

  // 6. Tạo kỳ UPCOMING, test chặn tổ hợp workflowEnabled=false && evidenceBasisWorkflowEnabled=true & chặn sửa Rubric PUBLISHED
  const now = Date.now();
  const invalidTerm = await admin.post('/terms', {
    name: 'Kỳ lỗi tổ hợp',
    code: 'SIM_INVALID_COMBO',
    startDate: iso(now - days(10)),
    endDate: iso(now + days(60)),
    submissionDeadline: iso(now + days(20)),
    reviewDeadline: iso(now + days(35)),
    appealDeadline: iso(now + days(45)),
    workflowEnabled: false,
    evidenceBasisWorkflowEnabled: true,
  });
  check('F03–F04 · Kỳ & Rubric', 'Chặn tạo kỳ có workflowEnabled=false && evidenceBasisWorkflowEnabled=true (400)', invalidTerm.status === 400);

  const termCode = `SIM_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
  const termRes = await admin.post('/terms', {
    name: '[SIM] Học kỳ kiểm thử toàn trình',
    code: termCode,
    startDate: iso(now - days(15)),
    endDate: iso(now + days(60)),
    submissionDeadline: iso(now + days(20)),
    reviewDeadline: iso(now + days(35)),
    appealDeadline: iso(now + days(50)),
    rubricSourceType: 'DEFAULT',
    evidenceBasisWorkflowEnabled: true,
  });
  if (!termRes.ok) throw new Error(`Tạo kỳ thất bại: ${termRes.message}`);
  const term = termRes.data;
  ctx.term = term;

  // Chặn sửa Rubric đã PUBLISHED
  const rubricGet = await admin.get(`/terms/${term.id}/rubric`);
  const rubricVersion = rubricGet.data?.rubricVersion;
  const editPublished = await admin.put(`/terms/${term.id}/rubric`, {
    categories: rubricVersion?.categories || [],
    changeNote: 'Thử sửa rubric đã ban hành',
  });
  check('F03–F04 · Kỳ & Rubric', 'Chặn sửa Rubric đã ban hành (PUBLISHED -> 400)', editPublished.status === 400);

  // Build criterion map by code
  const criteriaByCode = new Map();
  for (const cat of rubricVersion.categories || []) {
    for (const c of cat.criteria || []) criteriaByCode.set(String(c.code), c);
  }
  ctx.criteriaByCode = criteriaByCode;

  // Kích hoạt kỳ ACTIVE + kiểm tra thông báo mở kỳ
  const actRes = await admin.post(`/terms/${term.id}/activate`, {
    confirmPublishedRubricVersionId: rubricVersion.id,
  });
  if (!actRes.ok) throw new Error(`Kích hoạt kỳ thất bại: ${actRes.message}`);
  ctx.term = actRes.data;

  const stuNotifsAfterOpen = (await students[0].api.get('/notifications')).data?.items || [];
  const staffNotifsAfterOpen = (await staffs[0].api.get('/notifications')).data?.items || [];
  check(
    'F03–F04 · Kỳ & Rubric',
    'Kích hoạt kỳ ACTIVE gửi thông báo TERM_ACTIVATED cho cả STAFF và STUDENT',
    stuNotifsAfterOpen.some((n) => n.type === 'TERM_ACTIVATED') && staffNotifsAfterOpen.some((n) => n.type === 'TERM_ACTIVATED'),
    `stu=${stuNotifsAfterOpen.map((n) => n.type).join(',')}, stf=${staffNotifsAfterOpen.map((n) => n.type).join(',')}`,
  );

  // 7. Chừa ít nhất 2 SV "sạch trơn" ở cuối danh sách (không nằm trong bất kỳ import/hoạt động nào)
  const cleanCount = Math.min(2, Math.max(1, students.length));
  const cleanStudents = students.slice(-cleanCount);
  const eligible = students.slice(0, students.length - cleanCount);
  ctx.cleanStudents = cleanStudents;
  ctx.eligibleForGrounding = eligible;

  // 8. Dữ liệu nền chuẩn ĐHBK (Hoạt động Trường/Khoa, CLB TC4, BCS TC14, Học vụ TC1/3/7)
  const cnttStaff = staffs[0];
  const dienStaff = staffs[1];
  const staffByFac = { CNTT: cnttStaff, DIEN: dienStaff };

  // Helper tạo hoạt động + batch attendance + confirm
  async function createAndConfirmActivity({ api, name, organizer, criterionCode, participants, startDate }) {
    const crit = criteriaByCode.get(criterionCode);
    const act = await api.post('/activities', {
      termId: term.id,
      criterionId: crit.id,
      name,
      type: 'INTERNAL',
      organizer,
      startDate: iso(startDate || now - days(5)),
    });
    if (!act.ok) throw new Error(`Tạo hoạt động ${name} thất bại: ${act.message}`);
    if (!participants.length) return act.data;
    const add = await api.post(`/activities/${act.data.id}/attendance/batch`, {
      participants: participants.map((p) => ({ studentCode: p.studentCode, formRole: p.formRole })),
    });
    if (!add.ok) throw new Error(`Điểm danh ${name} thất bại: ${add.message}`);
    const list = asList(await api.get(`/activities/${act.data.id}/attendance`)).filter((x) => x.status === 'DRAFT');
    if (list.length) {
      const conf = await api.post(`/activities/${act.data.id}/attendance/confirm`, {
        participantIds: list.map((x) => x.id),
        revisions: list.map((x) => x.revision ?? 1),
      });
      if (!conf.ok) throw new Error(`Xác nhận ${name} thất bại: ${conf.message}`);
    }
    return act.data;
  }

  // Hoạt động Trường (~40% eligible, phủ TC5/8/9/10/12/13)
  const schoolActStudents = eligible.slice(0, Math.max(2, Math.ceil(eligible.length * 0.4)));
  const tcCodesSchool = ['5', '8', '9', '10', '12', '13'];
  ctx.schoolActivities = [];
  for (let idx = 0; idx < tcCodesSchool.length; idx++) {
    const code = tcCodesSchool[idx];
    const subset = schoolActStudents.filter((_, j) => j % tcCodesSchool.length === idx);
    if (!subset.length) continue;
    const a = await createAndConfirmActivity({
      api: admin,
      name: `[SIM] Hoạt động Trường TC${code}`,
      organizer: 'Đoàn Thanh niên ĐHBK',
      criterionCode: code,
      participants: subset.map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
    });
    ctx.schoolActivities.push({ ...a, criterionCode: code, studentIds: subset.map((s) => s.id) });
  }

  // Hoạt động Khoa (~40% mỗi Khoa, có cổ vũ TC9 và HĐPVCĐ TC12)
  ctx.facultyActivities = [];
  for (const f of faculties) {
    const fApi = staffByFac[f.code].api;
    const fStudents = eligible.filter((s) => s.facultyCode === f.code);
    const sub = fStudents.slice(0, Math.max(1, Math.ceil(fStudents.length * 0.4)));
    if (!sub.length) continue;
    const a9 = await createAndConfirmActivity({
      api: fApi,
      name: `[SIM] Văn nghệ Khoa ${f.code} (TC9)`,
      organizer: `Đoàn Khoa ${f.code}`,
      criterionCode: '9',
      participants: sub.map((s, j) => ({ studentCode: s.studentCode, formRole: j % 2 === 0 ? 'THAM_GIA_CHINH' : 'CO_VU' })),
    });
    const a12 = await createAndConfirmActivity({
      api: fApi,
      name: `[SIM] Ngày chủ nhật xanh ${f.code} (TC12)`,
      organizer: `HSV Khoa ${f.code}`,
      criterionCode: '12',
      participants: sub.map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
    });
    ctx.facultyActivities.push({ ...a9, facultyCode: f.code, criterionCode: '9' }, { ...a12, facultyCode: f.code, criterionCode: '12' });
  }

  // Ghi nhận cặp (studentId, activityId) đầu tiên để test không bị cộng đôi ở giai đoạn students
  ctx.confirmedActivityLink = ctx.schoolActivities[0]
    ? { activityId: ctx.schoolActivities[0].id, criterionCode: ctx.schoolActivities[0].criterionCode, studentId: ctx.schoolActivities[0].studentIds[0] }
    : null;

  // CLB học thuật TC4 (ADMIN import ~25% eligible)
  const clubRows = eligible
    .filter((_, i) => i % 4 === 0)
    .map((s) => ({
      studentCode: s.studentCode,
      criterionCode: '4',
      organizationName: 'CLB Nghiên cứu Khoa học & AI DUT',
      roleTitle: 'Thành viên',
    }));
  if (clubRows.length) {
    await admin.post('/grounding-import/preview', { termId: term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_TC4.xlsx', rows: clubRows });
    const cConf = await admin.post('/grounding-import/confirm', {
      termId: term.id, previewTermId: term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_TC4.xlsx',
      idempotencyKey: `sim-clb-tc4-${term.id}`, validRows: clubRows,
    });
    if (!cConf.ok) throw new Error(`Import CLB TC4 thất bại: ${cConf.message}`);
  }

  // BCS lớp / Chi đoàn TC14 (STAFF mỗi Khoa ~15%)
  for (const f of faculties) {
    const fApi = staffByFac[f.code].api;
    const fStudents = eligible.filter((s) => s.facultyCode === f.code);
    const bcsRows = fStudents
      .filter((_, i) => i % 6 === 1)
      .map((s) => ({
        studentCode: s.studentCode,
        criterionCode: '14',
        organizationName: `Ban cán sự lớp ${f.code}_22T1`,
        roleTitle: 'Lớp trưởng',
      }));
    if (bcsRows.length) {
      await fApi.post('/grounding-import/preview', { termId: term.id, type: 'CLUB_LEADERSHIP', source: `SIM_BCS_${f.code}.xlsx`, rows: bcsRows });
      const bConf = await fApi.post('/grounding-import/confirm', {
        termId: term.id, previewTermId: term.id, type: 'CLUB_LEADERSHIP', source: `SIM_BCS_${f.code}.xlsx`,
        idempotencyKey: `sim-bcs-${f.code}-${term.id}`, validRows: bcsRows,
      });
      if (!bConf.ok) throw new Error(`Import BCS ${f.code} thất bại: ${bConf.message}`);
    }
  }

  // Học vụ & Vi phạm TC1, TC3, TC7 (ADMIN import phủ đủ các tình huống)
  const academicRows = [];
  ctx.tc3Samples = {}; // Lưu lại SV test công thức TC3
  for (let i = 0; i < eligible.length; i++) {
    const s = eligible[i];
    // TC1: cấm thi ở 1 số SV (chừa SV cuối cùng để test revokeBatch ACADEMIC)
    if (i < eligible.length - 1) {
      academicRows.push({
        studentCode: s.studentCode,
        criterionCode: '1',
        data: i % 7 === 0 ? { examBans: 1, classWarnings: 1 } : { examBans: 0, classWarnings: 0 },
      });
    }
    // TC3: rải đủ các trường hợp (đặc biệt: yếu không cảnh báo vs yếu + cảnh báo)
    let tc3Data;
    if (i === 0) {
      tc3Data = { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: false };
      ctx.tc3Samples.belowNoWarn = s;
    } else if (i === 1) {
      tc3Data = { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: true };
      ctx.tc3Samples.belowWithWarn = s;
    } else if (i % 3 === 0) {
      tc3Data = { academicTier: 'GOOD', improvedFromPreviousTerm: true, academicWarning: false };
    } else {
      tc3Data = { academicTier: 'AVERAGE', improvedFromPreviousTerm: i % 2 === 0, academicWarning: false };
    }
    academicRows.push({ studentCode: s.studentCode, criterionCode: '3', data: tc3Data });

    // TC7: phủ nợ học phí/khóa TK, vắng SHCD, vắng họp lớp không/có lý do, trễ việc GVCN
    let tc7Data = {
      tuitionCompliance: true, studentWeekParticipation: true, disciplinaryViolation: false,
      nonCauseAccountLocks: 0, classTaskFailures: 0, unexcusedClassMeetingAbsences: 0,
      excusedClassMeetingAbsences: 0, requiredSurveyParticipation: true,
    };
    if (i === 2) tc7Data = { ...tc7Data, tuitionCompliance: false, nonCauseAccountLocks: 1 };
    else if (i === 3) tc7Data = { ...tc7Data, studentWeekParticipation: false };
    else if (i === 4) tc7Data = { ...tc7Data, unexcusedClassMeetingAbsences: 1, excusedClassMeetingAbsences: 2, classTaskFailures: 1 };
    academicRows.push({ studentCode: s.studentCode, criterionCode: '7', data: tc7Data });
  }
  if (academicRows.length) {
    for (let off = 0; off < academicRows.length; off += 600) {
      const chunk = academicRows.slice(off, off + 600);
      await admin.post('/grounding-import/preview', { termId: term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx', rows: chunk });
      const aConf = await admin.post('/grounding-import/confirm', {
        termId: term.id, previewTermId: term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx',
        idempotencyKey: `sim-academic-${off}-${term.id}`, validRows: chunk,
      });
      if (!aConf.ok) throw new Error(`Import học vụ thất bại: ${aConf.message}`);
    }
  }

  // 9. Test revokeBatch cho cả 3 loại ACTIVITY, ACADEMIC, CLUB_LEADERSHIP trên 1 SV không ảnh hưởng dữ liệu chính
  // Tạo tạm 1 lô ACTIVITY rồi thu hồi bằng revokeBatch
  const revokeTarget = eligible[eligible.length - 1];
  let revokeChecks = { activity: false, academic: false, club: false };
  if (revokeTarget) {
    // 9a. ACTIVITY batch via grounding-import preview/confirm + revoke
    const tempAct = await admin.post('/activities', {
      termId: term.id,
      criterionId: criteriaByCode.get('10').id,
      name: '[SIM] Hoạt động test thu hồi lô',
      type: 'INTERNAL',
      organizer: 'Đoàn Trường ĐHBK',
      startDate: iso(now - days(3)),
    });
    if (tempAct.ok) {
      const actPrev = await admin.post('/grounding-import/preview', {
        termId: term.id, type: 'ACTIVITY', activityId: tempAct.data.id, source: 'SIM_Revoke_Act.xlsx',
        rows: [{ studentCode: revokeTarget.studentCode, role: 'PARTICIPANT' }],
      });
      const actConf = await admin.post('/grounding-import/confirm', {
        termId: term.id, previewTermId: term.id, type: 'ACTIVITY', activityId: tempAct.data.id,
        previewKey: actPrev.data?.previewKey, source: 'SIM_Revoke_Act.xlsx',
        idempotencyKey: `sim-rev-act-${term.id}`, validRows: [{ studentCode: revokeTarget.studentCode, role: 'PARTICIPANT' }],
      });
      if (actConf.ok && actConf.data?.batchId) {
        const tempList = asList(await admin.get(`/activities/${tempAct.data.id}/attendance`)).filter((x) => x.status === 'DRAFT');
        if (tempList.length) {
          await admin.post(`/activities/${tempAct.data.id}/attendance/confirm`, {
            participantIds: tempList.map((x) => x.id),
            revisions: tempList.map((x) => x.revision ?? 1),
          });
        }
        const rev = await admin.post(`/grounding-import/batches/${actConf.data.batchId}/revoke`, { reason: 'SIM kiểm tra thu hồi lô hoạt động' });
        revokeChecks.activity = rev.ok;
      }
    }

    // 9b. CLUB_LEADERSHIP TC13 batch + revoke (không đụng TC4/TC14)
    const clubTempRows = [{
      studentCode: revokeTarget.studentCode, criterionCode: '13',
      organizationName: 'Ban Tổ chức Chào tân sinh viên (Test Revoke)', roleTitle: 'Cộng tác viên',
    }];
    await admin.post('/grounding-import/preview', { termId: term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_Revoke_Club.xlsx', rows: clubTempRows });
    const clConf = await admin.post('/grounding-import/confirm', {
      termId: term.id, previewTermId: term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_Revoke_Club.xlsx',
      idempotencyKey: `sim-rev-club-${term.id}`, validRows: clubTempRows,
    });
    if (clConf.ok && clConf.data?.batchId) {
      const rev = await admin.post(`/grounding-import/batches/${clConf.data.batchId}/revoke`, { reason: 'SIM kiểm tra thu hồi lô CLB' });
      const assessAfter = await revokeTarget.api.get('/assessments/me', { query: { termId: term.id } });
      const tc13 = (assessAfter.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '13');
      revokeChecks.club = rev.ok && (tc13?.assessment?.suggestedScore ?? null) === null;
    }

    // 9c. ACADEMIC batch TC1 + revoke
    const acadTempRows = [{ studentCode: revokeTarget.studentCode, criterionCode: '1', data: { examBans: 1, classWarnings: 0 } }];
    await admin.post('/grounding-import/preview', { termId: term.id, type: 'ACADEMIC', source: 'SIM_Revoke_Acad.xlsx', rows: acadTempRows });
    const acConf = await admin.post('/grounding-import/confirm', {
      termId: term.id, previewTermId: term.id, type: 'ACADEMIC', source: 'SIM_Revoke_Acad.xlsx',
      idempotencyKey: `sim-rev-acad-${term.id}`, validRows: acadTempRows,
    });
    if (acConf.ok && acConf.data?.batchId) {
      const rev = await admin.post(`/grounding-import/batches/${acConf.data.batchId}/revoke`, { reason: 'SIM kiểm tra thu hồi lô học vụ' });
      const assessAfter = await revokeTarget.api.get('/assessments/me', { query: { termId: term.id } });
      const tc1 = (assessAfter.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '1');
      revokeChecks.academic = rev.ok && (tc1?.assessment?.suggestedScore ?? null) === null;
    }
  }

  check('F08–F15 · Dữ liệu nền', 'Thu hồi lô (revokeBatch) ACTIVITY, ACADEMIC và CLUB_LEADERSHIP thành công và tự reset điểm', revokeChecks.activity && revokeChecks.academic && revokeChecks.club, JSON.stringify(revokeChecks));

  // Kiểm tra IDOR CLB xuyên Khoa ngay khi kỳ đang ACTIVE (trước khi kỳ bị chốt CLOSED ở giai đoạn full)
  const dienStu = students.find((s) => s.facultyCode === 'DIEN');
  if (cnttStaff && dienStu) {
    const idorClub = await cnttStaff.api.post('/grounding-import/clubs', {
      termId: term.id,
      studentCode: dienStu.studentCode,
      organizationName: 'CLB Xâm nhập trái phép',
      roleTitle: 'Thành viên',
    });
    ctx.clubIdorStatus = idorClub.status;
  }

  ctx.accountsSummary = [
    { role: 'ADMIN', email: SIM_ADMIN.email, password: SIM_ADMIN.password, note: 'Quản trị CTSV' },
    ...staffs.map((s) => ({ role: 'STAFF', email: s.email, password: s.password, note: `Khoa ${s.facultyCode}` })),
    { role: 'STUDENT', email: students[0].email, password: students[0].password, note: `MSSV ${students[0].studentCode} (Khoa ${students[0].facultyCode})` },
    { role: 'STUDENT', email: cleanStudents[0].email, password: cleanStudents[0].password, note: `SV sạch trơn (DEFAULT_PASS TC2/6/11)` },
  ];
}
