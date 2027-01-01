'use strict';
// 同源构建的订阅页、选价页和二次确认必须同屏一致。检验新控件能被手指命中，尤其是底部和边缘。
const fs=require('node:fs'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const pw=require('playwright'),fixture=require('./club-fixture.cjs'),build=require('../tools/build-club-service.cjs');
const engine=process.env.TEST_BROWSER||'chromium';
const exe={chromium:process.env.CHROME_PATH,webkit:process.env.WEBKIT_PATH,firefox:process.env.FIREFOX_PATH}[engine];
const root='https://bounds.invalid/madan01/',base='https://madan01-clubs.ovosrh.workers.dev/v1/';
const action=key=>'[data-club-action="'+key+'"]';
const cases=[[320,568],[390,844],[768,1024],[769,1024],[1280,800],[844,390],[320,600,1.25]];
const files=['index.source.html','index.html'].map(x=>fs.readFileSync(x));
const sizes=new Map();
async function inspect(browser,html,[width,height,large],data,write){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:engine!=='firefox'&&(width<=768||height<=400),serviceWorkers:'block',
   reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai'});
 const pages=[],errors=[];
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 try{
   await p.route('**/*',r=>{
     const url=r.request().url();
     if(url===root)return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
     const headers={'access-control-allow-origin':'*'};
     if(url===base+'clubs')return r.fulfill({headers,json:{schema:1,clubs:[data.meta]}});
     if(url===base+'books/demo/1.json')return r.fulfill({headers,body:data.body,contentType:'application/json'});
     return r.abort();
   });
   await p.goto(root);await p.waitForFunction(()=>window.orderCalculator?._initialized);
   await p.addStyleTag({content:'*,*:before,*:after {animation:none!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important} #successMessage,#errorMessage{visibility:hidden!important}'+
    (large?'#md :is(.cl-btn,.cl-choice strong,.cl-choice small,.cl-note,.cl-tab,.cl-quote small,.cl-boss-action,#clubDiscountPreview,#confirmMessage,#dpPanelImport button){font-size:19px!important;line-height:1.5!important}':'')});
   const loc=s=>p.locator(s).first();
   const stable=()=>p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   const screen=async name=>{
     await stable();
     const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      '.app-modal.active:not(.sheet-covered) :is(.sheet-body,.cl-quote,.cl-tabs,.cl-edit,.cl-btn,.cl-choice,.cl-pair,#dpPanelImport,#clubRows,#clubSelectList,#clubBossList,.cl-boss-row,.cl-boss-action),#clubDiscountEditor,#confirmMessage')].filter(el=>
       el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth]));
     assert.deepEqual(bad,[],width+' '+name+' 横向溢出 '+JSON.stringify(bad.slice(0,4)));
     const png=await p.screenshot({animations:'disabled',caret:'hide'});
     pages.push([name,createHash('sha256').update(png).digest('hex')]);
     if(write&&process.env.SHOTS)fs.writeFileSync(process.env.SHOTS+'/bounds-'+width+(large?'-large':'')+'-'+name+'.png',png);
   };
   const hit=async(s,click=true,min=44)=>{
     const item=loc(s);await item.scrollIntoViewIfNeeded();await stable();
     const [w,h,covered]=await item.evaluate(el=>{
       const r=el.getBoundingClientRect();
       return [r.width,r.height,[.15,.5,.85].some(k=>!el.contains(document.elementFromPoint(r.left+r.width*k,r.top+r.height/2)))];
     });
     assert.ok(h>=min-0.1&&w>=min-0.1,width+' '+s+' 触控范围 '+w+' × '+h);
     assert.equal(covered,false,width+' '+s+' 被遮挡');
     sizes.set(s,Math.min(sizes.get(s)??10000,h));
     if(click)await item.click();
   };
   const opening=async()=>{
     await loc('#manageBtn').click();await loc('#dataPortabilityBtn').click();await loc('#dpSelectClubBtn').waitFor();
   };
   await opening();
   await screen('data');
   await hit('#dpPasteBtn',false);
   await hit('#dpSelectFileBtn',false);
   await hit('#dpSelectClubBtn');
   await hit('[data-club-id="demo"]');
   await screen('subscribe');
   await hit(action('once'),false);
   await hit(action('subscribe'));
   await loc('#clubSelectModal').waitFor({state:'hidden'});await loc('#sheetClose').click();
   await loc('#pickPrice').click();await screen('prices');
   await hit(action('edit'));
   await loc('#clubNewPrice').fill('125');
   await screen('edit');await hit(action('save'));
   await loc('#confirmYes').waitFor();await screen('confirm');
   await hit('#confirmYes');
   await p.waitForFunction(()=>Object.values(orderCalculator.club.active.prices).some(r=>r.price===125));
   await hit(action('restore'),false);
   await hit(action('manage'));await p.waitForFunction(()=>!orderCalculator.club.loading);await hit('[data-club-id="demo"]');
   await screen('manage');
   await hit(action('pause'));await hit(action('resume'),false);
   await hit(action('cancel'),false);
   await hit(action('bosses'));await loc('#clubBossList').waitFor();
   await screen('boss-list');
   await hit('[data-discount-action="edit"]');
   await loc('#clubDiscountInput').fill('8');await screen('boss-edit');
   const visible=await p.evaluate(()=>{
     const panel=document.querySelector('#confirmModal .confirm-content').getBoundingClientRect();
     return ['confirmYes','confirmNo','clubDiscountInput','clubDiscountPreview'].every(id=>{
       const r=document.getElementById(id).getBoundingClientRect();
       return r.top>=panel.top-1&&r.bottom<=panel.bottom+1;
     });
   });
   assert(visible,'个人折数操作区未完整显示 '+width+'×'+height);
   if(large){
     await hit('.cl-full-name summary');assert.match(await loc('.cl-full-name div').innerText(),/TeamPracticeLongName/);
     await hit('.cl-full-name summary');
   }
   await hit('#confirmYes');await loc('[data-discount-action="restore"]').waitFor();
   await screen('boss-mine');await hit('[data-discount-action="restore"]');
   await hit('#confirmNo');
   assert.deepEqual(errors,[]);
   return pages;
 }catch(e){
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/bounds-error.png'});
   throw e;
 }finally{await p.close();}
}
(async()=>{
 const browser=await pw[engine].launch({executablePath:exe||undefined});
 const {prepareBook}=await build.logic();
 const c=Function(build.shared()+';return ClubContract')();
 try{
   for(const spec of cases){
     const m=fixture();
     if(spec[2])m.bossMemory[0]={name:'TeamPracticeLongName'.repeat(4),paiDan:'派单昵称'.repeat(9),discount:0.9};
     if(spec[2])for(const item of m.priceLibraries.libraries[0].items)item.serviceType='TeamPracticeLongName'.repeat(3);
     const data=await prepareBook({id:'demo',label:spec[2]?'试用俱乐部A'.repeat(5):'试用俱乐部',revision:0},c.publicModules(m),'2026-12-12T09:00:00.000Z');
     const before=await inspect(browser,files[0],spec,data,false);
     const after=await inspect(browser,files[1],spec,data,true);
     assert.deepEqual(after,before,spec.join('×')+' 可读版和用户版绘制不一致');
     console.log('PASS',spec.join('×'),before.length,'组订阅、个人价与个人折数页面');
   }
   console.log('PASS',engine,'订阅及确认按钮高度下限',sizes.get(action('subscribe')),sizes.get('#confirmYes'),'已检查控件最小高度',Math.min(...sizes.values()));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.name,e.message.slice(0,350),e.stack?.split('\n').filter(x=>x.includes('club-bounds.cjs')).slice(-3));process.exitCode=1;});
