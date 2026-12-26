'use strict';
// Real page with a fresh test origin for each scenario. Block all external requests.
const { chromium }=require('playwright');
const fs=require('node:fs'), assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8'), errors=[], network=[];
const url='https://test.invalid/madan01/';
let page, browser;
const el=s=>page.locator(s), id=s=>el('#'+s);
const wait=ms=>page.waitForTimeout(ms);
const click=async s=>{await el(s).first().click();await wait(85)};
const tap=s=>click('#'+s);
const close=()=>tap('sheetClose');
const txt=s=>id(s).textContent();
const val=s=>id(s).inputValue();
const focus=()=>page.evaluate(()=>document.activeElement.id);
const is=async(s,visible=true)=>assert.equal(await id(s).isVisible(),visible,s);
const checkText=async (s,match)=>assert.match(await txt(s),match,s);
async function fill(values){
 for(const [k,v] of Object.entries(values)){
   await id(k).fill(v);
   await id(k).blur();
 }
 await wait(200);
}
async function init(width,height,android=false){
 if(page)await page.close();
 const mobile=width<=768;
 page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce',
   ...(android?{userAgent:'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'}:{})});
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
   if(r.request().url()===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
   network.push(r.request().url());return r.abort();
 });
 await page.addInitScript(()=>{
   localStorage.setItem('pw_ultimate_lockedBoss','"正式"');
   localStorage.setItem('pw_ultimate_history','[{"boss":"原单"}]');
   localStorage.setItem('pw_ultimate_hiddenModules','["duration","customRatioBtn"]');
   document.cookie='pw_ultimate_lockedPaiDan=real; path=/';
   window.foreignStorage=[];
   for(const key of ['getItem','setItem','removeItem','clear']){
     const fn=Storage.prototype[key];
     Storage.prototype[key]=function(...args){
       if(key==='clear'||!String(args[0]).startsWith('pw_madan01_'))window.foreignStorage.push([key,args[0]]);
       return fn.apply(this,args);
     };
   }
   window.copies=[];
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copies.push(t)},configurable:true});
 });
 await page.goto(url);
 await page.waitForFunction(()=>window.orderCalculator?._initialized);
 await wait(125);
 assert.equal(await val('boss'),'');assert.equal(await val('paiDan'),'');
 assert.equal(await page.evaluate(()=>orderCalculator.history.length),0);
 assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('[id]')].map(n=>n.id).filter((x,i,a)=>a.indexOf(x)!==i)),[]);
}
async function widthCheck(desc){
 const bad=await page.evaluate(()=>{
  const root=document.documentElement,nodes=[root,...document.querySelectorAll('#workspace,.desk-card,#floatingActionBar.show,#deskSheet.active .sheet-panel,#deskSheet.active #sheetBody,.app-modal.active')];
  return nodes.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]);
 });
 assert.deepEqual(bad,[],desc+' 横向溢出 '+JSON.stringify(bad));
}
async function reachable(ids){
 for(const key of ids){
  const loc=id(key);
  await loc.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const hit=await loc.evaluate(e=>{
    const r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return e.contains(t)?'ok':t?.id||t?.className||'miss';
  });
  assert.equal(hit,'ok',key+' 被遮挡 '+hit);
 }
}
async function layouts(){
 for(const [w,h] of [[320,640],[360,800],[390,844],[430,932],[768,1024],[769,840],[1280,860]]){
   const mobile=w<=768;
   await init(w,h,[320,360,430].includes(w));
   await is('desktopReceipt',!mobile);await is('floatingActionBar',mobile);await is('duration');
   await widthCheck(w+' 完整');
   const pos=await page.evaluate(()=>['boss','type','totalPrice','floatingActionBar'].map(id=>Math.round(document.getElementById(id).getBoundingClientRect().top)));
   console.log(w,'老板、项目、金额、底栏上沿',pos);
   if(mobile&&w>=360)assert.ok(pos[2]+44<=pos[3]);
   await reachable(['boss','lockBossBtn','paiDan','lockPaiDanBtn','peiPei','lockPeiPeiBtn','extractTriggerBtn','discount','discountOverlay','type','totalPrice','autoUnitPrice','duration','durationCalcBtn','surcharge','note']);
   await tap('diyLayoutBtn');
   for(const fld of ['discountOverlay','duration','surcharge','note'])await is(fld,false);
   await fill({boss:'甲',paiDan:'乙',peiPei:'丙 丁 戊 己 庚 辛 壬 癸 九 十 十一 十二',totalPrice:'100'});
   for(const fld of ['discountOverlay','duration','surcharge','note']){
     await click('[data-expand="'+fld+'"]');assert.equal(await focus(),fld);
     await fill({[fld]:fld==='duration'?'2局':fld==='note'?'测试备注':fld==='surcharge'?'50%':'9'});
   }
   await tap('diyLayoutBtn');await tap('diyLayoutBtn');
   for(const fld of ['discountOverlay','duration','surcharge','note'])await is(fld);
   await widthCheck(w+' 精简');
   await tap('lockPeiPeiBtn');await tap(mobile?'floatingClearAllBtn':'clearAllBtn');
   assert.match(await val('peiPei'),/十二/);assert.equal(await val('surcharge'),'');
   await is('feePanel',false);
   await tap('mode2Btn');await is('durationCalcBtn',false);await is('giftQuantity');
   await tap('manageBtn');await widthCheck(w+' 管理');
   await tap('priceMemTabBtn');await widthCheck(w+' 价格库');await tap('sheetBack');
   await tap('dataPortabilityBtn');await widthCheck(w+' 备份');await close();
   assert.deepEqual(await page.evaluate(()=>window.foreignStorage),[]);
 }
}
async function accounting(){
 await init(390,844);
 await tap('floatingMoreBtn');assert.equal(await focus(),'totalPrice');
 await id('totalPrice').fill('100');await id('totalPrice').press('Enter');
 assert.equal(await focus(),'boss');
 await id('boss').evaluate(e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true})));
 assert.equal(await focus(),'boss');
 await fill({boss:'小鱼',paiDan:'阿雪',peiPei:'小澈 弯月',type:'2局娱乐',surcharge:'50%',discount:'8'});
 assert.equal(await txt('dockTotal'),'240');assert.equal(await txt('dockEach'),'90');
 await fill({discountOverlay:'9'});
 assert.equal(await txt('dockTotal'),'216');assert.equal(await txt('dockEach'),'81');
 await checkText('combinedDiscount',/7.2 折/);
 const output=await txt('orderOutput');
 const y=await page.evaluate(()=>scrollY);
 await tap('floatingMoreBtn');await is('sheetReceipt');await checkText('chargeBasis',/7.2 折/);
 assert.equal(await txt('orderOutput'),output);await close();
 assert.ok(Math.abs(y-await page.evaluate(()=>scrollY))<3,'详情关闭滚动位置');
 assert.equal(await page.evaluate(()=>orderCalculator.history.length),0);
 await tap('manageBtn');await tap('goWechat');
 await click('input[name="wechatMode"][value="stay"]');await click('[data-modal-close="wechatModal"]');await close();
 await tap('floatingCalculateBtn');await wait(150);
 assert.deepEqual(await page.evaluate(()=>window.copies),[output]);
 await tap('floatingClearAllBtn');await tap('historyBtn');await click('.history-item-content');
 assert.equal(await val('boss'),'');await click('.reuse-order');await wait(215);
 await is('historyEditBar',false);assert.equal(await txt('dockTotal'),'216');
 await tap('floatingClearAllBtn');await fill({boss:'当前草稿'});await tap('historyBtn');await click('.history-item-edit');
 await is('confirmModal');await tap('confirmNo');assert.equal(await val('boss'),'当前草稿');
 await click('.history-item-edit');await tap('confirmYes');await wait(200);
 await is('historyEditBar');assert.equal(await txt('dockTotal'),'216');
 await tap('floatingClearAllBtn');await tap('mode2Btn');
 await fill({peiPei:'小澈 弯月',boss:'小鱼',type:'满天星',discount:'8',autoUnitPrice:'86',giftQuantity:'2',surcharge:'15'});
 await checkText('giftDiscountNote',/172 × 2 人 = 344/);
 assert.equal(await txt('dockTotal'),'344');assert.equal(await txt('dockEach'),'105.4');
 await checkText('noteSource',/自动/);
 await fill({surcharge:'121'});await checkText('surchargeStatus',/超出/);
 await tap('floatingMoreBtn');assert.equal(await focus(),'surcharge');
 await tap('floatingCalculateBtn');await wait(160);
 assert.deepEqual(await page.evaluate(()=>[window.copies.length,orderCalculator.history.length]),[1,1]);
 await tap('mode1Btn');assert.equal(await val('surcharge'),'');await is('feePanel',false);
 assert.deepEqual(await page.evaluate(()=>window.foreignStorage),[]);
}
async function pricing(){
 await init(360,800,true);
 await fill({type:'2局娱乐+3局上分',autoUnitPrice:'30',surcharge:'50%'});
 assert.equal(await val('totalPrice'),'225');
 await el('#feeScope button').nth(1).click();await fill({peiPei:'甲 乙',discount:'8'});
 assert.equal(await val('totalPrice'),'180');assert.equal(await txt('dockTotal'),'288');assert.equal(await txt('dockEach'),'108');
 await tap('floatingClearAllBtn');await tap('mode2Btn');
 await fill({type:'同心结+6满天星'});await fill({autoUnitPrice:'30'});await tap('addPriceProject');
 await fill({autoUnitPrice:'10'});await tap('addPriceProject');await wait(200);
 await is('autoPricePanel',false);await checkText('giftComboNote',/2 种 · 共 7 个 · 合计 90 元/);
 assert.equal(await val('totalPrice'),'90');
 await fill({totalPrice:'95'});await is('giftComboNote',false);await checkText('priceSource',/手填金额/);
 await tap('floatingClearAllBtn');await is('giftComboNote',false);await is('autoPricePanel');
 await tap('pickPrice');await is('pmTabGift');await click('.pick-gift');
 await is('deskSheet',false);assert.ok(['30','10'].includes(await val('autoUnitPrice')));
}
async function libraries(){
 await init(390,844);
 await tap('pickBoss');await tap('bossNew');await fill({bossNameInput:'小鱼',bossPaiDanInput:'阿雪',bossDiscountInput:'8'});await tap('addBossBtn');
 await click('.boss-memory-info');assert.equal(await focus(),'peiPei');assert.equal(await val('paiDan'),'阿雪');assert.equal(await val('discount'),'0.8');
 await tap('pickPrice');await tap('pmNew');await fill({pmServiceType:'娱乐',pmUnitPrice:'30'});await tap('pmAddBtn');await click('.pm-item-info');
 assert.equal(await val('type'),'娱乐');assert.equal(await val('autoUnitPrice'),'30');
 await fill({type:'其他'});await tap('manageBtn');await tap('priceMemTabBtn');await click('.pm-item-info');
 await is('pmExactEditor');assert.equal(await val('type'),'其他');await tap('sheetBack');
 for(const key of ['namesSetting','customRatioBtn','goWechat','contactBtn']){
    await tap(key);assert.equal(await el('.app-modal.active').count(),2,key);
    await page.keyboard.press('Escape');await wait(120);
    await is('deskHome');assert.equal(await el('.app-modal.active').count(),1,key);
 }
 await close();await tap('ratioPicker');await tap('createRate');await is('customRatioModal');
 await fill({customGroupRatio:'10',customPlatformRatio:'10',customEarningRatio:'80'});
 await tap('saveUseRatioBtn');await wait(200);await checkText('rateCurrent',/陪 80%/);
 await tap('mode1Btn');await checkText('rateCurrent',/陪 80%/);
 await tap('ratioPicker');await click('button[data-choice="default"]');await checkText('rateCurrent',/陪 75%/);
}
async function helpers(){
 await init(390,844);
 await tap('durationCalcBtn');
 await fill({dcStartH:'23',dcStartM:'30',dcEndH:'00',dcEndM:'42'});
 await checkText('dcMinutes',/72/);await tap('dcFillTypeBtn');assert.ok((await val('type')).includes('1h'));
 await tap('extractTriggerBtn');await tap('atModeBtn');
 await fill({extractInput:'@小澈（歌）\n@弯月（歌牌）\n姐姐送低保'});await wait(390);
 await is('extractOutput');assert.match(await val('extractOutput'),/小澈/);await tap('applyToPeipeiBtn');
 assert.match(await val('peiPei'),/弯月/);
}
(async()=>{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
   for(const f of [layouts,accounting,pricing,libraries,helpers]){
     if(process.env.CASE && !process.env.CASE.split(',').includes(f.name))continue;
     try{await f();console.log('PASS',f.name)}catch(e){errors.push(f.name+' '+e.stack);console.error(f.name,e.message);}
   }
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
