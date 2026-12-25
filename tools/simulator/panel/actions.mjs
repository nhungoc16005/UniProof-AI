import { createRequire } from 'node:module';
import path from 'node:path';
import { BACKEND_DIR, SIM_WEB_PORT, getSimDbUrl } from '../lib/config.mjs';
import { SIM_ADMIN, dbReset } from '../lib/db.mjs';
import { Api } from '../lib/http.mjs';
import { startServer, stopServer } from '../lib/server.mjs';
import { asList, days, iso, pngDataUrl, pool, waitFor } from '../lib/util.mjs';

const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));

function prismaClient() {
  const { PrismaClient } = backendRequire('@prisma/client');
  return new PrismaClient({ datasourceUrl: getSimDbUrl(), log: [] });
}

export const SAMPLE_ACCOUNTS = [
  { role: 'ADMIN', label: 'Admin CTSV', email: SIM_ADMIN.email, password: SIM_ADMIN.password },
  { role: 'STAFF CNTT', label: 'Khoa CNTT', email: 'sim.staff.cntt@dut.udn.vn', password: 'Sim@Staff123' },
  { role: 'STAFF ĐIỆN', label: 'Khoa Điện', email: 'sim.staff.dien@dut.udn.vn', password: 'Sim@Staff123' },
  { role: 'STUDENT', label: 'SV test chính', email: 'sim.sv.0001@sv.dut.udn.vn', password: 'Sim@Student123' },
];

function feUrl(subPath = '') {
  return `http://localhost:${SIM_WEB_PORT}${subPath}`;
}

async function loginAdmin() {
  const admin = new Api('ADMIN');
  const r = await admin.login(SIM_ADMIN.email, SIM_ADMIN.password);
  if (!r.ok) throw new Error(`ADMIN đăng nhập thất bại: ${r.message}`);
  return admin;
}

async function ensureFacultyAndClasses(admin) {
  const facDefs = [
    { code: 'CNTT', name: 'Khoa Công nghệ Thông tin' },
    { code: 'DIEN', name: 'Khoa Điện - Điện tử' },
  ];
  const existingFacs = asList(await admin.get('/faculties'));
  const faculties = [];
  for (const def of facDefs) {
    let f = existingFacs.find((x) => x.code === def.code);
    if (!f) {
      const res = await admin.post('/faculties', def);
      if (!res.ok) throw new Error(`Tạo khoa ${def.code} thất bại: ${res.message}`);
      f = res.data;
    }
    faculties.push(f);
  }
  const existingClasses = asList(await admin.get('/classes'));
  const classes = [];
  for (const f of faculties) {
    for (const suffix of ['22T1', '22T2']) {
      const code = `${f.code}_${suffix}`;
      let c = existingClasses.find((x) => x.code === code);
      if (!c) {
        const res = await admin.post('/classes', { code, name: `Lớp ${code}`, cohort: 'K22', facultyId: f.id });
        if (!res.ok) throw new Error(`Tạo lớp ${code} thất bại: ${res.message}`);
        c = res.data;
      }
      classes.push({ ...c, facultyCode: f.code });
    }
  }
  return { faculties, classes };
}

async function ensureStaff(admin, faculties, code, email, fullName) {
  const fac = faculties.find((f) => f.code === code);
  const existing = asList(await admin.get('/users', { query: { role: 'STAFF', pageSize: 50 } })).find((u) => u.email === email);
  if (!existing) {
    const r = await admin.post('/users', { email, fullName, role: 'STAFF', facultyId: fac.id, password: 'Sim@Staff123' });
    if (!r.ok) throw new Error(`Tạo ${email} thất bại: ${r.message}`);
  }
  const api = new Api(`STAFF:${code}`);
  const l = await api.loginReady(email, 'Sim@Staff123', 'Sim@Staff123');
  if (!l.ok) throw new Error(`STAFF ${email} đăng nhập thất bại: ${l.message}`);
  return { ...l.data.user, facultyCode: code, api };
}

export function assignMatrix18Faculties(students) {
  const cntt = students.filter((s) => s.facultyCode === 'CNTT');
  const dien = students.filter((s) => s.facultyCode === 'DIEN');
  const selected = [...cntt.slice(0, 17)];
  if (selected.length < 17) {
    for (const s of students) {
      if (selected.length >= 17) break;
      if (!selected.includes(s) && s !== dien[0]) selected.push(s);
    }
  }
  const sv18 = dien.find((s) => !selected.includes(s)) || students.find((s) => !selected.includes(s)) || null;
  if (sv18) selected.push(sv18);
  return selected.slice(0, 18);
}

async function ensureStudents(admin, faculties, classes, targetCount = 1, facultyScope = 'BOTH') {
  const targetClasses = facultyScope === 'CNTT' ? classes.filter((c) => c.facultyCode === 'CNTT') : classes;
  const cnttClasses = classes.filter((c) => c.facultyCode === 'CNTT');
  const dienClasses = classes.filter((c) => c.facultyCode === 'DIEN');
  const existingAll = [];
  let page = 1;
  while (true) {
    const res = await admin.get('/users', { query: { role: 'STUDENT', page, pageSize: 100 } });
    const items = asList(res);
    for (const u of items) if (u.email?.startsWith('sim.sv.')) existingAll.push(u);
    if (page >= (res.meta?.pagination?.totalPages || 1) || !items.length) break;
    page++;
  }
  const byEmail = new Map(existingAll.map((u) => [u.email, u]));
  const missing = [];
  for (let i = 0; i < targetCount; i++) {
    const num = String(i + 1).padStart(4, '0');
    const email = `sim.sv.${num}@sv.dut.udn.vn`;
    if (!byEmail.has(email)) {
      let cls;
      if (facultyScope === 'MATRIX18') {
        cls = i < 17 ? cnttClasses[i % cnttClasses.length] : i === 17 ? (dienClasses[0] || targetClasses[0]) : targetClasses[i % targetClasses.length];
      } else {
        cls = targetClasses[i % targetClasses.length];
      }
      missing.push({
        fullName: `SIM Sinh Viên ${num}`,
        email,
        studentCode: `10222${num}`,
        role: 'STUDENT',
        classId: cls.id,
        facultyId: cls.facultyId,
      });
    }
  }
  const credMap = new Map();
  for (let off = 0; off < missing.length; off += 500) {
    const imp = await admin.post('/users/import', { users: missing.slice(off, off + 500) });
    if (!imp.ok) throw new Error(`Import SV thất bại: ${imp.message}`);
    for (const c of imp.data?.temporaryCredentials || []) credMap.set(c.email, c.temporaryPassword);
  }
  if (missing.length) {
    page = 1;
    while (true) {
      const res = await admin.get('/users', { query: { role: 'STUDENT', page, pageSize: 100 } });
      for (const u of asList(res)) if (u.email?.startsWith('sim.sv.')) byEmail.set(u.email, u);
      if (page >= (res.meta?.pagination?.totalPages || 1)) break;
      page++;
    }
  }

  const wanted = [];
  for (let i = 0; i < targetCount; i++) {
    const email = `sim.sv.${String(i + 1).padStart(4, '0')}@sv.dut.udn.vn`;
    const u = byEmail.get(email);
    if (u) wanted.push({ user: u, index: i });
  }

  const students = await pool(wanted, 10, async ({ user: u, index }) => {
    const patchData = {};
    if (u.isActive === false) patchData.isActive = true;
    if (facultyScope === 'MATRIX18' && index <= 17) {
      const wantCode = index < 17 ? 'CNTT' : 'DIEN';
      const curCode = faculties.find((f) => f.id === u.facultyId)?.code;
      if (curCode !== wantCode) {
        const targetCls = wantCode === 'CNTT' ? cnttClasses[index % cnttClasses.length] : dienClasses[0];
        if (targetCls) {
          patchData.classId = targetCls.id;
          patchData.facultyId = targetCls.facultyId;
          u.classId = targetCls.id;
          u.facultyId = targetCls.facultyId;
        }
      }
    }
    if (Object.keys(patchData).length) {
      await admin.patch(`/users/${u.id}`, patchData);
      u.isActive = true;
    }
    const api = new Api(u.studentCode);
    const temp = credMap.get(u.email);
    const res = temp
      ? await api.loginReady(u.email, temp, 'Sim@Student123')
      : await api.login(u.email, 'Sim@Student123');
    if (!res.ok) throw new Error(`SV ${u.studentCode} đăng nhập thất bại: ${res.message}`);
    return {
      ...u,
      api,
      facultyCode: faculties.find((f) => f.id === u.facultyId)?.code || 'CNTT',
    };
  });

  // Đồng bộ roster nếu đã có kỳ ACTIVE/REVIEWING (kể cả khi vừa mở khóa lại SV)
  const terms = asList(await admin.get('/terms'));
  const active = terms.find((t) => t.status === 'ACTIVE' || t.status === 'REVIEWING');
  if (active) {
    await admin.post(`/evaluation-workflow/${active.id}/sync-roster`, {});
  }
  return students;
}

async function ensureActiveTerm(admin, log) {
  const terms = asList(await admin.get('/terms'));
  let term = terms.find((t) => t.status === 'ACTIVE' || t.status === 'REVIEWING') || terms.find((t) => t.status === 'UPCOMING');
  if (!term) {
    const now = Date.now();
    const res = await admin.post('/terms', {
      name: '[SIM] Học kỳ kiểm thử tương tác',
      code: `SIM_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${String(now).slice(-4)}`,
      startDate: iso(now - days(15)),
      endDate: iso(now + days(30)),
      submissionDeadline: iso(now + days(10)),
      reviewDeadline: iso(now + days(20)),
      appealDeadline: iso(now + days(25)),
      rubricSourceType: 'DEFAULT',
      evidenceBasisWorkflowEnabled: true,
    });
    if (!res.ok) throw new Error(`Tạo kỳ thất bại: ${res.message}`);
    term = res.data;
    log?.(`Đã tạo kỳ ${term.code} (UPCOMING).`);
  }
  const rub = await admin.get(`/terms/${term.id}/rubric`);
  const rv = rub.data?.rubricVersion;
  if (term.status === 'UPCOMING') {
    const act = await admin.post(`/terms/${term.id}/activate`, { confirmPublishedRubricVersionId: rv.id });
    if (!act.ok) throw new Error(`Kích hoạt kỳ thất bại: ${act.message}`);
    term = act.data;
    log?.(`Đã kích hoạt kỳ ${term.code} sang ACTIVE.`);
  }
  const criteriaByCode = new Map();
  for (const cat of rv?.categories || []) for (const c of cat.criteria || []) criteriaByCode.set(String(c.code), c);
  return { term, criteriaByCode };
}

async function ensureBaseContext(log, { studentCount = 1, facultyScope = 'BOTH' } = {}) {
  const admin = await loginAdmin();
  const { faculties, classes } = await ensureFacultyAndClasses(admin);
  const cnttStaff = await ensureStaff(admin, faculties, 'CNTT', 'sim.staff.cntt@dut.udn.vn', 'SIM Cán bộ Khoa CNTT');
  const dienStaff = await ensureStaff(admin, faculties, 'DIEN', 'sim.staff.dien@dut.udn.vn', 'SIM Cán bộ Khoa Điện');
  const staffs = [cnttStaff, dienStaff];
  const { term, criteriaByCode } = await ensureActiveTerm(admin, log);
  const students = await ensureStudents(admin, faculties, classes, studentCount, facultyScope);
  return { admin, faculties, classes, staffs, staffByFac: new Map(staffs.map((s) => [s.facultyCode, s])), term, criteriaByCode, students };
}

