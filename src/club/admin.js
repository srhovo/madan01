// 后台业务和操作顺序。登录版与预演版仅替换 ClubRemote，预演版没有服务器写入口。
(() => {
'use strict';
const $=id=>document.getElementById(id);
const clone=x=>JSON.parse(JSON.stringify(x));
const esc=value=>AppTextUtils.escapeHtml(String(value??''));
const check=ClubContract.check;
const api=data=>ClubRemote.call(data);
const demo=ClubRemote.demo;
const uid=prefix=>prefix+'_'+Array.from(crypto.getRandomValues(new Uint32Array(3)),x=>x.toString(36)).join('');
const line=(title,note='')=>'<span>'+esc(title)+(note?'<small>'+esc(note)+'</small>':'')+'</span>';
const button=(act,title,cls='',key='')=>'<button type="button" data-act="'+act+'" data-key="'+esc(key)+'" class="'+cls+'">'+esc(title)+'</button>';
const rowButton=(act,key,title,note,figure)=>'<button type="button" class="entry" data-act="'+act+'" data-key="'+esc(key)+'">'+
  line(title,note)+'<span class="figure">'+esc(figure)+'　›</span></button>';
const field=(key,label,value='',limit=100,opts='')=>'<label>'+esc(label)+'<input name="'+key+'" maxlength="'+limit+'" value="'+esc(value)+'" '+opts+'></label>';
const decimal=(key,label,value)=>field(key,label,value??'',14,'inputmode="decimal"');
const options=(items,value)=>items.map(([k,v])=>'<option value="'+esc(k)+'"'+(String(value)===String(k)?' selected':'')+'>'+esc(v)+'</option>').join('');
const select=(k,label,items,v)=>'<label>'+esc(label)+'<select name="'+k+'">'+options(items,v)+'</select></label>';
const toggle=(key,label,on=false)=>'<label class="check"><input type="checkbox" name="'+key+'"'+(on?' checked':'')+'>'+esc(label)+'</label>';
const note=s=>'<p class="note">'+esc(s)+'</p>';
const warn=s=>'<p class="warning">'+esc(s)+'</p>';
const caption=s=>'<p class="caption">'+esc(s)+'</p>';
const grid=(content,triple=false)=>'<div class="grid'+(triple?' triple':'')+'">'+content+'</div>';
const date=stamp=>new Date(stamp).toLocaleString('zh-CN',{hour12:false});
const categoryNames={exact:'单价',range:'区间',fee:'加价',gift:'礼物',people:'陪陪',boss:'老板',ratio:'分成',learning:'名字学习'};
const learnNames={corrections:'纠正',commonNames:'常用',ignoredNames:'忽略'};
const levels={normal:'普排',carry:'包 C',starGuarantee:'包星'};
const types={star:'星数区间',namedTier:'指定段位',lowerTier:'低段位'};
const units={round:'局',hour:'小时',gift:'份'};
const isPricing=k=>['exact','range','fee','gift'].includes(k);
const summary=m=>Object.entries(ClubContract.counts(m)).map(([k,n])=>k+' '+n).join(' · ');
const quote=(p={})=>Object.entries(units).filter(([u])=>p[u]!=null).map(([u,unit])=>p[u]+' 元/'+unit).join(' · ');
const state={
  account:null,data:null,source:{},draft:{},undo:[],category:'exact',library:'',filter:'all',limit:50,
  rows:[],busy:false,dirty:false,dialog:null,changes:[]
};
function lib(){return state.draft.priceLibraries?.libraries.find(l=>l.id===state.library);}
function flash(text,bad=false){
  const el=$('feedback');el.className=bad?'bad':'';el.textContent=text;el.hidden=false;
  clearTimeout(flash.timer);flash.timer=setTimeout(()=>{el.hidden=true;},bad?5500:2400);
}
function fail(err){
  const msg=err instanceof TypeError?'资料格式不完整，请核对后重试':err.message||'操作未完成，请重试';
  if($('drawer').open){$('error').textContent=msg;$('error').hidden=false;}
  else flash(msg,true);
}
async function run(fn,button){
  if(state.busy)return;
  state.busy=true;
  const disabled=button?.disabled;
  if(button)button.disabled=true;
  $('error').hidden=true;
  try{await fn();}
  catch(e){fail(e);}
  finally{
    state.busy=false;
    if(button?.isConnected&&button!==$('preview')&&button!==$('undo'))button.disabled=disabled;
    refreshBar();
  }
}
function show(title,fields,primary='',submit=null,{left='',danger=false,back=null,protect=false}={}){
  $('sheetTitle').textContent=title;
  $('fields').innerHTML=fields;
  $('sheetActions').innerHTML=left+(primary?'<button id="submit" type="submit" class="'+(danger?'danger':'primary')+'">'+esc(primary)+'</button>':'');
  $('error').hidden=true;$('fields').scrollTop=0;
  state.dialog={submit,back,protect,changed:false};
  if(!$('drawer').open)$('drawer').showModal();
  const first=$('fields').querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=file]),select');
  if(first&&window.matchMedia('(pointer:fine)').matches)first.focus({preventScroll:true});
  else $('drawer').querySelector('[data-act=dismiss]').focus({preventScroll:true});
}
function closeDialog(){
  state.dialog=null;$('drawer').close();$('fields').replaceChildren();$('sheetActions').replaceChildren();
}
function dismiss(){
  const d=state.dialog;
  if(d?.protect&&d.changed && !window.confirm('当前编辑还没有保存，放弃这次修改？'))return;
  if(d?.back)return d.back();
  closeDialog();
}
function empty(text,retry='retry'){
  $('empty').hidden=false;
  $('empty').innerHTML=note(text)+button(retry,retry==='create'?'添加 Club':'重新加载','primary');
  $('editor').hidden=true;$('bar').hidden=true;
}
async function load(id=''){
  const account=await api({op:'list'});
  state.account=account;
  const role=account.root?'总管理员':'Club 管理员';
  if(demo)$('role').textContent=role;
  else $('role').innerHTML=button('account',role+' ▾','ghost');
  $('settings').hidden=!account.root;
  $('notice').hidden=!demo;
  if(demo)$('notice').textContent='本机预演 · 操作仅在这次打开的页面有效，刷新即还原。不会发布给用户，也不会真实授权。';
  $('clubs').innerHTML=options(account.clubs.map(c=>[c.id,c.label]),id);
  $('selector').hidden=!account.clubs.length;
  if(!account.clubs.length){
    $('version').textContent='';
    return empty(account.offline?'未连上公开资料，可重试或从「Club 与授权」添加演示 Club。':'还没有可管理的 Club。',account.root&&!account.offline?'create':'retry');
  }
  await selectClub(account.clubs.some(c=>c.id===id)?id:account.clubs[0].id);
}
async function selectClub(id){
  const selected=await api({op:'get',id});
  const source=selected.book?.modules||{};
  Object.assign(state,{data:selected,source,draft:clone(source),undo:[],dirty:false,changes:[],library:source.priceLibraries?.activeLibraryId||'',category:'exact'});
  $('clubs').value=id;$('empty').hidden=true;$('bar').hidden=false;$('editor').hidden=false;
  if(!selected.book)$('version').textContent='还未发布 · 从备份导入，或先建价格库';
  else $('version').textContent=(selected.club.enabled?'已上架':'已下架')+' · v'+selected.club.revision+' · '+date(selected.book.publishedAt);
  resetRows();render();
}
function resetRows(){
  state.filter='all';state.limit=50;$('search').value='';
}
function records(source,library) {
  const rows=[];
  const add=(category,bucket,item,i,label,noteText='',figure='',fields={})=>{
    rows.push({category,bucket,item,i,label,note:noteText,figure,...fields});
  };
  const l=library;
  if(l){
    l.items.forEach((x,i)=>add('exact','items',x,i,x.serviceType,x.aliases.join('、'),x.unitPrice+' 元/'+units[x.settleType]));
    l.rules.forEach((x,i)=>{
      if(x.kind==='exact')add('exact','rules',x,i,x.serviceName,x.aliases.join('、'),quote(x.prices));
      else{
        const desc=x.rankType==='star'?x.minStar+'–'+x.maxStar+' 星':types[x.rankType]+' · '+x.namedRanks.join('、');
        const price=Object.entries(levels).filter(([key])=>quote(x.prices[key])).map(([key,label])=>label+' '+quote(x.prices[key])).join('，');
        add('range','rules',x,i,x.rangeLabel,[desc,x.aliases.join('、'),price].filter(Boolean).join(' · '),'编辑');
      }
    });
    l.surcharges.forEach((x,i)=>add('fee','surcharges',x,i,x.name,x.keywords.join('、'),x.enabled?quote(x.prices):'停用 · '+quote(x.prices)));
    l.giftMemories.forEach((x,i)=>add('gift','giftMemories',x,i,x.serviceType,'',x.mode==='fixed'?x.unitPrice+' 元/份':'浮动金额'));
  }
  (source.playableNames||[]).forEach((x,i)=>add('people','playableNames',x,i,x.name,x.original===x.name?'':'原名 '+x.original,''));
  (source.bossMemory||[]).forEach((x,i)=>add('boss','bossMemory',x,i,x.name,x.paiDan?'派单 '+x.paiDan:'未指定派单',x.discount===''?'无预设折数':Number((x.discount*10).toFixed(4))+' 折'));
  for(const mode of ['mode1','mode2'])(source.modeRatios?.[mode]?.customRatios||[]).forEach((x,i)=>
    add('ratio',mode,x,i,x.name,mode==='mode1'?'单子码单':'礼物码单','团 '+x.group+'% · 派 '+x.platform+'% · 陪 '+x.earning+'%'));
  for(const [bucket,name] of Object.entries(learnNames))(source.nameLearningData?.[bucket]||[]).forEach((x,i)=>{
    const title=bucket==='corrections'?x.original+' → '+x.corrected:bucket==='commonNames'?x:x.name;
    add('learning',bucket,x,i,title,'',name);
  });
  return rows;
}
function flatten(m){
  const out=new Map(),libs=m.priceLibraries?.libraries||[];
  const append=(list,prefix,scope)=>{
    const occurrence=new Map();
    for(const r of list){
      // 老板同名时可以有多组派单、折数，陪陪的原名也可能相同。差异列表不能吞掉任一条。
      const stable=r.bucket==='playableNames'?r.item.name:r.item.id??r.item.original??r.item.name??r.item;
      const group=JSON.stringify([scope,r.bucket,stable]);
      const position=occurrence.get(group)||0;
      occurrence.set(group,position+1);
      const key=group+'/'+position;
      out.set(key,{category:categoryNames[r.category],value:prefix+[r.label,r.note,r.figure].filter(Boolean).join(' · ')});
    }
  };
  for(const l of libs){
    out.set('lib/'+l.id,{category:'价格库',value:l.name+(m.priceLibraries.activeLibraryId===l.id?' · 默认':'')});
    append(records({},l),l.name+' · ',l.id);
  }
  append(records(m,null),'','');
  return out;
}
function changes(old,next) {
  const before=flatten(old),after=flatten(next);
  const rows=[];
  for(const [k,v] of after){
    const past=before.get(k);
    if(!past)rows.push({...v,op:'新增'});
    else if(past.value!==v.value)rows.push({category:v.category,op:'修改',value:past.value+'\n改为 '+v.value});
    before.delete(k);
  }
  for(const v of before.values())rows.push({...v,op:'删除'});
  return rows;
}
function refreshBar(){
  if(!state.data)return;
  const dirty=state.dirty;
  $('undo').disabled=!state.undo.length;
  $('preview').disabled=!dirty||!state.data.club.enabled;
  $('status').textContent=!state.data.club.enabled?'已下架，不能发布':dirty?'草稿 · '+state.changes.length+' 项变更':state.data.club.revision?'当前 v'+state.data.club.revision:'未发布';
}
function render(){
  const sets=state.draft.priceLibraries;
  if(sets&&!lib())state.library=sets.activeLibraryId;
  const rows=records(state.draft,lib());
  $('categories').innerHTML=Object.entries(categoryNames).map(([key,label])=>'<button type="button" data-act="category" data-key="'+key+
    '" aria-pressed="'+(key===state.category)+'">'+label+'<span>'+rows.filter(r=>r.category===key).length+'</span></button>').join('');
  $('libraryTools').hidden=!isPricing(state.category);
  $('libraries').innerHTML=options(sets?sets.libraries.map(x=>[x.id,x.name+(x.id===sets.activeLibraryId?' · 默认':'')]):[['','还没有价格库']],state.library);
  $('libraries').disabled=!sets;
  const filter=state.category==='learning'?learnNames:state.category==='ratio'?{mode1:'单子',mode2:'礼物'}:null;
  $('subfilters').hidden=!filter;
  $('subfilters').innerHTML=filter?Object.entries({all:'全部',...filter}).map(([key,name])=>'<button type="button" data-act="filter" aria-pressed="'+(key===state.filter)+'" data-key="'+key+'">'+esc(name)+'</button>').join(''):'';
  $('add').textContent=isPricing(state.category)&&!lib()?'新建库':'新增'+(state.category==='learning'?'记录':categoryNames[state.category]);
  state.rows=rows.filter(r=>r.category===state.category&&(state.filter==='all'||r.bucket===state.filter));
  renderRows();refreshBar();
}
function renderRows(){
  const q=$('search').value.trim().toLowerCase();
  const visible=[];
  state.rows.forEach((r,i)=>{
    if(q&&![r.label,r.note,r.figure].some(s=>s.toLowerCase().includes(q)))return;
    visible.push(i);
  });
  const html=visible.slice(0,state.limit).map(i=>{
    const r=state.rows[i];
    return rowButton('edit',i,r.label,r.note,r.figure);
  }).join('');
  $('entries').innerHTML=html?(html+(visible.length>state.limit?button('more','继续显示（余 '+(visible.length-state.limit)+' 项）','wide'):'')):
    '<p class="empty">'+(q?'没有找到匹配资料':'还没有相关记录，点击上方按钮添加')+'</p>';
}
function replaceDraft(draft,label) {
  const next=ClubContract.publicModules(draft);
  // 可先建空库再添加条目。正式预览和服务端始终拒绝发布空资料。
  validateClubRules(next,{allowEmpty:true});
  if(JSON.stringify(state.draft)===JSON.stringify(next)){closeDialog();return;}
  state.undo.push({draft:state.draft,library:state.library,category:state.category,label});
  if(state.undo.length>12)state.undo.shift();
  state.draft=next;
  finishEdit(label);
}
function finishEdit(label){
  state.changes=changes(state.source,state.draft);
  state.dirty=state.changes.length>0;
  closeDialog();render();
  flash(label+'，尚未发布');
}
function undo(){
  const previous=state.undo.pop();if(!previous)return;
  state.draft=previous.draft;state.library=previous.library;state.category=previous.category;
  resetRows();finishEdit('已撤销上次修改');
}

