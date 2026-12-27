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
  const root=document.documentElement,nodes=[root,...document.querySelectorAll('#workspace,.desk-card,#floatingActionBar.show,#deskSheet.active .sheet-panel,#deskSheet.active #sheetBody,.app-modal.active,.desk-surface.active .sheet-panel,.desk-surface.active .sheet-body')];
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
async function discountWidth(w){
 const check=()=>id('discount').evaluate(e=>[e,document.getElementById('discountOverlay')].map(input=>{
   const style=getComputedStyle(input,input.value?null:'::placeholder');
   const ctx=document.createElement('canvas').getContext('2d');
   ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
   const s=getComputedStyle(input);
   const available=input.getBoundingClientRect().width-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth);
   const needed=ctx.measureText(input.value||input.placeholder).width;
   return {id:input.id,needed,available};
 }));
 for(const data of await check())assert.ok(data.available>=data.needed,w+' 提示被裁切 '+JSON.stringify(data));
 await fill({discount:'0.85',discountOverlay:'0.95'});
 for(const data of await check())assert.ok(data.available>=data.needed,w+' 折扣数值被裁切 '+JSON.stringify(data));
 await fill({discount:'',discountOverlay:''});
}
async function layouts(){
 for(const [w,h] of [[320,640],[360,800],[390,844],[430,932],[768,1024],[769,840],[1280,860]]){
   const mobile=w<=768;
   await init(w,h,[320,360,430].includes(w));
   await is('desktopReceipt',!mobile);await is('floatingActionBar',mobile);await is('duration');
   await widthCheck(w+' 完整');
   const pos=await page.evaluate(()=>['boss','type','totalPrice','floatingActionBar'].map(id=>Math.round(document.getElementById(id).getBoundingClientRect().top)));
   console.log(w,'老板、项目、总价、底栏上沿',pos);
   if(mobile&&w>=360)assert.ok(pos[2]+44<=pos[3]);
   await discountWidth(w);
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
   await tap('namesSetting');await tap('namesNew');await widthCheck(w+' 名字与学习');
   await reachable(['savedNamesSearchInput','savedNamesAddInput','namesCancel','savedNamesAddBtn']);
   await back();await tap('customRatioBtn');await widthCheck(w+' 自定义比例');await back();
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
 await click('input[name="wechatMode"][value="stay"]');await click('[data-modal-close="wechatModal"]');await is('deskSheet',false);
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
 await fill({totalPrice:'95'});await is('giftComboNote',false);await checkText('priceSource',/手填总价/);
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
async function messages(){
 await init(390,844);
 const message='#successMessage';
 const welcome=async()=>{
   await el(message+'.info.show').waitFor({timeout:1400});
   assert.equal(await txt('successMessage'),'欢迎使用❄️码单器');
   assert.equal(await id('successMessage').evaluate(n=>getComputedStyle(n).pointerEvents),'none');
 };
 await welcome();
 await tap('manageBtn');await is('deskHome');assert.equal(await el(message+'.show').count(),0);
 await close();
 assert.equal(await id('discount').getAttribute('placeholder'),'输入8/80/0.8均为8折');
 assert.equal(await id('totalPrice').getAttribute('placeholder'),'手填总价或按单价计算');
 const heading=()=>el('label[for="totalPrice"]').evaluate(n=>n.firstChild.textContent.trim());
 assert.equal(await heading(),'总价');
 await fill({totalPrice:'100'});
 for (const discount of ['8','80','0.8']){
   await fill({discount});
   assert.equal(await txt('dockTotal'),'80',discount);
 }
 await fill({peiPei:'甲 乙'});
 assert.equal(await heading(),'每人原价');
 assert.equal(await txt('dockTotal'),'160');
 await fill({peiPei:'',discount:''});assert.equal(await heading(),'总价');
 await tap('mode2Btn');assert.equal(await heading(),'总价');
 assert.equal(await el(message+'.show').filter({hasText:'欢迎使用'}).count(),0);
 await page.reload();await welcome();
 await el(message+'.show').waitFor({state:'detached',timeout:3300});
 await page.reload();await welcome();
 await page.evaluate(()=>orderCalculator.showError('错误优先'));
 await id('boss').focus();await page.keyboard.press('Tab');await wait(120);
 assert.equal(await el(message+'.error.show').textContent(),'错误优先');
}
const surface='.desk-surface.active:not(.sheet-covered)';
const back=()=>click(surface+' .sheet-head .sheet-back');
const exit=()=>click(surface+' .sheet-head [data-modal-close]');
async function management(){
 await init(390,844);await fill({boss:'草稿',totalPrice:'100'});
 await tap('manageBtn');
 const frame=()=>el(surface+' .sheet-head').boundingBox();
 const header=await frame();
 const sections={
   bossMemTabBtn:'老板记忆库',priceMemTabBtn:'单价记忆库',namesSetting:'名字与学习',customRatioBtn:'自定义比例',
   dataPortabilityBtn:'数据备份',goWechat:'微信跳转',helpIcon:'使用说明与教程',contactBtn:'定制与建议'
 };
 for (const [key,title] of Object.entries(sections)){
   await tap(key);
   assert.equal(await el('.app-modal.active:visible').count(),1,title);
   assert.equal(await el(surface+' .sheet-head h2').innerText(),title);
   assert.equal(await el(surface+' .sheet-head .sheet-back').getAttribute('aria-label'),'返回管理');
   assert.equal(await el(surface+' .sheet-head [data-modal-close]').count(),1,title);
   assert.deepEqual(await frame(),header,title);
   await back();await is('deskHome');assert.equal(await focus(),key);
   await tap(key);await page.mouse.click(6,6);await wait(100);await is('deskHome');
   await tap(key);await exit();await is('deskSheet',false);
   assert.equal(await el('.app-modal.active').count(),0);
   assert.equal(await val('boss'),'草稿');assert.equal(await val('totalPrice'),'100');
   await tap('manageBtn');
 }
 // Keyboard navigation activates exactly one neighbour, including the lazily initialized backup panel.
 for(const [button,tabs] of [['bossMemTabBtn','bossMemTabs'],['priceMemTabBtn','pmTabs'],['namesSetting','savedNamesTabs'],['dataPortabilityBtn','dpTabs']]){
   await tap(button);
   const row=el('#'+tabs+' [role=tab]');
   await row.first().click();await row.first().press('ArrowRight');await wait(100);
   assert.equal(await row.nth(1).getAttribute('aria-selected'),'true',tabs);
   await row.nth(1).press('Home');assert.equal(await row.first().getAttribute('aria-selected'),'true');
   await back();
 }
 await tap('helpIcon');await tap('tutorialVideoBtn');await is('tutorialVideoModal');
 await back();await is('instructions');assert.equal(await id('tutorialVideoPlayer').getAttribute('src'),null);
 await tap('wechatSettings');await is('wechatModal');
 await back();await is('instructions');await back();await is('deskHome');
 await tap('dataPortabilityBtn');
 // Closing before either network response must leave the import draft alone.
 await page.evaluate(()=>{
   const data=orderCalculator.dataPortabilityFeature;
   data.fetchClubList=()=>new Promise(done=>{window.finishList=done});
   data.fetchJson=()=>new Promise(done=>{window.finishFile=done});
   document.getElementById('dpImportText').value='未提交的草稿';
 });
 await tap('dpSelectClubBtn');await is('clubSelectModal');await back();await is('dataPortabilityPanel');
 await page.evaluate(()=>window.finishList([]));await wait(75);await is('clubSelectModal',false);
 await tap('dpSelectClubBtn');
 await page.evaluate(()=>window.finishList([{label:'示例',file:'demo.json',description:'本地测试'}]));
 await click('.club-select-item');await back();
 await page.evaluate(()=>window.finishFile({modules:{}}));await wait(75);
 assert.equal(await val('dpImportText'),'未提交的草稿');await is('dataPortabilityPanel');
 await back();await tap('customRatioBtn');await fill({customGroupRatio:'9'});
 await back();await is('confirmModal');await tap('confirmNo');
 assert.equal(await val('customGroupRatio'),'9');await exit();await is('confirmModal');await tap('confirmYes');
 await is('deskSheet',false);await is('customRatioModal',false);
 await tap('ratioPicker');await tap('createRate');assert.equal(await val('customGroupRatio'),'');
 await back();await is('ratioChoices');await close();
 await tap('pickBoss');await is('sheetBack',false);await close();
 await tap('pickPrice');await is('sheetBack',false);await close();
 assert.deepEqual(await page.evaluate(()=>window.foreignStorage),[]);
}
async function names(){
 await init(360,800,true);await fill({peiPei:'弯月'});
 await tap('manageBtn');await tap('namesSetting');await is('namesForm',false);
 await tap('namesNew');await fill({savedNamesAddInput:'小澈'});
 await click('#savedNamesTabs [data-tab="corrections"]');await is('namesNew',false);await is('namesForm',false);
 await click('#savedNamesTabs [data-tab="ignored"]');await is('namesNew',false);
 await click('#savedNamesTabs [data-tab="confirmed"]');await is('namesForm');
 await tap('namesNew');await is('namesForm',false);
 await back();await tap('namesSetting');assert.equal(await val('savedNamesAddInput'),'小澈');
 await tap('savedNamesAddBtn');await is('namesForm',false);
 await checkText('savedNamesList',/小澈/);
 await fill({savedNamesSearchInput:'其他'});assert.equal(await el('.saved-name-item').count(),0);
 await tap('savedNamesSearchClearBtn');await click('.saved-name-info');
 assert.equal(await val('peiPei'),'弯月');await is('confirmModal',false);
 await click('.saved-name-delete');await tap('confirmYes');assert.equal(await el('.saved-name-item').count(),0);
 await tap('undoLearningData');await checkText('savedNamesList',/小澈/);
 for (const cancel of ['button','esc','overlay']){
   await click('.saved-name-apply');await is('confirmAppend');
   if(cancel==='button')await tap('confirmNo');
   if(cancel==='esc')await page.keyboard.press('Escape');
   if(cancel==='overlay')await page.mouse.click(4,4);
   await wait(100);await is('confirmModal',false);await is('savedNamesModal');assert.equal(await val('peiPei'),'弯月');
 }
 await click('.saved-name-apply');await tap('confirmAppend');await is('deskSheet',false);
 assert.equal(await val('peiPei'),'弯月 小澈');
 await tap('manageBtn');await tap('namesSetting');await click('.saved-name-apply');await tap('confirmYes');
 assert.equal(await val('peiPei'),'小澈');await is('deskSheet',false);
 await tap('extractTriggerBtn');await tap('openSavedNamesBtn');await back();await is('extractModal');
 await page.evaluate(()=>{
   const app=orderCalculator;
   app.enhancedExtractor.data.confirmedNames=Array.from({length:118},(_,n)=>({name:'陪陪'+n,timestamp:100000+n}));
 });
 await tap('openSavedNamesBtn');
 assert.equal(await el('.saved-name-item').count(),100);
 await id('savedNamesList').evaluate(n=>{const body=n.closest('.sheet-body');body.scrollTop=body.scrollHeight});
 await page.waitForFunction(()=>document.querySelectorAll('.saved-name-item').length===118);
 await back();await is('extractModal');
 assert.deepEqual(await page.evaluate(()=>window.foreignStorage),[]);
}

(async()=>{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
   for(const f of [layouts,accounting,pricing,libraries,helpers,messages,management,names]){
     if(process.env.CASE && !process.env.CASE.split(',').includes(f.name))continue;
     try{await f();console.log('PASS',f.name)}catch(e){errors.push(f.name+' '+e.stack);console.error(f.name,e.message);}
   }
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