async function createAndConfirmActivity({ api, termId, criterionId, name, organizer, participants }) {
  const act = await api.post('/activities', {
    termId, criterionId, name, type: 'INTERNAL', organizer, startDate: iso(Date.now() - days(4)),
  });
  if (!act.ok) throw new Error(`Tạo hoạt động ${name} thất bại: ${act.message}`);
  if (!participants.length) return act.data;
  const add = await api.post(`/activities/${act.data.id}/attendance/batch`, { participants });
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

function academicPresetRows(studentCode, preset) {
  let tc1 = { examBans: 0, classWarnings: 0 };
  let tc3 = { academicTier: 'AVERAGE', improvedFromPreviousTerm: false, academicWarning: false };
  let tc7 = {
    tuitionCompliance: true, studentWeekParticipation: true, disciplinaryViolation: false,
    nonCauseAccountLocks: 0, classTaskFailures: 0, unexcusedClassMeetingAbsences: 0,
    excusedClassMeetingAbsences: 0, requiredSurveyParticipation: true,
  };
  if (preset === 'good_up') tc3 = { academicTier: 'GOOD', improvedFromPreviousTerm: true, academicWarning: false };
  else if (preset === 'below_no_warn') tc3 = { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: false };
  else if (preset === 'below_warn') tc3 = { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: true };
  else if (preset === 'absent_debt') {
    tc1 = { examBans: 1, classWarnings: 1 };
    tc7 = { ...tc7, tuitionCompliance: false, studentWeekParticipation: false, nonCauseAccountLocks: 1 };
  }
  return [
    { studentCode, criterionCode: '1', data: tc1 },
    { studentCode, criterionCode: '3', data: tc3 },
    { studentCode, criterionCode: '7', data: tc7 },
  ];
}

async function waitAiIdle(admin, termId, timeoutMs = 180000) {
  await waitFor(async () => {
    const q = asList(await admin.get('/ai-jobs', { query: { termId, status: 'QUEUED', pageSize: 100 } }));
    const p = asList(await admin.get('/ai-jobs', { query: { termId, status: 'PROCESSING', pageSize: 100 } }));
    return q.length + p.length === 0;
  }, { timeoutMs, intervalMs: 1500, label: 'AI Worker xử lý xong job MOCK' });
}

// ==========================================
// CÁC ACTION CHO PANEL (:4100)
// ==========================================

async function seedCtsvBaseGroundings(ctx, students, log = null) {
  const list = (students || []).filter((s) => s?.studentCode);
  if (!list.length) return;
  const acadRows = list.flatMap((sv, idx) =>
    academicPresetRows(sv.studentCode, list.length >= 6 && idx % 6 === 5 ? 'below_no_warn' : 'good_up'),
  );
  const preAcad = await ctx.admin.post('/grounding-import/preview', {
    termId: ctx.term.id,
    type: 'ACADEMIC',
    source: 'SIM_CTSV_HocVu_Base.xlsx',
    rows: acadRows,
  });
  const validAcadRows = Array.isArray(preAcad.data?.validRows) && preAcad.data.validRows.length
    ? preAcad.data.validRows
    : acadRows;
  const confAcad = await ctx.admin.post('/grounding-import/confirm', {
    termId: ctx.term.id,
    previewTermId: ctx.term.id,
    type: 'ACADEMIC',
    source: 'SIM_CTSV_HocVu_Base.xlsx',
    validRows: validAcadRows,
  });
  let acadOkCount = confAcad.ok ? list.length : 0;
  if (!confAcad.ok) {
    if (log) log(`Import gộp Học vụ bị chặn (${confAcad.data?.message || preAcad.data?.message || confAcad.status}), chuyển sang nạp từng SV còn mở...`);
    for (let idx = 0; idx < list.length; idx++) {
      const sv = list[idx];
      const rows = academicPresetRows(sv.studentCode, list.length >= 6 && idx % 6 === 5 ? 'below_no_warn' : 'good_up');
      const pOne = await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_CTSV_HocVu_Base.xlsx', rows });
      const vOne = Array.isArray(pOne.data?.validRows) ? pOne.data.validRows : rows;
      if (!vOne.length) continue;
      const r = await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_CTSV_HocVu_Base.xlsx', validRows: vOne });
      if (r.ok) acadOkCount++;
    }
  }

  const clubTargets = list.slice(0, Math.max(1, Math.ceil(list.length * 0.35)));
  const clubRows = clubTargets.map((sv, idx) => ({
    studentCode: sv.studentCode,
    criterionCode: '4',
    organizationName: idx % 2 === 0 ? 'CLB Nghiên cứu Khoa học & AI' : 'CLB Khởi nghiệp Sáng tạo',
    roleTitle: 'Thành viên',
  }));
  const preClub = await ctx.admin.post('/grounding-import/preview', {
    termId: ctx.term.id,
    type: 'CLUB_LEADERSHIP',
    source: 'SIM_CTSV_CLB_Base.xlsx',
    rows: clubRows,
  });
  const validClubRows = Array.isArray(preClub.data?.validRows) ? preClub.data.validRows : clubRows;
  const confClub = validClubRows.length
    ? await ctx.admin.post('/grounding-import/confirm', {
        termId: ctx.term.id,
        previewTermId: ctx.term.id,
        type: 'CLUB_LEADERSHIP',
        source: 'SIM_CTSV_CLB_Base.xlsx',
        validRows: validClubRows,
      })
    : { ok: false, status: 'SKIPPED', data: { message: 'Không có dòng CLB hợp lệ' } };
  if (!confClub.ok && log) {
    log(`Bỏ qua CLB TC4 (${confClub.data?.message || confClub.status}).`);
  }

  const participants = list.slice(0, Math.max(1, Math.ceil(list.length * 0.6))).map((s, j) => ({
    studentCode: s.studentCode,
    formRole: j % 2 === 0 ? 'THAM_GIA_CHINH' : 'CO_VU',
  }));
  try {
    await createAndConfirmActivity({
      api: ctx.admin,
      termId: ctx.term.id,
      criterionId: ctx.criteriaByCode.get('9').id,
      name: `[SIM] Tuần lễ Sinh hoạt Công dân & Văn nghệ Trường (${list.length} SV)`,
      organizer: 'Phòng CTSV & Đoàn Trường',
      participants,
    });
  } catch (err) {
    if (log) log(`Bỏ qua điểm danh hoạt động TC9 (${err?.message || 'mục đã chốt trên phiếu hiện tại'}).`);
  }
  if (log) {
    log(`Đã bơm dữ liệu CTSV nền (Học vụ TC1/3/7 cho ${acadOkCount}/${list.length} SV, CLB TC4 cho ${confClub.ok ? clubTargets.length : 0} SV).`);
  }
}

export async function actionResetBase(_body, log) {
  stopServer(log);
  await dbReset(log);
  await startServer({ detached: true, log });
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  await seedCtsvBaseGroundings(ctx, ctx.students, log);
  return {
    message: `Đã reset sạch edupoint_sim_db, khởi tạo kỳ ${ctx.term.code} (ACTIVE), 2 STAFF, SV sim.sv.0001 và dữ liệu CTSV nền (TC1/3/7, CLB TC4, Hoạt động Trường).`,
    nextUrl: feUrl('/login'),
    nextLabel: 'Mở trang Đăng nhập FE',
  };
}

async function syncStudentSelfScoresFromSuggested(svApi, termId, overridesByCode = {}, log = null, fillRemainingMax = false) {
  const mine = await svApi.get('/assessments/me', { query: { termId } });
  if (!mine.ok) throw new Error(`Không đọc được phiếu SV: ${mine.message}`);
  const subStatus = mine.data?.submission?.status;
  if (subStatus === 'SUBMITTED') {
    if (log) log('ℹ️ Phiếu đang ở trạng thái SUBMITTED (đã nộp), giữ nguyên điểm SV tự chấm hiện tại.');
    return null;
  }
  const scores = [];
  for (const cat of mine.data?.categories || []) {
    for (const c of cat.criteria || []) {
      const a = c.assessment || c;
      let score;
      if (overridesByCode[c.code] !== undefined) {
        score = Number(overridesByCode[c.code]);
      } else if (a.suggestedScore !== null && a.suggestedScore !== undefined) {
        score = Number(a.suggestedScore);
      } else if (fillRemainingMax) {
        score = Number(c.maxScore || 0);
      } else if (a.selfScore !== null && a.selfScore !== undefined) {
        score = Number(a.selfScore);
      } else {
        score = 0;
      }
      scores.push({ criterionId: c.id, score: Math.min(Number(c.maxScore || 0), Math.max(0, score)) });
    }
  }
  const save = await svApi.post('/assessments/me/save', { scores }, { query: { termId } });
  if (!save.ok) throw new Error(`Lưu điểm SV tự chấm thất bại: ${save.message}`);
  return scores;
}

export async function actionStudentInit(body, log) {
  const preset = body.academicPreset || 'all16_clean';
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);

  const attachEv = async (code, title, fileName, seed) => {
    const crit = ctx.criteriaByCode.get(code);
    if (!crit) return;
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id,
      criterionId: crit.id,
      declaredActivityName: title,
      declaredRole: 'THAM_GIA_CHINH',
      evidenceType: 'GIAY_XAC_NHAN',
      participationDate: iso(Date.now() - days(3)),
      draft: true,
    });
    if (!ev.ok) return;
    await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
      fileName,
      fileType: 'image/png',
      fileData: pngDataUrl(seed),
    });
  };

  if (preset === 'all16_clean' || preset === 'all16_errors') {
    log(`Bơm đầy đủ Hoạt động (TC8,9,10,12,13), CLB TC4, BCS TC14 & Học vụ cho ${sv.studentCode}...`);
    for (const [code, name, org] of [
      ['8', `[SIM] Diễn đàn Sinh viên Trường (${Date.now().toString().slice(-4)})`, 'Đoàn Trường'],
      ['9', `[SIM] Hội thao Sinh viên (${Date.now().toString().slice(-4)})`, 'Đoàn Trường'],
      ['10', `[SIM] Tuyên truyền Pháp luật (${Date.now().toString().slice(-4)})`, 'Đoàn Trường'],
      ['12', `[SIM] Chủ nhật xanh Khoa (${Date.now().toString().slice(-4)})`, `Đoàn Khoa ${sv.facultyCode}`],
      ['13', `[SIM] Cộng tác viên Tổ chức (${Date.now().toString().slice(-4)})`, 'Phòng CTSV'],
    ]) {
      await createAndConfirmActivity({
        api: code === '12' ? stf.api : ctx.admin,
        termId: ctx.term.id,
        criterionId: ctx.criteriaByCode.get(code).id,
        name,
        organizer: org,
        participants: [{ studentCode: sv.studentCode, formRole: code === '13' ? 'BAN_TO_CHUC' : 'THAM_GIA_CHINH' }],
      });
    }
    const clb = [{ studentCode: sv.studentCode, criterionCode: '4', organizationName: 'CLB Nghiên cứu Khoa học & AI', roleTitle: 'Thành viên' }];
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB.xlsx', rows: clb });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB.xlsx', validRows: clb });

    const bcs = [{ studentCode: sv.studentCode, criterionCode: '14', organizationName: `Ban cán sự ${sv.facultyCode}_22T1`, roleTitle: 'Lớp trưởng' }];
    await stf.api.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS.xlsx', rows: bcs });
    await stf.api.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS.xlsx', validRows: bcs });

    const acad = academicPresetRows(sv.studentCode, 'good_up');
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx', rows: acad });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx', validRows: acad });

    if (preset === 'all16_clean') {
      await attachEv('5', '[SIM:GREEN] Giải NCKH Sinh viên', 'mock_green_tc5.png', `p1-5-${Date.now()}`);
      await attachEv('15', '[SIM:GREEN] Giấy khen Hoàn thành xuất sắc', 'mock_green_tc15.png', `p1-15-${Date.now()}`);
      await attachEv('16', '[SIM:GREEN] Giấy khen Cấp Trường', 'mock_green_tc16.png', `p1-16-${Date.now()}`);
    } else {
      await attachEv('8', '[SIM:GREEN] Minh chứng chuẩn', 'mock_green_p2.png', `p2-g-${Date.now()}`);
      await attachEv('9', '[SIM:YELLOW] Minh chứng nghi ngờ nhẹ', 'mock_yellow_p2.png', `p2-y-${Date.now()}`);
      await attachEv('10', '[SIM:RED] Minh chứng sai thông tin', 'mock_red_p2.png', `p2-r-${Date.now()}`);
      await attachEv('12', '[SIM:DUP_1] Minh chứng gốc', 'mock_dup_p2a.png', 'PRESET2_DUP_SEED');
      await attachEv('12', '[SIM:DUP_2] Minh chứng trùng SHA256', 'mock_dup_p2b.png', 'PRESET2_DUP_SEED');
      await attachEv('15', '[SIM:TIMEOUT] Minh chứng AI quá giờ', 'mock_timeout_p2.png', `p2-t-${Date.now()}`);
      await attachEv('16', '[SIM:SLOW] Minh chứng AI xử lý chậm', 'mock_slow_p2.png', `p2-s-${Date.now()}`);
    }
    const saved = await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, {}, log, true);
    if (saved) log(`Đã khởi tạo Preset "${preset}" đủ 16/16 tiêu chí cho ${sv.studentCode}.`);
  } else if (preset === 'violations') {
    const acadRows = [
      { studentCode: sv.studentCode, criterionCode: '1', data: { examBans: 1, classWarnings: 1 } },
      { studentCode: sv.studentCode, criterionCode: '3', data: { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: true } },
      {
        studentCode: sv.studentCode,
        criterionCode: '7',
        data: {
          tuitionCompliance: false, studentWeekParticipation: false, disciplinaryViolation: false,
          nonCauseAccountLocks: 1, classTaskFailures: 1, unexcusedClassMeetingAbsences: 1,
          excusedClassMeetingAbsences: 0, requiredSurveyParticipation: true,
        },
      },
    ];
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_ViPham.xlsx', rows: acadRows });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_ViPham.xlsx', validRows: acadRows });
    const saved = await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, {}, log, true);
    if (saved) log(`Đã khởi tạo Preset Vi phạm Học vụ & Nội quy (TC1, TC3=0đ, TC7=0đ) cho ${sv.studentCode}.`);
  } else if (preset === 'default_pass_clean') {
    await createAndConfirmActivity({
      api: ctx.admin,
      termId: ctx.term.id,
      criterionId: ctx.criteriaByCode.get('9').id,
      name: `[SIM] Văn nghệ TC9 (Chính + Cổ vũ) ${Date.now().toString().slice(-4)}`,
      organizer: 'Đoàn Trường',
      participants: [{ studentCode: sv.studentCode, formRole: 'THAM_GIA_CHINH' }],
    });
    await createAndConfirmActivity({
      api: ctx.admin,
      termId: ctx.term.id,
      criterionId: ctx.criteriaByCode.get('9').id,
      name: `[SIM] Cổ vũ Thể thao TC9 ${Date.now().toString().slice(-4)}`,
      organizer: 'Đoàn Trường',
      participants: [{ studentCode: sv.studentCode, formRole: 'CO_VU' }],
    });
    await createAndConfirmActivity({
      api: stf.api,
      termId: ctx.term.id,
      criterionId: ctx.criteriaByCode.get('12').id,
      name: `[SIM] Tình nguyện HĐPVCĐ TC12 ${Date.now().toString().slice(-4)}`,
      organizer: `Đoàn Khoa ${sv.facultyCode}`,
      participants: [{ studentCode: sv.studentCode, formRole: 'THAM_GIA_CHINH' }],
    });
    const saved = await syncStudentSelfScoresFromSuggested(
      sv.api,
      ctx.term.id,
      { '5': 0, '13': 0, '16': 0 },
      log,
      true,
    );
    if (saved) log(`Đã khởi tạo Preset Sạch trơn (DEFAULT_PASS TC2/6/11, TC5/13/16=0đ, TC9 cổ vũ, TC12) cho ${sv.studentCode}.`);
  } else {
    log(`Bơm hoạt động Trường & Khoa cho ${sv.studentCode}...`);
    await createAndConfirmActivity({
      api: ctx.admin, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('8').id,
      name: `[SIM] Diễn đàn Sinh viên Trường (${Date.now().toString().slice(-4)})`,
      organizer: 'Đoàn Thanh niên ĐHBK',
      participants: [{ studentCode: sv.studentCode, formRole: 'THAM_GIA_CHINH' }],
    });
    await createAndConfirmActivity({
      api: stf.api, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('12').id,
      name: `[SIM] Chủ nhật xanh Khoa (${Date.now().toString().slice(-4)})`,
      organizer: `Đoàn Khoa ${sv.facultyCode}`,
      participants: [{ studentCode: sv.studentCode, formRole: 'THAM_GIA_CHINH' }],
    });

    log(`Nhập CLB TC4 & Ban cán sự TC14 cho ${sv.studentCode}...`);
    const clb = [{ studentCode: sv.studentCode, criterionCode: '4', organizationName: 'CLB Nghiên cứu Khoa học & AI', roleTitle: 'Thành viên' }];
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB.xlsx', rows: clb });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB.xlsx', validRows: clb });

    const bcs = [{ studentCode: sv.studentCode, criterionCode: '14', organizationName: `Ban cán sự ${sv.facultyCode}_22T1`, roleTitle: 'Lớp trưởng' }];
    await stf.api.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS.xlsx', rows: bcs });
    await stf.api.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS.xlsx', validRows: bcs });

    log(`Nhập dữ liệu Học vụ (${preset}) cho ${sv.studentCode}...`);
    const acad = academicPresetRows(sv.studentCode, preset);
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx', rows: acad });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu.xlsx', validRows: acad });

    const saved = await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, {}, log, true);
    if (saved) log(`Đã đồng bộ điểm SV tự chấm khớp theo gói (${preset}) cho ${sv.studentCode}.`);
  }

  return {
    message: `Đã xong! Kỳ ${ctx.term.code}, Preset "${preset}" đã sẵn sàng cho ${sv.studentCode}.`,
    nextUrl: feUrl(`/student/scores?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phiếu rèn luyện SV',
  };
}

export async function actionStudentDraft(body, log) {
  const scenario = String(body.aiScenario || 'MIX').toUpperCase();
  const evidenceMode = String(body.evidenceMode || 'PARTIAL').toUpperCase();
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];

  const fileMap = {
    GREEN: 'mock_green_demo.png',
    YELLOW: 'mock_yellow_demo.png',
    RED: 'mock_red_demo.png',
    DUPLICATE: 'mock_dup_demo.png',
    SLOW: 'mock_slow_demo.png',
    TIMEOUT: 'mock_timeout_demo.png',
    ERROR: 'mock_error_demo.png',
  };

  async function attachDraftEvidence(criterionCode, title, fileName, imgSeed) {
    const crit = ctx.criteriaByCode.get(criterionCode);
    if (!crit) return;
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id, criterionId: crit.id,
      declaredActivityName: title,
      declaredRole: 'THAM_GIA_CHINH', evidenceType: 'GIAY_XAC_NHAN', participationDate: iso(Date.now() - days(2)), draft: true,
    });
    if (!ev.ok) throw new Error(`Tạo minh chứng nháp (${criterionCode}) thất bại: ${ev.message}`);
    const up = await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
      fileName, fileType: 'image/png', fileData: pngDataUrl(imgSeed),
    });
    if (!up.ok) throw new Error(`Upload tệp (${fileName}) thất bại: ${up.message}`);
  }

  const overrides = {};
  if (evidenceMode === 'NONE') {
    const existing = asList(await sv.api.get('/evidence', { query: { termId: ctx.term.id, studentId: sv.id, pageSize: 100 } }));
    let removed = 0;
    for (const e of existing) {
      if (e.status === 'DRAFT') {
        const del = await sv.api.delete(`/evidence/${e.id}`);
        if (del.ok) removed += 1;
      }
    }
    const saved = await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, overrides, log, false);
    log(`Chế độ KHÔNG có minh chứng: đã xóa ${removed} minh chứng nháp, không tạo minh chứng mới${saved ? '' : ' (phiếu đã nộp)'}.`);
    return {
      message: `Đã đặt chế độ KHÔNG có minh chứng cho ${sv.studentCode}. Mở /student/scores để kiểm tra.`,
      nextUrl: feUrl(`/student/scores?termId=${ctx.term.id}`),
      nextLabel: 'Mở Phiếu rèn luyện SV',
    };
  }

  const allEvidenceCodes = ['4', '5', '8', '9', '10', '12', '13', '14', '15', '16'];
  const targetCodes = evidenceMode === 'ALL'
    ? allEvidenceCodes
    : (scenario === 'MIX' ? ['9', '10', '15'] : ['8', '9', '12']);

  if (scenario === 'MIX') {
    const cycle = [
      { tag: 'GREEN', prefix: 'mock_green', desc: 'hợp lệ' },
      { tag: 'YELLOW', prefix: 'mock_yellow', desc: 'nghi ngờ nhẹ' },
      { tag: 'RED', prefix: 'mock_red', desc: 'nghi vấn' },
    ];
    for (let i = 0; i < targetCodes.length; i += 1) {
      const code = targetCodes[i];
      const pick = cycle[i % cycle.length];
      await attachDraftEvidence(
        code,
        `[SIM:${pick.tag}] Minh chứng TC${code} ${pick.desc}`,
        `${pick.prefix}_tc${code}.png`,
        `panel-mix-${pick.tag}-${code}-${Date.now()}`,
      );
      overrides[code] = Number(ctx.criteriaByCode.get(code)?.maxScore || 0);
    }
  } else {
    if (scenario === 'DUPLICATE') {
      await attachDraftEvidence(targetCodes[0], '[SIM] Minh chứng gốc trước trùng lặp', 'mock_dup_original.png', 'PANEL_DUP_IMG');
    }
    for (const code of targetCodes) {
      await attachDraftEvidence(
        code,
        `[SIM:${scenario}] Minh chứng TC${code} kiểm thử`,
        fileMap[scenario] || 'mock_green_demo.png',
        scenario === 'DUPLICATE' ? 'PANEL_DUP_IMG' : `panel-${scenario}-${code}-${Date.now()}`,
      );
      overrides[code] = Number(ctx.criteriaByCode.get(code)?.maxScore || 0);
    }
  }

  const saved = await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, overrides, log);
  log(saved
    ? `Đã tạo minh chứng nháp (${evidenceMode} · ${scenario}) + đồng bộ điểm SV tự chấm cho ${sv.studentCode} (CHƯA nộp).`
    : `Đã tạo minh chứng (${evidenceMode} · ${scenario}) cho ${sv.studentCode} (giữ nguyên điểm vì phiếu đã nộp).`);

  return {
    message: `Đã tạo minh chứng (${evidenceMode} · ${scenario}) và lưu điểm SV tự chấm. Mở /student/scores để kiểm tra và bấm Nộp phiếu.`,
    nextUrl: feUrl(`/student/scores?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phiếu rèn luyện SV',
  };
}