// 编辑器仅操作当前分类、当前库的一个项目。旧 ID、未改的单位、别名、时间一并保留。
const split=(text)=>[...new Set(String(text||'').split(/[、,，;；\n]/).map(s=>s.trim()).filter(Boolean))];
function required(data,key,label){
  const s=String(data.get(key)||'').trim();
  check(s,'请填写'+label);return s;
}
function amount(data,key,optional=false){
  const s=String(data.get(key)||'').trim();
  if(!s&&optional)return null;
  check(/^\d+(\.\d{1,3})?$/.test(s),'请填写正确价格，最多保留 3 位小数');
  return ClubContract.money(Number(s));
}
function slots(prefix,prices={}){
  return grid(decimal(prefix+'round','元 / 局',prices.round)+decimal(prefix+'hour','元 / 小时',prices.hour)+
    (prices.gift==null?'':decimal(prefix+'gift','元 / 份',prices.gift)),prices.gift!=null);
}
function readSlots(data,prefix){
  const out={};
  for(const k of Object.keys(units)){
    const n=amount(data,prefix+k,true);
    if(n!=null)out[k]=n;
  }
  return out;
}
function collection(d,bucket){
  if(isPricing(state.category))return d.priceLibraries.libraries.find(l=>l.id===state.library)[bucket];
  if(state.category==='ratio'){
    d.modeRatios||={};d.modeRatios[bucket]||={customRatios:[]};return d.modeRatios[bucket].customRatios;
  }
  if(state.category==='learning'){d.nameLearningData||={};d.nameLearningData[bucket]||=[];return d.nameLearningData[bucket];}
  d[bucket]||=[];return d[bucket];
}
function openEdit(r){
  const category=state.category,old=r?.item??{},adding=!r,original=r?.bucket;
  const name=categoryNames[category];
  let html='';
  const alias=field('aliases','其他名字，多个用顿号分隔',(old.aliases||[]).join('、'),320);
  if(category==='exact'){
    const dual=original==='rules';
    html=field('service','服务名称',old.serviceType||old.serviceName,60);
    if(dual)html+=slots('p',old.prices);
    else html+=grid(decimal('price','单价（元）',old.unitPrice)+select('unit','结算单位',[['round','每局 / 个'],['hour','每小时']],old.settleType||'round'));
    html+=alias;
  }else if(category==='range'){
    html=field('title','区间名称',old.rangeLabel,60)+select('rank','区间类型',Object.entries(types),old.rankType||'star')+
      '<div id="stars">'+grid(decimal('min','最低星数',old.minStar??0)+decimal('max','最高星数',old.maxStar))+'</div>'+
      '<div id="tiers">'+field('ranks','适用段位，用顿号分隔',(old.namedRanks||[]).join('、'),200)+'</div>'+alias+
      note('只填适用的档位。价格留空时不提供这一档。');
    for(const [key,label] of Object.entries(levels))html+='<h3 class="section">'+label+'</h3>'+slots(key,old.prices?.[key]);
  }else if(category==='fee'){
    html=field('name','加价名称',old.name,24)+field('keywords','触发关键词，多个用顿号分隔',(old.keywords||[]).join('、'),320)+
      slots('p',old.prices)+toggle('enabled','启用这项加价',old.enabled!==false);
  }else if(category==='gift'){
    html=field('name','礼物名称',old.serviceType,60)+select('giftMode','计价方式',[['fixed','固定单价'],['variable','浮动金额']],old.mode)+
      '<div id="giftPrice">'+decimal('price','单价（元）',old.unitPrice)+'</div>';
  }else if(category==='people'){
    html=field('name','陪陪名字',old.name)+field('original','原名（可选）',old.original===old.name?'':old.original,160);
  }else if(category==='boss'){
    html=field('name','老板昵称',old.name)+field('paiDan','派单（可选）',old.paiDan)+
      decimal('discount','折数（可选）',old.discount===''?'':old.discount)+note('与码单器一致，9、90、0.9 都表示九折。留空不预设折数。')+'<p class="note" id="discountReadout" role="status"></p>';
  }else if(category==='ratio'){
    html=field('name','方案名称',old.name)+select('mode','适用模式',[['mode1','单子'],['mode2','礼物']],original||(state.filter==='mode2'?'mode2':'mode1'))+
      grid(decimal('group','团（%）',old.group)+decimal('platform','派（%）',old.platform)+decimal('earning','陪（%）',old.earning),true)+
      '<p class="note" role="status" id="rateSum"></p>';
  }else if(category==='learning'){
    const kind=original||(state.filter==='all'?'corrections':state.filter);
    html=select('kind','类型',Object.entries(learnNames),kind)+field('original','名字或原文',typeof old==='string'?old:old.original||old.name,160)+
      '<div id="correction">'+field('corrected','纠正为',old.corrected)+'</div>'+
      note('只填写公开名字或短别名。请勿粘贴聊天记录、订单或联系方式。');
  }
  const title=(r?'编辑':'新增')+name;
  show(title,html,'保存到草稿',data=>{
    const draft=clone(state.draft);
    const now=Date.now();
    let bucket=original,entry;
    const identity={id:old.id||uid('row'),createdAt:old.createdAt||now,updatedAt:now};
    if(category==='exact'){
      const title=required(data,'service','服务名称');
      bucket=original||'items';
      const aliases=split(data.get('aliases'));
      entry=bucket==='rules'?{...identity,kind:'exact',serviceName:title,prices:readSlots(data,'p'),aliases}:
        {...identity,serviceType:title,settleType:data.get('unit'),unitPrice:amount(data,'price'),aliases};
    }else if(category==='range'){
      bucket='rules';
      const rankType=data.get('rank'),star=rankType==='star';
      const prices={};
      for(const level of Object.keys(levels)){
        const map=readSlots(data,level);
        if(Object.keys(map).length)prices[level]=map;
      }
      entry={...identity,kind:'rankRange',rankType,rangeLabel:required(data,'title','名称'),prices,
        aliases:split(data.get('aliases')),minStar:star?Number(required(data,'min','最低星数')):null,
        maxStar:star?Number(required(data,'max','最高星数')):null,namedRanks:star?[]:split(data.get('ranks'))};
    }else if(category==='fee'){
      bucket='surcharges';
      const name=required(data,'name','加价名称'),keywords=split(data.get('keywords'));
      entry={...identity,name,keywords:keywords.length?keywords:[name],prices:readSlots(data,'p'),enabled:data.has('enabled')};
    }else if(category==='gift'){
      bucket='giftMemories';
      const mode=data.get('giftMode');
      entry={...identity,serviceType:required(data,'name','礼物名称'),mode,unitPrice:mode==='fixed'?amount(data,'price'):null};
    }else if(category==='boss'){
      bucket='bossMemory';
      const value=data.get('discount').trim();
      const discount=value?BackupReader.normalizeDiscountInput(value):'';
      check(discount!==null,'折数无效，可填 9、95 或 0.9');
      entry={name:required(data,'name','老板昵称'),paiDan:data.get('paiDan').trim(),discount};
    }else if(category==='people'){
      bucket='playableNames';
      const name=required(data,'name','陪陪名字');
      entry={name,original:data.get('original').trim()||name,timestamp:now};
    }else if(category==='ratio'){
      bucket=data.get('mode');
      const rates={};
      for(const key of ['group','platform','earning'])rates[key]=Number(required(data,key,'分成比例'));
      entry={id:identity.id,name:required(data,'name','方案名称'),...rates};
    }else if(category==='learning'){
      bucket=data.get('kind');
      const name=required(data,'original','名字');
      entry=bucket==='commonNames'?name:bucket==='ignoredNames'?{name,timestamp:now}:
       {original:name,corrected:required(data,'corrected','正确名字'),timestamp:now};
    }
    if(original===bucket)collection(draft,bucket)[r.i]=entry;
    else{
      if(r)collection(draft,original).splice(r.i,1);
      collection(draft,bucket).unshift(entry);
    }
    if(adding||original!==bucket)resetRows();
    replaceDraft(draft,'已保存');
  },{left:r?button('delete','移除','remove'):'',protect:true});
  state.dialog.record=r;
  updateEditor();
}
function updateEditor(){
  const f=$('form').elements;
  if($('stars')){
    const star=f.rank.value==='star';
    $('stars').hidden=!star;$('tiers').hidden=star;
    if(f.rank.value==='lowerTier'&&!f.ranks.value.trim())f.ranks.value=PriceRuleEngine.lowerTierRanks.join('、');
  }
  if($('giftPrice'))$('giftPrice').hidden=f.giftMode.value!=='fixed';
  if($('correction'))$('correction').hidden=f.kind.value!=='corrections';
  if($('discountReadout')){
    const n=BackupReader.normalizeDiscountInput(f.discount.value);
    $('discountReadout').textContent=!f.discount.value?'':n==null?'暂未识别，请核对折数':'实际按 '+Number((n*100).toFixed(4))+'% 计费';
  }
  if($('rateSum')){
    const sum=['group','platform','earning'].reduce((n,k)=>n+Number(f[k].value),0);
    $('rateSum').textContent=Number.isFinite(sum)?'合计 '+Number(sum.toFixed(4))+'%'+(Math.abs(sum-100)<1e-7?'，可以保存':'，需为 100%'):'请输入数字';
  }
}
function deleteRecord(){
  const r=state.dialog?.record;
  if(!r)return;
  const draft=clone(state.draft);
  collection(draft,r.bucket).splice(r.i,1);
  replaceDraft(draft,'已从草稿移除，可撤销');
}
function editLibrary(create=false){
  const l=create?null:lib();
  show(l?'管理价格库':'新建价格库',field('title','价格库名称',l?.name,18)+
    toggle('active','新用户订阅后默认使用',!state.draft.priceLibraries||state.draft.priceLibraries.activeLibraryId===l?.id)+
    note('已订阅用户会保留之前选择的库。每个 Club 最多 6 套。'),
    '保存到草稿',data=>{
      const d=clone(state.draft);
      const name=required(data,'title','价格库名称');
      const id=l?.id||uid('lib');
      d.priceLibraries||={schemaVersion:3,libraries:[],activeLibraryId:id};
      const libs=d.priceLibraries.libraries;
      if(l)libs.find(x=>x.id===id).name=name;
      else{
        check(libs.length<6,'已有 6 套价格库，请先整理');
        libs.push({id,name,items:[],rules:[],surcharges:[],giftMemories:[],createdAt:Date.now(),updatedAt:Date.now()});
      }
      if(data.has('active'))d.priceLibraries.activeLibraryId=id;
      else if(d.priceLibraries.activeLibraryId===id&&libs.length>1)throw Error('请先把其他价格库设为默认');
      replaceDraft(d,'已保存价格库');state.library=id;resetRows();render();
    },{protect:true,left:l?button('newlib','新建库','ghost'):''});
  if(l&&state.draft.priceLibraries.libraries.length>1)$('fields').insertAdjacentHTML('beforeend',button('removelib','移除这套价格库','remove'));
}
function removeLibrary(){
  const l=lib();
  show('移除价格库',warn('移除「'+l.name+'」及其全部报价？发布后该库的个人价将转为待核对。')+
    note('现在只修改草稿，发布前可撤销。'),'移除库',()=>{
      const d=clone(state.draft),p=d.priceLibraries;
      p.libraries=p.libraries.filter(x=>x.id!==l.id);
      if(p.activeLibraryId===l.id)p.activeLibraryId=p.libraries[0].id;
      replaceDraft(d,'已移除库，可撤销');
    },{danger:true,back:()=>editLibrary()});
}

