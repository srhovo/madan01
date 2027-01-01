// 官方名单只读。个人折数仅存于本机对应 Club 的设置，不写进个人老板库或最近老板。
// 用姓名与派单作配对，再核对是否自同一版连续存在。重复键、删除、重建均要求重新确认。
class ClubBossDiscounts {
  constructor(club) {
    this.club=club;
    this.app=club.app;
    this.busy=false;
    this.visible=[];
    this.inactive=[];
  }
  get available() {
    const a=this.club.applied;
    return !!(a?.bossRows.length || (a && Object.keys(a.source.bossDiscounts).length));
  }
  isValid(key,p,revision) {
    return p && typeof p.name==='string' && p.name.trim() && p.name.length<=100 &&
      typeof p.paiDan==='string' && p.paiDan.length<=100 && ClubContract.bossKey(p)===key &&
      Number.isFinite(p.discount) && p.discount>0 && p.discount<=1 &&
      Number.isSafeInteger(p.since) && p.since>=1 && p.since<=revision &&
      (p.orphan===undefined || typeof p.orphan==='boolean');
  }
  reconcile(c) {
    if(c.bossDiscounts===undefined)c.bossDiscounts={};
    ClubContract.check(c.bossDiscounts && typeof c.bossDiscounts==='object' && !Array.isArray(c.bossDiscounts));
    const official=ClubContract.bossIndex(c.book);
    for(const [key,mine] of Object.entries(c.bossDiscounts)) {
      ClubContract.check(this.isValid(key,mine,c.book.revision),'个人折数无法识别，请检查本机备份');
      if(official.get(key)?.since!==mine.since)mine.orphan=true;
    }
  }
  // 只记录仍在生效的个人折数所对应的官方变化，便于在 Club 详情中核对。
  changes(c,next) {
    const before=ClubContract.bossIndex(c.book),after=ClubContract.bossIndex(next);
    const changes=[];
    for(const [key,p] of Object.entries(c.bossDiscounts)){
      const old=before.get(key),now=after.get(key);
      if(!p.orphan && old?.since===p.since && now?.since===p.since &&
         old.row.discount!==now.row.discount)changes.push({key,before:old.row.discount,after:now.row.discount});
    }
    return changes;
  }
  summary(c) {
    const changes=(c.bossChanges||[]).filter(x=>c.bossDiscounts[x.key] && !c.bossDiscounts[x.key].orphan);
    if(!changes.length)return '';
    const lines=changes.slice(0,100).map(x=>{
      const p=c.bossDiscounts[x.key];
      return this.club.small(this.person(p)+' · 官方 '+this.label(x.before)+' → '+this.label(x.after)+'，仍用我的 '+this.label(p.discount));
    });
    return '<details class="cl-changes"><summary>我的折数对应的官方调整 · '+changes.length+' 项</summary>'+
      lines.join('')+(changes.length>100?this.club.small('仅展示前 100 项'):'')+'</details>';
  }
  project(c) {
    const official=ClubContract.bossIndex(c.book);
    return (c.book.modules.bossMemory||[]).map(row=>{
      const key=ClubContract.bossKey(row),since=official.get(key)?.since;
      const own=c.bossDiscounts[key];
      const mine=own && !own.orphan && own.since===since;
      return {...row,key,since,official:row.discount,mine:!!mine,discount:mine?own.discount:row.discount};
    });
  }
  // 有单独设置时优先显示它；未做设置时，保留已有个人记忆的优先级。
  // 最近使用记录不替代官方定价。它仍可从「最近老板」单独选用。
  suggestions(memory,recent,build) {
    const rows=this.club.applied?.bossRows||[];
    if(!rows.length)return {memoryEntries:build(memory,'memory'),recentEntries:build(recent,'recent')};
    const key=ClubContract.bossKey;
    const official=this.club.applied.bossKeys;
    const chosen=new Map(rows.filter(r=>r.mine).map(r=>[r.key,r.discount]));
    const memoryValues=this.remembered(memory);
    const mine=build(rows.filter(r=>r.mine),'club');
    const saved=build(memory.filter(x=>!chosen.has(key(x)) || chosen.get(key(x))!==x.discount),'memory');
    for(const item of saved)if(official.has(key(item.boss)))item.personal=true;
    const extras=build(rows.filter(r=>!r.mine && (!memoryValues.has(r.key) ||
      memoryValues.get(r.key)!==OrderEngine.normalizeDiscountInput(r.official))),'club');
    return {memoryEntries:[...mine,...saved,...extras],recentEntries:build(recent.filter(x=>!official.has(key(x))),'recent')};
  }
  label(value) {
    const n=OrderEngine.normalizeDiscountInput(value);
    if(n===null)return '未设折数';
    return n===1?'不打折':Number((n*10).toFixed(8))+'折';
  }
  person(row) { return row.name+' · '+(row.paiDan?'派单 '+row.paiDan:'未填派单'); }
  remembered(rows) {
    const byKey=new Map();
    for(const row of rows){
      const key=ClubContract.bossKey(row);
      byKey.set(key,byKey.has(key)?null:OrderEngine.normalizeDiscountInput(row.discount));
    }
    return byKey;
  }
  render() {
    const {club,app}=this,f=app.bossMemoryFeature;
    const tabs=club.node('bossMemTabs'),box=club.node('clubBossList');
    if(!tabs||!box)return;
    const tab=club.node('clubBossTab');
    tabs.classList.toggle('with-club',this.available);
    if(!this.available){
      tab?.remove();box.hidden=true;box.replaceChildren();this.visible=[];this.inactive=[];
      if(f._bossMemTab==='club')f.switchBossMemTab('memory');
      return;
    }
    if(!tab)tabs.insertAdjacentHTML('beforeend','<button type="button" class="pm-tab" id="clubBossTab" data-tab="club" role="tab" aria-selected="false" aria-controls="clubBossList">Club</button>');
    box.hidden=f._bossMemTab!=='club';
    if(box.hidden)return;
    const {bossRows,source}=club.applied;
    const query=f.getBossMemSearchQuery(),memory=this.remembered(app.bossMemory);
    const filter=rows=>query?f.directory.findSuggestionsFromSources(rows,query,rows.length,'club').map(x=>x.boss):rows;
    this.inactive=filter(Object.values(source.bossDiscounts).filter(p=>p.orphan));
    this.visible=filter(bossRows).map(x=>{
      const discount=x.since && x.paiDan && !x.mine && !source.bossDiscounts[x.key]?.orphan && memory.get(x.key);
      return {...x,remembered:discount && discount!==OrderEngine.normalizeDiscountInput(x.official)?discount:null};
    });
    const button=(i,action,title,name)=>'<button type="button" class="cl-boss-action" data-boss-index="'+i+
      '" data-discount-action="'+action+'" aria-label="'+club.esc(name+' · '+title)+'">'+title+'</button>';
    const item=(row,i)=>{
      const name=this.person(row),official='官方 '+this.label(row.official);
      const content='<span><strong>'+club.esc(row.name)+'</strong><small>'+
        club.esc((row.paiDan?'派单 '+row.paiDan+' · ':'')+official)+'</small>'+
        (row.mine?'<em>我的 '+this.label(row.discount)+'</em>':'')+'</span>';
      const fillTitle=row.mine?'用我的':row.remembered?'用官方':'填入';
      const main=app.desk.fromMenu?'<div class="cl-quote">'+content+'</div>':
        '<button class="cl-quote" type="button" data-boss-index="'+i+'">'+content+'<b>'+fillTitle+'</b></button>';
      let actions='';
      if(row.since){
        if(row.remembered && !app.desk.fromMenu)actions+=button(i,'memory','用记忆 '+this.label(row.remembered),name);
        actions+=button(i,'edit',row.mine?'改个人折数':'设个人折数',name);
        if(row.mine)actions+=button(i,'restore','恢复官方',name);
      }
      const separate=row.mine || (row.remembered && !app.desk.fromMenu);
      return '<div class="cl-boss-row'+(separate?' has-choices':'')+'">'+main+
        (actions?'<div class="cl-boss-actions">'+actions+'</div>':'')+'</div>'+
        (!row.since?club.small('同名同派单有多条记录，请核对后仅填本单。'):'');
    };
    const stale=this.inactive.map((p,i)=>'<div class="cl-boss-row cl-boss-stale"><span>'+
      club.esc(this.person(p))+' · 原个人折数 '+this.label(p.discount)+'</span>'+
      button(i,'forget','移除',this.person(p))+'</div>').join('');
    box.innerHTML=club.small(club.book.label+' · 个人折数仅本机当前 Club 使用')+
      (stale?club.small('待核对 · 名单已变更，以下旧设置已停用。')+stale:'')+
      (this.visible.map(item).join('')||(!stale?club.small('没有匹配的老板或派单'):''));
  }
  editor(row) {
    const node=document.createElement('div');
    node.id='clubDiscountEditor';
    node.innerHTML='<label for="clubDiscountInput">我的折数</label>'+
      '<input id="clubDiscountInput" type="text" inputmode="decimal" autocomplete="off" maxlength="12" '+
      'placeholder="例如 8、8.5 或 0.85" aria-describedby="clubDiscountPreview">'+
      '<span id="clubDiscountPreview" role="status"></span>'+
      '<small>仅本机此 Club 生效。官方调整后仍用我的，可随时恢复。'+
      (this.club.openOrder?'当前订单不变，清空后生效。':'')+'</small>';
    const input=node.querySelector('input'),preview=node.querySelector('span');
    const start=row.mine?row.discount:row.remembered;
    if(start)input.value=String(start>0.1 && start<1?Number((start*10).toFixed(8)):start);
    const validate=()=>{
      const n=OrderEngine.normalizeDiscountInput(input.value);
      const same=n!==null && !row.mine && n===OrderEngine.normalizeDiscountInput(row.official);
      const issue=n===null?'填 8 表示八折，填 1 表示不打折':same?'与官方相同，无需设置':row.mine && n===row.discount?'与原个人折数相同':'';
      preview.textContent=issue || '拟设为 '+this.label(n)+'（原价的 '+Number((n*100).toFixed(8))+'%）';
      input.setAttribute('aria-invalid',String(!!issue && !!input.value));
      return !issue;
    };
    input.addEventListener('input',validate);
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();this.app.resolveConfirm(true);}
    });
    validate();
    return {node,input,validate:()=>{if(validate())return true;input.focus();return false;}};
  }
  async choose(e) {
    const button=e.target.closest('[data-boss-index]');
    if(!button || this.busy)return;
    const {club,app}=this;
    const action=button.dataset.discountAction;
    const i=Number(button.dataset.bossIndex);
    const row=action==='forget'?this.inactive[i]:this.visible[i];
    if(!row)return;
    if(!action||action==='memory') {
      if(app.desk.fromMenu || (action && !row.remembered))return;
      const picked=action?{...row,discount:row.remembered}:row;
      app.desk.close(false);
      await app.bossMemoryFeature.applyBossInfoRecord(picked,{showMessage:true,focusNext:true});
      return;
    }
    if(club.pending)return app.showInfo('资料已变化，清空本单后可修改个人折数');
    const c=club.active,version=club.revision;
    if(!c || c.id!==club.book?.clubId || c.book.revision!==club.book.revision)return;
    const key=ClubContract.bossKey(row);
    const current=c.bossDiscounts[key];
    this.busy=true;
    try {
      const person=c.book.label+' · '+this.person(row);
      let question=person+'\n',editor,confirmText;
      if(action==='forget'){
        if(!current?.orphan)return;
        question+='移除停用的个人折数 '+this.label(current.discount)+'？移除后无法撤销。';
        confirmText='移除';
      }else{
        if(!row.since)return;
        question+='Club 官方 '+this.label(row.official);
        if(current)question+='\n'+(current.orphan?'重新设置会替换已停用的 ':'原个人折数 ')+this.label(current.discount);
        else if(row.remembered)question+='\n老板记忆 '+this.label(row.remembered);
        if(action==='restore' && row.mine){
          question+='\n恢复后将跟随官方更新，个人老板记忆保留。'+(club.openOrder?'当前订单不变，清空后生效。':'');
          confirmText='恢复官方';
        }else if(action==='edit'){
          editor=this.editor(row);
          confirmText='保存个人折数';
        }else return;
      }
      const answer=club.confirm(question,{confirmText,detailNode:editor?.node,validate:editor?.validate});
      if(person.length>30){
        // 昵称特别长时将完整名称放在可展开区域，保证折数和操作键优先可见。
        const message=app.el.confirmMessage,full=document.createElement('details');
        const title=document.createElement('summary'),detail=document.createElement('div');
        const short=value=>Array.from(value).length>9?Array.from(value).slice(0,6).join('')+'…'+Array.from(value).slice(-2).join(''):value;
        full.className='cl-full-name';
        title.textContent=short(row.name)+' · '+(row.paiDan?short(row.paiDan):'无派单')+'（核对全名）';
        detail.textContent=person;
        full.append(title,detail);
        message.replaceChildren(full,document.createTextNode(question.slice(person.length+1)));
      }
      if(editor){editor.input.focus();editor.input.select();}
      if(!await answer)return;
      if(version!==club.revision || club.pending)throw Error('资料已变化，请重新核对官方折数');
      const discount=editor && OrderEngine.normalizeDiscountInput(editor.input.value);
      this.busy=false;
      club.commit(state=>{
        const source=state.clubs.find(v=>v.id===c.id);
        const items=source.bossDiscounts;
        if(source.bossChanges)source.bossChanges=source.bossChanges.filter(x=>x.key!==key);
        if(editor)items[key]={name:row.name,paiDan:row.paiDan,since:row.since,discount};
        else delete items[key];
      });
      app.showSuccess(club.pending?'已保存，清空本单后生效':editor?'已设为我的 '+this.label(discount):
        action==='restore'?'已恢复官方折数':'已移除旧折数');
    }catch(error){app.showError(error.message);}
    finally {this.busy=false;club.applyOrWait();}
  }
}