export async function actionStudentSubmitAndWaitAi(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const sub = await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  if (!sub.ok) throw new Error(`Nộp phiếu thất bại: ${sub.message}`);
  log(`Đã nộp phiếu cho ${sv.studentCode}, đang chờ AI_MODE=MOCK chấm minh chứng...`);
  await waitAiIdle(ctx.admin, ctx.term.id, 60000);
  log(`AI_MODE=MOCK đã chấm xong toàn bộ minh chứng của ${sv.studentCode}.`);
  return {
    message: `SV ${sv.studentCode} đã nộp phiếu và AI_MODE=MOCK đã chấm xong! Bạn có thể xem kết quả bên SV hoặc vào Khoa duyệt.`,
    nextUrl: feUrl(`/officer/queue?termId=${ctx.term.id}`),
    nextLabel: 'Mở Hàng đợi Khoa xem AI',
  };
}

export async function actionStudentDeadline(body, log) {
  const mode = body.mode || 'reopen';
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];

  if (mode === 'expire') {
    const r = await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });
    if (!r.ok) throw new Error(r.message);
    log('Đã đặt submissionDeadline về quá khứ.');
  } else if (mode === 'reopen') {
    const r = await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() + days(20)) });
    if (!r.ok) throw new Error(r.message);
    log('Đã mở lại submissionDeadline (+20 ngày).');
  } else if (mode === 'extend') {
    const r = await ctx.admin.post('/deadline-extensions', {
      termId: ctx.term.id, targetType: 'STUDENT', targetId: sv.id, type: 'SUBMISSION',
      deadline: iso(Date.now() + days(10)), reason: 'Panel gia hạn SUBMISSION riêng cho SV test',
    });
    if (!r.ok) throw new Error(r.message);
    log(`Đã gia hạn SUBMISSION riêng cho ${sv.studentCode}.`);
  } else if (mode === 'revoke_ext') {
    const exts = asList(await ctx.admin.get('/deadline-extensions', { query: { termId: ctx.term.id } }))
      .filter((e) => e.targetId === sv.id && e.type === 'SUBMISSION' && !e.revokedAt);
    for (const e of exts) await ctx.admin.delete(`/deadline-extensions/${e.id}`);
    log(`Đã thu hồi ${exts.length} gia hạn SUBMISSION của ${sv.studentCode}.`);
  }
  return {
    message: 'Đã cập nhật hạn nộp / gia hạn. Hãy F5 tab Sinh viên để kiểm tra khóa/mở nút.',
    nextUrl: feUrl(`/student/scores?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phiếu rèn luyện SV',
  };
}

export async function actionTermState(body, log) {
  const target = body.target || 'ACTIVE';
  const forceSimOnly = Boolean(body.force);
  const ctx = await ensureBaseContext(log, { studentCount: 1 });

  if (target === 'CLOSED') {
    const res = await ctx.admin.post(`/terms/${ctx.term.id}/close`, {});
    if (!res.ok) {
      if (!forceSimOnly) throw new Error(`Chưa đủ điều kiện đóng kỳ: ${res.message}`);
      const prisma = prismaClient();
      try {
        await prisma.term.update({ where: { id: ctx.term.id }, data: { status: 'CLOSED' } });
      } finally {
        await prisma.$disconnect();
      }
      log('⚠️ Đã ép trạng thái kỳ sang CLOSED trên riêng edupoint_sim_db để test khóa UI.');
    } else {
      log('Đã chốt kỳ CLOSED qua API.');
    }
  } else if (target === 'CORRECTION_ONLY') {
    if (ctx.term.status !== 'CLOSED') {
      const closeRes = await ctx.admin.post(`/terms/${ctx.term.id}/close`, {});
      if (!closeRes.ok) {
        if (!forceSimOnly) throw new Error(`Cần chốt kỳ CLOSED trước khi mở correctionOnly: ${closeRes.message}`);
        const prisma = prismaClient();
        try {
          await prisma.term.update({ where: { id: ctx.term.id }, data: { status: 'CLOSED' } });
        } finally {
          await prisma.$disconnect();
        }
      }
    }
    const r = await ctx.admin.post(`/terms/${ctx.term.id}/reopen`, { reason: 'Panel mở lại kỳ chế độ correctionOnly' });
    if (!r.ok) throw new Error(r.message);
    log('Đã mở lại kỳ ở chế độ correctionOnly.');
  } else {
    const prisma = prismaClient();
    try {
      await prisma.term.update({
        where: { id: ctx.term.id },
        data: { status: 'ACTIVE', submissionDeadline: new Date(Date.now() + days(20)), reviewDeadline: new Date(Date.now() + days(35)), appealDeadline: new Date(Date.now() + days(50)) },
      });
    } finally {
      await prisma.$disconnect();
    }
    log('Đã đưa kỳ về ACTIVE (mở nộp bình thường).');
  }
  return {
    message: `Trạng thái kỳ hiện tại đã chuyển sang ${target}. Hãy F5 tab trình duyệt đang test.`,
    nextUrl: feUrl('/student'),
    nextLabel: 'Mở FE xem trạng thái mới',
  };
}

export async function actionStudentFastPublish(body, log) {
  const withRejected = Boolean(body.withRejected);
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);

  if (withRejected) {
    const tc10 = ctx.criteriaByCode.get('10');
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id, criterionId: tc10.id,
      declaredActivityName: '[SIM] Minh chứng bị từ chối để test Phúc khảo',
      declaredRole: 'THAM_GIA_CHINH', evidenceType: 'GIAY_XAC_NHAN', participationDate: iso(Date.now() - days(3)), draft: true,
    });
    if (ev.ok) {
      await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
        fileName: 'mock_red_appeal.png', fileType: 'image/png', fileData: pngDataUrl(`appeal-red-${Date.now()}`),
      });
    }
  }

  const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
  const scores = (mine.data?.categories || []).flatMap((cat) => cat.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
  await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
  await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  log(`Đã nộp phiếu cho ${sv.studentCode}, chờ AI Worker...`);
  await waitAiIdle(ctx.admin, ctx.term.id);

  // Khoa duyệt minh chứng (nếu là mock_red_appeal -> REJECTED, còn lại APPROVED)
  const evList = asList(await stf.api.get('/evidence', { query: { termId: ctx.term.id, studentId: sv.id, pageSize: 50 } }));
  for (const e of evList) {
    if (['APPROVED', 'REJECTED'].includes(e.status)) continue;
    await stf.api.post(`/evidence/${e.id}/claim`, {});
    const isRed = e.declaredActivityName?.includes('bị từ chối');
    await stf.api.post(`/evidence/${e.id}/review`, {
      action: isRed ? 'REJECTED' : 'APPROVED',
      comment: isRed ? 'Từ chối mẫu để test phúc khảo' : 'Xác nhận hợp lệ',
      ...(isRed ? { rejectBasis: 'INCONSISTENT_OR_DUPLICATE' } : {}),
    });
  }

  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });
  await staffVerifyAndSendAll(ctx, log, 0);
  const pub = await ctx.admin.post(`/evaluation-workflow/${ctx.term.id}/publish`, {});
  if (!pub.ok) throw new Error(`Công bố thất bại: ${pub.message}`);
  log('Đã công bố kết quả toàn trường.');
  return {
    message: `Đã công bố kết quả! Mở /student/appeals (${sv.email}) để TỰ bấm gửi đơn phúc khảo${withRejected ? ' (có sẵn minh chứng REJECTED)' : ''}.`,
    nextUrl: feUrl(`/student/appeals?termId=${ctx.term.id}`),
    nextLabel: 'Mở trang Phúc khảo SV',
  };
}

// ==========================================
// TAB 2: STAFF / KHOA
// ==========================================

function scenarioForStaffPump(i) {
  const mod = i % 10;
  if (mod < 4) return 'GREEN';
  if (mod < 6) return 'YELLOW';
  if (mod === 6) return 'RED';
  if (mod === 7) return 'DUP';
  if (mod === 8) return 'TIMEOUT';
  return i % 20 === 9 ? 'NOT_SUBMITTED' : 'DRAFT';
}

export async function actionStaffPumpStudents(body, log) {
  const count = Math.max(4, Math.min(100, Number(body.count ?? 20)));
  const facultyScope = body.facultyScope === 'CNTT' ? 'CNTT' : 'BOTH';
  log(`Khởi tạo ${count} SV (${facultyScope})...`);
  const ctx = await ensureBaseContext(log, {
    studentCount: count,
    facultyScope: count >= 18 && facultyScope === 'BOTH' ? 'MATRIX18' : facultyScope,
  });

  if (new Date(ctx.term.reviewDeadline).getTime() < Date.now() + days(1)) {
    await ctx.admin.patch(`/terms/${ctx.term.id}`, {
      submissionDeadline: iso(Date.now() + days(10)),
      reviewDeadline: iso(Date.now() + days(20)),
      appealDeadline: iso(Date.now() + days(25)),
    });
    log('Đã tự mở lại hạn chấm Khoa (+10 ngày sau SV) để bạn thao tác ngay.');
  }

  // Lọc các SV còn ở trạng thái WORKING/RETURNED (chưa SENT/PUBLISHED/EXCLUDED) để tránh lỗi khóa phiếu
  const wfRows = asList(await ctx.admin.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } }));
  const lockedStates = new Set(['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED', 'EXCLUDED']);
  const writableIds = new Set(wfRows.filter((r) => !lockedStates.has(r.state)).map((r) => r.studentId));
  const writableStudents = ctx.students.filter((s) => writableIds.has(s.id));

  // Bơm hoạt động nền cho ~40% SV còn mở phiếu
  const sampleAct = writableStudents.slice(0, Math.max(0, Math.floor(count * 0.4)));
  if (sampleAct.length) {
    await createAndConfirmActivity({
      api: ctx.admin, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('9').id,
      name: `[SIM] Văn nghệ Trường (${count} SV)`, organizer: 'Đoàn Trường',
      participants: sampleAct.map((s, j) => ({ studentCode: s.studentCode, formRole: j % 2 === 0 ? 'THAM_GIA_CHINH' : 'CO_VU' })),
    });
    const cnttSample = sampleAct.filter((s) => s.facultyCode === 'CNTT');
    if (cnttSample.length) {
      await createAndConfirmActivity({
        api: ctx.staffs[0].api, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('12').id,
        name: `[SIM] Tình nguyện CNTT (${count} SV)`, organizer: 'Đoàn Khoa CNTT',
        participants: cnttSample.map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
      });
    }
  }

  // Nộp & tải minh chứng AI Mock song song
  const tc8 = ctx.criteriaByCode.get('8');
  log('Đang cho SV tự chấm & tải minh chứng AI Mock...');
  const extraStudents = (count >= 18 ? ctx.students.slice(18) : ctx.students).filter((s) => writableIds.has(s.id));
  if (extraStudents.length) {
    await seedCtsvBaseGroundings(ctx, extraStudents, log);
  }
  if (count >= 18) {
    await seedMatrix18({ ...ctx, students: writableStudents }, log);
  }
  await pool(extraStudents, 10, async (sv, i) => {
    const scenario = scenarioForStaffPump(i);
    if (scenario === 'NOT_SUBMITTED') return;
    const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
    const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
    await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
    if (scenario === 'DRAFT') return;

    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id, criterionId: tc8.id,
      declaredActivityName: `[SIM:${scenario}] Minh chứng ${sv.studentCode}`,
      declaredRole: 'THAM_GIA_CHINH', evidenceType: 'GIAY_XAC_NHAN', participationDate: iso(Date.now() - days(3)), draft: true,
    });
    if (!ev.ok) return;
    const nameMap = { GREEN: 'mock_green', YELLOW: 'mock_yellow', RED: 'mock_red', DUP: 'mock_dup', TIMEOUT: 'mock_timeout' };
    await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
      fileName: `${nameMap[scenario]}_${i}.png`,
      fileType: 'image/png',
      fileData: pngDataUrl(scenario === 'DUP' ? 'STAFF_PUMP_DUP' : `${scenario}-${sv.studentCode}`),
    });
    await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  });

  log('Đang chờ AI Worker (MOCK) xử lý xong hàng đợi...');
  await waitAiIdle(ctx.admin, ctx.term.id, Math.max(120000, count * 4000));
  return {
    message: `Đã xong! Đã bơm ${count} SV với đủ kịch bản GREEN/YELLOW/RED/DUP/TIMEOUT (CHƯA duyệt). Mở /officer/queue để tự duyệt!`,
    nextUrl: feUrl(`/officer/queue?termId=${ctx.term.id}`),
    nextLabel: 'Mở Hàng đợi duyệt (Khoa)',
  };
}

export async function actionStaffPumpGrounding(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 6 });
  const svClean = ctx.students.slice(-2);
  const svData = ctx.students.slice(0, 4);

  await createAndConfirmActivity({
    api: ctx.staffs[0].api, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('12').id,
    name: `[SIM] HĐPVCĐ Khoa (${Date.now().toString().slice(-4)})`, organizer: 'Đoàn Khoa CNTT',
    participants: svData.filter((s) => s.facultyCode === 'CNTT').map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
  });
  const clbRows = svData.map((s) => ({ studentCode: s.studentCode, criterionCode: '4', organizationName: 'CLB Học thuật DUT', roleTitle: 'Thành viên' }));
  await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_Extra.xlsx', rows: clbRows });
  await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_Extra.xlsx', validRows: clbRows });

  const bcsRows = svData.filter((s) => s.facultyCode === 'CNTT').map((s) => ({ studentCode: s.studentCode, criterionCode: '14', organizationName: 'Lớp CNTT_22T1', roleTitle: 'Lớp trưởng' }));
  if (bcsRows.length) {
    await ctx.staffs[0].api.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS_Extra.xlsx', rows: bcsRows });
    await ctx.staffs[0].api.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS_Extra.xlsx', validRows: bcsRows });
  }

  log(`Đã chừa ${svClean.map((s) => s.studentCode).join(', ')} sạch trơn để test DEFAULT_PASS.`);
  return {
    message: 'Đã xong! Mở /officer/activities hoặc /officer/grounding-import để kiểm tra hoạt động & căn cứ.',
    nextUrl: feUrl(`/officer/grounding-import?termId=${ctx.term.id}`),
    nextLabel: 'Mở trang Nhập căn cứ (Khoa)',
  };
}

export async function actionStaffPrepareAppeals(body, log) {
  const appealCount = Math.max(1, Math.min(5, Number(body.appealCount ?? 3)));
  const ctx = await ensureBaseContext(log, { studentCount: Math.max(6, appealCount + 2) });

  // Đảm bảo có ít nhất appealCount SV đã nộp + có minh chứng (1 cái REJECTED) + đã công bố
  const tc8 = ctx.criteriaByCode.get('8');
  const targets = ctx.students.slice(0, appealCount);
  const evByStudent = new Map();
  for (let i = 0; i < targets.length; i++) {
    const sv = targets[i];
    const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
    const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
    await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id, criterionId: tc8.id,
      declaredActivityName: i === 0 ? '[SIM] Minh chứng REJECTED chờ phúc khảo' : `[SIM] Minh chứng phúc khảo ${sv.studentCode}`,
      declaredRole: 'THAM_GIA_CHINH', evidenceType: 'GIAY_XAC_NHAN', participationDate: iso(Date.now() - days(3)), draft: true,
    });
    if (ev.ok) {
      await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
        fileName: i === 0 ? `mock_red_ap_${i}.png` : `mock_green_ap_${i}.png`,
        fileType: 'image/png',
        fileData: pngDataUrl(`appeal-prep-${sv.studentCode}-${Date.now()}`),
      });
      evByStudent.set(sv.id, { evidenceId: ev.data.id, isRed: i === 0 });
    }
    await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  }

  await waitAiIdle(ctx.admin, ctx.term.id);
  for (const [sid, info] of evByStudent) {
    const sv = targets.find((s) => s.id === sid);
    const stf = ctx.staffByFac.get(sv.facultyCode);
    const cur = await stf.api.get(`/evidence/${info.evidenceId}`);
    if (['APPROVED', 'REJECTED'].includes(cur.data?.status)) continue;
    await stf.api.post(`/evidence/${info.evidenceId}/claim`, {});
    await stf.api.post(`/evidence/${info.evidenceId}/review`, {
      action: info.isRed ? 'REJECTED' : 'APPROVED',
      comment: info.isRed ? 'Từ chối mẫu để test phúc khảo' : 'Xác nhận hợp lệ',
      ...(info.isRed ? { rejectBasis: 'INCONSISTENT_OR_DUPLICATE' } : {}),
    });
  }

  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });
  await staffVerifyAndSendAll(ctx, log, 0);
  await ctx.admin.post(`/evaluation-workflow/${ctx.term.id}/publish`, {});

  let created = 0;
  for (const sv of targets) {
    const info = evByStudent.get(sv.id);
    if (!info) continue;
    const dash = await sv.api.get('/scores/dashboard', { query: { termId: ctx.term.id } });
    const rev = dash.data?.publicationRevision ?? 1;
    const ap = await sv.api.post('/appeals', {
      publicationRevision: rev,
      evidenceId: info.evidenceId,
      content: `Đơn phúc khảo mẫu từ ${sv.studentCode} đề nghị xem xét lại`,
      requestedScore: 5,
      attachments: [{ name: `appeal_${sv.studentCode}.png`, mime: 'image/png', base64: pngDataUrl('').split(',')[1] }],
    });
    if (ap.ok) created++;
  }
  return {
    message: `Đã xong! Có ${created} đơn phúc khảo PENDING (gồm 1 minh chứng REJECTED). Mở /officer/appeals để tự xử lý.`,
    nextUrl: feUrl(`/officer/appeals?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phúc khảo (Khoa)',
  };
}