// 导入只替换勾选的业务模块。先检查原备份的版本和完整性，再投影公开字段，永远不发送备份原文。
function importBackup(){
  show('导入官方资料',
    caption('请选择码单器导出的备份。原文件只在本机解析。')+
    '<label>备份文件<input type="file" id="sourceFile" accept=".json,application/json,text/plain"></label>'+
    '<div id="incoming"></div>'+note('历史订单、最近老板、锁定值、使用次数和个人设置不会上传。'),
    '放入草稿',form=>{
      const incoming=state.dialog.incoming;
      check(incoming,'请先选择备份文件');
      const selected=incoming.choices.filter(c=>form.has(c.key));
      check(selected.length,'请选择至少一项官方资料');
      const d=clone(state.draft);
      for(const {key} of selected)d[key]=incoming.modules[key];
      replaceDraft(d,'已导入草稿');
      resetRows();render();
    });
  $('submit').disabled=true;
}
async function prepareFile(input){
  const d=state.dialog,file=input.files[0],seq=d.sequence=(d.sequence||0)+1;
  d.incoming=null;$('submit').disabled=true;$('error').hidden=true;
  $('incoming').textContent='';
  if(!file)return;
  try{
    check(file.size<=12000000,'文件超过 12 MB，请在码单器只导出需要的资料');
    const text=typeof file.text==='function'?await file.text():await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onerror=()=>reject(Error('读取失败，请重新选择文件'));
      reader.onload=()=>resolve(reader.result);reader.readAsText(file);
    });
    if(d!==state.dialog||seq!==d.sequence)return;
    const parsed=readClubBackup(text);
    d.incoming=parsed;
    const msg=parsed.checked?'完整性校验通过':'旧备份没有完整性标记，请确认来源';
    $('incoming').innerHTML=caption(msg)+
      '<h3 class="section">选择这次要公开的资料</h3>'+
      parsed.choices.map(x=>toggle(x.key,x.label+' · '+x.count,x.key==='priceLibraries')).join('')+
      warn('勾选的类别将整体替换草稿中的对应内容。未勾选的保持原样。请单独核对老板、派单和名字是否允许公开。');
    $('submit').disabled=false;
  }catch(e){if(state.dialog===d&&seq===d.sequence)fail(e);}
  finally{if(d===state.dialog&&seq===d.sequence)input.value='';}
}
function download(){
  const modules=ClubContract.publicModules(state.draft);
  const backup=ClubContract.backup({modules,publishedAt:new Date().toISOString()});
  backup.integrity=new BackupReader().createIntegrity(backup);
  const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=state.data.club.id+'-club-'+(state.dirty?'draft':'v'+state.data.club.revision)+'.json';
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  flash('已请求下载公开资料');
}
function preview(modules,restore=null){
  const d=ClubContract.publicModules(modules);
  validateClubRules(d);
  check(new TextEncoder().encode(JSON.stringify(d)).length<=ClubContract.maxBytes-500,'这份资料超过限制，请先精简');
  const c=state.data.club;
  const differences=changes(state.source,d);
  check(differences.length,'内容与已发布资料一致，无需再发一版');
  const groups=new Map();
  for(const diff of differences){
    const key=diff.op+' · '+diff.category;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(diff.value);
  }
  const list=Array.from(groups,([key,items])=>'<details'+(differences.length<=5?' open':'')+'><summary>'+esc(key)+' '+items.length+' 项</summary>'+
    items.map(item=>'<p class="change">'+esc(item)+'</p>').join('')+'</details>').join('');
  const title=restore?'回退预览':'发布预览';
  const op=restore?'rollback':'publish';
  const current=c.revision?'v'+c.revision:'未发布';
  const next='v'+(c.revision+1);
  show(title,caption(c.label+' · '+current+' → '+next)+
    (restore?note('将 v'+restore+' 的内容作为 '+next+' 发布，历史版本继续保留。'):'')+
    note(summary(d))+warn(demo?'本次仅在当前页面预演，不会改变真实订阅。':'这些内容将公开。用户联网后可获取新版，请确认已获公开许可。')+
    '<div>'+list+'</div>'+
    (demo?'':toggle('approve','已核对全部内容，确认可以公开')),
    (demo?'模拟发布 ':'确认发布 ')+next,async form=>{
      check(demo||form.has('approve'),'请先核对并确认这些内容可以公开');
      const payload=restore?{op,id:c.id,base:c.revision,revision:restore}:{op,id:c.id,base:c.revision,modules:d};
      const result=await api(payload);
      closeDialog();
      state.dirty=false;state.undo=[];
      try{await selectClub(c.id);}
      catch{
        $('version').textContent='已提交 '+next+'，请重新读取核对';
        empty('发布已返回成功，但未能读取新版本。请勿重复发布。');return;
      }
      flash((demo?'已模拟发布 ':'已发布 ')+'v'+result.meta.revision);
    },{back:restore?history:null});
}
function history(){
  const {club,history:entries}=state.data;
  show('发布记录',note(club.label+' · 最近 50 个版本。回退将新增版本，不覆盖原记录。')+
    (entries.length?'<div>'+entries.map(x=>rowButton('inspect',x.revision,'v'+x.revision+(x.restored_from?' · 来自 v'+x.restored_from:''),date(x.published_at),
      x.revision===club.revision?'当前':'查看')).join('')+'</div>':caption('还没有发布记录')));
}
async function inspect(revision){
  const c=state.data.club;
  const {book}=await api({op:'inspect',id:c.id,revision});
  const canRestore=revision<c.revision&&c.enabled&&!state.dirty;
  const prices=book.modules.priceLibraries?.libraries||[];
  const rows=[...prices.flatMap(l=>records({},l).map(r=>[l.name,r])),...records(book.modules,null).map(r=>['',r])];
  const summaryRows=Object.entries(categoryNames).map(([cat,label])=>{
    const list=rows.filter(([,r])=>r.category===cat);
    return list.length?'<details><summary>'+label+' · '+list.length+'</summary>'+list.map(([name,r])=>
      '<p class="change">'+esc([name,r.label,r.note,r.figure].filter(Boolean).join(' · '))+'</p>').join('')+'</details>':'';
  }).join('');
  show(c.label+' · v'+revision,note(date(book.publishedAt))+
    (state.dirty?warn('当前有草稿，请先发布或撤销，再回退版本。'):'')+summaryRows,
    canRestore?'预览回退':'',canRestore?()=>preview(book.modules,revision):null,{back:history});
}
function accountMenu(){
  if(demo || !state.account)return;
  const hint=state.dirty?warn('当前仍有草稿。需要保留时请先取消，点「导出公开资料」保存到本机。'):'';
  show('登录账号',note(state.account.email)+hint+
    '<a href="/cdn-cgi/access/logout" class="session-logout">退出登录</a>'+
    caption('退出后重新打开管理链接，可使用另一个已获授权的邮箱。'));
}
function settings(){
  const data=state.data;
  check(state.account.root,'需要总管理员权限');
  const c=data?.club;
  const members=(data?.members||[]).map((m,i)=>'<div class="line">'+line(m)+button('revoke','撤销授权','remove',i)+'</div>').join('');
  const html=button('create','添加 Club','primary wide')+
    (c?'<h3 class="section">'+esc(c.label)+' · 管理员</h3>'+note('下雪可管理所有 Club。这里只调整当前 Club 的权限。')+
      (members||caption('目前只有总管理员'))+button('grant','添加管理员','wide')+
      '<h3 class="section">公开状态</h3>'+note('下架后不再提供下载。已保存的副本、个人价和折数仍在用户本机。')+
      button('visibility',c.enabled?'下架这个 Club':'重新上架',c.enabled?'remove':'ghost'):'');
  show('Club 与授权',html);
}
function newClub(){
  check(!state.dirty,'请先发布或撤销当前草稿，再切换 Club');
  show('添加 Club',field('label','Club 名称','',40)+
    note('先创建草稿空间，首次发布后才出现在订阅清单。'),
    '创建并编辑',async form=>{
      const label=required(form,'label','名称');
      const result=await api({op:'create',id:uid('club'),label});
      closeDialog();await load(result.id);flash('已添加，请导入或编辑资料');
    },{protect:true});
}
function grant(i){
  const c=state.data.club,remove=i!=null;
  const m=remove?state.data.members[i]:'';
  show(remove?'撤销授权':'添加管理员',
    caption('仅管理 '+c.label)+
    (remove?warn('撤销 '+m+' 对这个 Club 的管理权限？确认后，该账号不能再发布或回退。'):
      field('member','管理员邮箱','',254,'type="email" inputmode="email" required')+
      note('可编辑、发布、回退当前 Club，不能新增 Club 或给他人授权。'))+
      (demo?note('仅为预演，请使用示例邮箱。'):''),
      remove?'确认撤销':'确认授权',async data=>{
        const member=remove?m:required(data,'member','邮箱').toLowerCase();
        await api({op:remove?'revoke':'grant',id:c.id,member});
        const fresh=await api({op:'get',id:c.id});state.data.members=fresh.members;
        settings();
      },{danger:remove,back:settings});
}
function visibility(){
  const c=state.data.club,enabled=!c.enabled;
  show(enabled?'重新上架':'下架 Club',warn((enabled?'重新公开':'停止提供')+'「'+c.label+'」的订阅资料？')+note('已保存的用户副本不受影响。'),
    enabled?'确认上架':'确认下架',async()=>{
      await api({op:'visibility',id:c.id,enabled,base:c.revision});
      c.enabled=Number(enabled);closeDialog();$('version').textContent=(enabled?'已上架':'已下架')+' · v'+c.revision;
      flash(enabled?'已上架':'已下架');
    },{danger:!enabled,back:settings});
}
async function switchClub(id){
  const before=state.data?.club.id;
  if(before===id)return;
  if(before)$('clubs').value=before;
  const go=async()=>{closeDialog();await selectClub(id);};
  if(!state.dirty)return go();
  show('切换 Club',warn('尚有 '+state.changes.length+' 项修改未发布。切换后会放弃本页草稿。')+note('需要保留时请先取消并导出公开资料。'),'放弃并切换',go,{danger:true});
}
const actions={
  retry:()=>load(),account:accountMenu,settings,grant:()=>grant(),revoke:i=>grant(+i),visibility,create:newClub,
  library:()=>editLibrary(),newlib:()=>editLibrary(true),removelib:removeLibrary,
  import:importBackup,export:download,history,inspect:i=>inspect(+i),undo,preview:()=>preview(state.draft),
  category:k=>{state.category=k;resetRows();render();$('categories').querySelector('[aria-pressed=true]').focus({preventScroll:true});},
  filter:k=>{state.filter=k;state.limit=50;render();},
  add:()=>isPricing(state.category)&&!lib()?editLibrary(true):openEdit(),
  edit:i=>openEdit(state.rows[+i]),delete:deleteRecord,dismiss,
  more:()=>{state.limit+=50;renderRows();}
};
document.addEventListener('click',e=>{
  const btn=e.target.closest('button[data-act]');
  if(!btn||btn.disabled)return;
  run(()=>actions[btn.dataset.act](btn.dataset.key),btn);
});
$('search').addEventListener('input',()=>{state.limit=50;renderRows();});
$('libraries').addEventListener('change',e=>{state.library=e.target.value;resetRows();render();});
$('clubs').addEventListener('change',e=>run(()=>switchClub(e.target.value),e.target));
$('form').addEventListener('submit',e=>{
  e.preventDefault();
  const d=state.dialog;
  if(!d?.submit||$('submit')?.disabled)return;
  run(()=>d.submit(new FormData(e.currentTarget)),$('submit'));
});
$('form').addEventListener('input',()=>{
  if(state.dialog)state.dialog.changed=true;
  updateEditor();$('error').hidden=true;
});
$('form').addEventListener('change',e=>{if(e.target.id==='sourceFile')prepareFile(e.target);});
$('drawer').addEventListener('cancel',e=>{e.preventDefault();if(!state.busy)dismiss();});
window.addEventListener('beforeunload',e=>{
  if(!state.dirty&&!state.dialog?.changed)return;
  e.preventDefault();e.returnValue='';
});
run(async()=>{
  try{await load();}
  catch(e){$('version').textContent='';empty(e instanceof TypeError?'暂时无法读取，请检查网络':e.message);}
});
})();
