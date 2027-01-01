// 原有单价项目能按局和小时并存，不能按名称简单去重。
function validateClubRules(modules,{allowEmpty=false}={}){
  const check=ClubContract.check;
  const unique=(xs,fn,label)=>check(new Set(xs.map(fn)).size===xs.length,label+'有重复项，请核对');
  const textKey=v=>AppTextUtils.normalizeText(v).toLowerCase();
  const libs=modules.priceLibraries?.libraries||[];
  let count=0;
  for(const lib of libs){
    const extra=lib.rules.filter(r=>r.kind==='exact');
    unique(extra,r=>PriceRuleEngine.buildServiceKey(r.serviceName),'精确单价');
    const seen=new Set(extra.map(r=>PriceRuleEngine.buildServiceKey(r.serviceName)));
    unique(lib.items,r=>JSON.stringify([PriceRuleEngine.buildServiceKey(r.serviceType),r.settleType]),'单价');
    check(!lib.items.some(i=>seen.has(PriceRuleEngine.buildServiceKey(i.serviceType))),'精确规则与单价同名，请在原记录中补充档位');
    unique([...lib.items,...lib.rules],r=>r.id,'单价和区间标识');
    for(const row of [...lib.items,...lib.rules]){
      check(row.aliases.length<=12 && row.aliases.every(a=>a.length<=24),'其他名字最多 12 个，每个最多 24 字');
      if(row.kind==='rankRange'&&row.rankType!=='star')check(row.namedRanks.length<=20,'适用段位最多 20 个');
    }
    for(const fee of lib.surcharges){
      check(fee.name.length<=24&&fee.keywords.length&&fee.keywords.length<=12&&fee.keywords.every(k=>k.length<=24),'请核对加价名称和关键词，需 1 至 12 个有效关键词');
      check(fee.prices.gift==null,'加价只支持按局和按小时');
    }
    unique(lib.surcharges,x=>textKey(x.name),'加价名称');
    unique(lib.giftMemories,x=>PriceRuleEngine.buildServiceKey(x.serviceType),'礼物名称');
    check(lib.giftMemories.every(x=>x.serviceType.length<=60),'礼物名请控制在 60 字以内');
    const {rules}=PriceRuleEngine.mergeWithLegacyItems(lib.rules,lib.items.map(i=>({...i,scope:lib.id})));
    const expected=new Set(lib.items.map(x=>PriceRuleEngine.buildServiceKey(x.serviceType))).size+lib.rules.length;
    check(rules.length===expected,'同名区间或单价可能被合并，请检查后再发布');
    const result=PriceRuleConflictEngine.validateLibrary({rules});
    check(result.ok,lib.name+' · '+result.message);
    count+=lib.items.length+lib.rules.length+lib.giftMemories.length+lib.surcharges.length;
  }
  unique(modules.playableNames||[],r=>textKey(r.name),'陪陪名单');
  unique(modules.bossMemory||[],r=>JSON.stringify([textKey(r.name),textKey(r.paiDan),r.discount]),'老板记忆');
  check((modules.bossMemory||[]).every(r=>r.discount===''||(r.discount>0&&r.discount<=1)),'请把折数换算成比例，例如 9 折为 0.9');
  for(const mode of Object.values(modules.modeRatios||{}))unique(mode.customRatios,r=>r.id,'分成标识');
  const d=modules.nameLearningData;
  if(d){
    unique(d.corrections,r=>textKey(r.original),'原名字');
    unique(d.commonNames,textKey,'常用名字');
    unique(d.ignoredNames,r=>textKey(r.name),'忽略名字');
  }
  check(allowEmpty || count || Object.entries(ClubContract.counts(modules)).some(([k,n])=>k!=='价格库'&&n>0),'未选中任何可发布的内容');
}
