'use strict';
// 用两家虚构 Club 和真实管理／订阅流程，验证相同老板在不同来源的折数。
const fs=require('node:fs'),assert=require('node:assert/strict'),pw=require('playwright');
const build=require('../tools/build-club-service.cjs'),fixture=require('./club-fixture.cjs'),{database}=require('./club-db.cjs');
const engine=process.env.TEST_BROWSER||'chromium',exe={chromium:process.env.CHROME_PATH,webkit:process.env.WEBKIT_PATH,firefox:process.env.FIREFOX_PATH}[engine];
const root='https://test.invalid/madan01/',api='https://madan01-clubs.ovosrh.workers.dev/v1/';
const owner='qa-owner@example.invalid';
const file=process.argv[2]||'index.html';
let served=process.argv[3]||file;
const shot=async(p,s)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+s+'.png',animations:'disabled'});};
async function run(){
 const {db,binding}=database();
 const {executeAdmin,prepareBook}=await build.logic();
 const publicApi=(await import('../club-service/public.mjs')).default;
 const C=Function(build.shared()+';return ClubContract')();
 const admin=(op,id,options)=>executeAdmin(binding,owner,owner,{op,id,...options});
 const primary=(discount=0.9,paiDan='阿派')=>({name:'阿晴',paiDan,discount});
 const different=primary(0.65,'第二位'),other={name:'阿云',paiDan:'小一',discount:0.88};
 const change=async(base,rows,club='demo')=>{
   const m=fixture(100+base);
   m.bossMemory=rows;
   return admin('publish',club,{base,modules:C.publicModules(m)});
 };
 await admin('create','demo',{label:'春天'});
 await admin('create','other',{label:'秋天'});
 // 用线上首版的协议（没有条目连续版本信息）起步，确保无需再发布一次旧版资料。
 const first=fixture();
 first.bossMemory=[primary(),different,other];
 const now=new Date().toISOString();
 const result=await prepareBook({id:'demo',label:'春天',revision:0},C.publicModules(first),now);
 const old=JSON.parse(result.body);
 delete old.bossSince;delete old.priceSince;
 const oldBody=JSON.stringify(old);
 result.meta.digest=require('node:crypto').createHash('sha256').update(oldBody).digest('hex');
 db.prepare('INSERT INTO books(club,revision,body,meta,published_at,actor) VALUES(?,1,?,?,?,?)')
   .run('demo',oldBody,JSON.stringify(result.meta),now,owner);
 await change(0,[primary(0.85)],'other');
 const browser=await pw[engine].launch({executablePath:exe||undefined});
 const ctx=await browser.newContext({viewport:{width:360,height:780},locale:'zh-CN',hasTouch:true,isMobile:engine!=='firefox',serviceWorkers:'block',reducedMotion:'reduce'});
 const p=await ctx.newPage(),errors=[],urls=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4700);
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=req.url();
   if(url===root)return route.fulfill({body:fs.readFileSync(served),contentType:'text/html; charset=utf-8'});
   if(url.startsWith('blob:'+new URL(root).origin+'/'))return route.continue();
   if(!url.startsWith(api)){errors.push(['意料之外的外部请求',new URL(url).protocol,new URL(url).hostname,req.resourceType(),req.method()]);return route.abort();}
   if(req.method()!=='GET'||req.headers().cookie||req.headers().referer||req.postData())errors.push('不应向公开服务发送凭据或数据');
   urls.push(url.slice(api.length));
   const result=await publicApi.fetch(new Request(url),{DB:binding});
   return route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()});
 });
 const el=s=>p.locator(s).first(),click=s=>el(s).click(),read=s=>el(s).inputValue(),txt=s=>el(s).innerText();
 const wait=(fn,v)=>p.waitForFunction(fn,v,{timeout:4900});
 const ready=()=>wait(()=>window.orderCalculator?._initialized);
 const fill=async(id,v)=>{await el('#'+id).fill(v);await el('#'+id).blur();};
 const clear=()=>click('#floatingClearAllBtn');
 const close=()=>click('#sheetClose');
 const selectClub=async id=>{await click('#manageBtn');await click('#dataPortabilityBtn');await click('#dpSelectClubBtn');await wait(()=>!orderCalculator.club.loading);await click('[data-club-id="'+id+'"]');};
 const use=async(id,action='subscribe')=>{await selectClub(id);await click('[data-club-action="'+action+'"]');await el('#clubSelectModal').waitFor({state:'hidden'});await close();};
 const bosses=async()=>{await click('#pickBoss');await click('#clubBossTab');};
 const findSuggestions=async()=>{await fill('boss','阿晴');await click('#boss');await p.focus('#boss');await el('.boss-suggest-item').waitFor();return p.locator('.boss-suggest-item').allInnerTexts();};
 const local=()=>p.evaluate(()=>orderCalculator.bossMemory.find(x=>x.name==='阿晴')?.discount);
 const check=async(revision,id='demo')=>{
   const n=urls.length;
   await ctx.setOffline(true);await ctx.setOffline(false);
   await wait(([v,id])=>orderCalculator.club.state.clubs.find(c=>c.id===id)?.book.revision===v&&!orderCalculator.club.checking,[revision,id]);
   assert(urls.length>n);
 };
 const mine=()=>p.evaluate(()=>Object.values(orderCalculator.club.active.bossDiscounts).map(x=>[x.discount,!!x.orphan]));
 const values=()=>p.evaluate(()=>[orderCalculator.club.book?.revision,orderCalculator.club.active.book.revision,orderCalculator.club.pending]);
 const action=(k,n=0)=>'[data-discount-action="'+k+'"][data-boss-index="'+n+'"]';
 const primaryAction=(n=0)=>'#clubBossList button.cl-quote[data-boss-index="'+n+'"]';
 const edit=(n=0)=>click(action('edit',n));
 const save=async v=>{await p.fill('#clubDiscountInput',v);await click('#confirmYes');};
 const restore=async(n=0)=>{await click(action('restore',n));await click('#confirmYes');};
 const fillBoss=async(v,n=0)=>{
   await click(primaryAction(n));
   await wait(v=>Number(document.querySelector('#discount').value)===v,v);
 };
 const layout=async()=>{
   const problems=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#clubBossList,.cl-boss-row,.cl-boss-actions,.cl-boss-action,#clubDiscountEditor,#clubDiscountInput,.confirm-body')].filter(el=>el.clientWidth>0 && (el.scrollWidth>el.clientWidth+1|| (el.tagName==='BUTTON'&&el.getBoundingClientRect().height<43.9))).map(el=>[el.id||el.className,el.clientWidth,el.scrollWidth]));
   assert.deepEqual(problems,[]);
 };
 await ctx.addInitScript(()=>{
   const original=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,v){
     if(window.simulateQuota&&key==='pw_madan01_clubSubscriptionsV1')throw new DOMException('测试空间不足','QuotaExceededError');
     return original.apply(this,arguments);
   };
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}});
 });
 try{
   await p.goto(root);await ready();
   await click('#manageBtn');await click('#goWechat');await click('input[name=wechatMode][value=stay]');await click('[data-modal-close=wechatModal]');
   await use('demo');
   await click('#pickBoss');await click('#bossNew');await fill('bossNameInput','阿晴');await fill('bossPaiDanInput','阿派');await fill('bossDiscountInput','8');await click('#addBossBtn');
   await el('#bossMemoryList .boss-memory-info').waitFor();await close();assert.equal(await local(),0.8);
   if(served!==file){
     await click('#pickPrice');await click('[data-club-action="edit"]');await p.fill('#clubNewPrice','120');
     await click('[data-club-action="save"]');await click('#confirmYes');await close();
     const stored=()=>p.evaluate(()=>localStorage.getItem('pw_madan01_clubSubscriptionsV1'));
     const before=await stored();
     served=file;await p.reload();await ready();await wait(()=>!!orderCalculator.club.lastCheck&&!orderCalculator.club.checking);
     assert.equal(await stored(),before,'启动升级不应擅自重写已有存储');
   }
   await change(1,[primary(),different,other]);await check(2);
   if(process.argv[3]){
     await click('#pickPrice');assert.match(await txt('#clubRows'),/我的 120/);
     await click('[data-club-action="restore"]');await click('#confirmYes');await close();
     console.log('PASS 上一版页面订阅、个人价和老板记忆直接沿用，第一次后台更新后保留个人设置');
   }
   assert.equal(await local(),0.8);
   const suggestions=await findSuggestions();
   await clear();await bosses();
   assert(suggestions.some(x=>x.includes('阿派')&&x.includes('8折')));
   assert(suggestions.some(x=>x.includes('第二位')));
   assert(suggestions.some(x=>x.includes('记忆')&&x.includes('8折')));
   assert(suggestions.some(x=>x.includes('Club')&&x.includes('9折')));
   assert.match(await txt('#clubBossList'),/官方 9折/);
   assert.match(await txt(action('memory')),/记忆 8折/);
   await layout();await shot(p,'boss-choice');
   await click(action('memory'));assert.equal(Number(await read('#discount')),0.8);await clear();
   await bosses();await edit();
   assert.match(await txt('#confirmMessage'),/官方 9折/);
   assert.match(await txt('#confirmMessage'),/老板记忆 8折/);
   assert.match(await txt('#clubDiscountPreview'),/8折/);
   await layout();await shot(p,'boss-confirm');
   await save('0');await el('#clubDiscountInput').waitFor();assert.deepEqual(await mine(),[]);
   await p.fill('#clubDiscountInput','8.5');assert.match(await txt('#clubDiscountPreview'),/85%/);
   await click('#confirmNo');assert.deepEqual(await mine(),[]);
   await edit();await p.evaluate(()=>window.simulateQuota=true);await save('8');
   assert.deepEqual(await mine(),[]);await p.evaluate(()=>window.simulateQuota=false);
   await edit();await save('8');assert.deepEqual(await mine(),[[0.8,false]]);
   await layout();assert.match(await txt('#clubBossList'),/我的 8折/);
   await fillBoss(0.8);await clear();
   console.log('PASS 个人老板记忆、官方和另一派单并存，预览、误输、取消、空间不足与确认保存');
   await change(2,[primary(0.7),different,other]);await check(3);
   await bosses();assert.match(await txt('#clubBossList'),/官方 7折/);assert.match(await txt('#clubBossList'),/我的 8折/);
   await shot(p,'boss-after');await fillBoss(0.8);await clear();
   await selectClub('demo');
   assert.match(await el('#clubSelectList').textContent(),/官方 9折 → 7折，仍用我的 8折/);
   await click('#clubSelectModal [data-modal-back]');await click('#clubSelectModal [data-modal-back]');await close();
   await bosses();await edit();await save('7.5');await close();
   assert.deepEqual(await mine(),[[0.75,false]]);
   assert((await findSuggestions()).some(x=>x.includes('我的')&&x.includes('75折')));
   await click('.boss-suggest-item');assert.equal(Number(await read('#discount')),0.75);
   await change(3,[primary(0.6),different,other]);await check(4);
   assert.deepEqual(await values(),[3,4,true]);assert.equal(Number(await read('#discount')),0.75);
   await clear();assert.deepEqual(await values(),[4,4,false]);assert.equal(await local(),0.8);
   console.log('PASS 官方折数调整后个人折数保留，单据编辑中保留旧快照，清空后才切换');
   await ctx.setOffline(true);await p.reload();await ready();
   assert.deepEqual(await mine(),[[0.75,false]]);await bosses();await fillBoss(0.75);await clear();
   await ctx.setOffline(false);await wait(()=>!!orderCalculator.club.lastCheck&&!orderCalculator.club.checking);
   for(let i=0;i<2;i++){
     await fill('type','1h陪练');await fill('peiPei',i?'平安青青':'平安');
     await bosses();await fillBoss(0.75);
     await click('#floatingCalculateBtn');await wait(n=>orderCalculator.history.length===n,i+1);
     await clear();
   }
   const orders=()=>p.evaluate(()=>JSON.stringify(orderCalculator.history));
   const before=await orders();
   assert.equal(await local(),0.8);assert.equal(await p.evaluate(()=>orderCalculator.recentBosses.some(x=>x.name==='阿晴')),false);
   await use('other');assert.deepEqual(await mine(),[]);
   await bosses();await fillBoss(0.85);await clear();await bosses();await edit();await save('85.1');
   await el('#clubDiscountInput').waitFor();await save('6.5');await close();
   assert.deepEqual(await mine(),[[0.65,false]]);
   await use('demo','use');assert.deepEqual(await mine(),[[0.75,false]]);assert.equal(await local(),0.8);
   await bosses();await fillBoss(0.65,1);assert.equal(await read('#paiDan'),'第二位');await clear();
   console.log('PASS 离线重开、连续两次码单不回写记忆、同名不同派单、不同 Club 独立设置');
   const leave=async()=>{await click('#clubSelectModal [data-modal-back]');await click('#clubSelectModal [data-modal-back]');await close();};
   const transfer=async()=>{await selectClub('demo');await click('#clubPriceTransfer summary');};
   const loadBackup=async data=>{
     const next=p.waitForEvent('filechooser');
     await click('[data-club-action="upload-mines"]');await (await next).setFiles({name:'mine.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
   };
   await transfer();
   const waiting=p.waitForEvent('download');await click('[data-club-action="download-mines"]');
   const raw=fs.readFileSync(await (await waiting).path(),'utf8'),data=JSON.parse(raw);
   assert(!raw.includes('平安')&&!raw.includes('history')&&!raw.includes('0.65'));
   assert.deepEqual(Object.values(data.bossDiscounts),[{name:'阿晴',paiDan:'阿派',since:1,discount:0.75}]);
   await leave();
   await bosses();await click(action('restore'));assert.match(await txt('#confirmMessage'),/官方 6折/);await click('#confirmNo');
   assert.deepEqual(await mine(),[[0.75,false]]);await restore();await fillBoss(0.6);await clear();assert.equal(await local(),0.8);
   await transfer();
   const bad=JSON.parse(raw);Object.values(bad.bossDiscounts)[0].discount=2;
   await loadBackup(bad);await wait(()=>document.querySelector('#successMessage').innerText.includes('个人折数无效'));
   assert.deepEqual(await mine(),[]);await loadBackup(data);await el('#confirmModal.active').waitFor();assert.match(await txt('#confirmMessage'),/官方 6折.*我的 7.5折/);
   await click('#confirmNo');assert.deepEqual(await mine(),[]);await loadBackup(data);await click('#confirmYes');
   await wait(()=>Object.keys(orderCalculator.club.active.bossDiscounts).length===1);await leave();
   assert.deepEqual(await mine(),[[0.75,false]]);
   console.log('PASS 恢复最新官方折数、私有文件仅含本 Club 的设置，错误、取消与恢复均不伤原数据');
   await selectClub('demo');await click('[data-club-action="bosses"]');await el('#clubBossList').waitFor();
   await edit();await p.fill('#clubDiscountInput','8');
   await change(4,[primary(0.78),different,other]);await check(5);
   assert.deepEqual(await values(),[4,5,true]);
   await click('#confirmYes');await wait(()=>!orderCalculator.club.pending);assert.deepEqual(await mine(),[[0.75,false]]);
   assert.match(await txt('#clubBossList'),/官方 7.8折/);await close();
   await click('#pickPrice');await click('[data-club-action="edit"]');await p.fill('#clubNewPrice','120');
   await click('[data-club-action="save"]');await click('#confirmYes');await close();
   // 离线错过中间一版，姓名、派单、价格键和意义都已恢复。旧个人记录仍须停用。
   const removed=fixture(105);removed.bossMemory=[different,other];removed.priceLibraries.libraries[0].items.shift();
   await admin('publish','demo',{base:5,modules:C.publicModules(removed)});
   await change(6,[primary(0.92),different,other]);await check(7);
   assert.deepEqual(await mine(),[[0.75,true]]);
   assert.deepEqual(await p.evaluate(()=>Object.values(orderCalculator.club.active.prices).map(p=>[p.price,p.orphan])),[[120,true]]);
   await bosses();assert.match(await txt('#clubBossList'),/待核对/);await layout();await shot(p,'boss-readded');
   await fillBoss(0.92);await clear();await bosses();await click(action('forget'));await click('#confirmYes');await close();
   assert.deepEqual(await mine(),[]);await transfer();await loadBackup(data);
   await wait(()=>document.querySelector('#successMessage').innerText.includes('没有可恢复'));
   assert.deepEqual(await mine(),[]);await leave();
   console.log('PASS 编辑期间发布新版拒绝过期提交、离线跨版删除重建不复用折数或报价、旧备份不复活');
   // 另一页保存不同数值时，已打开的编辑器不能覆盖更晚的选择。
   await bosses();await edit();await p.fill('#clubDiscountInput','7');
   const tab=await ctx.newPage();
   await tab.goto(root);await tab.waitForFunction(()=>window.orderCalculator?._initialized);
   await tab.locator('#pickBoss').click();await tab.locator('#clubBossTab').click();await tab.locator(action('edit')).click();
   await tab.fill('#clubDiscountInput','6.5');await tab.locator('#confirmYes').click();
   await wait(()=>orderCalculator.club.pending);
   await click('#confirmYes');await wait(()=>!orderCalculator.club.pending);
   assert.deepEqual(await mine(),[[0.65,false]]);await tab.close();await restore();await close();
   console.log('PASS 两页同时编辑时拒绝过期确认，保留另一页已保存的个人设置');
   await change(7,[primary(),primary(0.55),different]);await check(8);
   await bosses();assert.equal(await p.locator(action('edit')).count(),0);
   assert.equal(await p.locator(action('edit',1)).count(),0);await fillBoss(0.55,1);await clear();
   await bosses();await edit(2);await save('6');await close();
   await change(8,[]);await check(9);assert.deepEqual(await mine(),[[0.6,true]]);
   await bosses();await click(action('forget'));await click('#confirmYes');
   await el('#clubBossTab').waitFor({state:'hidden'});await close();
   assert.equal(await local(),0.8);assert.equal(await orders(),before);
   assert.deepEqual(errors,[]);
   assert(urls.every(path=>path==='clubs'||/^books\/(demo|other)\/\d+\.json$/.test(path)));
   console.log('PASS 同派单重名逐次核对、空名单清理、历史订单逐字不变、无个人资料上传');
 }catch(e){await shot(p,'boss-error');console.error(e.name,e.message.slice(0,260),e.stack?.split('\n').filter(x=>x.includes('boss')).slice(-2),errors);
  console.error(await p.evaluate(()=>['successMessage','confirmMessage','boss','paiDan','discount','clubBossList'].map(id=>{const el=document.getElementById(id);return (el?.value??el?.innerText)?.slice(0,110);})));process.exitCode=1;
 }finally{db.close();await ctx.close();await browser.close();}
}
run().catch(e=>{console.error(e.name,e.message.slice(0,175));process.exitCode=1;});
