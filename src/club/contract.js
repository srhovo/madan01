// 浏览器、后台预览和 Worker 使用相同的字段白名单与稳定键。禁止发布完整个人备份。
// 只在发布端由备份投影到公开内容。客户端必须先验证版本文件，不能把它当普通导入来自动合并。
const ClubContract = (() => {
  const categories = {item:'单价', exact:'单价', range:'区间', extra:'加价', gift:'礼物'};
  const levels = {normal:'普排', carry:'包 C', starGuarantee:'包星'};
  const units = {round:'局', hour:'小时', gift:'份'};
  const modules = {priceLibraries:3, playableNames:2, bossMemory:1, modeRatios:1, nameLearningData:2};
  const maxBytes = 1000000;
  function check(ok, message = 'Club 资料格式有误') { if (!ok) throw Error(message); }
  function validId(value) { return typeof value === 'string' && /^[a-z][a-z0-9_-]{1,47}$/.test(value); }
  function str(v, limit = 100, optional = false) {
    check(typeof v === 'string' && v.length <= limit && !/[\u0000-\u001f\u007f]/.test(v) && (optional || v.trim()), '名称或标识无效，请检查长度和空白');
    return v.trim();
  }
  function list(v, limit = 3000) {
    check(Array.isArray(v) && v.length <= limit, '资料列表缺失或数量超出限制');
    return v;
  }
  function unique(rows, get = r => r.id) {
    check(new Set(rows.map(get)).size === rows.length, '同一价格库内有重复的项目或标识');
    return rows;
  }
  function money(v) {
    check(typeof v === 'number' && Number.isFinite(v) && v > 0 && Number.isSafeInteger(Math.round(v*1000))
      && Math.round((v+Number.EPSILON)*1000)/1000 === v, '价格需大于 0，最多保留 3 位小数');
    return v;
  }
  function prices(v, optional = false) {
    check(v && typeof v === 'object' && !Array.isArray(v));
    const p = {};
    for (const k of ['round','hour','gift']) if (v[k] != null && v[k] !== '') p[k] = money(v[k]);
    check(optional || Object.keys(p).length, '项目缺少有效价格');
    return p;
  }
  const names = xs => list(xs || [],100).map(x => str(x));
  const stamp = v => Number.isSafeInteger(v) && v>0 ? v : 1;
  function identity(x) { return {id:str(x.id,260), createdAt:stamp(x.createdAt),updatedAt:stamp(x.updatedAt)}; }
  function aliases(x) {
    const values = names(x.aliases || (x.alias ? [x.alias] : []));
    return {aliases:values,alias:values[0] || ''};
  }
  function library(lib) {
    const meta = identity(lib);
    const items = unique(list(lib.items).map(x => {
      check(x.settleType === 'hour' || x.settleType === 'round', '请检查单价结算单位');
      return {...identity(x),serviceType:str(x.serviceType),settleType:x.settleType,unitPrice:money(x.unitPrice),...aliases(x)};
    }));
    unique(items,x=>JSON.stringify([x.serviceType.toLowerCase(),x.settleType]));
    // legacyManaged 的规则由精确项目派生，保留两份会让旧规则遮住新价格。
    const rules = unique(list(lib.rules).filter(x=>!x.legacyManaged).map(x => {
      const meta = {...identity(x),kind:x.kind,...aliases(x)};
      if (x.kind === 'exact') return {...meta,serviceName:str(x.serviceName),prices:prices(x.prices)};
      check(x.kind === 'rankRange' && ['star','namedTier','lowerTier'].includes(x.rankType), '不支持的区间类型');
      const p = {};
      for (const k of Object.keys(levels)) if (x.prices[k]) p[k] = prices(x.prices[k],true);
      check(Object.values(p).some(v=>Object.keys(v).length), '请至少设置一个区间档位');
      const star = x.rankType === 'star';
      if (star) check(Number.isInteger(x.minStar) && x.minStar >= 0 && Number.isInteger(x.maxStar) && x.maxStar >= x.minStar, '星数范围不正确');
      else check(x.namedRanks?.length, '请指定适用段位');
      return {...meta,rangeLabel:str(x.rangeLabel),rankType:x.rankType,minStar:star?x.minStar:null,
        maxStar:star?x.maxStar:null,namedRanks:names(x.namedRanks),prices:p};
    }));
    const surcharges = unique(list(lib.surcharges).map(x=>({...identity(x),name:str(x.name),keywords:names(x.keywords),
      enabled:x.enabled!==false,prices:prices(x.prices)})));
    const giftMemories = unique(list(lib.giftMemories).map(x=>{
      check(['variable','fixed'].includes(x.mode),'礼物类型不支持');
      return {...identity(x),serviceType:str(x.serviceType),mode:x.mode,unitPrice:x.mode==='fixed'?money(x.unitPrice):null};
    }));
    return {...meta,name:str(lib.name,18),items,rules,surcharges,giftMemories};
  }
  function publicModules(raw) {
    const out = {};
    check(raw && typeof raw === 'object' && !Array.isArray(raw));
    if (raw.priceLibraries) {
      const source = raw.priceLibraries;
      check(Number(source.schemaVersion || 1)<=3, '价格库版本过新');
      const libs = unique(list(source.libraries,6).map(library));
      check(libs.length && libs.some(l=>l.id===source.activeLibraryId), '请选择有效的默认价格库');
      unique(libs,l=>l.name.toLowerCase());
      out.priceLibraries={schemaVersion:3,activeLibraryId:source.activeLibraryId,libraries:libs};
    }
    if (raw.playableNames) out.playableNames=list(raw.playableNames,10000).map(x=>({
      name:str(x.name),original:str(x.original || x.name,160),timestamp:stamp(x.timestamp),source:'club'
    }));
    if (raw.bossMemory) out.bossMemory=list(raw.bossMemory,5000).map(x=>{
      const d=x.discount;
      check(d==null || d==='' || (typeof d==='number' && d>=0 && d<=100),'老板折数无效');
      return {name:str(x.name),paiDan:str(x.paiDan || '',100,true),discount:d??''};
    });
    if (raw.modeRatios) {
      out.modeRatios={};
      for (const mode of [1,2]) {
        const key='mode'+mode;
        const customRatios=list(raw.modeRatios[key]?.customRatios || [],100).map(x=>{
          const {group,platform,earning}=x;
          check([group,platform,earning].every(v=>typeof v==='number' && v>=0 && v<=100)
            && Math.abs(group+platform+earning-100)<1e-7, '分成比例合计应为 100%');
          return {id:str(x.id),name:str(x.name || '自定义比例'),group,platform,earning,mode};
        });
        out.modeRatios[key]={customRatios};
      }
    }
    if (raw.nameLearningData) {
      const a=raw.nameLearningData;
      out.nameLearningData={
        corrections:list(a.corrections||[]).map(x=>({original:str(x.original,160),corrected:str(x.corrected),timestamp:stamp(x.timestamp),source:'club'})),
        commonNames:list(a.commonNames||[]).map(x=>str(x)),
        ignoredNames:list(a.ignoredNames||[]).map(x=>({name:str(x.name),timestamp:stamp(x.timestamp),source:'club'}))
      };
    }
    check(Object.keys(out).length>0, '没有可发布的 Club 资料');
    return out;
  }
  // 一条报价只对应一个单位和档位。名称只用于展示与判定语义变化，绝不用名称认领同名的个人记录。
  function entries(source) {
    const result=[];
    for(const lib of source.priceLibraries?.libraries||[]) {
      function add(row,kind,title,obj,field,unit,level='') {
        const key=JSON.stringify([lib.id,kind,row.id,level,unit]);
        const label=title+(level?' · '+levels[level]:'');
        const meaning=JSON.stringify([label,row.rankType,row.minStar,row.maxStar,row.namedRanks,row.keywords,row.mode]);
        result.push({key,meaning,library:lib.id,libraryName:lib.name,kind,category:categories[kind],label,title,
          unit,unitText:units[unit],price:obj[field],object:obj,field,aliases:row.aliases || row.keywords || [],enabled:row.enabled!==false});
      }
      function addSlots(row,kind,name,priceMap,level='') {
        for(const unit of Object.keys(units))if(priceMap?.[unit]!=null)add(row,kind,name,priceMap,unit,unit,level);
      }
      for(const r of lib.items)add(r,'item',r.serviceType,r,'unitPrice',r.settleType);
      for(const r of lib.rules){
        if(r.kind==='exact')addSlots(r,'exact',r.serviceName,r.prices);
        else for(const level of Object.keys(levels)) addSlots(r,'range',r.rangeLabel,r.prices[level],level);
      }
      for(const r of lib.surcharges)addSlots(r,'extra',r.name,r.prices);
      for(const r of lib.giftMemories)add(r,'gift',r.serviceType,r,'unitPrice','gift');
    }
    return result;
  }
  function counts(source) {
    const libs=source.priceLibraries?.libraries || [];
    const a=source.nameLearningData;
    const counts={};
    if(libs.length)counts['价格库']=libs.length;
    if(source.playableNames)counts['陪玩名单']=source.playableNames.length;
    if(source.bossMemory)counts['老板记忆']=source.bossMemory.length;
    if(source.modeRatios)counts['分成方案']=Object.values(source.modeRatios).reduce((n,x)=>n+x.customRatios.length,0);
    if(a)counts['名字学习']=a.corrections.length+a.commonNames.length+a.ignoredNames.length;
    return counts;
  }
  function diff(oldData,newData) {
    const old=new Map(entries(oldData).map(r=>[r.key,r]));
    const changes=[];
    for(const e of entries(newData)){
      const past=old.get(e.key);
      if(!past || past.meaning!==e.meaning || e.price!==past.price || e.enabled!==past.enabled)
        changes.push({type:!past?'新增':past.meaning!==e.meaning?'范围变更':e.enabled!==past.enabled?(e.enabled?'启用':'停用'):'调价',
          title:e.libraryName+' · '+e.label, before:past?.price,after:e.price,unit:e.unitText});
      old.delete(e.key);
    }
    for(const e of old.values()) changes.push({type:'下架',title:e.libraryName+' · '+e.label,before:e.price,unit:e.unitText});
    return changes;
  }
  // 报价的稳定键与范围、单位、档位均连续有效时，个人价才沿用。
  function priceIndex(book) {
    const rows=book?entries(book.modules):[];
    const versions=book?.priceSince;
    if(versions!==undefined)check(Array.isArray(versions)&&versions.length===rows.length&&
      versions.every(n=>Number.isSafeInteger(n)&&n>0&&n<=book.revision),'价格资料版本不完整，已保留本机版');
    return new Map(rows.map((r,i)=>[r.key,{...r,since:versions?.[i]??book.revision}]));
  }
  function priceVersions(book,previous) {
    const old=priceIndex(previous);
    return entries(book.modules).map(r=>{
      const past=old.get(r.key);
      return past?.enabled && r.enabled && past.meaning===r.meaning?past.since:book.revision;
    });
  }
  // 只有同一 Club 下，名字和派单都一致的唯一记录才可以延续个人折数。
  // 首次出现的版本号保留在官方快照顶层，跳过若干版本也能发现先删除后重建。
  function bossKey(row) {
    return JSON.stringify([row.name.trim().toLowerCase(),row.paiDan.trim().toLowerCase()]);
  }
  function bossIndex(book) {
    const rows=book?.modules?.bossMemory||[];
    const generations=book?.bossSince;
    if(generations!==undefined)check(Array.isArray(generations)&&generations.length===rows.length&&
      generations.every(n=>Number.isSafeInteger(n)&&n>0&&n<=book.revision),'老板资料版本不完整，已保留本机版');
    const index=new Map();
    rows.forEach((row,i)=>{
      const key=bossKey(row);
      // 多个折数共用名字和派单时不能猜测身份。
      index.set(key,index.has(key)?null:{row,since:generations?.[i]??book.revision});
    });
    return index;
  }
  function bossVersions(book,previous) {
    const old=bossIndex(previous),next=bossIndex(book);
    return (book.modules.bossMemory||[]).map(row=>{
      const key=bossKey(row);
      return next.get(key)&&old.get(key)?old.get(key).since:book.revision;
    });
  }
  function backup(book) {
    return {backupType:'pw-order-tool-backup',schemaVersion:4,appVersion:'Club 1',exportedAt:book.publishedAt,
      modules:book.modules,moduleVersions:Object.fromEntries(Object.keys(book.modules).map(k=>[k,modules[k]]))};
  }
  return Object.freeze({publicModules,entries,counts,diff,backup,money,validId,check,modules,maxBytes,bossKey,bossIndex,bossVersions,priceIndex,priceVersions});
})();