export async function actionStaffReviewDeadline(body, log) {
  const mode = body.mode || 'extend';
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  if (mode === 'expire') {
    const r = await ctx.admin.patch(`/terms/${ctx.term.id}`, {
      submissionDeadline: iso(Date.now() - 120_000),
      reviewDeadline: iso(Date.now() - 60_000),
    });
    if (!r.ok) throw new Error(r.message);
    log('Đã đặt reviewDeadline về quá khứ.');
  } else {
    const r = await ctx.admin.post('/deadline-extensions', {
      termId: ctx.term.id, targetType: 'STUDENT', targetId: sv.id, type: 'REVIEW',
      deadline: iso(Date.now() + days(15)), reason: 'Panel gia hạn chấm REVIEW cho Khoa',
    });
    if (!r.ok) throw new Error(r.message);
    log('Đã gia hạn REVIEW (thông báo gửi tới STAFF).');
  }
  return {
    message: 'Đã cập nhật hạn chấm Khoa. Mở /officer/queue để kiểm tra khóa nút & thông báo.',
    nextUrl: feUrl(`/officer/queue?termId=${ctx.term.id}`),
    nextLabel: 'Mở Hàng đợi Khoa',
  };
}

// ==========================================
// TAB 3: ADMIN / CTSV
// ==========================================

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

