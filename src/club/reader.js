// 在本地解析备份。签名前只保留明确选择的公开业务字段，历史、最近老板、锁定和统计均不参与。
function readClubBackup(text) {
  const raw=String(text||'').trim();
  let source;
  try{source=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));}
  catch{throw Error('文件内容不完整，请重新选择码单器导出的备份');}
  const check=ClubContract.check;
  check(!source.backupType||source.backupType==='pw-order-tool-backup','请选择码单器的备份');
  check(Number(source.schemaVersion||1)<=4,'备份版本较新，请更新后台');
  const reader=new BackupReader();
  reader.verifyIntegrity(source);
  const m=source.modules;
  check(m&&typeof m==='object'&&!Array.isArray(m),'备份中没有可识别的资料');
  for(const [k,version] of Object.entries({...ClubContract.modules,priceMemory:1})){
    if(m[k]!=null)check(Number(source.moduleVersions?.[k]||1)<=version,'此备份包含较新的资料格式');
  }
  const legacy=(name,fields)=>name+'_'+reader.hashCanonical(fields);
  const labels={priceLibraries:'价格库',playableNames:'陪玩名单',bossMemory:'老板记忆',modeRatios:'分成方案',nameLearningData:'名字学习'};
  const out={};
  if(m.priceLibraries||m.priceMemory){
    const src=m.priceLibraries||{libraries:[{name:'导入价格表',items:m.priceMemory}]};
    check(Array.isArray(src.libraries)&&src.libraries.length,'没有可识别的价格库');
    const libraries=src.libraries.map(l=>{
      const id=l.id||legacy('lib',[l.name]);
      const giftMemories=(l.giftMemories||[]).map(x=>({...x,id:x.id||legacy('gift',[x.serviceType])}));
      const items=[];
      for(const x of l.items||[]){
        const settleType=reader.normalizeSettleType(x.settleType);
        const entry={...x,unitPrice:Number(x.unitPrice),settleType,id:x.id||legacy('price',[x.serviceType,settleType])};
        if(settleType==='gift')giftMemories.push({...entry,mode:'fixed'});else items.push(entry);
      }
      const rules=(l.rules||[]).map(x=>({...x,id:x.id||legacy('rule',[x.serviceName,x.rankType,x.rangeLabel,x.minStar,x.maxStar])}));
      const surcharges=(l.surcharges||[]).map(x=>({...x,id:x.id||legacy('fee',[x.name]),keywords:x.keywords||[x.name]}));
      return {id,name:l.name||'导入价格表',createdAt:l.createdAt,updatedAt:l.updatedAt,items,rules,surcharges,giftMemories};
    });
    out.priceLibraries={schemaVersion:src.schemaVersion,activeLibraryId:src.activeLibraryId||libraries[0].id,libraries};
  }
  if(m.playableNames)out.playableNames=m.playableNames.map(x=>typeof x==='string'?{name:x}:x);
  if(m.bossMemory)out.bossMemory=m.bossMemory.map(x=>{
    const empty=x.discount===''||x.discount==null;
    const discount=empty?'':BackupReader.normalizeDiscountInput(x.discount);
    check(discount!==null,'备份含有无法识别的老板折数');
    return {...x,discount};
  });
  if(m.modeRatios){
    out.modeRatios={};
    for(const k of ['mode1','mode2'])out.modeRatios[k]={customRatios:(m.modeRatios[k]?.customRatios||[]).map(x=>({
      id:x.id||legacy('rate',[k,x.group,x.platform,x.earning]),name:x.name,group:Number(x.group),platform:Number(x.platform),earning:Number(x.earning)
    }))};
  }
  if(m.nameLearningData){
    const d=m.nameLearningData;
    out.nameLearningData={corrections:d.corrections,commonNames:d.commonNames,ignoredNames:(d.ignoredNames||[]).map(x=>typeof x==='string'?{name:x}:x)};
  }
  const modules=ClubContract.publicModules(out);
  const choices=Object.keys(modules).map(key=>({key,label:labels[key],count:ClubContract.counts({[key]:modules[key]})[labels[key]]})).filter(x=>x.count);
  check(choices.length,'没有可以公开的内容，请核对导出时勾选的项目');
  return {modules,choices,checked:!!source.integrity};
}
