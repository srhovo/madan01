'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const pw=require('playwright'),build=require('../tools/build-club-service.cjs'),{database}=require('./club-db.cjs');
const fixture=require('./club-fixture.cjs');
const owner='test-owner@example.invalid',member='test-member@example.invalid';
const base='https://admin.invalid/',endpoint='https://madan01-clubs.ovosrh.workers.dev/v1/';
const files=[],errors=[];
const browserName=process.env.TEST_BROWSER||'chromium';
const chrome={chromium:process.env.CHROME_PATH,webkit:process.env.WEBKIT_PATH,firefox:process.env.FIREFOX_PATH}[browserName];
let browser,db,binding,executeAdmin,api,publicApi,source,server;
const hit=async(p,sel)=>{
 const e=p.locator(sel).first();
 await e.scrollIntoViewIfNeeded();
 const rect=await e.boundingBox();
 assert(rect&&rect.height>=40,'控件高度不足 '+sel+' '+JSON.stringify(rect));
 const target=await e.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [0.15,0.50,0.85].every(x=>el.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height/2)));
 });
 assert(target,'操作区域被覆盖 '+sel);
 await e.click();
};
const shot=async(p,key)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+key+'.png',animations:'disabled'});};
const overflow=async p=>{
 const layout=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#home,#drawer[open],#drawer[open] #fields,#bar')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>[x.id,x.scrollWidth,x.clientWidth]));
 assert.deepEqual(layout,[]);
};
async function open(width,height,demo=false,user=owner){
 const ctx=await browser.newContext({viewport:{width,height},isMobile:width<768&&browserName!=='firefox',hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});
 const p=await ctx.newPage();
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))errors.push(m.text().slice(0,136));});
 await p.route('**/*',async r=>{
   const u=r.request().url();
   if(u===base)return r.fulfill({body:demo?fs.readFileSync('club-admin/index.html'):server.markup,headers:demo?{}:{'Content-Security-Policy':server.policy},contentType:'text/html; charset=utf-8'});
   if(u.startsWith(endpoint)&&demo){
     assert.equal(r.request().method(),'GET');
     assert(!r.request().headers().cookie);
     const res=await publicApi.fetch(new Request(u),{DB:binding});
     return r.fulfill({headers:Object.fromEntries(res.headers),body:await res.text(),status:res.status});
   }
   if(u===base+'api'&&!demo){
     const body=r.request().postDataJSON();
     assert.equal(r.request().headers()['x-club-editor'],'1');
     files.push(body);
     try{return await r.fulfill({json:await api(user,body)});}
     catch(e){return r.fulfill({status:e.status||500,json:{error:e.message}});}
   }
   errors.push('unexpected '+u);return r.abort();
 });
 await p.goto(base);await p.locator('#editor').waitFor();
 return p;
}
const act=name=>'[data-act="'+name+'"]';
const key=(a,k)=>act(a)+'[data-key="'+k+'"]';
const cat=k=>key('category',k);
async function editor(p){
 const tap=sel=>hit(p,sel);
 const select=async k=>tap(cat(k));
 const fill=(k,v)=>p.fill('[name="'+k+'"]',v);
 const submit=async()=>{await tap('#submit');await p.locator('dialog').waitFor({state:'hidden'});};
 await shot(p,'admin-main');
 await overflow(p);
 await tap(act('edit'));
 await fill('price','110');
 await shot(p,'admin-price');
 await submit();
 assert.match(await p.innerText('#entries'),/110 元\/小时/);
 await select('range');await tap(act('edit'));await fill('carryround','45');
 await overflow(p);await shot(p,'admin-range');
 await submit();assert.match(await p.innerText('#entries'),/45 元\/局/);
 await select('fee');await tap(act('edit'));await fill('keywords','开麦、语音');await fill('phour','6');await submit();
 await select('gift');await tap(act('edit'));await fill('price','13');await submit();
 await select('people');await tap('#add');await fill('name','真心');await submit();
 await select('boss');await tap(act('edit'));await fill('paiDan','阿新');await fill('discount','95');
 assert.match(await p.innerText('#discountReadout'),/95%/);await submit();
 await select('ratio');await tap(act('edit'));await fill('earning','75');await tap('#submit');
 await p.locator('#error:not([hidden])').waitFor();assert.match(await p.innerText('#error'),/100/);
 await fill('group','5');await submit();
 await select('learning');await tap(act('edit'));await fill('corrected','青天');await submit();
 await tap(key('filter','commonNames'));await tap('#add');await fill('original','梦梦');await submit();
 await tap(key('filter','ignoredNames'));await tap('#add');await fill('original','临时');await submit();
 await tap('#undo');assert.doesNotMatch(await p.innerText('#entries'),/临时/);
 await tap('#preview');await overflow(p);await shot(p,'admin-preview');
 assert.match(await p.innerText('#fields'),/官方|公开/);
 await tap('#submit');await p.locator('#error:not([hidden])').waitFor();
 assert.match(await p.innerText('#error'),/确认/);
 await p.check('input[name=approve]');await submit();
 await p.waitForFunction(()=>document.querySelector('#version').textContent.includes('v2'));
 const {book}=await api(owner,{op:'get',id:'demo'}),m=book.modules,l=m.priceLibraries.libraries[0];
 assert.equal(l.items[0].unitPrice,110);assert.equal(l.items[1].unitPrice,35);assert.equal(l.rules[1].prices.carry.round,45);
 assert.equal(l.surcharges[0].prices.hour,6);assert.equal(l.giftMemories[0].unitPrice,13);
 assert.equal(m.bossMemory[0].paiDan,'阿新');assert.equal(m.bossMemory[0].discount,0.95);assert.equal(m.playableNames.length,2);
 assert.equal(m.modeRatios.mode1.customRatios[0].earning,75);assert.equal(m.nameLearningData.corrections[0].corrected,'青天');
 assert.equal(m.nameLearningData.commonNames[0],'梦梦');
 assert.equal(m.nameLearningData.ignoredNames.length,1);
 await tap(act('history'));await tap(key('inspect','1'));await tap('#submit');
 await p.check('input[name=approve]');await submit();
 await p.waitForFunction(()=>document.querySelector('#version').textContent.includes('v3'));
 assert.deepEqual((await api(owner,{op:'get',id:'demo'})).book.modules,source);
 console.log('PASS 后台全类别编辑、折数提示、比例错误恢复、撤销、预览发布、旧版回退为新版本');
}
async function grants(p){
 const tap=sel=>hit(p,sel);
 await tap('#settings');await tap(act('grant'));await p.fill('[name=member]',member);await tap('#submit');
 await p.locator(act('revoke')).waitFor();
 const other=await open(390,844,false,member);
 assert.equal(await other.locator('#settings').isVisible(),false);
 assert.equal(await other.locator('#clubs option').count(),1);
 await hit(other,act('edit'));await other.fill('[name=price]','222');await hit(other,'#submit');
 await hit(other,'#preview');await other.check('[name=approve]');
 await tap(act('revoke'));await tap('#submit');
 await p.locator(act('revoke')).waitFor({state:'hidden'});
 await hit(other,'#submit');await other.locator('#error:not([hidden])').waitFor();
 assert.match(await other.innerText('#error'),/权限/);
 assert.equal((await api(owner,{op:'get',id:'demo'})).book.revision,3);
 await other.context().close();
 await tap(act('create'));await p.fill('[name=label]','第二个俱乐部');await tap('#submit');
 await p.waitForFunction(()=>document.getElementById('clubs').options.length===2);
 assert.match(await p.innerText('#version'),/还未发布/);
 console.log('PASS 总管理员新增 Club、按 Club 授权、撤销和已打开页面的权限重验');
}
async function importBackup(p){
 const mod=fixture(180);
 mod.history=[{boss:'private-order',price:200}];mod.recentBosses=[{name:'private-recent'}];
 mod.lockedFields={lockedBoss:'private-lock'};mod.playableNames[0].usageCount=1234;
 mod.nameLearningData.stats={note:'private-stats'};
 const payload={backupType:'pw-order-tool-backup',schemaVersion:4,modules:mod};
 const backup=Function(build.shared()+build.reader()+';return new BackupReader()')();
 payload.integrity=backup.createIntegrity(payload);
 const tap=sel=>hit(p,sel);
 const pick=text=>p.locator('#sourceFile').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(text)});
 await tap(act('import'));
 await pick(JSON.stringify(payload).replace('private-order','changed-order'));
 await p.locator('#error:not([hidden])').waitFor();assert.equal(await p.locator('#submit').isDisabled(),true);
 await pick(JSON.stringify(payload));await p.locator('#submit:enabled').waitFor();
 assert.equal(await p.locator('#incoming input[type=checkbox]').count(),5);
 assert.equal(await p.locator('#incoming input:checked').count(),1);
 assert(!JSON.stringify(files).includes('private-'));
 for(const input of await p.locator('#incoming input[type=checkbox]').all())await input.check();
 await tap('#submit');await tap('#preview');await p.check('[name=approve]');await tap('#submit');
 await p.waitForFunction(()=>document.getElementById('version').textContent.includes('v1'));
 const last=files.filter(x=>x.op==='publish').at(-1);
 assert(!JSON.stringify(files).includes('private-'));
 assert.deepEqual(Object.keys(last.modules),['priceLibraries','playableNames','bossMemory','modeRatios','nameLearningData']);
 assert.equal(last.modules.playableNames[0].usageCount,undefined);
 assert.equal(last.modules.priceLibraries.libraries[0].items[0].unitPrice,180);
 console.log('PASS 原备份完整性、五类选择、默认只勾报价、实际请求排除个人订单、锁定、统计和最近记录');
}
async function exercise(){
 const c=await build.logic();
 executeAdmin=c.executeAdmin;
 ({db,binding}=database());
 publicApi=(await import('../club-service/public.mjs')).default;
 source=Function(build.shared()+';return ClubContract')().publicModules(fixture());
 api=(email,d)=>executeAdmin(binding,owner,email,d);
 await api(owner,{op:'create',id:'demo',label:'示例俱乐部'});
 await api(owner,{op:'publish',id:'demo',base:0,modules:source});
 server=build.page(false);
 browser=await pw[browserName].launch({executablePath:chrome||undefined});
 let p;
 try{
   p=await open(320,568);await overflow(p);
   await hit(p,act('account'));await overflow(p);
   assert.equal(await p.locator('.session-logout').getAttribute('href'),'/cdn-cgi/access/logout');
   await hit(p,act('dismiss'));await p.context().close();
   p=await open(375,730);await editor(p);await grants(p);await importBackup(p);
   await p.context().close();
   const before=JSON.stringify(files);
   for(const [w,h] of [[320,568],[390,844],[844,390],[768,1024],[1280,820]]){
     p=await open(w,h,true);
     await p.selectOption('#clubs','demo');
     await p.waitForFunction(()=>document.getElementById('version').textContent.includes('v3'));
     await overflow(p);await shot(p,'demo-'+w);
     await hit(p,cat('range'));await hit(p,act('edit'));await overflow(p);
     await p.fill('[name=carryround]','48');await hit(p,'#submit');
     await hit(p,'#preview');await overflow(p);await hit(p,'#submit');
     await p.waitForFunction(()=>document.getElementById('version').textContent.includes('v4'));
     await p.context().close();
   }
   assert.equal(before,JSON.stringify(files));assert.deepEqual(errors,[]);
   console.log('PASS 后台 320/390/768/844 横屏/1280 尺寸、点击命中、预演无写请求');
 }catch(e){
   console.error(String(e.stack).slice(0,650),errors.slice(0,3));
   if(p&&!p.isClosed()){
     await shot(p,'admin-error');
     console.error(await p.evaluate(()=>['sheetTitle','error','status','version','feedback','empty'].map(k=>document.getElementById(k)?.textContent?.slice(0,75))));
   }
   process.exitCode=1;
 }finally{await browser.close();db.close();}
}
exercise().catch(e=>{console.error(e.name,String(e.message).slice(0,180));process.exitCode=1;});