async function staffVerifyAndSendAll(ctx, log, leaveUnsent = 0) {
  const leftIds = new Set();
  for (const stf of ctx.staffs) {
    const wf = await stf.api.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } });
    const rows = wf.data?.items || [];

    for (const r of rows) {
      if (leaveUnsent > 0 && leftIds.size < leaveUnsent && r.state !== 'SENT' && r.state !== 'PUBLISHED') {
        leftIds.add(r.studentId);
        continue;
      }
      if (r.state === 'NOT_SUBMITTED') {
        await stf.api.post(`/evaluation-workflow/${ctx.term.id}/students/${r.studentId}/not-submitted`, {
          reason: 'Ghi nhận không nộp đúng hạn',
        });
        continue;
      }
      if (['REVIEWING', 'TO_FINALIZE', 'FACULTY_RETURNED', 'RETURNED'].includes(r.state)) {
        // Duyệt mọi minh chứng còn chờ
        const evs = asList(await stf.api.get('/evidence', { query: { termId: ctx.term.id, studentId: r.studentId, pageSize: 50 } }));
        for (const e of evs) {
          if (['APPROVED', 'REJECTED', 'DRAFT', 'WITHDRAWN'].includes(e.status)) continue;
          await stf.api.post(`/evidence/${e.id}/claim`, {});
          const isBad = e.declaredActivityName?.includes('RED') || e.declaredActivityName?.includes('DUP') || e.declaredActivityName?.includes('bị từ chối');
          await stf.api.post(`/evidence/${e.id}/review`, {
            action: isBad ? 'REJECTED' : 'APPROVED',
            comment: isBad ? 'Từ chối theo kết quả kiểm tra' : 'Xác nhận hợp lệ',
            ...(isBad ? { rejectBasis: 'INCONSISTENT_OR_DUPLICATE' } : {}),
          });
        }
        const stAssess = await stf.api.get(`/assessments/students/${r.studentId}`, { query: { termId: ctx.term.id } });
        for (const cat of stAssess.data?.categories || []) {
          for (const c of cat.criteria || []) {
            if (c.assessment?.status !== 'FINALIZED') {
              if (c.assessment?.suggestedScore === null || c.assessment?.suggestedScore === undefined) {
                await stf.api.put(`/assessments/students/${r.studentId}/${ctx.term.id}/${c.id}/verification`, {
                  data: defaultVerificationData(c),
                  note: 'Khoa xác minh mặc định',
                });
                if (c.scoringConfig?.kind === 'award_tier') {
                  await stf.api.put(`/assessments/students/${r.studentId}/${ctx.term.id}/${c.id}/final`, {
                    score: 0, reason: 'Không có thành tích NCKH/Olympic',
                  });
                }
              } else if (r.state === 'FACULTY_RETURNED' || r.state === 'RETURNED') {
                await stf.api.put(`/assessments/students/${r.studentId}/${ctx.term.id}/${c.id}/final`, {
                  score: c.assessment.suggestedScore, reason: 'Chốt lại tiêu chí',
                });
              }
            }
          }
        }
      }
    }

    const wf2 = await stf.api.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } });
    const toFin = (wf2.data?.items || []).filter((r) => !leftIds.has(r.studentId) && ['TO_FINALIZE', 'REVIEWING'].includes(r.state)).map((r) => r.studentId);
    if (toFin.length) {
      await stf.api.post('/assessments/batch-finalize', { termId: ctx.term.id, studentIds: toFin });
    }
    const wf3 = await stf.api.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } });
    const toSend = (wf3.data?.items || []).filter((r) => !leftIds.has(r.studentId) && r.canSend).map((r) => r.studentId);
    if (toSend.length) {
      await stf.api.post(`/evaluation-workflow/${ctx.term.id}/send`, { studentIds: toSend });
    }
  }
  log(`Khoa đã hoàn tất xử lý & bàn giao (chừa ${leftIds.size} SV).`);
}

export async function actionAdminPumpBase(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const wfRows = asList(await ctx.admin.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } }));
  const lockedStates = new Set(['SENT', 'PUBLISHED', 'NOT_SUBMITTED_RECORDED', 'EXCLUDED']);
  const writableIds = new Set(wfRows.filter((r) => !lockedStates.has(r.state)).map((r) => r.studentId));
  const targets = wfRows
    .filter((r) => writableIds.has(r.studentId) && r.student?.studentCode)
    .map((r) => ({ id: r.studentId, studentCode: r.student.studentCode }));
  const finalTargets = targets.length ? targets : ctx.students;
  await seedCtsvBaseGroundings(ctx, finalTargets, log);
  return {
    message: `Đã bơm xong dữ liệu CTSV nền (Học vụ TC1/3/7, CLB TC4, Hoạt động Trường TC9) cho ${finalTargets.length} sinh viên.`,
    nextUrl: feUrl(`/admin/grounding-import?termId=${ctx.term.id}`),
    nextLabel: 'Mở Lịch sử Import CTSV',
  };
}

export async function actionAdminFacultySend(body, log) {
  const leaveUnsent = Math.max(0, Number(body.leaveUnsent ?? 0));
  const ctx = await ensureBaseContext(log, { studentCount: Math.max(4, leaveUnsent + 2) });

  // Nếu chưa có SV nào nộp thì tự nộp nhanh để có dữ liệu bàn giao
  const wfInit = asList(await ctx.admin.get(`/evaluation-workflow/${ctx.term.id}`, { query: { pageSize: 100 } }));
  const allNotSubmitted = wfInit.every((r) => r.state === 'NOT_SUBMITTED');
  if (allNotSubmitted) {
    log('Chưa có SV nào nộp phiếu -> cho SV tự chấm & nộp nhanh...');
    await pool(ctx.students, 10, async (sv) => {
      const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
      const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
      await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
      await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
    });
  }

  await waitAiIdle(ctx.admin, ctx.term.id);
  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });
  await staffVerifyAndSendAll(ctx, log, leaveUnsent);

  return {
    message: `Đã xong! Khoa đã duyệt, chốt & bàn giao CTSV (chừa ${leaveUnsent} SV chưa bàn giao, CHƯA công bố). Mở /admin/results để tự bấm Công bố / Trả Khoa / Loại trừ.`,
    nextUrl: feUrl(`/admin/results?termId=${ctx.term.id}`),
    nextLabel: 'Mở Kết quả & Bàn giao (Admin)',
  };
}

export async function actionAdminFailedAiJobs(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const tc8 = ctx.criteriaByCode.get('8');

  const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
  const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
  await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });

  for (const [tag, fileName] of [['TIMEOUT', 'mock_timeout_admin.png'], ['HTTP_5XX', 'mock_error_admin.png']]) {
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id, criterionId: tc8.id,
      declaredActivityName: `[SIM] Lỗi AI ${tag} chờ Retry`,
      declaredRole: 'THAM_GIA_CHINH', evidenceType: 'GIAY_XAC_NHAN', participationDate: iso(Date.now() - days(2)), draft: true,
    });
    if (ev.ok) {
      await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
        fileName, fileType: 'image/png', fileData: pngDataUrl(`admin-fail-${tag}-${Date.now()}`),
      });
    }
  }
  await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  log('Đang chờ AI Worker chuyển 2 job TIMEOUT & HTTP_5XX sang FAILED...');
  await waitAiIdle(ctx.admin, ctx.term.id);
  return {
    message: 'Đã xong! Mở /admin/monitoring?tab=ai-jobs để tự bấm Retry.',
    nextUrl: feUrl('/admin/monitoring?tab=ai-jobs'),
    nextLabel: 'Mở Giám sát AI Jobs (Admin)',
  };
}

