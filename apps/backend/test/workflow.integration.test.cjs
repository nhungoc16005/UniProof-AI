// Kiểm thử tích hợp E2E Pipeline Luồng 1 (Lớp 8) trên PostgreSQL thật.
// Cách chạy: trỏ TEST_DATABASE_URL tới một DB local có hậu tố *_test (chỉ chấp nhận localhost/127.0.0.1), ví dụ:
//   PowerShell: $env:TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/edupoint_test"; node --test test/workflow.integration.test.cjs
// hoặc dùng script đã cấu hình: npm run test:e2e
// Thiếu biến môi trường thì toàn bộ tệp tự skip, không chạm vào DB ngoài.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  test('workflow integration requires TEST_DATABASE_URL (isolated test DB)', { skip: true }, () => {});
} else {
  const parsed = new URL(url);
  if (!['localhost','127.0.0.1'].includes(parsed.hostname) || !parsed.pathname.endsWith('_test')) throw new Error('Only an explicit local *_test database is accepted');
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;
  process.env.JWT_SECRET = 'edupoint-integration-only-secret';
  process.env.AI_PIPELINE_URL = '';
  process.env.AI_MODE = 'ASSIST';
  require('ts-node').register({ project: path.join(__dirname,'../tsconfig.json') });
  require('reflect-metadata');
  const { NestFactory } = require('@nestjs/core');
  const { ValidationPipe } = require('@nestjs/common');
  const { JwtService } = require('@nestjs/jwt');
  const { AppModule } = require('../src/app.module');
  const { PrismaService } = require('../src/common/prisma/prisma.service');
  const { EvidenceProcessingWorker } = require('../src/evidence/evidence-processing.worker');
  const { ResponseInterceptor } = require('../src/common/interceptors/response.interceptor');
  const { HttpExceptionFilter } = require('../src/common/filters/http-exception.filter');
  const { WorkflowService } = require('../src/evaluation-workflow/workflow.service');
  const { ReportsService } = require('../src/reports/reports.service');
  const { JwtStrategy } = require('../src/auth/jwt.strategy');

  test('Faculty / CTSV / Student integration against PostgreSQL', async t => {
    const app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true, transformOptions: { enableImplicitConversion: true } }));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.listen(0,'127.0.0.1');
    app.get(EvidenceProcessingWorker).onModuleDestroy();
    t.after(async () => { await app.close(); });
    const prisma = app.get(PrismaService);
    const workflow = app.get(WorkflowService);
    const suffix = randomUUID().slice(0,8);
    const id = () => randomUUID();
    const facultyA = await prisma.faculty.create({ data: { code: 'TA'+suffix, name: 'Test Khoa A' } });
    const facultyB = await prisma.faculty.create({ data: { code: 'TB'+suffix, name: 'Test Khoa B' } });
    const clsA = await prisma.class.create({ data: { code: 'CA'+suffix, name: 'Lớp A', cohort: 'K26', facultyId: facultyA.id } });
    const clsB = await prisma.class.create({ data: { code: 'CB'+suffix, name: 'Lớp B', cohort: 'K26', facultyId: facultyB.id } });
    const user = (role, fullName, extra={}) => prisma.user.create({ data: { email: id()+'@test.invalid', role, fullName, isFirstLogin: false, ...extra } });
    const admin = await user('ADMIN','CTSV');
    const staffA = await user('STAFF','Khoa A',{ facultyId: facultyA.id });
    const staffA2 = await user('STAFF','Khoa A second',{ facultyId: facultyA.id });
    const staffB = await user('STAFF','Khoa B',{ facultyId: facultyB.id });
    const unassigned = await user('STAFF','Chưa phân Khoa');
    const studentA = await user('STUDENT','Sinh viên Alpha',{ studentCode: 'A'+suffix, classId: clsA.id });
    const absentA = await user('STUDENT','Sinh viên chưa nộp',{ studentCode: 'N'+suffix, classId: clsA.id });
    const studentB = await user('STUDENT','Sinh viên Beta',{ studentCode: 'B'+suffix, classId: clsB.id });
    const term = await prisma.term.create({ data: { code:'TEST'+suffix, name:'Kỳ kiểm thử', startDate:new Date(Date.now()-86400000), endDate:new Date(Date.now()+86400000), submissionDeadline:new Date(Date.now()+3600000), reviewDeadline:new Date(Date.now()+7200000), appealDeadline:new Date(Date.now()+86400000), status:'ACTIVE', workflowEnabled:true } });
    const rubric = await prisma.rubricVersion.create({ data: { termId:term.id, status:'PUBLISHED', categories: { create: { code:'I',name:'Khung I',maxScore:100,position:1 } } }, include:{categories:true} });
    const criterion = await prisma.criterion.create({ data: { code:'1',name:'Điểm xác minh',description:'Test',maxScore:100,rubricVersionId:rubric.id,categoryId:rubric.categories[0].id,scoringConfig:{kind:'manual_verified',requiredData:['officialScore']} } });
    for (const student of [studentA,absentA,studentB]) await prisma.assessmentHandoff.create({ data:{ studentId:student.id,termId:term.id,rubricVersionId:rubric.id,classId:student.classId,facultyId:student.id===studentB.id?facultyB.id:facultyA.id } });
    const jwt = new JwtService({ secret:process.env.JWT_SECRET });
    const base = await app.getUrl();
    const request = async (actor,method,route,body) => {
      const response = await fetch(base+'/api'+route,{ method,headers:{Authorization:'Bearer '+jwt.sign({sub:actor.id}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}) });
      const data = await response.json();
      return { status:response.status, body:data };
    };
    const okay = async (...args) => { const response=await request(...args); assert.ok(response.status>=200&&response.status<300,JSON.stringify(response)); return response.body.data; };
    let evidenceA;
    await t.test('master data CRUD, account import and immutable published criteria',async()=>{
      const faculty=await okay(admin,'POST','/faculties',{code:'CRUD'+suffix,name:'Khoa CRUD'});
      const cls=await okay(admin,'POST','/classes',{code:'CRUDC'+suffix,name:'Lớp CRUD',cohort:'K26',facultyId:faculty.id});
      await okay(admin,'PATCH','/classes/'+cls.id,{name:'Lớp đã cập nhật'});
      await okay(admin,'DELETE','/classes/'+cls.id);
      await okay(admin,'PATCH','/faculties/'+faculty.id,{name:'Khoa đã cập nhật'});
      await okay(admin,'DELETE','/faculties/'+faculty.id);
      const { user: account }=await okay(admin,'POST','/users',{email:'crud-'+suffix+'@test.invalid',fullName:'Cán bộ CRUD',role:'STAFF',facultyId:facultyA.id});
      await okay(admin,'DELETE','/users/'+account.id);
      assert.equal((await prisma.user.findUnique({where:{id:account.id}})).isActive,false);
      const imported=await okay(admin,'POST','/users/import',{users:[{email:'import-'+suffix+'@test.invalid',fullName:'Sinh viên import',role:'STUDENT',studentCode:'IMP'+suffix,classId:clsA.id}]});
      assert.equal(imported.importedCount,1);
      assert.equal((await request(admin,'POST','/users/import',{users:[{fullName:123,email:'bad'}]})).status,400);
      assert.equal((await request(admin,'PATCH','/criteria/'+criterion.id,{name:'Sửa rubric đã ban hành'})).status,400);
      assert.ok(await prisma.auditLog.count({where:{userId:admin.id,action:'CLASS_UPDATED'}}));
      const regulation=await okay(admin,'POST','/regulations',{title:'Quy chế kiểm thử',version:'test-'+suffix,fileUrl:'https://example.edu/regulation.pdf',effectiveDate:new Date().toISOString()});
      await prisma.criterion.update({where:{id:criterion.id},data:{regulationDocumentId:regulation.id}});
      assert.equal((await request(admin,'DELETE','/regulations/'+regulation.id)).status,400);
      await okay(admin,'PATCH',`/regulations/${regulation.id}/status`,{status:'EXPIRED'});
      assert.equal((await prisma.regulationDocument.findUnique({where:{id:regulation.id}})).status,'EXPIRED');
      await okay(admin,'PATCH',`/regulations/${regulation.id}/status`,{status:'ACTIVE'});
      await prisma.criterion.update({where:{id:criterion.id},data:{regulationDocumentId:null}});
      await okay(admin,'DELETE','/regulations/'+regulation.id);
      const logs=await request(admin,'GET','/audit-logs?search=CLASS_UPDATED');
      assert.equal(logs.status,200);
    });
    await t.test('scope, query validation, pagination and exports',async()=>{
      const page=await okay(staffA,'GET',`/evaluation-workflow/${term.id}?pageSize=1`);
      assert.equal(page.items.length,1); assert.equal(page.total,2); assert.equal(page.summary.total,2);
      assert.equal((await okay(staffA,'GET',`/evaluation-workflow/${term.id}/export?pageSize=1`)).items.length,2);
      assert.equal((await request(staffA,'GET',`/evaluation-workflow/${term.id}?facultyId=${facultyB.id}`)).status,403);
      assert.equal((await request(unassigned,'GET',`/reports/summary?termId=${term.id}`)).status,403);
      assert.equal((await request(staffA,'GET',`/evaluation-workflow/${term.id}?pageSize=101`)).status,400);
      assert.equal((await request(studentA,'GET',`/reports/summary?termId=${term.id}`)).status,403);
      assert.equal((await okay(staffA,'GET',`/reports/summary?termId=${term.id}`)).totalStudents,2);
    });
    await t.test('submit students and verify snapshot scope after transfer',async()=>{
      for(const [student,staff] of [[studentA,staffA],[studentB,staffB]]) {
        const saved=await okay(student,'POST','/assessments/me/save?termId='+term.id,{scores:[{criterionId:criterion.id,score:80}]});
        assert.equal(saved.permissions.canEdit,true);
        assert.equal(saved.categories[0].criteria[0].assessment.selfScore,80);
        const submitted=await okay(student,'POST','/assessments/me/submit?termId='+term.id);
        assert.equal(submitted.submission.status,'SUBMITTED');
        assert.equal((await request(student,'POST','/assessments/me/submit?termId='+term.id)).status,400);
        const locked=await okay(student,'GET',`/assessments/me?termId=${term.id}`);
        assert.equal(locked.submission.status,'SUBMITTED');
        assert.equal(locked.permissions.canEdit,false);
        assert.equal((await request(student,'POST',`/assessments/me/save?termId=${term.id}`,{scores:[{criterionId:criterion.id,score:85}]})).status,400);
        assert.equal((await request(student,'PUT',`/assessments/me/${criterion.id}?termId=${term.id}`,{score:85})).status,400);
        const facultyList=await okay(staff,'GET',`/evaluation-workflow/${term.id}`);
        const visible=facultyList.items.find(row=>row.studentId===student.id);
        assert.ok(visible,'submitted form appears in the faculty assessment list');
        assert.equal(visible.submissionStatus,'SUBMITTED');
        assert.equal(visible.state,'REVIEWING');
        assert.equal(await prisma.notification.count({where:{userId:student.id,type:'ASSESSMENT_SUBMITTED'}}),1);
      }
      await okay(staffA,'PUT',`/assessments/students/${studentA.id}/${term.id}/return`,{reason:'Cần sinh viên rà soát phiếu'});
      await prisma.term.update({where:{id:term.id},data:{submissionDeadline:new Date(Date.now()-1000)}});
      assert.equal((await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canEdit,true);
      await prisma.term.update({where:{id:term.id},data:{status:'REVIEWING'}});
      assert.equal((await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canEdit,true);
      assert.equal((await okay(absentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canEdit,false);
      assert.equal((await request(absentA,'POST',`/assessments/me/save?termId=${term.id}`,{scores:[{criterionId:criterion.id,score:85}]})).status,400);
      assert.equal((await request(absentA,'POST',`/assessments/me/submit?termId=${term.id}`)).status,400);
      const originalReviewDeadline=term.reviewDeadline;
      await prisma.term.update({where:{id:term.id},data:{reviewDeadline:new Date(Date.now()-1000)}});
      const lateRows = await okay(staffA,'GET',`/evaluation-workflow/${term.id}?state=RESUBMISSION_OVERDUE`);
      assert.deepEqual(lateRows.items.map(r=>r.studentId),[studentA.id]);
      assert.equal(lateRows.items[0].canRecordNotSubmitted,false);
      assert.equal((await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canEdit,false);
      assert.equal((await request(studentA,'POST',`/assessments/me/save?termId=${term.id}`,{scores:[{criterionId:criterion.id,score:85}]})).status,400);
      assert.equal((await request(studentA,'POST',`/assessments/me/submit?termId=${term.id}`)).status,400);
      await prisma.term.update({where:{id:term.id},data:{status:'CLOSED',reviewDeadline:originalReviewDeadline}});
      assert.equal((await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canEdit,false);
      assert.equal((await request(studentA,'POST',`/assessments/me/submit?termId=${term.id}`)).status,400);
      await prisma.term.update({where:{id:term.id},data:{status:'REVIEWING'}});

      await okay(studentA,'POST',`/assessments/me/save?termId=${term.id}`,{scores:[{criterionId:criterion.id,score:85}]});
      await okay(studentA,'POST',`/assessments/me/submit?termId=${term.id}`);
      await prisma.term.update({where:{id:term.id},data:{status:'ACTIVE',submissionDeadline:new Date(Date.now()+3600000)}});
      await prisma.user.update({where:{id:studentA.id},data:{classId:clsB.id}});
      assert.equal((await request(staffB,'GET',`/assessments/students/${studentA.id}?termId=${term.id}`)).status,403);
      assert.equal((await request(staffA,'GET',`/users/${studentA.id}?termId=${term.id}`)).status,200);
      evidenceA=await prisma.evidence.create({data:{studentId:studentA.id,termId:term.id,criterionAssessmentId:(await prisma.criterionAssessment.findFirst({where:{studentId:studentA.id,criterionId:criterion.id}})).id,evidenceType:'TEST',status:'NEEDS_HUMAN_REVIEW',declaredActivityName:'Minh chứng kiểm thử',description:'Synthetic CCCD sentinel: 079123456789'}});
      assert.equal((await request(staffB,'GET','/evidence/'+evidenceA.id)).status,403);
      assert.equal((await request(staffB,'POST',`/evidence/${evidenceA.id}/review`,{action:'REJECTED',comment:'Không phù hợp',rejectBasis:'Ngoài phạm vi'})).status,403);
      assert.equal((await request(studentA,'POST',`/evidence/${evidenceA.id}/review`,{action:'APPROVED',comment:'Đã kiểm tra'})).status,403);
      assert.equal((await request(studentA,'POST',`/evidence/${evidenceA.id}/review`,{action:'REJECTED',comment:'Không phù hợp',rejectBasis:'Căn cứ'})).status,403);
      assert.equal((await request(staffA,'GET','/evidence/'+evidenceA.id)).status,200);
      assert.equal((await request(studentA,'POST',`/evidence/${evidenceA.id}/files`,{fileUrl:'evidence/other-private-key',fileType:'image/png'})).status,400);
      assert.equal((await request(studentA,'PATCH',`/evidence/${evidenceA.id}`,{declaredActivityName:'Sửa sau khi nộp'})).status,400);
      assert.equal((await request(studentA,'POST',`/evidence/${evidenceA.id}/submit`)).status,400);
      assert.equal((await okay(staffA,'GET',`/reviews/queue?termId=${term.id}`)).length,1);
    });
    await t.test('activity CRUD and attendance use frozen enrollment and audit',async()=>{
      const eventCriterion=await prisma.criterion.create({data:{code:'9',name:'Hội thao',description:'Test',maxScore:10,rubricVersionId:rubric.id,categoryId:rubric.categories[0].id,scoringConfig:{kind:'activity_threshold',tiers:[{min:1,score:5}]}}});
      const activity=await okay(staffA,'POST','/activities',{termId:term.id,criterionId:eventCriterion.id,name:'Hoạt động kiểm thử',type:'INTERNAL',organizer:'Khoa A',startDate:new Date().toISOString()});
      assert.equal((await request(admin,'PATCH','/activities/'+activity.id,{name:'Sai phạm vi'})).status,403);
      assert.ok((await okay(staffA,'GET','/activities?termId='+term.id+'&page=1&scope=FACULTY')).some(a=>a.id===activity.id));
      const participant=await okay(staffA,'POST',`/activities/${activity.id}/attendance`,{studentCode:studentA.studentCode,formRole:'THAM_GIA_CHINH'});
      assert.equal((await request(staffB,'GET',`/activities/${activity.id}/attendance`)).status,403);
      assert.equal((await okay(staffA,'GET',`/activities/${activity.id}/attendance`)).length,1);
      const batch=await okay(staffA,'POST',`/activities/${activity.id}/attendance/batch`,{studentCodes:[studentA.studentCode,studentB.studentCode]});
      assert.equal(batch.alreadyInListCount,1); assert.equal(batch.notFoundCount,1);
      assert.equal((await request(staffA,'POST',`/activities/${activity.id}/attendance/batch`,{studentCodes:[123]})).status,400);
      await okay(staffA,'PATCH','/activities/'+activity.id,{name:'Hoạt động cập nhật'});
      assert.equal((await request(staffA,'DELETE','/activities/'+activity.id)).status,400);
      await okay(staffA,'DELETE',`/activities/${activity.id}/attendance/${participant.id}`);
      await okay(staffA,'DELETE','/activities/'+activity.id);
      assert.ok(await prisma.auditLog.count({where:{entityId:activity.id,action:'ATTENDANCE_ADDED'}}));
      const school=await okay(admin,'POST','/activities',{termId:term.id,criterionId:eventCriterion.id,name:'Hội thao trường',type:'INTERNAL',organizer:'Trường',startDate:new Date().toISOString()});
      assert.equal(school.facultyId,null);
      const path='/activities/'+school.id+'/attendance';
      const input={termId:term.id,participants:[studentA,studentB,absentA].map(s=>({studentCode:s.studentCode,formRole:'PARTICIPANT'}))};
      assert.equal((await request(staffA,'POST',path+'/preview',input)).status,403);
      const preview=await okay(admin,'POST',path+'/preview',input);
      assert.equal(preview.validCount,3);
      assert.equal((await okay(admin,'GET',path)).length,0);
      await okay(admin,'POST',path+'/batch',{...input,previewKey:preview.previewKey});
      const list=await okay(admin,'GET',path);
      assert.equal((await okay(staffA,'GET',path)).length,2);
      const one=list.find(p=>p.studentId===absentA.id);
      await okay(admin,'PATCH',path+'/'+one.id,{revision:one.revision,formRole:'CO_VU'});
      const send=()=>okay(admin,'POST',path+'/confirm',{participantIds:list.map(p=>p.id),revisions:list.map(p=>p.revision)});
      const pair=await Promise.all([send(),send()]);
      assert.equal(pair.reduce((sum,r)=>sum+r.confirmedCount,0),2);
      const updated=await okay(admin,'GET',path);
      assert.equal(updated.find(p=>p.id===one.id).status,'DRAFT');
      await okay(admin,'POST',path+'/confirm',{participantIds:[one.id],revisions:[one.revision+1]});
      const mineActivities=async()=>(await okay(absentA,'GET','/assessments/me?termId='+term.id)).categories[0].criteria.find(c=>c.id===eventCriterion.id).confirmedActivities;
      assert.equal((await mineActivities())[0].formRole,'CO_VU');
      assert.equal(await prisma.notification.count({where:{userId:studentA.id,type:'ATTENDANCE_CONFIRMED'}}),1);
      const assess=await prisma.criterionAssessment.findFirstOrThrow({where:{studentId:studentA.id,criterionId:eventCriterion.id}});
      const chot=await prisma.criterionAssessment.update({where:{id:assess.id},data:{status:'FINALIZED',officialScore:5,finalReviewerId:staffA.id,finalizedAt:new Date()}});
      const revoke=path+'/'+list.find(p=>p.studentId===studentA.id).id+'/revoke';
      assert.equal((await request(admin,'POST',revoke,{reason:'Sai vai trò'})).status,400);
      const reopen='/assessments/students/'+studentA.id+'/'+term.id+'/'+eventCriterion.id+'/reopen';
      const reason={reason:'Sửa điểm danh',updatedAt:chot.updatedAt.toISOString()};
      for(const actor of [admin,staffB])assert.equal((await request(actor,'POST',reopen,reason)).status,403);
      assert.equal((await request(staffA,'POST',reopen,{...reason,reason:' '})).status,400);
      assert.equal((await okay(staffA,'POST',reopen,reason)).officialScore,null);
      assert.equal((await request(staffA,'POST',reopen,reason)).status,409);
      for(const row of list)await okay(admin,'POST',path+'/'+row.id+'/revoke',{reason:'Danh sách thử nghiệm'});
      assert.equal((await mineActivities()).length,0);
      await prisma.term.update({where:{id:term.id},data:{evidenceBasisWorkflowEnabled:true}});
      const raw={termId:term.id,type:'ACTIVITY',activityId:school.id,source:'Hội thao.xlsx',rows:[studentA,studentB].map(st=>({studentCode:st.studentCode,role:'PARTICIPANT'}))};
      const pf=await okay(admin,'POST','/grounding-import/preview',raw);
      const payload={...raw,previewTermId:term.id,previewKey:pf.previewKey,idempotencyKey:'batch-'+suffix};
      const imported=await okay(admin,'POST','/grounding-import/confirm',payload);
      assert.equal((await okay(admin,'POST','/grounding-import/confirm',payload)).idempotencyReplay,true);
      assert.equal((await prisma.importBatch.findUniqueOrThrow({where:{id:imported.batchId}})).facultyId,null);
      assert.equal((await okay(admin,'GET','/activities/'+school.id+'/history')).batches.length,1);
      assert.equal((await okay(staffA,'GET','/activities/'+school.id+'/history')).batches.length,0);
      const fresh=(await okay(admin,'GET',path)).filter(r=>r.status==='DRAFT');
      assert.equal(fresh.length,2);
      await okay(admin,'POST',path+'/confirm',{participantIds:fresh.map(p=>p.id),revisions:fresh.map(p=>p.revision)});
      const revokeBatch='/grounding-import/batches/'+imported.batchId+'/revoke';
      assert.equal((await request(staffA,'POST',revokeBatch,{reason:'Khoa không quản lý'})).status,403);
      await okay(admin,'POST',revokeBatch,{reason:'Kiểm thử thu hồi lô'});
      assert.equal(await prisma.notification.count({where:{userId:studentB.id,type:'ATTENDANCE_REVOKED'}}),2);
      if(process.env.ACTIVITY_BROWSER==='1'){
        await require('./activity-browser.cjs')({base,term:{...term,evidenceBasisWorkflowEnabled:true},admin,staff:staffA,student:absentA,jwt,activity:school});
      }
      await prisma.term.update({where:{id:term.id},data:{evidenceBasisWorkflowEnabled:term.evidenceBasisWorkflowEnabled}});
      await prisma.activityParticipant.deleteMany({where:{activityId:school.id}});
      await prisma.activity.delete({where:{id:school.id}});
      await prisma.criterionAssessment.deleteMany({where:{criterionId:eventCriterion.id}});
      await prisma.criterion.delete({where:{id:eventCriterion.id}});
    });
    await t.test('legacy invalidation flag is backfilled without PII',async()=>{
      const legacyKey=['automatically','Rejected'].join('');
      const legacy=await prisma.verificationResult.create({data:{evidenceId:evidenceA.id,verificationLevel:1,status:'INVALID',sourceDescription:'Synthetic migration fixture',evidenceGap:{[legacyKey]:true,studentCodeMismatch:true}}});
      const migration=fs.readFileSync(path.join(__dirname,'../prisma/migrations/20261115000100_ai_pipeline_actor_audit/migration.sql'),'utf8');
      const statement=migration.match(/UPDATE "VerificationResult"[\s\S]*?;/)?.[0];
      assert.ok(statement,'migration must contain the legacy JSON backfill');
      await prisma.$executeRawUnsafe(statement);
      const migrated=await prisma.verificationResult.findUniqueOrThrow({where:{id:legacy.id}});
      assert.equal(migrated.evidenceGap[legacyKey],undefined);
      assert.equal(migrated.evidenceGap.systemInvalidated,true);
      assert.equal(migrated.evidenceGap.studentCodeMismatch,true);
      assert.equal(JSON.stringify(migrated.evidenceGap).includes(studentA.studentCode),false);
      await prisma.verificationResult.delete({where:{id:legacy.id}});
    });
    await t.test('supplement persists, AI unavailable fallback and source survives reload', async()=>{
      const reviewBody={action:'SUPPLEMENT_REQUESTED',comment:'Cần thêm căn cứ',missingItem:'Giải trình đơn vị tổ chức'};
      assert.equal((await request(staffA,'POST',`/evidence/${evidenceA.id}/review`,{...reviewBody,supplementDeadline:term.appealDeadline})).status,400);
      await okay(staffA,'POST',`/evidence/${evidenceA.id}/review`,{...reviewBody,supplementDeadline:term.submissionDeadline});
      await okay(staffA,'PUT',`/assessments/students/${studentA.id}/${term.id}/return`,{reason:'Rà soát và nộp lại phiếu'});
      const reviewExtension = await okay(admin,'POST','/deadline-extensions',{
        termId:term.id, type:'REVIEW', targetType:'CLASS', targetId:clsA.id,
        deadline:new Date(term.reviewDeadline.getTime()+60000).toISOString(), reason:'Gia hạn chấm thử nghiệm',
      });
      const preflight = () => okay(studentA,'GET',`/assessments/me/preflight?termId=${term.id}`);
      assert.equal((await preflight()).effectiveDeadline,reviewExtension.deadline);
      assert.equal((await okay(studentA,'GET',`/evidence/${evidenceA.id}`)).supplementDeadline,term.submissionDeadline.toISOString());
      await okay(admin,'DELETE',`/deadline-extensions/${reviewExtension.id}`);
      const draft = await preflight();
      assert.equal(draft.effectiveDeadline,term.reviewDeadline.toISOString());
      assert.ok(draft.warnings.some(w => w.includes('bổ sung riêng')));
      const open=await okay(studentA,'GET',`/evidence/${evidenceA.id}`);
      assert.equal(open.status,'NEEDS_SUPPLEMENT');
      assert.equal(open.supplementDeadline,term.submissionDeadline.toISOString());
      assert.equal(open.permissions.canSupplement,true);
      assert.equal(open.permissions.canAppeal,false);
      const changeLimit = deadline => prisma.supplementRequest.updateMany({
        where: { evidenceId:evidenceA.id, resolvedAt:null }, data: { deadline },
      });
      await changeLimit(new Date(Date.now()-1000));
      const expired = await okay(studentA,'GET',`/evidence/${evidenceA.id}`);
      assert.equal(expired.permissions.canSupplement,false);
      assert.equal((await request(studentA,'POST',`/evidence/${evidenceA.id}/supplement`,{explanation:'Bổ sung muộn'})).status,400);
      assert.equal((await preflight()).canSubmit,true);
      await changeLimit(null);
      assert.equal((await okay(studentA,'GET',`/evidence/${evidenceA.id}`)).supplementDeadline,term.reviewDeadline.toISOString());
      await okay(studentA,'POST',`/assessments/me/submit?termId=${term.id}`);
      await okay(studentA,'POST',`/evidence/${evidenceA.id}/supplement`,{explanation:'Đã bổ sung giải trình từ đơn vị tổ chức'});
      assert.equal(await prisma.supplementRequest.count({where:{evidenceId:evidenceA.id,resolvedAt:null}}),0);
      await app.get(EvidenceProcessingWorker).processNext();
      const unavailable=await prisma.aiProcessingJob.findFirst({where:{evidenceId:evidenceA.id,status:'UNAVAILABLE'}});
      assert.ok(unavailable);
      assert.equal((await request(staffA,'GET',`/ai-jobs?termId=${term.id}`)).status,403);
      const jobs=await okay(admin,'GET',`/ai-jobs?termId=${term.id}`);
      assert.ok(jobs.items[0].pipelineRuns.length);
      const retries=await Promise.all([request(admin,'POST',`/ai-jobs/${unavailable.id}/retry`),request(admin,'POST',`/ai-jobs/${unavailable.id}/retry`)]);
      assert.deepEqual(retries.map(r=>r.status).sort(),[201,400]);
      await app.get(EvidenceProcessingWorker).processNext();
      await okay(staffA,'POST',`/evidence/${evidenceA.id}/verification-sources`,{sourceName:'Văn bản xác nhận',sourceUrl:'https://example.edu/verify',note:'Đã kiểm tra bản xác nhận của đơn vị',level:2,confirmedActivity:true,confirmedStudent:true});
      const persisted=await okay(staffA,'GET',`/evidence/${evidenceA.id}`);
      assert.ok(persisted.verificationResults.some(v=>v.sourceDescription.includes('Văn bản xác nhận')));
      assert.equal((await request(studentB,'POST',`/evidence/${evidenceA.id}/supplement`,{explanation:'Không sở hữu'})).status,403);
    });
    await t.test('interrupted AI attempt recovers without accepting old attempt', async()=>{
      const job=await prisma.aiProcessingJob.create({data:{evidenceId:evidenceA.id,status:'PROCESSING',attempts:1,startedAt:new Date(Date.now()-600000)}});
      const ev=await prisma.evidence.findUniqueOrThrow({where:{id:evidenceA.id}});
      const run=await prisma.aiPipelineRun.create({data:{jobId:job.id,evidenceId:ev.id,attempt:1,status:'PROCESSING',inputVersion:ev.version,inputHash:'test-hash',rubricVersionId:rubric.id,steps:{create:{stepKey:'EXTERNAL_PIPELINE',status:'PENDING'}}},include:{steps:true}});
      await app.get(EvidenceProcessingWorker).recoverInterruptedJobs();
      assert.equal((await prisma.aiProcessingJob.findUnique({where:{id:job.id}})).status,'QUEUED');
      await prisma.aiProcessingJob.update({where:{id:job.id},data:{status:'PROCESSING',attempts:2,startedAt:new Date()}});
      const accepted=await prisma.$transaction(tx=>app.get(EvidenceProcessingWorker).acceptResult(tx,{...job,evidence:ev},run,run.steps[0].id));
      assert.equal(accepted,false);
      assert.equal((await prisma.aiProcessingJob.findUnique({where:{id:job.id}})).status,'PROCESSING');
      await prisma.aiProcessingJob.update({where:{id:job.id},data:{status:'CANCELLED'}});
    });
    await t.test('concurrent evidence claim permits one owner, records decision',async()=>{
      const results=await Promise.all([request(staffA,'POST',`/evidence/${evidenceA.id}/claim`),request(staffA2,'POST',`/evidence/${evidenceA.id}/claim`)]);
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
      const owner=results[0].status===201?staffA:staffA2;
      const other=owner.id===staffA.id?staffA2:staffA;
      assert.equal((await request(other,'POST',`/evidence/${evidenceA.id}/review`,{action:'APPROVED',comment:'Đã kiểm tra'})).status,409);
      assert.equal((await request(owner,'POST',`/evidence/${evidenceA.id}/review`,{action:'APPROVED',comment:'Phiên bản cũ',expectedVersion:1})).status,409);
      assert.equal((await request(owner,'POST',`/evidence/${evidenceA.id}/review`,{action:'REJECTED',comment:'Không phù hợp'})).status,400);
      await okay(owner,'POST',`/evidence/${evidenceA.id}/review`,{action:'APPROVED',comment:'Đã kiểm tra'});
      assert.equal((await prisma.review.count({where:{evidenceId:evidenceA.id,decision:'APPROVED'}})),1);
      const audit=await prisma.auditLog.findFirst({where:{entityId:evidenceA.id,action:'EVIDENCE_APPROVED'},orderBy:{createdAt:'desc'}});
      assert.ok(audit && audit.userId===owner.id,'human approval must be auditable with actor');
      const serializedAudit=JSON.stringify({oldValue:audit.oldValue,newValue:audit.newValue});
      assert.equal(serializedAudit.includes(studentA.fullName),false);
      assert.equal(serializedAudit.includes(studentA.studentCode),false);
      assert.equal(serializedAudit.includes('079123456789'),false);
    });
    await t.test('AI online vertical slice: worker → ASSIST review payload → officer decision → audit',async()=>{
      // Dựng một AI service giả để kiểm chứng trọn luồng khi AI trực tuyến:
      // tạo job QUEUED -> worker gọi AI -> ghi OCR/verification/anomaly -> chuyển hồ sơ sang chờ người duyệt.
      const http = require('node:http');
      const mockPayload = {
        suggestions: [{ criterionId: criterion.id, suggestedScore: 80, reasoning: 'AI giả: đủ căn cứ theo rubric', confidenceScore: 0.9 }],
        analysis: {
          schemaVersion: '1.0',
          aiConfidenceScore: 82,
          tier: 'YELLOW_STRONG',
          pipelineMode: 'DOCUMENT_PIPELINE',
          recommendation: 'Cần cán bộ xem xét trực tiếp',
          isDuplicate: true,
          duplicateMatchType: 'SIMILAR',
          documentChecks: [{ key: 'template', label: 'Phôi/chủ thể cấp', status: 'REVIEW', details: 'AI giả: kho phôi rỗng nên chuyển người duyệt', message_vi: 'AI giả: kho phôi rỗng nên chuyển người duyệt', score_delta: 0, evidence: {} }],
          scoreBreakdown: [],
          templateMatch: { status: 'UNKNOWN', matchedTemplateId: null, confidence: 0, evidence: 'AI giả: chưa có phôi đối chiếu' },
          forensicCheck: { isTampered: false, sha256: 'mock-sha256', pHash: 'mock-phash', elaAnomalyScore: 0.01, warnings: [] },
          ocrExtraction: { rawText: 'AI giả OCR', available: true, studentNameExtracted: studentA.fullName, studentCodeExtracted: studentA.studentCode, nameMatchRatio: 95, codeMatched: true, codeMismatch: false },
        },
      };
      const mock = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(mockPayload)); }); });
      await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
      const previousUrl = process.env.AI_PIPELINE_URL;
      const previousAiMode = process.env.AI_MODE;
      process.env.AI_MODE = 'ASSIST';
      process.env.AI_PIPELINE_URL = `http://127.0.0.1:${mock.address().port}`;
      try {
        const assessment = await prisma.criterionAssessment.findFirst({ where: { studentId: studentA.id, criterionId: criterion.id } });
        const evidence = await prisma.evidence.create({ data: { studentId: studentA.id, termId: term.id, criterionAssessmentId: assessment.id, evidenceType: 'TEST', status: 'NEEDS_HUMAN_REVIEW', declaredActivityName: 'Minh chứng kiểm thử AI trực tuyến' } });
        const job = await prisma.aiProcessingJob.create({ data: { evidenceId: evidence.id, status: 'QUEUED' } });
        const startedAt = Date.now();
        for (let i = 0; i < 5; i++) {
          await app.get(EvidenceProcessingWorker).processNext();
          const current = await prisma.aiProcessingJob.findUnique({ where: { id: job.id }, select: { status: true } });
          if (current.status !== 'QUEUED') break;
        }
        const elapsedMs = Date.now() - startedAt;
        assert.equal((await prisma.aiProcessingJob.findUnique({ where: { id: job.id } })).status, 'COMPLETED');
        assert.ok(elapsedMs >= 0 && elapsedMs < 60000, 'lượt AI trực tuyến phải hoàn tất trong hạn thời gian xử lý');
        const run = await prisma.aiPipelineRun.findFirst({ where: { jobId: job.id }, orderBy: { attempt: 'desc' } });
        assert.ok(run, 'phải có bản ghi lượt chạy AI');
        assert.equal(run.status, 'COMPLETED');
        const output = run.output;
        assert.equal(output.actorType,'AI');
        assert.ok(output.configVersion,'AI audit must retain config version');
        assert.ok(Array.isArray(output.checkerResults),'AI audit must retain checker outcomes');
        assert.ok(output.decisionReason,'AI audit must retain reason');
        assert.equal(JSON.stringify(output).includes(studentA.fullName),false);
        assert.equal(JSON.stringify(output).includes(studentA.studentCode),false);
        assert.equal(JSON.stringify(output).includes('012345678901'),false);
        assert.ok(Array.isArray(output.documentChecks) && output.documentChecks.some(check => check.key === 'template'), 'đầu ra phải có mục kiểm tra template');
        assert.equal(output.templateMatch.status, 'UNKNOWN');
        assert.equal(output.isDuplicate, true);
        assert.equal((await prisma.evidence.findUnique({ where: { id: evidence.id } })).status, 'INVALID');
        assert.equal(await prisma.aiSuggestion.count({ where: { evidenceId: evidence.id } }), 1);
        assert.ok(await prisma.anomalyFlag.count({ where: { evidenceId: evidence.id, flagType: 'DUPLICATE' } }), 'AI báo trùng lặp thì phải sinh cờ DUPLICATE để cán bộ xác minh');
        const reviewPayload = await okay(staffA, 'GET', `/evidence/${evidence.id}`);
        assert.equal(reviewPayload.aiMode, 'ASSIST');
        assert.equal(reviewPayload.aiProcessingJobs[0].pipelineRuns[0].output.aiDecision, 'INVALID');
        assert.equal(reviewPayload.aiProcessingJobs[0].pipelineRuns[0].output.checkerResults[0].message_vi, 'AI giả: kho phôi rỗng nên chuyển người duyệt');
        process.env.AI_MODE = 'SHADOW';
        const shadowPayload = await okay(staffA, 'GET', `/evidence/${evidence.id}`);
        assert.deepEqual(shadowPayload.aiProcessingJobs, []);
        assert.deepEqual(shadowPayload.aiSuggestions, []);
        process.env.AI_MODE = 'ASSIST';
        await okay(staffA, 'POST', `/evidence/${evidence.id}/claim`);
        await okay(staffA, 'POST', `/evidence/${evidence.id}/review`, { action: 'APPROVED', comment: 'Cán bộ đã đối chiếu ảnh gốc.' });
        const humanAudit = await prisma.auditLog.findFirst({ where: { entityId: evidence.id, action: 'EVIDENCE_APPROVED' }, orderBy: { createdAt: 'desc' } });
        assert.ok(humanAudit && humanAudit.userId === staffA.id, 'panel suggestion must lead to a human-owned decision and audit');
        const humanOutput = JSON.stringify({ oldValue: humanAudit.oldValue, newValue: humanAudit.newValue });
        assert.equal(humanOutput.includes(studentA.fullName), false);
        assert.equal(humanOutput.includes(studentA.studentCode), false);
        assert.equal(humanOutput.includes('079123456789'), false);
      } finally {
        process.env.AI_PIPELINE_URL = previousUrl ?? '';
        if (previousAiMode === undefined) delete process.env.AI_MODE; else process.env.AI_MODE = previousAiMode;
        await new Promise(resolve => mock.close(resolve));
      }
    });
    await t.test('BL-028: all finalization routes share the locked faculty policy', async () => {
      await prisma.term.update({ where: { id: term.id }, data: { evidenceBasisWorkflowEnabled: true } });
      const assessmentPath = '/assessments/students/' + studentA.id + '/' + term.id;
      const studentIds = [studentA.id, studentB.id];
      const handoffWhere = { studentId_termId: { studentId: studentA.id, termId: term.id } };
      const verify = () => okay(staffA, 'PUT', assessmentPath + '/' + criterion.id + '/verification', {
        data: { officialScore: 85 }, note: 'Kiểm chứng quyền chốt điểm',
      });
      await verify();
      await okay(staffB, 'PUT', '/assessments/students/' + studentB.id + '/' + term.id + '/' + criterion.id + '/verification', {
        data: { officialScore: 70 }, note: 'Kiểm chứng quyền chốt điểm',
      });

      const readState = () => prisma.$transaction([
        prisma.criterionAssessment.findMany({ where: { termId: term.id }, orderBy: { id: 'asc' } }),
        prisma.assessmentHandoff.findMany({ where: { termId: term.id }, orderBy: { id: 'asc' } }),
        prisma.assessmentPublication.count({ where: { termId: term.id } }),
        prisma.auditLog.count(),
      ]);
      const rejectAll = async (actor, expectedStatus, batchStatus, message) => {
        const before = await readState();
        assert.equal((await request(actor, 'PUT', assessmentPath + '/' + criterion.id + '/final', {})).status, expectedStatus);
        assert.equal((await request(actor, 'POST', assessmentPath + '/finalize')).status, expectedStatus);
        const batch = await request(actor, 'POST', '/assessments/batch-finalize', { termId: term.id, studentIds: [studentA.id] });
        assert.equal(batch.status, batchStatus);
        if (batchStatus === 201) {
          assert.equal(batch.body.data.successCount, 0);
          assert.equal(batch.body.data.failureCount, 1);
          assert.match(batch.body.data.results[0].blockers[0], message);
        }
        assert.deepEqual(await readState(), before);
      };
      await rejectAll(staffA, 400, 201, /Chưa hết hạn nộp/);
      const early = (await okay(staffA,'GET',`/assessments/students/${studentA.id}?termId=${term.id}`)).permissions;
      assert.equal(early.canVerify,true);
      assert.equal(early.canFinalize,false);
      await prisma.term.update({where:{id:term.id},data:{submissionDeadline:new Date(Date.now()-1000)}});
      const extra=await okay(admin,'POST','/deadline-extensions',{termId:term.id,targetType:'STUDENT',targetId:studentA.id,type:'SUBMISSION',deadline:term.submissionDeadline,reason:'Kiểm tra duyệt sớm'});
      await rejectAll(staffA, 400, 201, /Chưa hết hạn nộp/);
      await okay(admin,'DELETE',`/deadline-extensions/${extra.id}`);
      await rejectAll(admin, 403, 201, /Chỉ cán bộ Khoa/);
      await rejectAll(staffB, 403, 201, /ngoài Khoa/);
      await rejectAll(studentA, 403, 403);

      try {
        for (const status of ['SENT', 'EXCLUDED']) {
          await prisma.assessmentHandoff.update({ where: handoffWhere, data: { status } });
          await rejectAll(staffA, 400, 201, /đã gửi CTSV/);
        }
      } finally {
        await prisma.assessmentHandoff.update({ where: handoffWhere, data: { status: 'WORKING' } });
      }
      try {
        await prisma.term.update({ where: { id: term.id }, data: { status: 'CLOSED' } });
        await rejectAll(staffA, 400, 400);
      } finally {
        await prisma.term.update({ where: { id: term.id }, data: { status: 'ACTIVE' } });
      }

      const before = await readState();
      await prisma.term.update({ where: { id: term.id }, data: { evidenceBasisWorkflowEnabled: false } });
      assert.equal((await request(staffA, 'GET', assessmentPath + '/preview-finalize')).status, 400);
      assert.equal((await request(staffA, 'POST', assessmentPath + '/finalize')).status, 400);
      const blockedBatch = await okay(staffA, 'POST', '/assessments/batch-finalize', { termId: term.id, studentIds: [studentA.id] });
      assert.match(blockedBatch.results[0].blockers[0], /truyền thống/);
      assert.deepEqual(await readState(), before);
      assert.equal((await okay(staffA, 'PUT', assessmentPath + '/' + criterion.id + '/final', {})).status, 'FINALIZED');
      await prisma.term.update({ where: { id: term.id }, data: { evidenceBasisWorkflowEnabled: true } });
      await verify();
      assert.equal((await okay(staffA, 'POST', assessmentPath + '/finalize')).finalizedCount, 1);
      await verify();
      const mixed = await okay(staffA, 'POST', '/assessments/batch-finalize', { termId: term.id, studentIds });
      assert.equal(mixed.successCount, 1);
      assert.equal(mixed.failureCount, 1);
      assert.deepEqual(mixed.results.map(row => [row.studentId, row.success]), [[studentA.id, true], [studentB.id, false]]);
      const [assessments, handoffs, publications] = await readState();
      assert.equal(assessments.find(row => row.studentId === studentA.id).officialScore, 85);
      assert.equal(assessments.find(row => row.studentId === studentB.id).officialScore, null);
      assert.equal(handoffs.find(row => row.studentId === studentA.id).status, 'WORKING');
      assert.equal(publications, 0);
    });

    const score = async(actor,student,n)=>{
      await okay(actor,'PUT',`/assessments/students/${student.id}/${term.id}/${criterion.id}/verification`,{data:{officialScore:n},note:'Văn bản kiểm thử'});
      await okay(actor,'PUT',`/assessments/students/${student.id}/${term.id}/${criterion.id}/final`,{score:n});
    };
    await t.test('finalize, handoff locks, non-submission and idempotent publication',async()=>{
      await score(staffA,studentA,85); await score(staffB,studentB,70);
      assert.equal((await request(admin,'PUT',`/assessments/students/${studentA.id}/${term.id}/${criterion.id}/verification`,{data:{officialScore:95},note:'Admin override'})).status,403);
      assert.equal((await okay(staffA,'POST',`/evaluation-workflow/${term.id}/send`,{studentIds:[studentA.id]})).sent,1);
      assert.equal((await okay(staffA,'POST',`/evaluation-workflow/${term.id}/send`,{studentIds:[studentA.id]})).sent,0);
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/publish`,{facultyId:staffA.facultyId})).status,400);
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/publish`)).status,400);
      assert.equal((await prisma.term.findUniqueOrThrow({where:{id:term.id}})).status,'ACTIVE');
      const handoffView=await okay(admin,'GET',`/assessments/students/${studentA.id}?termId=${term.id}`);
      assert.equal(handoffView.resultSource,'HANDOFF_SNAPSHOT');
      await okay(admin,'POST',`/evaluation-workflow/${term.id}/students/${studentA.id}/return`,{reason:'Rà soát lại căn cứ'});
      const returnedView = await okay(studentA,'GET',`/assessments/me?termId=${term.id}`);
      assert.equal(returnedView.handoff.returnReason,null);
      const sendAgain = `/evaluation-workflow/${term.id}/send`;
      const reply = revision => ({studentIds:[studentA.id], replies:[{studentId:studentA.id, revision, feedback:'Đã đối chiếu, giữ nguyên điểm'}]});
      assert.equal((await request(staffA,'POST',sendAgain,{studentIds:[studentA.id]})).status,400);
      assert.equal((await request(staffA,'POST',sendAgain,reply(0))).status,409);
      await okay(staffA,'POST',sendAgain,reply(1));
      assert.equal(await prisma.notification.count({where:{userId:admin.id,type:'FACULTY_RESUBMITTED'}}),1);
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/students/${studentA.id}/return`,{reason:'Màn hình cũ',revision:1})).status,409);
      const history = await okay(admin,'GET',`/evaluation-workflow/${term.id}/students/${studentA.id}/history`);
      assert.ok(history.some(h => h.newValue?.feedback === 'Đã đối chiếu, giữ nguyên điểm' && h.newValue.revision === 2));
      assert.equal((await request(staffA,'PUT',`/assessments/students/${studentA.id}/${term.id}/${criterion.id}/verification`,{data:{officialScore:95},note:'Sửa sau gửi'})).status,400);
      await prisma.term.update({where:{id:term.id},data:{reviewDeadline:new Date(Date.now()-1000)}});
      assert.equal((await request(staffB,'POST',`/evaluation-workflow/${term.id}/send`,{studentIds:[studentB.id]})).status,400);
      await prisma.term.update({where:{id:term.id},data:{reviewDeadline:term.reviewDeadline}});
      await okay(staffB,'POST',`/evaluation-workflow/${term.id}/send`,{studentIds:[studentB.id]});
      assert.equal((await okay(admin,'GET',`/evaluation-workflow/${term.id}/conditions`)).canPublish,false);
      await prisma.term.update({where:{id:term.id},data:{submissionDeadline:new Date(Date.now()-1000)}});
      const root = '/evaluation-workflow/'+term.id;
      const missing = {classId:clsA.id,studentIds:[absentA.id,studentA.id,studentB.id]};
      const preview=await okay(staffA,'POST',root+'/not-submitted/preview',missing);
      assert.deepEqual(preview.results.map(r=>!!r.blocker),[false,true,true]);
      const record=()=>okay(staffA,'POST',root+'/not-submitted/batch',{...missing,reason:'Quá hạn nộp phiếu'});
      const extend=()=>okay(admin,'POST','/deadline-extensions',{termId:term.id,type:'SUBMISSION',targetType:'STUDENT',targetId:absentA.id,deadline:term.submissionDeadline,reason:'Mở cửa sổ nộp'});
      const concurrent = await Promise.all([record(),record()]);
      assert.deepEqual(concurrent.map(r=>r.recorded).sort(),[0,1]);
      assert.equal(await prisma.notification.count({where:{userId:absentA.id,type:'NON_SUBMISSION_RECORDED'}}),1);
      await okay(admin,'POST',root+'/students/'+absentA.id+'/restore');
      const emptyRow=(await okay(staffA,'GET',root)).items.find(r=>r.studentId===absentA.id);
      assert.equal(emptyRow.state,'NOT_SUBMITTED');
      assert.equal(emptyRow.canFinalize,false);
      assert.equal(emptyRow.canSend,false);
      assert.equal((await request(absentA,'POST','/assessments/me/submit?termId='+term.id)).status,400);
      const ext = await extend();
      assert.equal((await record()).recorded,0);
      await okay(absentA,'POST','/assessments/me/save?termId='+term.id,{scores:[{criterionId:criterion.id,score:71}]});
      await okay(admin,'DELETE','/deadline-extensions/'+ext.id);
      await prisma.term.update({where:{id:term.id},data:{reviewDeadline:new Date(Date.now()-100)}});
      assert.equal((await record()).recorded,1);
      assert.equal((await record()).recorded,0);
      const restore=root+'/students/'+absentA.id+'/restore';
      await okay(admin,'POST',restore);
      assert.equal((await request(admin,'POST',restore)).status,400);
      const mine=()=>okay(absentA,'GET','/assessments/me?termId='+term.id);
      const restored=await mine();
      assert.equal(restored.permissions.canEdit,false);
      assert.equal(restored.categories[0].criteria[0].assessment.selfScore,71);
      const row=(await okay(staffA,'GET',root)).items.find(r=>r.studentId===absentA.id);
      assert.equal(row.state,'NOT_SUBMITTED');
      assert.equal(row.canFinalize,false);
      assert.equal(row.ready,false);
      const reopened = await extend();
      assert.equal((await mine()).permissions.canEdit,true);
      await okay(admin,'DELETE','/deadline-extensions/'+reopened.id);
      await prisma.term.update({where:{id:term.id},data:{reviewDeadline:term.reviewDeadline}});
      await okay(staffA,'POST',`/evaluation-workflow/${term.id}/students/${absentA.id}/not-submitted`,{reason:'Quá hạn không nộp'});
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/publish`,{facultyId:staffA.facultyId})).status,400);
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/publish?facultyId=${staffA.facultyId}`)).status,400);
      assert.equal((await okay(admin,'POST',`/evaluation-workflow/${term.id}/publish`)).published,2);
      assert.equal((await okay(admin,'POST',`/evaluation-workflow/${term.id}/publish`)).published,0);
      assert.equal((await request(admin,'POST',restore)).status,400);
      assert.equal((await request(admin,'POST',root+'/students/'+studentA.id+'/return',{reason:'Đã công bố'})).status,400);
      assert.equal(await prisma.notification.count({where:{userId:studentA.id,type:'RESULT_PUBLISHED'}}),1);
      const report=await okay(staffA,'GET',`/reports/results?termId=${term.id}&pageSize=1`);
      assert.equal(report.items.length,1); assert.equal(report.totalEvaluated,1); assert.equal(report.pendingStudents,0); assert.equal(report.excludedStudents,1); assert.equal(report.averageScore,85); assert.equal(report.distribution.YEU,0);
      assert.equal((await okay(studentA,'GET',`/scores/dashboard?termId=${term.id}`)).officialScore,85);
    });
    await t.test('BL-034: notification opens the published term and uses current deadline precedence', async () => {
      const link = `/student/scores?termId=${term.id}`;
      const publication = await prisma.notification.findFirstOrThrow({ where: { userId: studentA.id, type: 'RESULT_PUBLISHED' } });
      assert.equal(publication.targetPath, link);
      assert.match(publication.content, /hạn phúc khảo hiện hành/);
      assert.equal(publication.metadata.termId, term.id);

      const create = (targetType, targetId, offset) => okay(admin, 'POST', '/deadline-extensions', {
        termId: term.id, targetType, targetId, deadline: new Date(term.appealDeadline.getTime() + offset).toISOString(),
        type: 'APPEAL', reason: 'Gia hạn kiểm thử',
      });
      const forClass = await create('CLASS', clsA.id, 200_000);
      const forStudent = await create('STUDENT', studentA.id, 100_000);
      const effective = async () => (await okay(studentA, 'GET', `/assessments/me?termId=${term.id}`)).permissions.effectiveDeadlines.appeal;
      assert.deepEqual(await effective(), { source: 'STUDENT', deadline: forStudent.deadline, extensionId: forStudent.id });
      const notices = await prisma.notification.findMany({ where: { userId: studentA.id, type: 'DEADLINE_EXTENDED' } });
      assert.equal(notices.length, 4); // SUBMISSION, REVIEW and two APPEAL extensions.
      assert.ok(notices.every(row => row.targetPath === link && row.metadata.termId === term.id));
      await okay(admin, 'DELETE', `/deadline-extensions/${forStudent.id}`);
      assert.deepEqual(await effective(), { source: 'CLASS', deadline: forClass.deadline, extensionId: forClass.id });
      await okay(admin, 'DELETE', `/deadline-extensions/${forClass.id}`);
      assert.deepEqual(await effective(), { source: 'TERM', deadline: term.appealDeadline.toISOString(), extensionId: null });
    });
    await t.test('appeal reopening preserves publication until new revision',async()=>{
      const assessment=await prisma.criterionAssessment.findFirst({where:{studentId:studentA.id,criterionId:criterion.id}});
      await prisma.term.update({where:{id:term.id},data:{status:'ACTIVE',reviewDeadline:new Date(Date.now()-500)}});
      assert.equal((await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).permissions.canAppeal,true);
      const revA=(await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).publication.revision;
      assert.equal((await request(studentA,'POST','/appeals',{publicationRevision:revA+1,criterionAssessmentId:assessment.id,content:'Sai lần công bố'})).status,409);
      const pdf={name:'bo-sung.pdf',mime:'application/pdf',base64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')};
      const body={publicationRevision:revA,criterionAssessmentId:assessment.id,content:'Xem lại điểm'};
      for(const attachments of [[{...pdf,name:'fake.jpg'}],[{...pdf,base64:'YWJj'}],Array(4).fill(pdf)])
        assert.equal((await request(studentA,'POST','/appeals',{...body,attachments})).status,400);
      const jobs=await prisma.aiProcessingJob.count();
      const svc=app.get(require('../src/appeals/appeals.service').AppealsService);
      await assert.rejects(svc.create(studentA.id,{...body,attachments:[{...pdf,base64:Buffer.alloc(8388609).toString('base64')}]}),/8 MiB/);
      const submissions=await Promise.all([1,2].map(()=>request(studentA,'POST','/appeals',{...body,attachments:[pdf]})));
      assert.deepEqual(submissions.map(r=>r.status).sort(),[201,400]);
      const appeal=submissions.find(r=>r.status===201).body.data;
      assert.equal(await prisma.appealAttachment.count({where:{appealId:appeal.id}}),1);
      assert.equal(appeal.requestedScore,null);
      const recipients=await prisma.notification.findMany({where:{eventKey:'APPEAL_CREATED',dedupeKey:{startsWith:'appeal:'+appeal.id+':'}}});
      assert.ok(recipients.some(r=>r.userId===staffA.id));
      assert.ok(!recipients.some(r=>r.userId===staffB.id));
      assert.equal(await prisma.aiProcessingJob.count(),jobs);
      const [file]=(await okay(studentA,'GET','/appeals?termId='+term.id))[0].attachments;
      assert.equal(file.bytes,undefined);
      for(const actor of [studentA,staffA,admin,studentB,staffB]){
        const res=await fetch(base+'/api/appeals/'+appeal.id+'/attachments/'+file.id,{headers:{Authorization:'Bearer '+jwt.sign({sub:actor.id})}});
        if(actor===studentB||actor===staffB) assert.equal(res.status,403);
        else assert.equal(Buffer.from(await res.arrayBuffer()).toString('base64'),pdf.base64);
      }
      assert.equal((await request(studentA,'POST','/appeals',{publicationRevision:revA,criterionAssessmentId:assessment.id,content:'Đơn trùng tiêu chí đã gửi'})).status,400);
      await prisma.term.update({where:{id:term.id},data:{status:'REVIEWING'}});
      const pastDeadline=new Date(Date.now()+10*86400000);
      const blocked=async reason=>{
        const conditions=await workflow.conditions(admin,term.id,prisma,pastDeadline);
        assert.match(conditions.closeBlockers.join(' '),reason);
        await assert.rejects(workflow.close(admin,term.id,pastDeadline));
      };
      const history=async()=> (await okay(studentA,'GET','/appeals?termId='+term.id))[0];
      assert.equal((await history()).stage,'PENDING');
      await blocked(/phúc khảo chờ xử lý/);
      assert.equal((await request(staffA,'POST','/appeals/'+appeal.id+'/remind')).status,403);
      assert.ok((await okay(admin,'POST','/appeals/'+appeal.id+'/remind')).count>0);
      assert.equal((await okay(admin,'POST','/appeals/'+appeal.id+'/remind')).count,0);
      const resolvePath='/appeals/'+appeal.id+'/resolve';
      const accept={status:'ACCEPTED',resolutionNote:'Có căn cứ cần xác minh lại'};
      for(const outsider of [staffB,admin])assert.equal((await request(outsider,'POST',resolvePath,accept)).status,403);
      assert.equal((await request(staffA,'POST',resolvePath,{...accept,resolutionNote:' '})).status,400);
      const decisions=await Promise.all([staffA,staffA].map(u=>request(u,'POST',resolvePath,accept)));
      assert.deepEqual(decisions.map(r=>r.status).sort(),[201,409]);
      assert.equal((await okay(studentA,'GET',`/scores/dashboard?termId=${term.id}`)).officialScore,85);
      assert.equal((await okay(staffA,'GET',`/reports/results?termId=${term.id}`)).averageScore,85);
      assert.equal((await history()).stage,'REGRADING');
      await blocked(/chấm và gửi lại/);
      await assert.rejects(workflow.edit(staffA,studentA.id,term.id,async()=>null,'review','other'),/Chỉ được chấm riêng/);
      await assert.rejects(workflow.edit(staffA,studentA.id,term.id,async()=>null,'finalize'),/Chỉ được chấm riêng/);
      await score(staffA,studentA,95);
      assert.equal((await history()).stage,'GRADED');
      const visible=(await okay(studentA,'GET',`/assessments/me?termId=${term.id}`)).categories.flatMap(c=>c.criteria).find(c=>c.id===criterion.id).assessment;
      assert.equal(visible.officialScore,85);
      assert.notEqual(visible.suggestedScore,95);
      assert.equal((await history()).comparison,null);
      await okay(staffA,'POST',`/evaluation-workflow/${term.id}/send`,{studentIds:[studentA.id]});
      await blocked(/chưa công bố/);
      assert.equal((await history()).stage,'SENT');
      assert.equal((await history()).comparison,null);
      assert.ok(await prisma.notification.count({where:{eventKey:'APPEAL_RESUBMITTED',userId:admin.id}}));
      const beforeA=await prisma.notification.count({where:{userId:studentA.id,eventKey:'RESULT_PUBLISHED'}});
      const before=await prisma.notification.count({where:{userId:studentB.id,eventKey:'RESULT_PUBLISHED'}});
      await okay(admin,'POST',`/evaluation-workflow/${term.id}/publish`);
      assert.equal((await okay(admin,'POST',`/evaluation-workflow/${term.id}/publish`)).published,0);
      assert.equal(await prisma.notification.count({where:{userId:studentA.id,eventKey:'RESULT_PUBLISHED'}}),beforeA+1);
      assert.equal(await prisma.notification.count({where:{userId:studentB.id,eventKey:'RESULT_PUBLISHED'}}),before);
      const active=await okay(studentA,'GET',`/assessments/me?termId=${term.id}`);
      assert.equal(active.categories.flatMap(c=>c.criteria).find(c=>c.id===criterion.id).assessment.appealFiled,false);
      assert.equal((await request(studentA,'POST','/appeals',body)).status,409);
      assert.equal((await okay(studentA,'GET',`/scores/dashboard?termId=${term.id}`)).officialScore,95);
      assert.equal(await prisma.assessmentPublication.count({where:{studentId:studentA.id,termId:term.id}}),2);
      assert.equal((await history()).stage,'REPUBLISHED');
      assert.equal((await history()).comparison.score,95);
      assert.equal((await history()).publishedScore,85);
      const bAssessment=await prisma.criterionAssessment.findFirst({where:{studentId:studentB.id,criterionId:criterion.id}});
      const revB=(await okay(studentB,'GET',`/assessments/me?termId=${term.id}`)).publication.revision;
      if(process.env.ACTIVITY_BROWSER==='1'){
        await require('./activity-browser.cjs')({base,term:{...term,status:'REVIEWING'},admin,staff:staffB,student:studentB,jwt,
          appealTest:{assessmentId:bAssessment.id,previousStudent:studentA}});
      } else {
      const rejected=await okay(studentB,'POST','/appeals',{publicationRevision:revB,criterionAssessmentId:bAssessment.id,content:'Đề nghị xem lại điểm đánh giá để đảm bảo đầy đủ căn cứ theo quy định của nhà trường.'});
      await okay(staffB,'POST',`/appeals/${rejected.id}/resolve`,{status:'REJECTED',resolutionNote:'Căn cứ đã được kiểm tra đầy đủ'});
      }
      assert.equal((await request(studentB,'POST','/appeals',{publicationRevision:revB,criterionAssessmentId:bAssessment.id,content:'Gửi lại sau khi bác'})).status,400);
      assert.equal((await okay(studentB,'GET',`/scores/dashboard?termId=${term.id}`)).officialScore,70);
    });
    await t.test('BL-042: expired review permits an open correction only for the current publication',async()=>{
      const path=`/evaluation-workflow/${term.id}`;
      const get=()=>okay(staffA,'GET',`/assessments/students/${studentA.id}?termId=${term.id}`);
      await okay(admin,'POST',path+`/students/${studentA.id}/correction`,{reason:'Đối chiếu lại bảng điểm'});
      const permissions=(await get()).permissions;
      assert.equal(permissions.canReview,true);
      assert.match(permissions.reviewWindow.reopened,/hiệu chỉnh/);
      assert.equal((await request(staffA,'PUT',`/assessments/students/${studentA.id}/${term.id}/return`,{reason:'Trả sinh viên khi đã công bố'})).status,400);
      await score(staffA,studentA,94);
      await okay(staffA,'POST',path+'/send',{studentIds:[studentA.id]});
      assert.equal((await okay(admin,'POST',path+'/publish')).published,1);
      assert.equal((await get()).permissions.canReview,false);
      assert.equal((await okay(studentA,'GET','/appeals?termId='+term.id))[0].comparison.score,95);
    });
    await t.test('close only after deadline and newest publication; closed is immutable',async()=>{
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/close`)).status,400);
      await prisma.term.update({where:{id:term.id},data:{appealDeadline:new Date(Date.now()-1000)}});
      await okay(admin,'POST',`/evaluation-workflow/${term.id}/close`);
      assert.equal((await okay(studentA,'GET',`/scores/dashboard?termId=${term.id}`)).status,'FINAL');
      assert.equal((await request(admin,'POST',`/evaluation-workflow/${term.id}/students/${studentA.id}/return`,{reason:'Sau khi chốt'})).status,400);
    });
    await t.test('BL-068–070: reopen once, correction only, reclose with or without changes', async () => {
      const path = '/evaluation-workflow/' + term.id;
      const route = '/terms/' + term.id + '/reopen';
      const activity = await prisma.activity.create({data:{termId:term.id, facultyId:facultyA.id, createdById:staffA.id, name:'Hoạt động lưu trữ', type:'INTERNAL', organizer:'Khoa A'}});
      const reason = 'Đính chính theo biên bản hội đồng';
      const reopen = () => request(admin,'POST',route,{reason});
      assert.equal((await request(staffA,'POST',route,{reason})).status,403);
      assert.equal((await request(admin,'POST',route,{reason:'  '})).status,400);
      assert.deepEqual((await Promise.all([reopen(),reopen()])).map(r=>r.status).sort(),[201,400]);
      const logs = await prisma.auditLog.findMany({where:{entityId:term.id,action:'TERM_REOPENED'}});
      assert.equal(logs.length,1);
      assert.equal(logs[0].userId,admin.id);
      assert.deepEqual(logs[0].newValue,{reason,status:'REVIEWING',scope:'CORRECTION_ONLY'});
      assert.equal((await okay(admin,'POST',path+'/close')).status,'CLOSED');
      assert.equal((await reopen()).status,201);
      assert.equal((await request(admin,'POST',path+'/sync-roster')).status,400);
      const attendance = await request(staffA,'POST','/activities/'+activity.id+'/attendance',{studentCode:studentA.studentCode,formRole:'THAM_GIA_CHINH'});
      assert.equal(attendance.status,400);
      assert.match(JSON.stringify(attendance.body),/chỉ mở để hiệu chỉnh/);
      await prisma.activity.delete({where:{id:activity.id}});
      assert.equal((await request(staffA,'POST',path+'/students/'+absentA.id+'/not-submitted',{reason})).status,400);
      assert.equal((await request(absentA,'POST','/assessments/me/submit?termId='+term.id)).status,400);
      assert.equal((await request(staffA,'POST','/activities',{termId:term.id,criterionId:criterion.id,name:'Hoạt động mới',type:'INTERNAL',organizer:'Khoa A',startDate:new Date().toISOString()})).status,400);
      await prisma.term.update({where:{id:term.id},data:{appealDeadline:new Date(Date.now()+60000)}});
      const form = await okay(studentA,'GET','/assessments/me?termId='+term.id);
      assert.equal(form.permissions.canAppeal,false);
      const item = await prisma.criterionAssessment.findFirstOrThrow({where:{studentId:studentA.id,criterionId:criterion.id}});
      assert.equal((await request(studentA,'POST','/appeals',{publicationRevision:form.publication.revision,criterionAssessmentId:item.id,content:reason})).status,400);
      await prisma.term.update({where:{id:term.id},data:{appealDeadline:new Date(Date.now()-1000)}});
      await okay(admin,'POST',path+'/students/'+studentA.id+'/correction',{reason});
      assert.equal((await request(admin,'POST',path+'/close')).status,400);
      await score(staffA,studentA,93);
      await okay(staffA,'POST',path+'/send',{studentIds:[studentA.id]});
      assert.equal((await request(admin,'POST',path+'/close')).status,400);
      assert.equal((await okay(admin,'POST',path+'/publish')).published,1);
      assert.equal((await okay(admin,'POST',path+'/close')).status,'CLOSED');
      assert.equal((await okay(studentA,'GET','/scores/dashboard?termId='+term.id)).officialScore,93);
    });
    await t.test('BL-071–073: latest publication, scoped export, zero and excluded', async () => {
      const path = '/evaluation-workflow/' + term.id;
      const query = '?termId='+term.id+'&facultyId='+facultyA.id+'&pageSize=1&page=2';
      const report = () => okay(admin,'GET','/reports/results/export'+query);
      const reason = 'Đối chiếu phiên bản công bố';
      await okay(admin,'POST','/terms/'+term.id+'/reopen',{reason});
      await okay(admin,'POST',path+'/students/'+studentA.id+'/correction',{reason});
      await score(staffA,studentA,0);
      assert.equal((await report()).averageScore,93);
      await okay(staffA,'POST',path+'/send',{studentIds:[studentA.id]});
      assert.equal((await report()).averageScore,93);
      await okay(admin,'POST',path+'/publish');
      const data = await report();
      assert.equal(data.items.length,2);
      assert.equal(data.items.find(r=>r.studentId===absentA.id).officialScore,null);
      const scored = data.items.find(r=>r.studentId===studentA.id);
      assert.equal(scored.officialScore,0);
      assert.equal(data.distribution.YEU,1);
      assert.equal(data.totalEvaluated,1);
      assert.equal(data.averageScore,0);
      assert.equal(data.excludedStudents,1);
      assert.equal(data.pendingStudents,0);
      assert.equal(data.classProgress[0].pending,0);
      assert.equal(data.classProgress[0].average,0);
      const workflow = await okay(admin,'GET',path+'/export?classId='+clsA.id+'&pageSize=1');
      assert.equal(workflow.items.length,2);
      const row = workflow.items.find(r=>r.studentId===studentA.id);
      assert.equal(row.publicationRevision,scored.publicationRevision);
      assert.equal(row.officialScore,0);
      const trends = await okay(admin,'GET','/reports/trends?facultyId='+facultyA.id);
      const trend = trends.terms.find(t=>t.termId===term.id);
      assert.equal(trend.avgScore,0);
      assert.equal(trend.completionRate,100);
      assert.equal(trend.excludedStudents,1);
      assert.equal((await okay(admin,'GET','/reports/distribution?termId='+term.id)).averageScore,35);
      await okay(admin,'POST',path+'/close');
    });
    await t.test('account lock and reassignment effective on next authenticated request',async()=>{
      await okay(admin,'PATCH','/users/'+staffA.id,{isActive:false});
      assert.equal((await request(staffA,'GET',`/reports/summary?termId=${term.id}`)).status,401);
      await okay(admin,'PATCH','/users/'+staffA2.id,{facultyId:facultyB.id});
      assert.equal((await request(staffA2,'GET',`/evidence/${evidenceA.id}`)).status,403);
    });
    await t.test('REQ-002: inherit PUBLISHED, version changes and confirm before opening with a draft', async () => {
      const start = new Date();
      const later = n => new Date(start.getTime() + n * 86400000).toISOString();
      const create = code => okay(admin, 'POST', '/terms', {
        code: code + suffix, name: 'Kỳ kế tiếp', startDate: start.toISOString(), endDate: later(30),
        submissionDeadline: later(31), reviewDeadline: later(32), appealDeadline: later(33),
        rubricSourceType: 'TERM', sourceTermId: term.id,
      });
      const termRubric = termId => okay(admin, 'GET', `/terms/${termId}/rubric`);
      const activate = (termId, body) => okay(admin, 'POST', `/terms/${termId}/activate`, body);
      const historical = await termRubric(term.id);

      const direct = await create('DIRECT');
      const inherited = await termRubric(direct.id);
      assert.equal(inherited.rubricVersion.status, 'PUBLISHED');
      assert.notEqual(inherited.rubricVersion.id, rubric.id);
      assert.deepEqual(inherited.definition, historical.definition);
      assert.equal((await activate(direct.id)).status, 'ACTIVE');
      assert.equal((await prisma.assessmentHandoff.findFirstOrThrow({ where: { termId: direct.id } })).rubricVersionId, inherited.rubricVersion.id);
      await prisma.term.update({ where: { id: direct.id }, data: { status: 'CLOSED' } });

      const revised = await create('REVISED');
      const inheritedRevised = await termRubric(revised.id);
      const unchanged = await okay(admin, 'PUT', `/terms/${revised.id}/rubric`, { definition: inheritedRevised.definition });
      assert.equal(unchanged.rubricVersion.id, inheritedRevised.rubricVersion.id);
      const definition = structuredClone(inheritedRevised.definition);
      definition.categories[0].criteria[0].name = 'Tiêu chí điều chỉnh';
      const save = termId => okay(admin, 'PUT', `/terms/${termId}/rubric`, { definition, changeNote: 'Thay đổi đã xác nhận' });
      const edited = await save(revised.id);
      assert.equal(edited.rubricVersion.status, 'DRAFT');
      assert.equal(edited.rubricVersion.version, 2);
      assert.equal((await prisma.rubricVersion.findUniqueOrThrow({ where: { id: inheritedRevised.rubricVersion.id } })).status, 'PUBLISHED');
      await okay(admin, 'POST', `/terms/${revised.id}/rubric/publish`);
      assert.equal((await prisma.rubricVersion.findUniqueOrThrow({ where: { id: inheritedRevised.rubricVersion.id } })).status, 'ARCHIVED');
      await activate(revised.id);
      assert.equal((await prisma.assessmentHandoff.findFirstOrThrow({ where: { termId: revised.id } })).rubricVersionId, edited.rubricVersion.id);
      assert.deepEqual((await termRubric(term.id)).definition, historical.definition);
      assert.equal((await termRubric(term.id)).rubricVersion.id, rubric.id);
      await prisma.term.update({ where: { id: revised.id }, data: { status: 'CLOSED' } });

      const pending = await create('PENDING');
      const current = await termRubric(pending.id);
      const draft = await save(pending.id);
      const activationPath = `/terms/${pending.id}/activate`;
      const absentConfirmation = await request(admin, 'POST', activationPath);
      assert.equal(absentConfirmation.status, 400);
      assert.equal(absentConfirmation.body.error.code, 'TERM_RUBRIC_CONFIRMATION_REQUIRED');
      assert.equal((await request(admin, 'POST', activationPath, { confirmPublishedRubricVersionId: draft.rubricVersion.id })).status, 400);
      await activate(pending.id, { confirmPublishedRubricVersionId: current.rubricVersion.id });
      assert.equal((await prisma.assessmentHandoff.findFirstOrThrow({ where: { termId: pending.id } })).rubricVersionId, current.rubricVersion.id);
      assert.equal((await request(admin, 'POST', `/terms/${pending.id}/rubric/publish`)).status, 400);
      assert.equal((await termRubric(pending.id)).rubricVersion.status, 'DRAFT');
      assert.ok(await prisma.auditLog.count({ where: { entityId: pending.id, action: 'TERM_ACTIVATED' } }));
      await prisma.term.update({ where: { id: pending.id }, data: { status: 'CLOSED' } });
    });
    await t.test('legacy period works without handoff and stays read-only',async()=>{
      const legacy=await prisma.term.create({data:{code:'LEGACY'+suffix,name:'Kỳ lịch sử',startDate:new Date(),endDate:new Date(),submissionDeadline:new Date(),reviewDeadline:new Date(),appealDeadline:new Date(),status:'CLOSED',workflowEnabled:false}});
      const result=await okay(staffB,'GET',`/evaluation-workflow/${legacy.id}`);
      assert.equal(result.total,0);
      assert.equal((await request(staffB,'POST',`/evaluation-workflow/${legacy.id}/send`,{studentIds:[studentA.id]})).status,400);
    });
    await t.test('BL-029: confirm requires the preview term and replay stays in that term', async () => {
      const createImportTerm = async label => {
        const importTerm = await prisma.term.create({ data: {
          code: 'IMPORT' + label + suffix, name: 'Kỳ import ' + label,
          startDate: term.startDate, endDate: term.endDate, submissionDeadline: term.submissionDeadline,
          reviewDeadline: term.reviewDeadline, appealDeadline: term.appealDeadline,
          status: 'REVIEWING', workflowEnabled: true, evidenceBasisWorkflowEnabled: true,
        } });
        const version = await prisma.rubricVersion.create({ data: { termId: importTerm.id, status: 'PUBLISHED' } });
        await prisma.criterion.create({ data: {
          rubricVersionId: version.id, code: '1', name: 'Điểm chuyên cần', description: 'Fixture',
          maxScore: 6, scoringConfig: { kind: 'attendance_penalty', requiredData: ['examBans', 'classWarnings'], baseScore: 6, examBanPenalty: 3, warningPenalty: 1 },
        } });
        await prisma.assessmentHandoff.create({ data: {
          studentId: studentA.id, termId: importTerm.id, rubricVersionId: version.id,
          classId: clsA.id, facultyId: facultyA.id,
        } });
        return importTerm.id;
      };
      const termA = await createImportTerm('A');
      const termB = await createImportTerm('B');
      const importer = await user('STAFF', 'Cán bộ nhập dữ liệu', { facultyId: facultyA.id });
      const payload = {
        type: 'ACADEMIC',
        source: 'test.xlsx',
        rows: [{ studentCode: studentA.studentCode, criterionCode: '1', data: { examBans: 0, classWarnings: 1 } }],
      };
      const previewA = await okay(importer, 'POST', '/grounding-import/preview', { ...payload, termId: termA });
      const previewB = await okay(importer, 'POST', '/grounding-import/preview', { ...payload, termId: termB });
      assert.equal(previewA.validCount, 1);
      assert.equal(previewB.validCount, 1);
      const where = { termId: { in: [termA, termB] } };
      const counts = () => prisma.$transaction([
        prisma.importBatch.count({ where }),
        prisma.academicGrounding.count({ where }),
        prisma.criterionAssessment.count({ where }),
        prisma.auditLog.count({ where: { userId: importer.id } }),
      ]);
      const route = '/grounding-import/confirm';
      const idempotencyKey = randomUUID();
      assert.equal((await request(importer, 'POST', route, { ...payload, termId: termB })).status, 400);
      const mismatch = await request(importer, 'POST', route, { ...payload, termId: termB, previewTermId: previewA.termId, idempotencyKey });
      assert.equal(mismatch.status, 400);
      assert.equal(mismatch.body.error.code, 'GROUNDING_PREVIEW_TERM_MISMATCH');
      assert.deepEqual(await counts(), [0, 0, 0, 0]);

      const confirm = { ...payload, termId: termA, previewTermId: previewA.termId, idempotencyKey };
      const imported = await okay(importer, 'POST', route, confirm);
      const replay = await okay(importer, 'POST', route, confirm);
      assert.equal(replay.batchId, imported.batchId);
      assert.equal(replay.idempotencyReplay, true);
      const wrongReplay = await request(importer, 'POST', route, { ...confirm, termId: termB, previewTermId: previewB.termId });
      assert.equal(wrongReplay.status, 409);
      assert.deepEqual(await counts(), [1, 1, 1, 1]);
      assert.equal((await prisma.importBatch.findUniqueOrThrow({ where: { id: imported.batchId } })).termId, termA);
    });
  });
}
