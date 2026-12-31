'use strict';
// 以浏览器中的管理、备份、单价库、开单、历史入口验收。数据读自实际 Worker 代码和隔离数据库。
const fs=require('node:fs'),assert=require('node:assert/strict'),pw=require('playwright');
const fixture=require('./club-fixture.cjs'),{database}=require('./club-db.cjs'),build=require('../tools/build-club-service.cjs');
const owner='owner@example.invalid',site='https://review.invalid/madan01/';
const base='https://madan01-clubs.ovosrh.workers.dev/v1/';
const engine=process.env.TEST_BROWSER||'chromium',exe={chromium:process.env.CHROME_PATH,webkit:process.env.WEBKIT_PATH,firefox:process.env.FIREFOX_PATH}[engine];
const key='pw_madan01_clubSubscriptionsV1';
const files=process.argv.slice(2).length?process.argv.slice(2):['index.html'];
const shot=async(p,k)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+k+'.png',animations:'disabled'});};
const C=Function(build.shared()+';return ClubContract')();
const sel=key=>'[data-club-action="'+key+'"]';
let browser;
async function run(file){
 const html=fs.readFileSync(file,'utf8');
 const {db,binding}=database();
 const {executeAdmin}=await build.logic();
 const {default:publicApi}=await import('../club-service/public.mjs');
 const admin=(op,id,extra)=>executeAdmin(binding,owner,owner,{op,id,...extra});
 const publish=(base,price,fn=()=>{},id='demo')=>{
   const m=fixture(price);fn(m);return admin('publish',id,{base,modules:C.publicModules(m)});
 };
 await admin('create','demo',{label:'晴空 Club'});await publish(0,100);
 await admin('create','other',{label:'第二个 Club'});await publish(0,88,()=>{},'other');
 const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce',isMobile:engine!=='firefox',hasTouch:true,serviceWorkers:'block'});
 const p=await ctx.newPage();p.setDefaultTimeout(4800);
 const errors=[],calls=[],unexpected=[];
 const el=s=>p.locator(s).first(),val=id=>el('#'+id).inputValue(),txt=s=>el(s).textContent();
 const click=async s=>{await el(s).click();};
 const fill=async(id,v)=>{await el('#'+id).fill(v);await el('#'+id).blur();};
 const wait=(fn,v)=>p.waitForFunction(fn,v,{timeout:4800});
 const value=(id,v)=>wait(([id,v])=>document.getElementById(id).value===v,[id,v]);
 const ready=()=>wait(()=>!!window.orderCalculator?._initialized);
 const data=async()=>{await click('#manageBtn');await click('#dataPortabilityBtn');await wait(()=>!!orderCalculator.dataPortabilityFeature);};
 const choose=async(id='demo')=>{await click('#dpSelectClubBtn');await click('[data-club-id="'+id+'"]');};
 const sub=async(id='demo')=>{await choose(id);await click(sel('subscribe'));await el('#clubSelectModal').waitFor({state:'hidden'});};
 const clear=()=>click('#floatingClearAllBtn');
 const snapshot=()=>p.evaluate(()=>[orderCalculator.club.book?.revision,orderCalculator.club.active?.book.revision,orderCalculator.club.pending,orderCalculator.club.book?.clubId]);
 const online=async()=>{await ctx.setOffline(true);await ctx.setOffline(false);await wait(()=>!orderCalculator.club.checking);};
 const checkRev=n=>wait(n=>orderCalculator.club.active?.book.revision===n&&!orderCalculator.club.checking,n);
 const close=()=>click('#sheetClose');
 const sheetBack=()=>click('#clubSelectModal [data-modal-back]');
 const getMine=()=>p.evaluate(()=>Object.values(orderCalculator.club.active.prices).map(x=>[x.price,!!x.orphan]));
 const noOverflow=async()=>{
   const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.app-modal.active:not(.sheet-covered) :is(.sheet-body,.cl-quote,.cl-tabs,.cl-edit,#dpPanelImport,#clubRows,#clubSelectList)')].filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+1).map(x=>[x.id||x.className,x.scrollWidth,x.clientWidth]));
   assert.deepEqual(bad,[]);
 };
 let network='ok',revokeRelease;
 p.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async r=>{
   const request=r.request(),url=request.url();
   if(url===site)return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
   // WebKit 会将本页生成的本地图片也交给路由。只放行这个页面自己创建的图片。
   if(url.startsWith('blob:'+new URL(site).origin+'/')&&request.resourceType()==='image'&&request.method()==='GET')return r.continue();
   if(!url.startsWith(base)){unexpected.push(new URL(url).origin);return r.abort();}
   const path=url.slice(base.length);
   if(request.method()!=='GET'||request.headers().cookie||request.headers().referer||request.postData())unexpected.push('private');
   calls.push(path);
   if(network==='failed')return r.abort();
   if(network==='hold'&&path.startsWith('books'))await new Promise(done=>{revokeRelease=done;});
   const response=await publicApi.fetch(new Request(url),{DB:binding});
   const headers=Object.fromEntries(response.headers);
   let body=await response.text();
   if(network==='broken'&&path.startsWith('books'))body=body.replace('晴空','损坏');
   if(network==='empty'&&path==='clubs')body='{"schema":1,"clubs":[]}';
   if(network==='lower'&&path==='clubs'){const d=JSON.parse(body);d.clubs[0].revision=1;body=JSON.stringify(d);}
   return r.fulfill({headers,body,status:response.status});
 });
 await ctx.addInitScript(()=>{
   window.copies=[];
   localStorage.setItem('pw_ultimate_lockedBoss','"正式隔离"');
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copies.push(s),readText:async()=>window.clip||''}});
   const original=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
     if(window.simulateQuota&&k==='pw_madan01_clubSubscriptionsV1')throw new DOMException('测试空间不足','QuotaExceededError');
     return original.apply(this,arguments);
   };
 });
 try{
   await p.goto(site);await ready();
   assert.deepEqual(calls,[],'未订阅时不自动连接');
   await click('#manageBtn');await click('#goWechat');await click('input[name=wechatMode][value=stay]');await click('[data-modal-close=wechatModal]');
   await data();
   const original=fixture(72);
   original.playableNames=[{name:'安安'}];original.bossMemory=[{name:'自己人',paiDan:'本机派单',discount:0.8}];
   original.nameLearningData={corrections:[{original:'晴添',corrected:'晴晴'}]};
   await p.evaluate(m=>window.clip=JSON.stringify({modules:m}),original);
   await click('#dpPasteBtn');await el('#dpApplyImportBtn:enabled').waitFor();
   assert.equal(await val('dpImportText'),'');assert.doesNotMatch(await txt('#dpPanelImport'),/serviceType|unitPrice/);
   await click('#dpApplyImportBtn');await wait(()=>orderCalculator.bossMemory.some(x=>x.name==='自己人'));
   const personalBefore=await p.evaluate(()=>JSON.stringify([orderCalculator.priceLibraries,orderCalculator.bossMemory,orderCalculator.modeRatios,orderCalculator.enhancedExtractor.data.confirmedNames]));
   await choose();await noOverflow();await shot(p,'user-subscribe');
   assert.equal(await p.locator('#clubSelectList .cl-primary').count(),1);
   await click(sel('once'));await el('#dpApplyImportBtn:enabled').waitFor();
   assert.equal(await val('dpImportText'),'');assert.match(await txt('#dpPreview'),/老板记忆库/);
   assert.equal(await p.evaluate(()=>orderCalculator.club.state.clubs.length),0);
   await click('#dpDiscard');await click('#dpSelectClubBtn');await click('[data-club-id="demo"]');
   await p.evaluate(()=>window.simulateQuota=true);await click(sel('subscribe'));
   await el('#clubError:not([hidden])').waitFor();
   assert.match(await txt('#clubError'),/空间不足|保存受限/);
   assert.equal(await p.evaluate(()=>orderCalculator.club.state.clubs.length),0);
   await p.evaluate(()=>window.simulateQuota=false);await click(sel('subscribe'));
   await el('#clubSelectModal').waitFor({state:'hidden'});await close();
   assert.deepEqual(await snapshot(),[1,1,false,'demo']);
   assert.equal(await p.evaluate(()=>JSON.stringify([orderCalculator.priceLibraries,orderCalculator.bossMemory,orderCalculator.modeRatios,orderCalculator.enhancedExtractor.data.confirmedNames])),personalBefore);
   assert.deepEqual(await p.evaluate(()=>{const a=orderCalculator.enhancedExtractor;return [a.isNameConfirmed('平安'),a.isNameConfirmed('安安'),a.findExactCorrection('晴添')?.corrected,a.isNameIgnored?.('占位')??a.getLearningIndexes().ignoredNameKeys.has('占位')]}),[true,true,'晴晴',true]);
   console.log('PASS 真实入口、剪贴板、一次性导入、存储失败、个人库与学习记录隔离');
   await click('#pickBoss');await click('#clubBossTab');await fill('bossMemSearchInput','ap');
   await el('#clubBossList button').waitFor();await noOverflow();
   await click('#clubBossList button');await value('boss','阿晴');await value('paiDan','阿派');await clear();
   await click('#pickPrice');await noOverflow();
   await p.fill('#clubSearch','pl');assert.match(await txt('#clubRows'),/陪练/);
   await click(sel('edit'));await p.fill('#clubNewPrice','120');await click(sel('save'));
   const msg=await txt('#confirmMessage');assert.match(msg,/官方价 100 元/);assert.match(msg,/个人价 120 元/);
   await shot(p,'user-compare');await click('#confirmNo');assert.deepEqual(await getMine(),[]);
   await close();await click('#confirmNo');assert.equal(await val('clubNewPrice'),'120');
   await click(sel('save'));await click('#confirmYes');assert.deepEqual(await getMine(),[[120,false]]);
   assert.match(await txt('#clubRows'),/我的 120/);assert.match(await txt('#clubRows'),/官方 100/);
   await click(sel('fill'));await value('autoUnitPrice','120');await clear();
   await fill('type','1h陪练');await value('totalPrice','120');await value('autoUnitPrice','');
   assert.equal(await p.evaluate(()=>orderCalculator.autoPriceFeature.projects[0]?.baseUnitPrice),120);
   await fill('boss','阿晴');await p.focus('#boss');await click('.boss-suggest-item');await value('paiDan','阿派');
   await fill('peiPei','平安');await click('#ratioPicker');await click('[data-club-rate]');await click('#confirmYes');
   assert.match(await txt('#rateCurrent'),/70%/);
   await click('#floatingCalculateBtn');await wait(()=>orderCalculator.history.length===1);
   const order=await p.evaluate(()=>JSON.stringify(orderCalculator.history[0]));
   const personal=await p.evaluate(()=>JSON.stringify([orderCalculator.priceLibraries,orderCalculator.bossMemory,orderCalculator.modeRatios,orderCalculator.enhancedExtractor.data.confirmedNames]));
   assert.equal(personal,personalBefore);
   await publish(1,110);await online();await checkRev(2);
   assert.deepEqual(await snapshot(),[1,2,true,'demo']);await value('totalPrice','120');
   await clear();assert.deepEqual(await snapshot(),[2,2,false,'demo']);assert.match(await txt('#rateCurrent'),/75%/);
   await click('#pickPrice');assert.match(await txt('#clubRows'),/官方 110/);assert.match(await txt('#clubRows'),/我的 120/);
   await shot(p,'user-mine');await close();
   await data();await choose();await click('#clubPriceTransfer summary');
   const fileReady=p.waitForEvent('download');await click(sel('download-mines'));const download=await fileReady;
   const raw=fs.readFileSync(await download.path(),'utf8');assert.deepEqual(Object.keys(JSON.parse(raw)),['type','schema','id','revision','prices']);
   assert(!raw.includes('阿晴')&&!raw.includes('lockedFields')&&!raw.includes('history'));
   await sheetBack();await sheetBack();await close();
   const hits=calls.length;
   await p.reload();await ready();await wait(()=>!!orderCalculator.club.lastCheck&&!orderCalculator.club.checking);
   assert.deepEqual(calls.slice(hits),['clubs'],'重启只查版本，不重下相同文件');
   await fill('type','1h陪练');await value('totalPrice','120');await clear();
   await click('#pickPrice');await click(sel('restore'));await click('#confirmYes');assert.deepEqual(await getMine(),[]);await close();
   await fill('type','1h陪练');await value('totalPrice','110');await clear();
   await data();await choose();await click('#clubPriceTransfer summary');
   const pricesFile=async value=>{const picker=p.waitForEvent('filechooser');await click(sel('upload-mines'));await (await picker).setFiles({name:'mine.json',mimeType:'application/json',buffer:Buffer.from(value)});};
   await pricesFile(raw.replace('"id":"demo"','"id":"other"'));await wait(()=>document.getElementById('successMessage').innerText.includes('请选择这个 Club'));
   assert.deepEqual(await getMine(),[]);await pricesFile(raw);await click('#confirmNo');assert.deepEqual(await getMine(),[]);
   await pricesFile(raw);await click('#confirmYes');await wait(()=>Object.keys(orderCalculator.club.active.prices).length===1);
   assert.deepEqual(await getMine(),[[120,false]]);await sheetBack();await sheetBack();await close();
   await click('#pickPrice');await click(sel('restore'));await click('#confirmYes');await close();
   console.log('PASS 官方老板库拼音搜索和回填，个人价备份、拒绝错库、取消与确认恢复');
   await fill('type','2局陪练');await value('totalPrice','70');await clear();
   await fill('type','1h+2局19星包c');await value('autoUnitPrice','30');await value('totalPrice','150');
   await fill('surcharge','开麦');await value('totalPrice','160');await clear();
   await click('#mode2Btn');await fill('type','月亮');await value('autoUnitPrice','10');await value('totalPrice','10');await clear();await click('#mode1Btn');
   assert.equal(await p.evaluate(()=>JSON.stringify(orderCalculator.history[0])),order);
   console.log('PASS 100 → 120 取消与确认、在途订单锁价、官方 110、清空后恢复默认分成、按单位恢复、区间、加价、礼物和历史保护');
   // 故障和过时请求不改变最后一份完整资料。
   const atTwo=await p.evaluate(k=>localStorage.getItem(k),key);
   await publish(2,115);
   const refresh=async()=>{
     const n=calls.length;
     await ctx.setOffline(true);await ctx.setOffline(false);
     await wait(()=>!!orderCalculator.club.lastCheck);
     await p.waitForFunction(ms=>orderCalculator.club.lastCheck>=ms&&!orderCalculator.club.checking,mark,{timeout:4500});
     assert.ok(calls.length>n);
   };
   let mark;
   for(const state of ['broken','failed','empty','lower','quota']){
     network=state;
     mark=await p.evaluate(()=>Date.now());
     await p.evaluate(v=>window.simulateQuota=v,state==='quota');
     await refresh();
     assert.deepEqual(await snapshot(),[2,2,false,'demo']);
     assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),atTwo,state);
   }
   await p.evaluate(()=>window.simulateQuota=false);
   network='ok';
   await ctx.setOffline(true);
   await p.reload();await ready();
   assert.deepEqual(await snapshot(),[2,2,false,'demo']);
   await fill('type','1h陪练');await value('totalPrice','110');await clear();
   await ctx.setOffline(false);await checkRev(3);
   await fill('type','1h陪练');await value('totalPrice','115');await clear();
   console.log('PASS 校验损坏、网络失败、下架、版本倒退、存储拒写、断网重开与重连');
   await click('#pickPrice');await click(sel('edit'));await p.fill('#clubNewPrice','120');await click(sel('save'));await click('#confirmYes');
   await close();
   await publish(3,140,m=>{m.priceLibraries.libraries[0].items.shift();});
   await online();await checkRev(4);assert.deepEqual(await getMine(),[[120,true]]);
   await publish(4,125);await online();await checkRev(5);
   await fill('type','1h陪练');await value('totalPrice','125');await clear();
   await click('#pickPrice');await click(sel('mine'));await el('.cl-stale').waitFor();await click(sel('forget'));
   await click('#confirmNo');assert.deepEqual(await getMine(),[[120,true]]);
   await click(sel('forget'));await click('#confirmYes');assert.deepEqual(await getMine(),[]);
   await click(sel('mine'));
   await p.selectOption('#clubLibrary','early');await close();await fill('type','1h陪练');await value('totalPrice','80');await clear();
   await click('#pickPrice');await p.selectOption('#clubLibrary','standard');await close();
   console.log('PASS 项目删除再出现不自动恢复过期个人价，确认移除与常驻/赛季初独立查价');
   await data();await sub('other');await close();await fill('type','1h陪练');await value('totalPrice','88');await clear();
   await data();await choose();await click(sel('use'));await close();
   assert.deepEqual(await snapshot(),[5,5,false,'demo']);
   await data();await choose();
   await publish(5,133);
   network='hold';
   await ctx.setOffline(true);await ctx.setOffline(false);
   for(let i=0;i<40&&!revokeRelease;i++)await p.waitForTimeout(30);
   assert(revokeRelease,'需要确实正在下载');
   await click(sel('pause'));await el(sel('resume')).waitFor();
   network='ok';revokeRelease();await wait(()=>!orderCalculator.club.checking);
   assert.deepEqual(await snapshot(),[5,5,false,'demo']);
   await click(sel('resume'));await checkRev(6);
   await click(sel('cancel'));await click('#confirmNo');assert.equal(await p.evaluate(()=>orderCalculator.club.active.mode),'live');
   await click(sel('cancel'));await click('#confirmYes');await el(sel('remove')).waitFor();
   await sheetBack();await sheetBack();await close();
   assert.equal(await p.evaluate(()=>orderCalculator.club.active.mode),'saved');
   await publish(6,140);await online();await wait(()=>!orderCalculator.club.checking);
   await fill('type','1h陪练');await value('totalPrice','133');await clear();
   await data();await choose();await click(sel('resume'));await checkRev(7);
   await sheetBack();await click('#clubSelectList '+sel('personal'));await close();
   assert.deepEqual(await snapshot(),[undefined,undefined,false,undefined]);
   assert.equal(await p.evaluate(()=>JSON.stringify(orderCalculator.history[0])),order);
   await click('#pickPrice');await el('#pmTabs').waitFor();await close();
   assert.equal(await p.evaluate(()=>JSON.stringify(orderCalculator.priceLibraries)),JSON.stringify(JSON.parse(personalBefore)[0]));
   console.log('PASS 多 Club 隔离与切换、暂停时旧响应作废、取消保留副本、恢复和切回个人库');

   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   assert.equal(await p.evaluate(()=>localStorage.getItem('pw_ultimate_lockedBoss')),'"正式隔离"');
 }catch(e){
   await shot(p,'user-error');
   console.error(file,String(e.stack).slice(0,520),errors.slice(0,4),unexpected.slice(0,3));
   console.error(await p.evaluate(()=>[document.getElementById('successMessage')?.textContent?.slice(0,100),
    ...['type','autoUnitPrice','totalPrice','surcharge','paiDan'].map(k=>document.getElementById(k)?.value),
     document.querySelector('.app-modal.active:not(.sheet-covered)')?.id,
     document.getElementById('clubError')?.textContent,orderCalculator?.club.pending]));
   console.error(calls.slice(-8));process.exitCode=1;
 }finally{await ctx.close();db.close();}
}
(async()=>{
 browser=await pw[engine].launch({executablePath:exe||undefined});
 try{for(const file of files)await run(file);}
 finally{await browser.close();}
})().catch(e=>{console.error(e.name,String(e.message).slice(0,200));process.exitCode=1;});