export async function actionAdminProfileIssue(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const res = await sv.api.post('/profile-data-issues', {
    category: 'CLASS_MISMATCH',
    content: `[SIM] Sinh viên ${sv.studentCode} báo sai lớp sinh hoạt hoặc khoa quản lý`,
  });
  if (!res.ok) throw new Error(res.message);
  log('Đã tạo 1 yêu cầu báo sai hồ sơ & gửi thông báo cho ADMIN.');
  return {
    message: 'Đã xong! Mở /admin/users tab "Báo sai hồ sơ" để tự xử lý.',
    nextUrl: feUrl('/admin/users'),
    nextLabel: 'Mở Quản lý Tài khoản & Báo sai',
  };
}

export async function actionAdminPrepareAppeals(body, log) {
  const res = await actionStaffPrepareAppeals(body, log);
  return {
    ...res,
    message: 'Đã có đơn phúc khảo PENDING chờ xử lý. Mở /admin/appeals để tự bấm Nhắc Khoa.',
    nextUrl: feUrl(`/admin/appeals?termId=${res.nextUrl.split('termId=')[1]}`),
    nextLabel: 'Mở Theo dõi Phúc khảo (Admin)',
  };
}

export async function actionAdminReadyToClose(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 2 });
  // Giải quyết mọi đơn phúc khảo PENDING (nếu có)
  const appeals = asList(await ctx.admin.get('/appeals', { query: { termId: ctx.term.id } }));
  for (const a of appeals) {
    if (a.status === 'PENDING') {
      const sv = ctx.students.find((s) => s.id === a.studentId);
      const stf = ctx.staffByFac.get(sv?.facultyCode || 'CNTT');
      await stf.api.post(`/appeals/${a.id}/resolve`, { status: 'REJECTED', resolutionNote: 'Đóng đơn mẫu để sẵn sàng chốt kỳ' });
    }
  }
  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 180_000) });
  await staffVerifyAndSendAll(ctx, log, 0);
  const pub = await ctx.admin.post(`/evaluation-workflow/${ctx.term.id}/publish`, {});
  if (!pub.ok) throw new Error(`Công bố thất bại: ${pub.message}`);
  const dl = await ctx.admin.patch(`/terms/${ctx.term.id}`, {
    reviewDeadline: iso(Date.now() - 120_000),
    appealDeadline: iso(Date.now() - 60_000),
  });
  if (!dl.ok) throw new Error(`Lùi hạn thất bại: ${dl.message}`);
  log('Đã công bố toàn trường & lùi hạn chấm/phúc khảo về quá khứ.');
  return {
    message: 'Đã xong! Mọi điều kiện chốt kỳ đã đủ. Mở /admin/terms để tự bấm Chốt sổ toàn kỳ.',
    nextUrl: feUrl('/admin/terms'),
    nextLabel: 'Mở Quản lý Kỳ (Admin)',
  };
}

