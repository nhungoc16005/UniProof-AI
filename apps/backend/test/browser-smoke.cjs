// Optional convenience smoke only; Chrome/CDP is not required for M2 acceptance.
// Never connects to the project's Supabase.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to an isolated local *_test DB');
const parsed = new URL(url);
if (!['localhost','127.0.0.1'].includes(parsed.hostname) || !parsed.pathname.includes('_test')) throw new Error('Local *_test database required');
process.env.DATABASE_URL = process.env.DIRECT_URL = url;
process.env.JWT_SECRET = 'edupoint-browser-test-only';
process.env.AI_PIPELINE_URL = '';
require('ts-node').register({ project: path.join(__dirname,'../tsconfig.json') });
require('reflect-metadata');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const wait = async fn => { for(let i=0;i<120;i++){const value=await fn();if(value)return value;await pause(100);}throw new Error('Timed out waiting for browser'); };
(async()=>{
  let app, vite, chrome, ws;
  const profile=mkdtempSync(path.join(os.tmpdir(),'edupoint-chrome-'));
  try {
    const { NestFactory } = require('@nestjs/core');
    const { ValidationPipe } = require('@nestjs/common');
    const { JwtService } = require('@nestjs/jwt');
    const { PrismaService } = require('../src/common/prisma/prisma.service');
    const { EvidenceProcessingWorker } = require('../src/evidence/evidence-processing.worker');
    const { AppModule } = require('../src/app.module');
    const { ResponseInterceptor } = require('../src/common/interceptors/response.interceptor');
    const { HttpExceptionFilter } = require('../src/common/filters/http-exception.filter');
    app=await NestFactory.create(AppModule,{logger:false});
    app.setGlobalPrefix('api');app.enableCors({origin:true});
    app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true,forbidNonWhitelisted:true,transformOptions:{enableImplicitConversion:true}}));
    app.useGlobalInterceptors(new ResponseInterceptor());app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0,'127.0.0.1');app.get(EvidenceProcessingWorker).onModuleDestroy();
    const api=(await app.getUrl())+'/api';
    process.env.VITE_API_URL=api;
    process.chdir(path.resolve(__dirname,'../../web'));
    const {createServer}=await import(pathToFileURL(path.resolve(__dirname,'../../web/node_modules/vite/dist/node/index.js')).href);
    vite=await createServer({root:path.resolve(__dirname,'../../web'),server:{host:'127.0.0.1',port:0}});await vite.listen();
    const origin=Object.values(vite.resolvedUrls)[0][0].replace(/\/$/,'');
    const prisma=app.get(PrismaService);
    const term=await prisma.term.findFirstOrThrow({where:{code:{startsWith:'TEST'}},orderBy:{createdAt:'desc'}});
    const row=await prisma.assessmentHandoff.findFirstOrThrow({where:{termId:term.id,status:'SENT'},orderBy:{revision:'desc'}});
    const student=await prisma.user.findUniqueOrThrow({where:{id:row.studentId}});
    const admin=await prisma.user.findFirstOrThrow({where:{role:'ADMIN',isActive:true}});
    const staff=await prisma.user.create({data:{email:require('node:crypto').randomUUID()+'@test.invalid',fullName:'Browser Faculty',role:'STAFF',facultyId:row.facultyId,isFirstLogin:false}});
    const evidence=await prisma.evidence.findFirst({where:{studentId:row.studentId,termId:term.id}});
    chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
    let chromeLog='';chrome.stderr.on('data',chunk=>{chromeLog+=chunk;});
    const browserUrl=await wait(()=>{
      const logged=chromeLog.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
      if(logged)return logged;
      try { const [port,endpoint]=readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/); return `ws://127.0.0.1:${port}${endpoint}`; }
      catch { return null; }
    });
    const debugOrigin='http://'+new URL(browserUrl).host;
    const target=await fetch(debugOrigin+'/json/new?about:blank',{method:'PUT'}).then(r=>r.json());
    ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
    let seq=0;const pending=new Map();const errors=[];const apiFailures=[];
    ws.addEventListener('message',event=>{const raw=event.data;const consume=value=>{const data=JSON.parse(value);if(data.id){const p=pending.get(data.id);if(p){pending.delete(data.id);data.error?p.reject(data.error):p.resolve(data.result);}}if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.text+': '+(data.params.exceptionDetails.exception?.description||''));if(data.method==='Network.responseReceived'&&data.params.response.url.startsWith(api)&&data.params.response.status>=400)apiFailures.push(data.params.response.url+' '+data.params.response.status);};if(typeof raw==='string')consume(raw);else if(raw&&typeof raw.text==='function')raw.text().then(consume);else consume(String(raw));});
    const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Chrome CDP command timed out: ${method}`));},5000);pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});ws.send(JSON.stringify({id,method,params}));});
    await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:profile});
    const evaluate=async expression=>{const value=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);return value.result?.value;};
    const jwt=new JwtService({secret:process.env.JWT_SECRET});let scriptId;
    const login=async (actor, chosenTerm = term)=>{if(scriptId)await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:scriptId});const source=`localStorage.setItem('edupoint_auth_token',${JSON.stringify(jwt.sign({sub:actor.id}))});localStorage.setItem('edupoint_current_user',${JSON.stringify(JSON.stringify(actor))});localStorage.setItem('edupoint_active_term',${JSON.stringify(JSON.stringify(chosenTerm))});`;scriptId=(await send('Page.addScriptToEvaluateOnNewDocument',{source})).identifier;};
    const visit=async(route,title)=>{await send('Page.navigate',{url:origin+route});try{await wait(async()=>await evaluate(`document.body?.innerText.includes(${JSON.stringify(title)}) && !document.body?.innerText.includes('Đang tải')`));}catch(error){const pageState=await evaluate('JSON.stringify({url:location.href,text:document.body?.innerText?.slice(0,1200)})').catch(()=>'<page state unavailable>');throw new Error(`Browser smoke timed out on ${route}; expected title ${title}; page=${pageState}; ${error.message}`);}await pause(300);assert.equal(errors.length,0,errors.join('\n'));console.log('PASS',route);};
    await login(admin);
    for(const [route,title] of [['/admin','Tổng quan toàn trường'],['/admin/results','Tiếp nhận & công bố'],['/admin/reports','Báo cáo điểm rèn luyện toàn trường'],['/admin/users','Tài khoản'],['/admin/terms','Kỳ đánh giá'],['/admin/criteria','Bộ tiêu chí'],['/admin/knowledge-base','quy chế'],['/admin/monitoring?tab=audit','Nhật ký hệ thống'],['/admin/monitoring?tab=health','Trạng thái dịch vụ'],['/admin/results/'+student.id+'?termId='+term.id,'Chi tiết hồ sơ']]) await visit(route,title);
    await visit('/admin/reports?termId='+term.id,'Báo cáo điểm rèn luyện toàn trường');
    const latest = await prisma.assessmentPublication.findFirstOrThrow({
      where:{termId:term.id,studentId:student.id}, orderBy:{revision:'desc'}
    });
    const expected = latest.snapshot.totalScore;
    assert.ok(await evaluate(`Array.from(document.querySelectorAll('tr')).some(r=>r.innerText.includes(${JSON.stringify(student.studentCode)}) && r.innerText.includes('${expected} đ') && r.innerText.includes('v${latest.revision}'))`),'latest published score should render');
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Xuất Excel kết quả')).click()`);
    const workbookPath = await wait(()=>{ const file=readdirSync(profile).find(f=>f.endsWith('.xlsx')); return file&&path.join(profile,file); });
    const XLSX = require('../../web/node_modules/xlsx');
    const workbook = XLSX.readFile(workbookPath);
    const exported = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
    assert.ok(exported.some(row=>row['MSSV']===student.studentCode && row['Điểm đã công bố']===expected && row['Phiên bản công bố']===latest.revision),'downloaded Excel contains latest publication');
    console.log('PASS downloaded Excel matches latest published score');

    assert.ok(exported.some(r=>r['Trạng thái']==='Không nộp' && r['Điểm đã công bố']==null));
    await visit('/admin/terms','Kỳ đánh giá');
    const termRow = `Array.from(document.querySelectorAll('tr')).find(r=>r.innerText.includes(${JSON.stringify(term.code)}))`;
    const termButton = label => `Array.from(${termRow}.querySelectorAll('button')).find(b=>b.textContent.includes('${label}'))`;
    await evaluate(termButton('Mở lại để đính chính')+'.click()');
    const confirmButton = label => `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='${label}')`;
    await wait(()=>evaluate(confirmButton('Mở để đính chính')+'?.disabled'));
    await evaluate(`(()=>{const el=document.querySelector('textarea[placeholder="Nhập lý do..."]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Đối chiếu kiểm thử');el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate(confirmButton('Mở để đính chính')+'.click()');
    await wait(()=>evaluate(termRow+"?.innerText.includes('Chỉ hiệu chỉnh')"));
    assert.ok(await evaluate(termButton('Sửa hạn')+'.disabled'));
    await evaluate(termButton('Chốt chính thức')+'.click()');
    await wait(()=>evaluate(confirmButton('Xác nhận Chốt sổ')+'?.disabled===false'));
    await evaluate(confirmButton('Xác nhận Chốt sổ')+'.click()');
    await wait(()=>evaluate(termRow+"?.innerText.includes('Mở lại để đính chính')"));
    console.log('PASS reopen with a reason and reclose without changes');

    if(evidence)await visit('/admin/evidence/'+evidence.id+'?termId='+term.id+'&studentId='+student.id,'Tra cứu minh chứng');
    const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});writeFileSync(path.join(os.tmpdir(),'edupoint-admin-inspection.png'),Buffer.from(screenshot.data,'base64'));
    await login(staff);await visit('/officer','Tổng quan Khoa');await visit('/officer/students','Danh sách đánh giá');await visit('/officer/reports','Kết quả đã công bố');await visit('/officer/appeals','Phúc khảo');await visit('/officer/activities','Quản lý hoạt động');await visit('/officer/criteria','Tiêu chí');
    await login(student);await visit('/student/scores','rèn luyện');await visit('/student/evidence','Minh chứng');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await login(staff);await visit('/officer/students','Danh sách đánh giá');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),'mobile page should not overflow viewport');
    console.log('PASS mobile faculty board fits viewport');
    const otherTerm=await prisma.term.findFirstOrThrow({where:{code:{startsWith:'DIRECT'}},orderBy:{createdAt:'desc'}});
    await visit('/officer/students/'+student.id+'/assessment?termId='+term.id,student.fullName);
    await evaluate(`(()=>{const select=document.querySelector('select[title="Chọn kỳ học đánh giá"]');select.value=${JSON.stringify(otherTerm.id)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(async()=>await evaluate(`location.pathname === '/officer/students' && new URLSearchParams(location.search).get('termId') === ${JSON.stringify(otherTerm.id)}`));
    console.log('PASS switching term leaves old student detail and resets filters');


    await require('./ux-checks.cjs')({prisma,send,evaluate,login,visit,ws,api,profile,wait,pause,sourceTerm:term,admin,staff,student});

    assert.deepEqual(apiFailures,[],apiFailures.join('\n'));console.log('PASS no browser runtime errors or failed API requests');
  } finally {if(ws)ws.close();if(chrome && chrome.exitCode===null && chrome.signalCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exited;await pause(500);}if(vite)await vite.close();if(app)await app.close();rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
})().catch(error=>{console.error(error);process.exitCode=1;});