export async function actionStudentDeductDefaultPass(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);

  const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
  const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
  await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
  await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  await waitAiIdle(ctx.admin, ctx.term.id);

  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 120_000) });

  // Duyệt hết minh chứng tồn (nếu có) để chốt được phiếu
  const evList = asList(await stf.api.get('/evidence', { query: { termId: ctx.term.id, studentId: sv.id, pageSize: 50 } }));
  for (const e of evList) {
    if (['APPROVED', 'REJECTED'].includes(e.status)) continue;
    await stf.api.post(`/evidence/${e.id}/claim`, {});
    await stf.api.post(`/evidence/${e.id}/review`, { action: 'APPROVED', comment: 'Xác nhận hợp lệ trước khi trừ điểm mẫu' });
  }

  const tc6 = ctx.criteriaByCode.get('6');
  const tc11 = ctx.criteriaByCode.get('11');
  if (tc6) {
    const r6 = await stf.api.put(`/assessments/students/${sv.id}/${ctx.term.id}/${tc6.id}/final`, {
      score: 2,
      reason: '[SIM] Trừ 3đ TC6 do vi phạm nội quy tác phong / thư viện',
    });
    if (!r6.ok) throw new Error(`Trừ điểm TC6 thất bại: ${r6.message}`);
  }
  if (tc11) {
    const r11 = await stf.api.put(`/assessments/students/${sv.id}/${ctx.term.id}/${tc11.id}/final`, {
      score: 0,
      reason: '[SIM] Trừ hết 5đ TC11 do thiếu BHYT / khai báo tạm trú',
    });
    if (!r11.ok) throw new Error(`Trừ điểm TC11 thất bại: ${r11.message}`);
  }

  await staffVerifyAndSendAll(ctx, log, 0);
  const pub = await ctx.admin.post(`/evaluation-workflow/${ctx.term.id}/publish`, {});
  if (!pub.ok) throw new Error(`Công bố thất bại: ${pub.message}`);
  log(`Đã trừ điểm TC6 (2đ) & TC11 (0đ) kèm lý do cho ${sv.studentCode} và công bố.`);
  return {
    message: `Đã xong! Mở /student/scores (${sv.email}) để kiểm tra lý do bị trừ điểm TC6/TC11 hiển thị rõ cho SV.`,
    nextUrl: feUrl(`/student/scores?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phiếu rèn luyện SV',
  };
}

export async function actionStaffPrepareQuickApprove(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 4 });
  const cnttStudents = ctx.students.filter((s) => s.facultyCode === 'CNTT').slice(0, 3);
  const tc8 = ctx.criteriaByCode.get('8');
  const tc9 = ctx.criteriaByCode.get('9');
  const tc12 = ctx.criteriaByCode.get('12');

  const uploadMix = async (sv, list) => {
    const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
    const zeroSet = new Set(['5', '13', '16']);
    const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({
      criterionId: c.id,
      score: zeroSet.has(c.code) ? 0 : c.maxScore,
    }));
    await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });

    for (const item of list) {
      const ev = await sv.api.post('/evidence', {
        termId: ctx.term.id,
        criterionId: item.criterion.id,
        declaredActivityName: item.title,
        declaredRole: 'THAM_GIA_CHINH',
        evidenceType: 'GIAY_XAC_NHAN',
        participationDate: iso(Date.now() - days(3)),
        draft: true,
      });
      if (!ev.ok) throw new Error(`Tạo minh chứng thất bại: ${ev.message}`);
      await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
        fileName: item.fileName,
        fileType: 'image/png',
        fileData: pngDataUrl(item.seed),
      });
    }
    const sub = await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
    if (!sub.ok) throw new Error(`Nộp phiếu thất bại: ${sub.message}`);
  };

  if (cnttStudents[0]) {
    await uploadMix(cnttStudents[0], [
      { criterion: tc8, title: '[SIM] Minh chứng GREEN sạch hoàn toàn', fileName: 'mock_green_qa1.png', seed: `qa1-${cnttStudents[0].studentCode}` },
    ]);
  }
  if (cnttStudents[1]) {
    await uploadMix(cnttStudents[1], [
      { criterion: tc8, title: '[SIM] Minh chứng GREEN sạch xen kẽ', fileName: 'mock_green_qa2.png', seed: `qa2-${cnttStudents[1].studentCode}` },
      { criterion: tc9, title: '[SIM] Minh chứng YELLOW cần dừng kiểm tra', fileName: 'mock_yellow_qa2.png', seed: `qa2-y-${cnttStudents[1].studentCode}` },
    ]);
  }
  if (cnttStudents[2]) {
    await uploadMix(cnttStudents[2], [
      { criterion: tc8, title: '[SIM] Minh chứng RED có cờ cảnh báo', fileName: 'mock_red_qa3.png', seed: `qa3-r-${cnttStudents[2].studentCode}` },
      { criterion: tc12, title: '[SIM] Minh chứng TIMEOUT AI lỗi', fileName: 'mock_timeout_qa3.png', seed: `qa3-t-${cnttStudents[2].studentCode}` },
    ]);
  }

  log('Đang chờ AI Worker (MOCK) chấm hỗn hợp GREEN/YELLOW/RED/TIMEOUT...');
  await waitAiIdle(ctx.admin, ctx.term.id, 90_000);
  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });

  return {
    message: `Đã bơm xong 3 SV hỗn hợp (sạch + YELLOW + RED + TIMEOUT) & qua hạn nộp để test Duyệt nhanh phần sạch!`,
    nextUrl: feUrl(`/officer/queue?termId=${ctx.term.id}`),
    nextLabel: 'Mở Hàng đợi duyệt (Khoa)',
  };
}

export async function actionStaffPrepareRejectedAppeal(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 2 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);
  const tc8 = ctx.criteriaByCode.get('8');

  const ev = await sv.api.post('/evidence', {
    termId: ctx.term.id,
    criterionId: tc8.id,
    declaredActivityName: '[SIM] Minh chứng bị từ chối test phúc khảo UI thật',
    declaredRole: 'THAM_GIA_CHINH',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: iso(Date.now() - days(4)),
    draft: true,
  });
  if (!ev.ok) throw new Error(ev.message);
  await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
    fileName: 'mock_red_appeal_ui.png',
    fileType: 'image/png',
    fileData: pngDataUrl(`red-appeal-ui-${Date.now()}`),
  });

  const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
  const tc8Item = (mine.data?.categories || []).flatMap((c) => c.criteria).find((c) => c.code === '8');
  const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
  await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
  await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  await waitAiIdle(ctx.admin, ctx.term.id);

  await stf.api.post(`/evidence/${ev.data.id}/claim`, {});
  const rev = await stf.api.post(`/evidence/${ev.data.id}/review`, {
    action: 'REJECTED',
    comment: 'Từ chối mẫu để kiểm tra mở lại minh chứng khi chấp thuận phúc khảo',
    rejectBasis: 'INCONSISTENT_OR_DUPLICATE',
  });
  if (!rev.ok) throw new Error(`Từ chối minh chứng thất bại: ${rev.message}`);

  await ctx.admin.patch(`/terms/${ctx.term.id}`, { submissionDeadline: iso(Date.now() - 60_000) });
  await staffVerifyAndSendAll(ctx, log, 0);
  const pub = await ctx.admin.post(`/evaluation-workflow/${ctx.term.id}/publish`, {});
  if (!pub.ok) throw new Error(`Công bố thất bại: ${pub.message}`);

  const dash = await sv.api.get('/scores/dashboard', { query: { termId: ctx.term.id } });
  const pubRev = dash.data?.publicationRevision ?? 1;
  const ap = await sv.api.post('/appeals', {
    publicationRevision: pubRev,
    criterionAssessmentId: tc8Item.assessment.id,
    content: '[SIM] Phúc khảo chỉ truyền criterionAssessmentId (giống UI Appeals.tsx)',
    requestedScore: tc8.maxScore,
  });
  if (!ap.ok) throw new Error(`Tạo đơn phúc khảo thất bại: ${ap.message}`);
  log('Đã tạo đơn phúc khảo chỉ truyền criterionAssessmentId trên tiêu chí có minh chứng REJECTED.');
  return {
    message: 'Đã xong! Mở /officer/appeals bấm "Chấp thuận" để kiểm chứng minh chứng REJECTED tự mở lại!',
    nextUrl: feUrl(`/officer/appeals?termId=${ctx.term.id}`),
    nextLabel: 'Mở Giải quyết Phúc khảo (Khoa)',
  };
}

export async function actionStaffPrepareReturnRejected(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);
  const tc8 = ctx.criteriaByCode.get('8');

  const ev = await sv.api.post('/evidence', {
    termId: ctx.term.id,
    criterionId: tc8.id,
    declaredActivityName: '[SIM] Minh chứng bị từ chối trước khi Trả sinh viên',
    declaredRole: 'THAM_GIA_CHINH',
    evidenceType: 'GIAY_XAC_NHAN',
    participationDate: iso(Date.now() - days(3)),
    draft: true,
  });
  if (!ev.ok) throw new Error(ev.message);
  await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
    fileName: 'mock_red_return.png',
    fileType: 'image/png',
    fileData: pngDataUrl(`red-return-${Date.now()}`),
  });

  const mine = await sv.api.get('/assessments/me', { query: { termId: ctx.term.id } });
  const scores = (mine.data?.categories || []).flatMap((c) => c.criteria).map((c) => ({ criterionId: c.id, score: c.maxScore }));
  await sv.api.post('/assessments/me/save', { scores }, { query: { termId: ctx.term.id } });
  await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  await waitAiIdle(ctx.admin, ctx.term.id);

  await stf.api.post(`/evidence/${ev.data.id}/claim`, {});
  const rev = await stf.api.post(`/evidence/${ev.data.id}/review`, {
    action: 'REJECTED',
    comment: 'Minh chứng không hợp lệ, chuẩn bị test Trả sinh viên',
    rejectBasis: 'INCONSISTENT_OR_DUPLICATE',
  });
  if (!rev.ok) throw new Error(rev.message);

  log(`Đã chuẩn bị ${sv.studentCode} có minh chứng REJECTED + DEFAULT_PASS sẵn sàng.`);
  return {
    message: `Đã xong! Mở phiếu chấm ${sv.studentCode} để bấm "Trả sinh viên" và kiểm tra minh chứng REJECTED không bị reset về DRAFT.`,
    nextUrl: feUrl(`/officer/students/${sv.id}/assessment?termId=${ctx.term.id}`),
    nextLabel: 'Mở Phiếu chấm SV (Khoa)',
  };
}

export async function actionAdminLockStudent(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 2 });
  const target = ctx.students[1] || ctx.students[0];
  const res = await ctx.admin.patch(`/users/${target.id}`, { isActive: false });
  if (!res.ok) throw new Error(`Khóa tài khoản thất bại: ${res.message}`);
  log(`Đã khóa tài khoản ${target.studentCode} (isActive = false) giữa kỳ.`);
  return {
    message: `Đã khóa tài khoản ${target.studentCode}. Mở /admin/results hoặc /officer/evaluations để thấy badge "TK đã khóa" và test Loại trừ.`,
    nextUrl: feUrl(`/admin/results?termId=${ctx.term.id}`),
    nextLabel: 'Mở Tiếp nhận & Công bố (Admin)',
  };
}

export async function actionAdminPumpThreeBatches(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 4 });
  const sv = ctx.students[0];
  const stf = ctx.staffByFac.get(sv.facultyCode);

  const acadRows = academicPresetRows(sv.studentCode, 'good_up');
  await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu_Admin.xlsx', rows: acadRows });
  const b1 = await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_HocVu_Admin.xlsx', validRows: acadRows });
  if (!b1.ok) throw new Error(`Import Học vụ thất bại: ${b1.message}`);

  const clbRows = [{ studentCode: sv.studentCode, criterionCode: '4', organizationName: 'CLB Robotics ĐHBK', roleTitle: 'Thành viên tích cực' }];
  await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_TC4_Admin.xlsx', rows: clbRows });
  const b2 = await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_CLB_TC4_Admin.xlsx', validRows: clbRows });
  if (!b2.ok) throw new Error(`Import CLB TC4 thất bại: ${b2.message}`);

  const bcsRows = [{ studentCode: sv.studentCode, criterionCode: '14', organizationName: `Ban cán sự ${sv.facultyCode}_22T1`, roleTitle: 'Lớp trưởng' }];
  await stf.api.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS_TC14_Khoa.xlsx', rows: bcsRows });
  const b3 = await stf.api.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_BCS_TC14_Khoa.xlsx', validRows: bcsRows });
  if (!b3.ok) throw new Error(`Import BCS TC14 thất bại: ${b3.message}`);

  log('Đã bơm đủ 3 lô: Học vụ (Admin) + CLB TC4 (Admin) + BCS TC14 (Khoa).');
  return {
    message: 'Đã xong! Mở /admin/grounding-import để kiểm tra Xem chi tiết lô, Xuất Excel lô, cột Người nhập & tách biệt TC4/TC14.',
    nextUrl: feUrl(`/admin/grounding-import?termId=${ctx.term.id}`),
    nextLabel: 'Mở Lịch sử Import (Admin)',
  };
}

const MATRIX_18_NAMES = [
  'SV01 [Sạch 100% · AI GREEN · Đủ TC1-16]',
  'SV02 [Hỗn hợp · GREEN + YELLOW + RED]',
  'SV03 [Trùng ảnh DUPLICATE]',
  'SV04 [AI Lỗi TIMEOUT/500 & Lệch tiêu chí]',
  'SV05 [Vi phạm nặng · TC3 Yếu+Cảnh báo & TC7]',
  'SV06 [TC3 Yếu KHÔNG cảnh báo & TC1 Cấm thi]',
  'SV07 [TC9 Cổ vũ & TC12 Kép HĐPVCĐ]',
  'SV08 [Có TC14 BCS + Giấy khen TC15/TC16]',
  'SV09 [KHÔNG TC14 + Nộp giấy khen TC15/TC16]',
  'SV10 [Sạch trơn · DEFAULT_PASS & TC5=0đ]',
  'SV11 [Bị trừ TC6=2đ, TC11=0đ kèm lý do]',
  'SV12 [Trả SV có minh chứng REJECTED]',
  'SV13 [Cần bổ sung & Gia hạn SUBMISSION]',
  'SV14 [Không nộp phiếu]',
  'SV15 [TK bị khóa isActive=false]',
  'SV16 [Phúc khảo REJECTED + Báo sai hồ sơ]',
  'SV17 [Đủ 3 lô Import: Học vụ / CLB TC4 / BCS TC14]',
  'SV18 [Khoa Điện · Test IDOR]',
];

async function seedMatrix18(ctx, log) {
  const group = assignMatrix18Faculties(ctx.students);

  for (let i = 0; i < Math.min(18, group.length); i++) {
    const sv = group[i];
    sv.fullName = MATRIX_18_NAMES[i];
    await ctx.admin.patch(`/users/${sv.id}`, { fullName: MATRIX_18_NAMES[i] });
  }

  const stfCntt = ctx.staffByFac.get('CNTT');
  const stfDien = ctx.staffByFac.get('DIEN') || stfCntt;

  const uploadDraft = async (sv, code, title, fileName, seed, activityId = undefined) => {
    const crit = ctx.criteriaByCode.get(code);
    if (!crit) return null;
    const ev = await sv.api.post('/evidence', {
      termId: ctx.term.id,
      criterionId: crit.id,
      ...(activityId ? { activityId } : {}),
      declaredActivityName: title,
      declaredRole: 'THAM_GIA_CHINH',
      evidenceType: 'GIAY_XAC_NHAN',
      participationDate: iso(Date.now() - days(3)),
      draft: true,
    });
    if (!ev.ok) return null;
    await sv.api.post(`/evidence/${ev.data.id}/files/upload`, {
      fileName,
      fileType: 'image/png',
      fileData: pngDataUrl(seed),
    });
    return ev.data;
  };

  const saveAndSubmit = async (sv, overrides = {}, fillMax = true) => {
    await syncStudentSelfScoresFromSuggested(sv.api, ctx.term.id, overrides, null, fillMax);
    await sv.api.post('/assessments/me/submit', {}, { query: { termId: ctx.term.id } });
  };

  // Bơm hoạt động & Import nền cho các SV trong ma trận
  const [sv1, sv2, sv3, sv4, sv5, sv6, sv7, sv8, sv9, sv10, sv11, sv12, sv13, sv14, sv15, sv16, sv17, sv18] = group;
  log('Đang bơm Ma trận 18 trường hợp kinh điển...');

  // Hoạt động TC9 Cổ vũ & TC12 Kép cho SV07 + SV01
  const act9Main = await createAndConfirmActivity({
    api: ctx.admin, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('9').id,
    name: '[SIM:M18] Văn nghệ Trường (Chính)', organizer: 'Đoàn Trường',
    participants: [sv1, sv7].filter(Boolean).map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
  });
  await createAndConfirmActivity({
    api: ctx.admin, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('9').id,
    name: '[SIM:M18] Cổ vũ Hội thao (Cổ vũ)', organizer: 'Đoàn Trường',
    participants: [sv7].filter(Boolean).map((s) => ({ studentCode: s.studentCode, formRole: 'CO_VU' })),
  });
  await createAndConfirmActivity({
    api: stfCntt.api, termId: ctx.term.id, criterionId: ctx.criteriaByCode.get('12').id,
    name: '[SIM:M18] Chiến dịch Tình nguyện CNTT', organizer: 'Đoàn Khoa CNTT',
    participants: [sv1, sv7].filter(Boolean).map((s) => ({ studentCode: s.studentCode, formRole: 'THAM_GIA_CHINH' })),
  });

  // Lô Học vụ (Admin) cho toàn bộ SV trong ma trận 18 ca (SV05/SV06 giữ kịch bản vi phạm)
  const specialAcadCodes = new Set([sv5?.studentCode, sv6?.studentCode].filter(Boolean));
  const acadBatch = [
    ...ctx.students
      .slice(0, 18)
      .filter((s) => s && !specialAcadCodes.has(s.studentCode))
      .flatMap((s) => academicPresetRows(s.studentCode, 'good_up')),
    ...(sv5 ? [
      { studentCode: sv5.studentCode, criterionCode: '1', data: { examBans: 0, classWarnings: 1 } },
      { studentCode: sv5.studentCode, criterionCode: '3', data: { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: true } },
      { studentCode: sv5.studentCode, criterionCode: '7', data: { tuitionCompliance: false, studentWeekParticipation: false, disciplinaryViolation: false, nonCauseAccountLocks: 1, classTaskFailures: 1, unexcusedClassMeetingAbsences: 1, excusedClassMeetingAbsences: 0, requiredSurveyParticipation: true } },
    ] : []),
    ...(sv6 ? [
      { studentCode: sv6.studentCode, criterionCode: '1', data: { examBans: 1, classWarnings: 0 } },
      { studentCode: sv6.studentCode, criterionCode: '3', data: { academicTier: 'BELOW_AVERAGE', improvedFromPreviousTerm: false, academicWarning: false } },
    ] : []),
  ];
  if (acadBatch.length) {
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_M18_HocVu_Admin.xlsx', rows: acadBatch });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'ACADEMIC', source: 'SIM_M18_HocVu_Admin.xlsx', validRows: acadBatch });
  }

  // Lô CLB TC4 (Admin) cho SV01, SV08, SV17
  const clbBatch = [sv1, sv8, sv17].filter(Boolean).map((s) => ({
    studentCode: s.studentCode, criterionCode: '4', organizationName: 'CLB Nghiên cứu Khoa học ĐHBK', roleTitle: 'Thành viên',
  }));
  if (clbBatch.length) {
    await ctx.admin.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_M18_CLB_TC4_Admin.xlsx', rows: clbBatch });
    await ctx.admin.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_M18_CLB_TC4_Admin.xlsx', validRows: clbBatch });
  }

  // Lô BCS TC14 (Khoa CNTT) cho SV01, SV08, SV17
  const bcsBatch = [sv1, sv8, sv17].filter((s) => s && s.facultyCode === 'CNTT').map((s) => ({
    studentCode: s.studentCode, criterionCode: '14', organizationName: 'Ban cán sự 22T_CNTT1', roleTitle: 'Lớp trưởng',
  }));
  if (bcsBatch.length) {
    await stfCntt.api.post('/grounding-import/preview', { termId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_M18_BCS_TC14_Khoa.xlsx', rows: bcsBatch });
    await stfCntt.api.post('/grounding-import/confirm', { termId: ctx.term.id, previewTermId: ctx.term.id, type: 'CLUB_LEADERSHIP', source: 'SIM_M18_BCS_TC14_Khoa.xlsx', validRows: bcsBatch });
  }

  // Tạo minh chứng và nộp phiếu cho từng SV (trừ SV14 Không nộp)
  if (sv1) {
    await uploadDraft(sv1, '8', '[SIM:GREEN] Kỹ năng mềm sạch', 'mock_green_m1.png', 'm18-sv1-8');
    await uploadDraft(sv1, '15', '[SIM:GREEN] Giấy khen xuất sắc', 'mock_green_m1_15.png', 'm18-sv1-15');
    await uploadDraft(sv1, '16', '[SIM:GREEN] Giấy khen cấp Trường', 'mock_green_m1_16.png', 'm18-sv1-16');
    await saveAndSubmit(sv1, { '5': 0, '10': 0, '13': 0 });
  }
  if (sv2) {
    await uploadDraft(sv2, '8', '[SIM:GREEN] Minh chứng sạch', 'mock_green_m2.png', 'm18-sv2-g');
    await uploadDraft(sv2, '9', '[SIM:YELLOW] Minh chứng mờ nhẹ', 'mock_yellow_m2.png', 'm18-sv2-y');
    await uploadDraft(sv2, '10', '[SIM:RED] Minh chứng sai tên', 'mock_red_m2.png', 'm18-sv2-r');
    await saveAndSubmit(sv2);
  }
  if (sv3) {
    await uploadDraft(sv3, '8', '[SIM:DUP_A] Minh chứng gốc', 'mock_dup_m3a.png', 'M18_SHARED_DUP_SEED');
    await uploadDraft(sv3, '9', '[SIM:DUP_B] Minh chứng trùng hash', 'mock_dup_m3b.png', 'M18_SHARED_DUP_SEED');
    await saveAndSubmit(sv3);
  }
  if (sv4) {
    await uploadDraft(sv4, '8', '[SIM:TIMEOUT] Minh chứng AI timeout', 'mock_timeout_m4.png', 'm18-sv4-t');
    await uploadDraft(sv4, '9', '[SIM:ERROR] Minh chứng AI HTTP 500', 'mock_error_m4.png', 'm18-sv4-e');
    await uploadDraft(sv4, '15', '[SIM:RED] Giấy khen lệch tiêu chí', 'mock_red_m4.png', 'm18-sv4-r');
    await saveAndSubmit(sv4);
  }
  if (sv5) await saveAndSubmit(sv5, { '4': 0, '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0, '14': 0, '15': 0, '16': 0 });
  if (sv6) await saveAndSubmit(sv6, { '4': 0, '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0, '14': 0, '15': 0, '16': 0 });
  if (sv7) {
    await uploadDraft(sv7, '9', '[SIM:GREEN] Minh chứng gắn activityId chống cộng đôi', 'mock_green_m7.png', 'm18-sv7-9', act9Main?.id);
    await saveAndSubmit(sv7, { '4': 0, '5': 0, '8': 0, '10': 0, '13': 0, '14': 0, '15': 0, '16': 0 });
  }
  if (sv8) {
    await uploadDraft(sv8, '15', '[SIM:GREEN] Giấy khen xuất sắc (có TC14)', 'mock_green_m8_15.png', 'm18-sv8-15');
    await uploadDraft(sv8, '16', '[SIM:GREEN] Giấy khen Trường (có TC14)', 'mock_green_m8_16.png', 'm18-sv8-16');
    await saveAndSubmit(sv8, { '4': 0, '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0 });
  }
  if (sv9) {
    await uploadDraft(sv9, '15', '[SIM:GREEN] Giấy khen nhưng KHÔNG có TC14', 'mock_green_m9_15.png', 'm18-sv9-15');
    await uploadDraft(sv9, '16', '[SIM:GREEN] Giấy khen Trường KHÔNG TC14', 'mock_green_m9_16.png', 'm18-sv9-16');
    await saveAndSubmit(sv9, { '4': 0, '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0, '14': 0 });
  }
  if (sv10) await saveAndSubmit(sv10, { '4': 0, '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0, '14': 0, '15': 0, '16': 0 });
  const ev11 = sv11 ? await uploadDraft(sv11, '8', '[SIM:GREEN] Minh chứng SV11', 'mock_green_m11.png', 'm18-sv11') : null;
  if (sv11) await saveAndSubmit(sv11);
  const ev12 = sv12 ? await uploadDraft(sv12, '8', '[SIM:RED] Minh chứng bị từ chối trước khi Trả SV', 'mock_red_m12.png', 'm18-sv12') : null;
  if (sv12) await saveAndSubmit(sv12);
  const ev13 = sv13 ? await uploadDraft(sv13, '8', '[SIM:YELLOW] Minh chứng cần bổ sung', 'mock_yellow_m13.png', 'm18-sv13') : null;
  if (sv13) await saveAndSubmit(sv13);
  // SV14: Không nộp phiếu
  if (sv15) {
    await saveAndSubmit(sv15);
    await ctx.admin.patch(`/users/${sv15.id}`, { isActive: false });
  }
  const ev16 = sv16 ? await uploadDraft(sv16, '8', '[SIM:RED] Minh chứng bị từ chối chờ phúc khảo', 'mock_red_m16.png', 'm18-sv16') : null;
  if (sv16) {
    await saveAndSubmit(sv16);
    await sv16.api.post('/profile-data-issues', {
      category: 'CLASS_MISMATCH',
      content: `[SIM:M18] SV16 (${sv16.studentCode}) báo sai lớp sinh hoạt`,
    });
  }
  if (sv17) await saveAndSubmit(sv17, { '5': 0, '8': 0, '9': 0, '10': 0, '12': 0, '13': 0, '15': 0, '16': 0 });
  if (sv18) {
    await uploadDraft(sv18, '8', '[SIM:GREEN] Minh chứng Khoa Điện (test IDOR)', 'mock_green_m18.png', 'm18-sv18');
    await saveAndSubmit(sv18);
  }

  log('Đang chờ AI Worker (MOCK) xử lý xong 18 trường hợp...');
  await waitAiIdle(ctx.admin, ctx.term.id, 120_000);

  // Hậu xử lý trạng thái cho SV11 (trừ TC6=2đ, TC11=0đ), SV12 (REJECTED + Trả SV), SV13 (SUPPLEMENT + Gia hạn), SV16 (REJECTED)
  if (sv11 && ev11) {
    await stfCntt.api.post(`/evidence/${ev11.id}/claim`, {});
    await stfCntt.api.post(`/evidence/${ev11.id}/review`, { action: 'APPROVED', comment: 'Xác nhận hợp lệ' });
    const tc6 = ctx.criteriaByCode.get('6');
    const tc11 = ctx.criteriaByCode.get('11');
    if (tc6) await stfCntt.api.put(`/assessments/students/${sv11.id}/${ctx.term.id}/${tc6.id}/final`, { score: 2, reason: '[SIM:M18] Trừ 3đ TC6 do vi phạm tác phong' });
    if (tc11) await stfCntt.api.put(`/assessments/students/${sv11.id}/${ctx.term.id}/${tc11.id}/final`, { score: 0, reason: '[SIM:M18] Trừ hết 10đ TC11 do thiếu BHYT' });
  }
  if (sv12 && ev12) {
    await stfCntt.api.post(`/evidence/${ev12.id}/claim`, {});
    await stfCntt.api.post(`/evidence/${ev12.id}/review`, { action: 'REJECTED', comment: 'Minh chứng không hợp lệ (test Trả SV)', rejectBasis: 'INCONSISTENT_OR_DUPLICATE' });
    await stfCntt.api.post(`/assessments/students/${sv12.id}/${ctx.term.id}/return`, { reason: '[SIM:M18] Trả SV kiểm tra lại minh chứng REJECTED' });
  }
  if (sv13 && ev13) {
    await stfCntt.api.post(`/evidence/${ev13.id}/claim`, {});
    await stfCntt.api.post(`/evidence/${ev13.id}/review`, {
      action: 'SUPPLEMENT_REQUESTED',
      comment: '[SIM:M18] Yêu cầu bổ sung minh chứng rõ hơn',
      missingItem: 'Ảnh chụp rõ tên & ngày',
      deadline: iso(Date.now() + days(5)),
    });
    await ctx.admin.post('/deadline-extensions', {
      termId: ctx.term.id, targetType: 'STUDENT', targetId: sv13.id, type: 'SUBMISSION',
      deadline: iso(Date.now() + days(10)), reason: '[SIM:M18] Gia hạn SUBMISSION cho SV13 bổ sung',
    });
  }
  if (sv16 && ev16) {
    await stfCntt.api.post(`/evidence/${ev16.id}/claim`, {});
    await stfCntt.api.post(`/evidence/${ev16.id}/review`, { action: 'REJECTED', comment: 'Từ chối mẫu để SV16 test phúc khảo', rejectBasis: 'INCONSISTENT_OR_DUPLICATE' });
  }
  log('✅ Đã bơm hoàn tất Ma trận 18 SV kinh điển (SV01..SV18).');
}

export async function actionStaffPumpMatrix18(_body, log) {
  const ctx = await ensureBaseContext(log, { studentCount: 18, facultyScope: 'MATRIX18' });
  if (new Date(ctx.term.reviewDeadline).getTime() < Date.now() + days(1)) {
    await ctx.admin.patch(`/terms/${ctx.term.id}`, {
      submissionDeadline: iso(Date.now() + days(10)),
      reviewDeadline: iso(Date.now() + days(20)),
      appealDeadline: iso(Date.now() + days(25)),
    });
    log('Đã tự mở lại hạn chấm Khoa (+10 ngày sau SV) để bạn thao tác ngay.');
  }
  await seedMatrix18(ctx, log);
  return {
    message: 'Đã bơm trọn bộ 18 SV phủ 100% mọi trường hợp (SV01–SV18)! Mở /officer/queue hoặc /officer/evaluations để kiểm tra ngay.',
    nextUrl: feUrl(`/officer/evaluations?termId=${ctx.term.id}`),
    nextLabel: 'Mở Bảng đánh giá Khoa',
  };
}

export async function actionTermTimeline(body, log) {
  const phase = String(body.phase || 'student');
  const ctx = await ensureBaseContext(log, { studentCount: 1 });
  const now = Date.now();
  let patch = {};
  let msg = '';

  if (phase === 'student') {
    patch = {
      submissionDeadline: iso(now + days(10)),
      reviewDeadline: iso(now + days(20)),
      appealDeadline: iso(now + days(25)),
    };
    msg = 'Giai đoạn 1 (SV nộp phiếu): SV +10 ngày · Khoa +20 ngày · Phúc khảo +25 ngày.';
  } else if (phase === 'staff') {
    patch = {
      submissionDeadline: iso(now - 60_000),
      reviewDeadline: iso(now + days(10)),
      appealDeadline: iso(now + days(15)),
    };
    msg = 'Giai đoạn 2 (Khoa chấm & chốt): SV vừa hết hạn · Khoa còn 10 ngày · Phúc khảo +15 ngày.';
  } else if (phase === 'appeal') {
    patch = {
      submissionDeadline: iso(now - 120_000),
      reviewDeadline: iso(now - 60_000),
      appealDeadline: iso(now + days(5)),
    };
    msg = 'Giai đoạn 3 (Phúc khảo / CTSV): SV & Khoa đã qua hạn · Phúc khảo còn 5 ngày.';
  } else if (phase === 'extend2d') {
    const curSub = new Date(ctx.term.submissionDeadline).getTime();
    const curRev = new Date(ctx.term.reviewDeadline).getTime();
    const curApp = new Date(ctx.term.appealDeadline).getTime();
    const nextSub = Math.max(now, curSub) + days(2);
    const nextRev = Math.max(nextSub + days(2), Math.max(now, curRev) + days(2));
    const nextApp = Math.max(nextRev + days(2), Math.max(now, curApp) + days(2));
    patch = {
      submissionDeadline: iso(nextSub),
      reviewDeadline: iso(nextRev),
      appealDeadline: iso(nextApp),
    };
    msg = 'Đã cộng thêm +2 ngày cho các mốc hạn (giữ đúng thứ tự SV → Khoa → Phúc khảo).';
  } else if (phase === 'expire_all') {
    patch = {
      submissionDeadline: iso(now - 180_000),
      reviewDeadline: iso(now - 120_000),
      appealDeadline: iso(now - 60_000),
    };
    msg = 'Đã lùi toàn bộ 3 mốc hạn về quá khứ (sẵn sàng kiểm tra khóa hạn / Chốt kỳ).';
  } else {
    throw new Error(`Chế độ hạn "${phase}" không hợp lệ.`);
  }

  const r = await ctx.admin.patch(`/terms/${ctx.term.id}`, patch);
  if (!r.ok) throw new Error(`Cập nhật hạn thất bại: ${r.message}`);
  log(`⏱️ ${msg}`);
  return { message: msg };
}
