// 唯一写入点是 commit()。个人价格库、历史和导入撤销不拥有订阅快照。
// 订单使用当前已应用版本。在编辑中的订单上到达的更新只切换磁盘版本，清空本单后再使用它。
class ClubSubscriptions {
  constructor(app) {
    this.app = app;
    this.base = 'https://madan01-clubs.ovosrh.workers.dev/v1';
    this.key = 'clubSubscriptionsV1';
    this.state = {schema:1, active:'', clubs:[]};
    this.status = new Map();
    this.catalog = [];
    this.pending = false;
    this.busy = false;
    this.category = '单价';
    this.query = '';
    this.limit = 40;
    this.filterMine = false;
    this.lastCheck = 0;
    this.rates = {};
    this.bosses = new ClubBossDiscounts(this);
  }
  get active() { return this.state.clubs.find(c=>c.id === this.state.active); }
  get data() { return this.applied?.prices; }
  get names() { return this.applied?.book.modules.playableNames || []; }
  get learning() { return this.applied?.book.modules.nameLearningData; }
  get book() { return this.applied?.book; }
  get openOrder() {
    const a = this.app;
    return !!(Object.keys(this.rates).length || a.autoPriceFeature.projects?.length || a.historyFeature.editSession || ['type','totalPrice','autoUnitPrice','surcharge','duration','giftQuantity','discount','discountOverlay']
      .some(k=>String(a.el.inputs[k]?.value || '').trim() !== '' && !(k==='giftQuantity' && a.el.inputs[k]?.value==='1')));
  }
  get editing() {
    return this.openOrder || this.bosses.busy || !!document.querySelector('#priceMemPanel [data-dirty="1"]') || !!this.editor;
  }
  init() {
    try { this.readDisk(); this.apply(); }
    catch { this.broken=true; this.app.showError('Club 本机资料无法读取，已保留原数据，请检查存储'); }
    const bind=(id,type,fn)=>document.getElementById(id)?.addEventListener(type,fn);
    bind('clubPriceView','click',e=>this.handlePrice(e));
    bind('clubPriceView','input',e=>{
      if (e.target.id==='clubSearch') { if(this.editor){e.target.value=this.query;return;} this.query=e.target.value;this.limit=40;this.renderRows(); }
    });
    bind('clubPriceView','change',e=>{
      if(e.target.id==='clubLibrary')this.changeLibrary(e.target.value);
    });
    bind('clubStamp','click',()=>this.app.desk.open('price'));
    bind('clubBossList','click',e=>this.bosses.choose(e));
    bind('clubSelectList','change',e=>{if(e.target.id==='clubPriceFile')this.importPrices(e.target);});
    bind('clubSelectList','click',e=>this.handleDialog(e));
    window.addEventListener('online',()=>{this.renderStatus();this.checkUpdates(true);});
    window.addEventListener('offline',()=>{this.renderStatus();this.refreshDialog();});
    window.addEventListener('storage',e=>{
      if (e.key!==storage.prefix+this.key && e.key!==null) return;
      try { this.readDisk(); this.applyOrWait(); this.refreshDialog(); }
      catch { this.app.showInfo('另一页更新未通过校验，暂用当前 Club 资料'); }
    });
    document.addEventListener('visibilitychange',()=>{
      if (document.visibilityState==='visible') this.checkUpdates();
    });
    window.addEventListener('pageshow',e=>{if(e.persisted)this.checkUpdates();});
    if(this.state.clubs.some(c=>c.mode==='live')) this.app.scheduleLowPriorityTask(()=>this.checkUpdates(true));
  }
  // 不使用 cookie 或只保存在内存的降级写入。写入失败时不能声称离线可用。
  readDisk() {
    const raw=storage.getPersistent(this.key);
    ClubContract.check(raw!==undefined,'已有资料损坏，请先检查存储');
    const obj=raw==null ? {schema:1,active:'',clubs:[]} : structuredClubCopy(raw);
    ClubContract.check(obj.schema===1 && Array.isArray(obj.clubs));
    const ids=new Set();
    for(const c of obj.clubs) {
      ClubContract.check(ClubContract.validId(c.id) && !ids.has(c.id) && c.id===c.book?.clubId && ['live','paused','saved'].includes(c.mode));
      ids.add(c.id);
      c.book=this.validateBook(c.book);
      this.bosses.reconcile(c);
      ClubContract.check(c.prices&&typeof c.prices==='object'&&!Array.isArray(c.prices)&&/^[a-f0-9]{64}$/.test(c.digest)&&typeof c.token==='string');
      const rows=ClubContract.priceIndex(c.book);
      for(const [key,p] of Object.entries(c.prices)){
        ClubContract.money(p.price);ClubContract.check(typeof p.meaning==='string');
        const row=rows.get(key);
        // 旧版只有本机价格与当前官方快照。先在内存中补充连续版本，不单独写盘。
        if(p.since===undefined && row)p.since=row.since;
        if(!row?.enabled || row.meaning!==p.meaning || row.since!==p.since)p.orphan=true;
      }
      if(c.bossChanges)ClubContract.check(Array.isArray(c.bossChanges)&&c.bossChanges.every(x=>typeof x?.key==='string'&&x.key.startsWith('[')));
      if(c.totalChanges)ClubContract.check(Number.isSafeInteger(c.totalChanges)&&Array.isArray(c.changes));
      ClubContract.check(!c.lib||c.book.modules.priceLibraries?.libraries.some(l=>l.id===c.lib));
    }
    ClubContract.check(obj.active===''||ids.has(obj.active));
    this.state=obj;this.revision=JSON.stringify(raw??null);
  }
  commit(recipe) {
    if(this.broken)throw Error('本机订阅资料异常，请先核对备份');
    const current=storage.getPersistent(this.key);
    ClubContract.check(current!==undefined,'已有资料损坏，请先检查存储');
    if(JSON.stringify(current??null)!==this.revision) {
      this.readDisk();this.applyOrWait();
      throw Error('订阅已在另一页变更，请重新核对');
    }
    const copy=structuredClubCopy(this.state);
    recipe(copy);
    if(!storage.setPersistent(this.key,copy))throw Error('本机空间不足或保存受限，未替换原资料');
    this.revision=JSON.stringify(copy);
    this.state=copy;
    this.applyOrWait();
  }
  applyOrWait() {
    const active=this.active;
    const changed=active?.id!==this.book?.clubId || active?.book.revision!==this.book?.revision
      || active?.lib!==this.applied?.selected || (active?JSON.stringify([active.prices,active.bossDiscounts]):undefined)!==this.applied?.priceKey;
    if(!changed) { this.pending=false;this.renderStatus();return; }
    if(this.editing){this.pending=true;this.renderStatus();return;}
    this.apply();
  }
  apply() {
    const c=this.active;
    let next=null;
    if(c) {
      const modules=structuredClubCopy(c.book.modules);
      for (const row of ClubContract.entries(modules)) {
        const mine=c.prices[row.key];
        if (mine && !mine.orphan && mine.meaning===row.meaning && row.price!=null)row.object[row.field]=mine.price;
      }
      const sets=modules.priceLibraries;
      let prices=null;
      if(sets){
        const chosen=sets.libraries.find(l=>l.id===c.lib) || sets.libraries.find(l=>l.id===sets.activeLibraryId);
        // 同一时间只使用明确所选的 Club 库，不与以前导入的同名个人库混算加价。
        prices=this.app.priceLibraryStore.normalizeData({...sets,libraries:[chosen],activeLibraryId:chosen.id,mergedLibraryIds:[chosen.id]});
        ClubContract.check(prices && PriceRuleConflictEngine.validateData(prices).ok,'Club 价格规则有冲突');
      }
      next={source:c,book:c.book,prices,selected:c.lib,priceKey:JSON.stringify([c.prices,c.bossDiscounts]),
        bossRows:this.bosses.project(c)};
      next.bossKeys=new Set(next.bossRows.map(r=>r.key));
    }
    const changed=!!(this.applied || next);
    this.applied=next;this.pending=false;
    if(changed) {
      const a=this.app;
      PriceRuleMatcher.clearTemporaryChoices();
      a.serviceSuggestionFeature._serviceSearchCache?.clear();
      a.serviceSuggestionFeature.hideTypeSuggestions();
      a.autoPriceFeature.invalidateDraftSnapshot('club');
      a.priceMemoryFeature.resetServicePriceMatchState();
      a.priceQuickPickFeature.refreshAfterLibraryChange();
      a.enhancedExtractor.clubNames=this.names;
      a.enhancedExtractor.clubCorrections=this.learning?.corrections || [];
      a.enhancedExtractor.clubIgnored=this.learning?.ignoredNames || [];
      a.enhancedExtractor.invalidateLearningIndexes();
      this.resetRatio();
      if(a.desk.current==='ratio')a.desk.rates();
      a.bossMemoryFeature.hideBossSuggestions();
      this.renderBosses();
    }
    this.renderStatus();this.renderPrices();
  }
  renderBosses() { this.bosses.render(); }
  confirm(message,options={}) {
    return this.app.showConfirm(message,{...options,clubDialog:true});
  }
  // 主动选择 Club 分成只用于本单，不修改个人默认档和旧单原比例。
  rateFor(key){return this.rates[key]||null;}
  resetRatio(key) {
    if(key){delete this.rates[key];return;}
    if(!Object.keys(this.rates).length)return;
    this.rates={};
    this.app.updatePercentageDisplay();
    this.app.updateModeIndicator();
    this.app.ratioFeature.updateModeButtonText();
  }
  rateOptions(mode) {
    const items=this.book?.modules.modeRatios?.['mode'+mode]?.customRatios || [];
    if(!items.length || this.app.historyFeature.editSession)return [];
    const label=document.createElement('p');
    label.textContent=this.book.label+' · 仅对本单生效';
    return [label,...items.map(r=>{
      const btn=document.createElement('button');
      btn.type='button';btn.dataset.clubRate=r.id;
      btn.setAttribute('aria-pressed',String(this.rateFor('mode'+mode)?.id===r.id));
      btn.textContent=r.name+'　团 '+r.group+'% · 派 '+r.platform+'% · 陪 '+r.earning+'%';
      return btn;
    })];
  }
  async useRatio(id) {
    const a=this.app,key='mode'+a.currentMode,book=this.book;
    const rate=book?.modules.modeRatios?.[key]?.customRatios.find(r=>r.id===id);
    if(!rate || a.historyFeature.editSession)return;
    if(!await this.confirm(book.label+' · '+rate.name+'\n团 '+rate.group+'% · 派 '+rate.platform+'% · 陪 '+rate.earning+
      '%\n仅用于本单，清空本单后恢复个人设置。',{confirmText:'本单使用'}))return;
    if(book!==this.book||key!=='mode'+a.currentMode||a.historyFeature.editSession)return a.showInfo('资料已变化，请重新选择');
    this.rates[key]=rate;a.desk.close();
    a.updatePercentageDisplay();a.updateModeIndicator();a.ratioFeature.updateModeButtonText();
    if(a.el.inputs.totalPrice.value)a.orderFlow.calculate();
    a.showInfo('本单已选 Club 分成');
  }
  afterClear() {
    this.resetRatio();
    if(this.pending && !this.editing)this.apply();
  }
  validateBook(book) {
    ClubContract.check(book?.schema===1 && ClubContract.validId(book.clubId) && Number.isSafeInteger(book.revision) && book.revision>0,
      'Club 资料需要更新版码单器，已保留本机版本');
    ClubContract.check(typeof book.label==='string'&&book.label.length<=60&&Number.isFinite(Date.parse(book.publishedAt)),'Club 资料缺少必要信息');
    const m=ClubContract.publicModules(book.modules);
    ClubContract.check(JSON.stringify(book.modules)===JSON.stringify(m),'Club 包中含有不支持的内容');
    validateClubRules(m);
    if(m.priceLibraries) {
      const normalized=this.app.priceLibraryStore.normalizeData(m.priceLibraries);
      ClubContract.check(normalized && normalized.libraries.length===m.priceLibraries.libraries.length && PriceRuleConflictEngine.validateData(normalized).ok,
        'Club 价格规则未通过检查，已保留本机版本');
    }
    ClubContract.bossIndex(book);
    ClubContract.priceIndex(book);
    const {schema,clubId,label,revision,publishedAt,bossSince,priceSince}=book;
    return {schema,clubId,label,revision,publishedAt,modules:m,bossSince,priceSince};
  }
  async resource(path,signal,maxBytes,expected='') {
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,10000);
    try {
      if(signal?.aborted) throw Error('已取消');
      const res=await fetch(this.base+path,{signal:controller.signal,cache:expected?'default':'no-cache',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
      if(!res.ok || !res.headers.get('content-type')?.toLowerCase().includes('application/json')) throw Error('无法取得 Club 资料，请稍后重试');
      if(Number(res.headers.get('content-length'))>maxBytes)throw Error('资料过大');
      const raw=await res.arrayBuffer();
      if(raw.byteLength>maxBytes)throw Error('资料过大');
      if(expected) {
        if(!globalThis.crypto?.subtle)throw Error('当前环境无法验证资料，请在安全浏览器中打开');
        const hash=await crypto.subtle.digest('SHA-256',raw);
        const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
        if(hex!==expected)throw Error('资料校验失败，未替换本机版本');
      }
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    } catch(error) {
      if(error instanceof SyntaxError)throw Error('Club 资料无法解析，请重试');
      if(error.name==='AbortError')throw Error('连接超时，请重试');
      if(error instanceof TypeError)throw Error('暂时无法连接，请检查网络后重试');
      throw error;
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
  }
  async list(signal) {
    const data=await this.resource('/clubs',signal,150000);
    ClubContract.check(data?.schema===1 && Array.isArray(data.clubs),'Club 清单暂不可用');
    const ids=new Set();
    for (const item of data.clubs) {
      ClubContract.check(ClubContract.validId(item.id) && !ids.has(item.id) && typeof item.label==='string' && item.label.length<=60
        && Number.isSafeInteger(item.revision) && item.revision>0 && /^[a-f0-9]{64}$/.test(item.digest),'Club 清单格式不兼容');
      ids.add(item.id);
    }
    return data.clubs;
  }
  async download(meta,signal) {
    const book=await this.resource('/books/'+meta.id+'/'+meta.revision+'.json',signal,ClubContract.maxBytes,meta.digest);
    ClubContract.check(book.clubId===meta.id && book.revision===meta.revision && book.label===meta.label,'Club 版本不一致，请重试');
    return this.validateBook(book);
  }
  setStatus(id,value) {
    this.status.set(id,value);
    this.renderStatus();
    if(this.request && (!this.currentId||this.currentId===id) && !this.busy)this.refreshDialog();
  }
  mergeUpdate(c,book,digest) {
    const diff=ClubContract.diff(c.book.modules,book.modules);
    const rows=ClubContract.priceIndex(book);
    for (const [key,mine] of Object.entries(c.prices)) {
      const row=rows.get(key);
      if (!row || mine.since!==row.since || mine.meaning!==row.meaning || row.price==null || !row.enabled) mine.orphan=true;
    }
    if(!book.modules.priceLibraries?.libraries.some(l=>l.id===c.lib)) c.lib=book.modules.priceLibraries?.activeLibraryId || '';
    c.changes=diff.slice(0,100);
    c.totalChanges=diff.length;
    c.bossChanges=this.bosses.changes(c,book);
    c.book=book;c.digest=digest;
    this.bosses.reconcile(c);
  }
  async checkUpdates(force=false,only='') {
    const subscribed=this.state.clubs.filter(c=>c.mode==='live' && (!only || only===c.id));
    if(!subscribed.length || this.checking || (!force && Date.now()-this.lastCheck<20*60*1000))return;
    if(!navigator.onLine){for(const c of subscribed)this.setStatus(c.id,'离线使用中');return;}
    this.checking=true;this.lastCheck=Date.now();
    try {
      const list=await this.list();
      this.catalog=list;
      for (const prev of subscribed) {
        const id=prev.id;
        const fresh=()=>this.state.clubs.find(c=>c.id===id && c.mode==='live' && c.token===prev.token);
        if(!fresh())continue;
        const meta=list.find(m=>m.id===id);
        if(!meta){this.setStatus(id,'暂未上架，保留本机版');continue;}
        const rev=prev.book.revision;
        if(meta.revision<=rev){
          this.setStatus(id,meta.revision===rev&&meta.digest===prev.digest?'已是最新':'版本异常，保留本机版');
          continue;
        }
        try {
          this.setStatus(id,'正在更新…');
          const book=await this.download(meta);
          if(!fresh() || fresh().book.revision>=book.revision)continue;
          this.commit(s=>this.mergeUpdate(s.clubs.find(c=>c.id===id),book,meta.digest));
          const personal=[...Object.values(fresh().prices),...Object.values(fresh().bossDiscounts)];
          const inactive=personal.filter(p=>p.orphan).length;
          const adjusted=fresh().bossChanges.length;
          const note=inactive?' · '+inactive+' 项个人设置待核对':adjusted?' · 官方折数变动，仍用我的':personal.length?' · 保留 '+personal.length+' 项个人设置':'';
          this.setStatus(id,'已更新至 v'+book.revision+note);
          if(this.state.active===id)this.app.showInfo(this.pending?'Club 已更新，清空本单后启用新版本':'Club 已更新至 v'+book.revision+note);
        } catch(e){if(fresh())this.setStatus(id,e.message+'，继续用本机版');}
      }
    } catch {for(const c of subscribed)this.setStatus(c.id,'检查失败，使用本机版');}
    finally {this.checking=false;this.renderStatus();this.refreshDialog();}
  }
  statusFor(c) {
    if(c.mode==='paused')return '已暂停更新';
    if(c.mode==='saved')return '本机副本';
    return navigator.onLine ? this.status.get(c.id)||'自动更新中' : '离线使用中';
  }
  renderStatus() {
    const active=this.active,book=this.book;
    const hint=document.getElementById('clubSourceHint');
    const stamp=document.getElementById('clubStamp');
    const dp=document.getElementById('dpSelectClubBtn');
    const library=this.data?.libraries[0];
    if(stamp){
      stamp.hidden=!book&&!this.pending;
      stamp.textContent=(book?book.label+' · '+(library?.name?.split('·').pop()||'Club')+' v'+book.revision:'我的库')
        +(this.pending?' · 清空本单后切换':active?.mode==='paused'?' · 暂停更新':active?.mode==='saved'?' · 本机副本':!navigator.onLine?' · 离线':'')+'  ›';
    }
    if(hint)hint.hidden=!this.pending;
    if(dp){
      const name=dp.querySelector('strong'),note=dp.querySelector('small');
      name.textContent=active?active.book.label+' · Club 资料':this.state.clubs.length?'我的 Club':'选择 Club';
      note.textContent=active?'v'+active.book.revision+' · '+this.statusFor(active)+(this.pending?' · 清空本单后切换':'')
        :this.state.clubs.length?'当前使用我的库 · 管理订阅':'订阅官方记忆库，联网时自动更新';
    }
  }
  node(id) {return document.getElementById(id);}
  esc(v) {return this.app.escapeHtml(String(v??''));}
  action(id,label,style='') {return '<button type="button" data-club-action="'+id+'" class="cl-btn '+style+'">'+this.esc(label)+'</button>';}
  small(label) {return '<p class="cl-note">'+this.esc(label)+'</p>';}
  get modal(){return this.app.el.clubSelectModal;}
  get panel(){return this.app.el.clubSelectList;}
  renderDialog(title,html,back=false,focus=true) {
    this.node('clubSelectModalTitle').textContent=title;
    this.modal.querySelector('.sheet-back')?.setAttribute('aria-label',back?'返回 Club 列表':'返回上一级');
    this.panel.innerHTML=html+'<p class="cl-note cl-alert" role="alert" id="clubError" hidden></p>';
    if(focus){
      this.panel.parentElement.scrollTop=0;
      this.node('clubSelectModalTitle').focus({preventScroll:true});
    }
  }
  async open() {
    if(!this.app.dataPortabilityFeature) await this.app.ensureLazyFeature('dataPortabilityFeature');
    this.request?.abort();
    const job=this.request=new AbortController();
    this.busy=false;
    this.currentId='';
    this.app.openModal(this.modal);
    this.loading=true; this.catalogError='';
    this.showList();
    try {
      const items=await this.list(job.signal);
      if(job!==this.request)return;
      this.catalog=items;
    }catch{
      if(job!==this.request)return;
      this.catalogError='暂时无法连接订阅服务，已保存的资料可继续使用。';
      // 旧清单只有一次性导入能力，不把旧备份当成可自动更新的版本文件。
      if(!this.catalog.length && navigator.onLine){
        try{
          const legacy=await this.app.dataPortabilityFeature.fetchClubList(job);
          if(job!==this.request)return;
          this.catalog=legacy.filter(x=>typeof x.file==='string'&&!/[/\\]/.test(x.file)).map((x,i)=>({
            id:ClubContract.validId(x.id)?x.id:'legacy-'+i,label:x.label||'Club',legacy:x.file
          }));
        }catch{}
      }
    }finally{
      if(job===this.request){this.loading=false;this.refreshDialog();}
    }
  }
  close() {
    this.request?.abort();this.request=null;
    this.currentId='';this.busy=false;
    this.app.closeModal(this.modal);
  }
  refreshDialog() {
    if(!this.request || this.busy)return;
    const expanded=Array.from(this.panel.querySelectorAll('details')).map(x=>x.open);
    const focus=document.activeElement;
    const selector=focus?.dataset?.clubAction || focus?.dataset?.clubId;
    if(this.currentId)this.detail(this.currentId,false);else this.showList(false);
    this.panel.querySelectorAll('details').forEach((x,i)=>{x.open=!!expanded[i];});
    if(selector)Array.from(this.panel.querySelectorAll('button')).find(b=>(b.dataset.clubId||b.dataset.clubAction)===selector)?.focus({preventScroll:true});
  }
  showList(focus=true) {
    if(this.busy)return;
    this.currentId='';
    const locals=this.state.clubs;
    const rows=locals.concat(this.catalog.filter(m=>!locals.some(c=>m.id===c.id)));
    const list=rows.map(item=>{
      const c=item.book?item:null;
      const name=c?c.book.label:item.label;
      const note=c?'v'+c.book.revision+' · '+this.statusFor(c):item.legacy?'仅支持本次导入':
        'v'+item.revision+' · '+this.summary(item.counts);
      return '<button class="club-select-item cl-choice" type="button" data-club-id="'+this.esc(item.id)+'"><span><strong>'+this.esc(name)
        +(this.state.active===item.id?' <em>使用中</em>':'')+'</strong><small>'+this.esc(note)+'</small></span><span aria-hidden="true">›</span></button>';
    }).join('');
    const hint=this.loading?this.small('正在检查 Club 清单…'):this.catalogError?this.small(this.catalogError)+this.action('retry','重新连接'):
      !rows.length?this.small('暂时没有可订阅的 Club'):'';
    this.renderDialog('选择 Club',list+hint+(this.active?this.action('personal','使用我的库','cl-secondary'):'')
      +this.small('订阅资料与个人库分开保存。切换 Club 不会合并不同来源的价格。'),false,focus);
  }
  summary(counts) {
    return Object.entries(counts||{}).map(([k,v])=>k+' '+v).join(' · ');
  }
  detail(id,focus=true) {
    const c=this.state.clubs.find(x=>x.id===id);
    const remote=this.catalog.find(x=>x.id===id);
    if(!remote && !c)return this.showList();
    this.currentId=id;
    const meta=c?{label:c.book.label,revision:c.book.revision,publishedAt:c.book.publishedAt,counts:ClubContract.counts(c.book.modules)}:remote;
    const date=meta.publishedAt?new Date(meta.publishedAt).toLocaleDateString('zh-CN'):'';
    let html='<div class="cl-info"><strong>'+this.esc(meta.label)+'</strong>'+(meta.revision?
      '<small>官方资料 · v'+meta.revision+' · '+this.esc(date)+'</small>':'')+'</div>';
    if(meta.counts)html+='<div class="cl-counts">'+Object.entries(meta.counts).map(([k,v])=>'<span>'+this.esc(k)+' <b>'+this.esc(v)+'</b></span>').join('')+'</div>';
    const libs=c?.book.modules.priceLibraries?.libraries || remote?.libraries || [];
    if(libs.length)html+=this.small(libs.map(l=>l.name).join('、'));
    if(meta.counts?.['分成方案'])html+=this.small('在「分成」中主动选择 Club 方案后，仅对当前订单生效。');
    if(!c) {
      if(remote.legacy)html+=this.small('订阅服务暂不可用，仍可从原清单导入一次。');
      else {
        html+=this.small('立即下载并使用，之后联网自动更新。个人资料保留在本机，当前订单不会被改价。')
          +this.action('subscribe','订阅并自动更新','cl-primary');
      }
      html+=this.action('once','仅导入这一次','cl-link');
    } else {
      html+='<div class="cl-state" role="status">'+this.esc(this.statusFor(c))+(this.active===c?' · 当前使用':'')+'</div>';
      if(c.totalChanges)html+='<details class="cl-changes"><summary>本次报价变更 · '+c.totalChanges+' 项</summary>'+
        c.changes.map(x=>this.small(x.type+' · '+x.title+' '+(x.before==null?'':x.before+' 元')+
        (x.after==null?'':' → '+x.after+' 元')+' / '+x.unit)).join('')+(c.totalChanges>100?this.small('仅展示前 100 项'):'')+'</details>';
      const mine=Object.values(c.prices);
      if(mine.length)html+=this.small('个人价 '+mine.filter(p=>!p.orphan).length+' 项 · 待核对 '+mine.filter(p=>p.orphan).length+' 项');
      html+=this.bosses.summary(c);
      const discounts=Object.values(c.bossDiscounts);
      if(discounts.length)html+=this.small('个人折数 '+discounts.filter(p=>!p.orphan).length+' 项 · 待核对 '+discounts.filter(p=>p.orphan).length+' 项');
      if(this.active!==c)html+=this.action('use','使用这个 Club','cl-primary');
      else if(c.book.modules.priceLibraries)html+=this.action('prices','查看单价与个人价','cl-primary');
      if(this.active===c && (discounts.length || c.book.modules.bossMemory?.length))html+=this.action('bosses','查看老板与个人折数','cl-secondary');
      if(c.mode==='saved')html+=this.action('resume','重新订阅并更新','cl-secondary');
      else {
        html+='<div class="cl-pair">'+(c.mode==='live'?this.action('check',this.checking?'检查中…':'检查更新')+this.action('pause','暂停更新'):
          this.action('resume','恢复自动更新'))+this.action('cancel','取消订阅','cl-link')+'</div>';
      }
      if(c.book.modules.priceLibraries || mine.length || discounts.length || c.book.modules.bossMemory?.length)html+='<details class="cl-changes" id="clubPriceTransfer"><summary>个人价与折数备份</summary>'+
        this.small('普通备份不含这些设置。换设备请先订阅同一 Club，再恢复匹配项目。备份可能含老板与派单姓名，请勿公开。')+
        '<div class="cl-pair">'+(mine.length || discounts.length?this.action('download-mines','备份到文件'):'')+this.action('upload-mines','从文件恢复')+
        '</div><input type="file" id="clubPriceFile" accept=".json,application/json" hidden></details>';
      html+=this.action('once','将这份资料导入个人库','cl-link');
      if(c.mode==='saved')html+=this.action('remove','移除本机副本','cl-danger');
    }
    this.renderDialog('Club 资料',html,true,focus);
  }
  // 个人价属于这个 Club 的本机设置，不进入普通备份、官方文件或后台。
  async backupPrices(c){
    const payload={type:'madan-club-personal-prices',schema:1,id:c.id,revision:c.book.revision,prices:c.prices};
    if(Object.keys(c.bossDiscounts).length)payload.bossDiscounts=c.bossDiscounts;
    const json=JSON.stringify(payload);
    ClubContract.check(new TextEncoder().encode(json).length<=ClubContract.maxBytes,'个人设置过多，请先核对并清理已停用的项目');
    const name='我的价格与折数-'+c.id+'-v'+c.book.revision+'.json';
    const blob=new Blob([json],{type:'application/json'});
    if(navigator.canShare&&navigator.share&&typeof File==='function'){
      const files=[new File([blob],name,{type:'application/json'})];
      if(navigator.canShare({files})){
        try{await navigator.share({files,title:'备份我的价格与折数'});return;}
        catch(e){if(e.name==='AbortError')return;}
      }
    }
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.download=name;a.href=url;a.rel='noopener';document.body.appendChild(a);
    a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    this.app.showInfo('已请求下载，请确认备份文件已保存');
  }
  async importPrices(input){
    const file=input.files?.[0],id=this.currentId,c=this.state.clubs.find(v=>v.id===id);
    const version=this.revision,job=this.request;
    if(!file||this.busy||!c||!job)return;
    this.busy=true;
    const stale=()=>job!==this.request||id!==this.currentId||version!==this.revision;
    try{
      ClubContract.check(file.size<=ClubContract.maxBytes,'文件过大，请选择个人价备份');
      const text=typeof file.text==='function'?await file.text():await new Promise((resolve,reject)=>{
        const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=()=>reject(Error('无法读取文件'));f.readAsText(file);
      });
      if(stale())return;
      const data=JSON.parse(text);
      ClubContract.check(data?.type==='madan-club-personal-prices'&&data.schema===1&&data.id===c.id&&
        data.prices&&typeof data.prices==='object'&&!Array.isArray(data.prices)&&Number.isSafeInteger(data.revision)&&data.revision>0,
        '请选择这个 Club 的个人设置备份，普通备份请在数据备份页导入');
      const rows=ClubContract.priceIndex(c.book),official=ClubContract.bossIndex(c.book);
      const accepted=[],discounts=[],preview=[];
      let skipped=0,conflicts=0;
      for(const [key,p] of Object.entries(data.prices)){
        const row=rows.get(key);
        // 旧个人价备份没有 since。只认领在它导出时已存在并延续到当前的项目。
        if(!row?.enabled || row.price==null || p?.orphan || row.meaning!==p?.meaning ||
           (p.since===undefined?data.revision<row.since || data.revision>c.book.revision:p.since!==row.since)){
          skipped++;continue;
        }
        ClubContract.money(p.price);
        if(c.prices[key]?.orphan){skipped++;continue;}
        if(c.prices[key]?.price===p.price)continue;
        if(c.prices[key])conflicts++;
        accepted.push({key,price:p.price,row});
        preview.push(row.label+' · 官方 '+row.price+(c.prices[key]?'，现有个人价 '+c.prices[key].price:'')+' → 个人价 '+p.price+' 元/'+row.unitText);
      }
      if(data.bossDiscounts!==undefined){
        ClubContract.check(data.bossDiscounts && typeof data.bossDiscounts==='object' && !Array.isArray(data.bossDiscounts),'个人折数备份格式有误');
        for(const [key,p] of Object.entries(data.bossDiscounts)){
          ClubContract.check(this.bosses.isValid(key,p,data.revision),'个人折数无效，未恢复任何资料');
          const match=official.get(key),current=c.bossDiscounts[key];
          if(!match || p.orphan || match.since!==p.since || current?.orphan){skipped++;continue;}
          if(current?.discount===p.discount)continue;
          if(current)conflicts++;
          const {name,paiDan,discount}=match.row;
          discounts.push([key,{name,paiDan,since:match.since,discount:p.discount}]);
          preview.push(this.bosses.person(match.row)+' · 官方 '+this.bosses.label(discount)+
            (current?'，原个人折数 '+this.bosses.label(current.discount):'')+' → 我的 '+this.bosses.label(p.discount));
        }
      }
      ClubContract.check(preview.length,'没有可恢复的新设置，已停用或不匹配的记录不会生效');
      const counts=[accepted.length?accepted.length+' 项个人价':'',discounts.length?discounts.length+' 项个人折数':''].filter(Boolean).join('、');
      const question=c.book.label+' · 恢复 '+counts+'\n将替换 '+conflicts+' 项，跳过 '+skipped+' 项不匹配记录\n'+preview.slice(0,5).join('\n')+
        (preview.length>5?'\n另有 '+(preview.length-5)+' 项':'')+'\n仅在本机生效，其余设置保留。';
      if(!await this.confirm(question,{confirmText:'确认恢复'}))return;
      if(stale())throw Error('资料已变化，请重新核对');
      this.commit(s=>{
        const target=s.clubs.find(v=>v.id===id);
        const {prices,bossDiscounts}=target;
        if(target.bossChanges&&discounts.length){
          const keys=new Set(discounts.map(x=>x[0]));
          target.bossChanges=target.bossChanges.filter(x=>!keys.has(x.key));
        }
        for(const {row,key,price} of accepted)prices[key]={price,since:row.since,label:row.label,meaning:row.meaning,unit:row.unitText,libraryName:row.libraryName};
        for(const [key,p] of discounts)bossDiscounts[key]=p;
      });
      this.app.showSuccess('已恢复 '+counts+(this.pending?'，清空本单后生效':''));
    }catch(e){
      if(job===this.request)this.app.showError(e instanceof SyntaxError||e instanceof TypeError?'文件内容有误，请重新选择个人价备份':e.message);
    }finally{
      input.value='';
      if(job===this.request){this.busy=false;this.refreshDialog();}
    }
  }
  async handleDialog(event) {
    const button=event.target.closest('button');
    if(!button || this.busy || !this.request)return;
    if(button.dataset.clubId)return this.detail(button.dataset.clubId);
    const action=button.dataset.clubAction;
    if(!action)return;
    if(action==='retry')return this.open();
    if(action==='personal')return this.activate('');
    const id=this.currentId;
    const c=this.state.clubs.find(v=>v.id===id);
    const meta=this.catalog.find(v=>v.id===id);
    const job=this.request;
    const dp=this.app.dataPortabilityFeature;
    if(action==='download-mines'){
      try{if(c)await this.backupPrices(c);}catch(e){this.app.showError(e.message?.startsWith('个人设置')?e.message:'无法下载个人设置备份，请检查浏览器设置');}
      return;
    }
    if(action==='upload-mines'){this.node('clubPriceFile')?.click();return;}
    if(action==='bosses'){
      if(this.pending)return this.app.showInfo('请先清空本单，再查看新的 Club 折数');
      this.close();
      this.app.desk.open('boss',true);
      this.app.bossMemoryFeature.switchBossMemTab('club');
      return;
    }
    if(action==='prices'){
      this.close();
      this.app.desk.open('price',true);
      return;
    }
    if(action==='use')return this.activate(id);
    if(action==='check'){await this.checkUpdates(true,id);this.refreshDialog();return;}
    const label=button.textContent;
    this.busy=true;button.disabled=true;
    const version=this.revision;
    const stale=()=>job!==this.request || this.currentId!==id || this.revision!==version;
    try{
      if(action==='subscribe' || action==='once') {
        button.textContent='正在读取…';
        const book=c?.book || (meta?.legacy?null:await this.download(meta,job.signal));
        if(stale())return;
        if(action==='once') {
          const backup=book?ClubContract.backup(book):await dp.fetchJson(dp.getMemexRepoUrl(meta.legacy),'Club 资料读取失败',job);
          if(stale())return;
          this.close();
          if(!this.app._dataPortabilityOpen)this.app.desk.open('data',true);
          dp.switchDpTab('import');
          dp.acceptDraft(JSON.stringify(backup),'来自 '+(book?.label || meta.label)+' · 仅本次导入');
          return;
        }
        if(this.node('priceMemPanel').querySelector('[data-dirty="1"]'))throw Error('请先保存或取消未完成的单价编辑');
        this.commit(s=>{
          ClubContract.check(!s.clubs.some(x=>x.id===id),'已订阅，无需重复操作');
          s.clubs.push({id,mode:'live',token:clubToken(),book,digest:meta.digest,prices:{},bossDiscounts:{},lib:book.modules.priceLibraries?.activeLibraryId || ''});
          s.active=id;
        });
        this.status.set(id,'已是最新');
        this.close();this.renderStatus();
        this.app.showSuccess(this.pending?'已订阅，清空本单后启用':'已订阅 '+book.label+'，联网时自动更新');
        return;
      }
      if(!c)return;
      if(action==='cancel' || action==='remove'){
        const cancel=action==='cancel';
        if(!await this.confirm(cancel?'取消订阅后将停止更新，保留当前资料、个人价和折数，仍可离线使用。':
          '移除这份 Club 副本和其中的 '+Object.keys(c.prices).length+' 项个人价、'+Object.keys(c.bossDiscounts).length+' 项个人折数？个人库与历史订单会保留。此操作无法撤销。',
          {confirmText:cancel?'取消订阅':'移除副本'}))return;
        if(stale())throw Error('资料已变化，请重新核对');
      }
      this.commit(s=>{
        const x=s.clubs.find(z=>z.id===id);
        if(action==='remove') {
          s.clubs=s.clubs.filter(z=>z.id!==id);
          if(s.active===id)s.active='';
          return;
        }
        x.mode=action==='pause'?'paused':action==='cancel'?'saved':'live';x.token=clubToken();
      });
      this.status.delete(id);
      if(action==='resume')void this.checkUpdates(true,id);
      if(action==='remove')this.currentId='';
      this.app.showSuccess(({pause:'已暂停，继续使用本机资料',resume:'已恢复自动更新',cancel:'已取消订阅，保留本机副本',remove:'已移除副本'})[action]);
    }catch(e){
      if(job===this.request) {
        const error=this.node('clubError');
        error.textContent=e.message;error.hidden=false;
        error.scrollIntoView({block:'nearest'});
        button.textContent=label;button.disabled=false;this.busy=false;
      }
    }finally{
      if(job===this.request && this.busy){this.busy=false;this.refreshDialog();}
    }
  }
  activate(id) {
    try{
      if(this.node('priceMemPanel').querySelector('[data-dirty="1"]')||this.editor)throw Error('请先保存或取消正在编辑的单价');
      this.commit(s=>{s.active=id;});
      if(this.request)this.close();
      this.app.showInfo(this.pending?'已选择，清空本单后切换':id?'已切换 Club':'已切回我的库');
    }catch(e){this.app.showError(e.message);}
  }
  changeLibrary(id) {
    try{
      if(this.pending||this.editing)throw Error('请先完成当前订单或改价，再切换价格库');
      this.commit(s=>{s.clubs.find(c=>c.id===s.active).lib=id;});
      this.app.showSuccess('已切换价格库');
    }catch(e){const select=this.node('clubLibrary');if(select)select.value=this.applied?.selected||'';this.app.showInfo(e.message);}
  }
  // 与原价格编辑器共用同一张面板。官方资料从不经过个人库的保存、撤销和自动记价路径。
  showPrices(selecting=false) {
    this.category=selecting && this.app.currentMode===2?'礼物':'单价';
    this.limit=40;
    this.query='';
    this.filterMine=false;
    this.editor=null;
    this.applyOrWait();
    this.renderPrices();
  }
  leavePrices() {
    this.editor=null;
    this.applyOrWait();
    this.node('clubPriceView')?.replaceChildren();
  }
  renderPrices() {
    const view=this.node('clubPriceView');
    if(!view)return;
    const c=this.applied?.source;
    const sets=c?.book.modules.priceLibraries;
    view.hidden=!sets;
    view.parentElement.classList.toggle('cl-using',!!sets);
    if(!sets){view.replaceChildren();return;}
    if(this.app.desk?.current!=='price')return;
    const all=ClubContract.entries(c.book.modules);
    this.priceRows=all.filter(r=>r.library===c.lib);
    const opts=sets.libraries.map(l=>'<option value="'+this.esc(l.id)+'"'+(l.id===c.lib?' selected':'')+'>'+this.esc(l.name)+'</option>').join('');
    const buttons=['单价','区间','加价','礼物'].map(label=>'<button class="cl-tab" type="button" data-kind="'+label+
      '" aria-pressed="'+(this.category===label&&!this.filterMine)+'">'+label+' <span>'+this.priceRows.filter(r=>r.category===label).length+'</span></button>').join('');
    const n=Object.keys(c.prices).length;
    this.orphans=Object.entries(c.prices).filter(([,p])=>p.orphan);
    const head='<div class="cl-head"><strong>'+this.esc(c.book.label)+' · v'+c.book.revision+'</strong>'+
      this.action('manage','管理订阅','cl-link')+this.action('personal','我的库','cl-link')+'</div>';
    view.innerHTML=head+'<label class="cl-lib">价格库<select id="clubLibrary" aria-label="当前 Club 价格库">'+opts+'</select></label>'+
      '<div class="cl-tabs">'+buttons+'</div><div class="cl-search"><input type="search" class="pm-input" id="clubSearch" placeholder="搜名称、别名或拼音" aria-label="搜索 Club 价格" value="'+this.esc(this.query)+'">'+
      '<button type="button" data-club-action="mine" class="cl-tab" aria-pressed="'+this.filterMine+'">个人价 '+n+'</button></div>'+
      '<div id="clubRows"></div>';
    this.renderRows();
  }
  renderRows() {
    const c=this.applied?.source;
    const container=this.node('clubRows');
    if(!container || !c)return;
    const q=this.query.trim().toLowerCase();
    const matches=words=>!q || words.some(value=>String(value).toLowerCase().includes(q) ||
      PinyinKeyEngine.convert(value).includes(q) || PinyinKeyEngine.convert(value,true).includes(q));
    const itemButton=(action,i,label,style='')=>'<button type="button" class="cl-btn '+style+'" data-row="'+i+'" data-club-action="'+action+'">'+label+'</button>';
    let html='';
    if(this.filterMine && this.orphans.length){
      html+=this.small('已下架、停用或范围变化的个人价仅供核对，不参与计算。');
      this.orphans.forEach(([,p],i)=>{
        if(!matches([p.label,p.libraryName]))return;
        html+='<div class="cl-quote cl-stale"><span><strong>'+this.esc(p.label)+'</strong><small>'+this.esc(p.libraryName)+' · 旧个人价 '+this.esc(p.price)+' 元 / '+this.esc(p.unit)+'</small></span>'+
          itemButton('forget',i,'移除','cl-link')+'</div>';
      });
    }
    this.visibleRows=(this.filterMine?ClubContract.entries(c.book.modules):this.priceRows).filter(r=>{
      const p=c.prices[r.key];
      return (this.filterMine?p&&!p.orphan:this.category===r.category) && matches([r.label,...r.aliases]);
    });
    this.visibleRows.slice(0,this.limit).forEach((r,i)=>{
      const p=c.prices[r.key];
      const mine=p&&!p.orphan;
      const editing=this.editor===r.key;
      const canEdit=r.price!=null&&r.enabled;
      const canUse=r.library===c.lib && ['item','exact','gift'].includes(r.kind) && r.enabled;
      const unit=' 元 / '+r.unitText;
      const note=(this.filterMine?r.libraryName+' · ':'')+(r.enabled?'':'已停用 · ')+(r.price==null?'浮动金额':'官方 '+r.price+unit);
      const prices=(mine?'<b>我的 '+p.price+unit+'</b>':'')+'<small>'+this.esc(note)+'</small>';
      const title='<strong>'+this.esc(r.label)+'</strong>'+prices;
      const select=canUse&&!this.app.desk?.fromMenu;
      html+='<div class="cl-line"><div class="cl-quote">'+(select?itemButton('fill',i,title,'cl-fill'):'<span>'+title+'</span>')+
        '<div class="cl-edits">'+(canEdit?itemButton('edit',i,mine?'改个人价':'设个人价','cl-link'):'')+
        (mine?itemButton('restore',i,'恢复官方价','cl-link'):'')+'</div></div>';
      if(editing)html+=this.small('个人价会在以后的订单中优先使用。只改本单可直接手填单价。')+'<div class="cl-edit"><input id="clubNewPrice" class="pm-input" type="text" inputmode="decimal" maxlength="13" aria-label="我的价格（元）" value="'+this.esc(mine?p.price:r.price)+'">'+
        itemButton('save',i,'下一步','cl-primary')+itemButton('dismiss',i,'取消','cl-link')+'</div>';
      html+='</div>';
    });
    if(this.visibleRows.length>this.limit)html+=this.action('more','显示更多（余 '+(this.visibleRows.length-this.limit)+' 项）');
    if(!html)html=this.small(q?'没有匹配项目，试试缩短关键词':this.filterMine?'还没有个人价，选择报价旁的「设个人价」即可设置。':'这个库暂无'+this.category+'资料');
    container.innerHTML=html;
  }
  async handlePrice(e) {
    const button=e.target.closest('button');
    if(!button)return;
    const {kind,clubAction:action,row}=button.dataset;
    const a=this.app;
    if(this.editor && !['save','dismiss'].includes(action))return a.showInfo('请先完成或取消当前改价');
    if(kind || action==='mine') {
      if(kind)this.category=kind;
      this.filterMine=kind?false:!this.filterMine;
      this.limit=40;this.renderPrices();return;
    }
    if(action==='personal')return this.activate('');
    if(action==='manage')return this.open();
    if(action==='more'){this.limit+=40;this.renderRows();return;}
    if(action==='dismiss'){this.editor=null;this.applyOrWait();this.renderRows();return;}
    const c=this.applied?.source;
    const r=this.visibleRows[Number(row)];
    if(!c)return;
    if(action==='fill'&&r)return this.fill(r,c);
    if(this.pending) {
      this.editor=null;this.applyOrWait();this.renderPrices();
      return a.showInfo(this.pending?'清空本单后可修改新版个人价':'报价已更新，请重新核对');
    }
    if(action==='edit' && r){
      this.editor=r.key;this.renderRows();
      const input=this.node('clubNewPrice');
      input?.focus();input?.select();return;
    }
    if(!['save','restore','forget'].includes(action))return;
    const old=this.revision;
    let key,change,question,confirmText;
    try{
      if(action==='forget'){
        const [staleKey,p]=this.orphans[Number(row)];
        key=staleKey;question='移除「'+p.label+'」已停用的个人价？此操作无法撤销。';confirmText='移除';
      }else{
        if(!r || !r.enabled || r.price==null)return;
        key=r.key;
        const p=c.prices[key],unit=' 元 / '+r.unitText;
        question=c.book.label+' · '+r.libraryName+'\n'+r.label+'\nClub 官方价 '+r.price+unit+'\n';
        if(action==='save'){
          const value=this.node('clubNewPrice').value.trim();
          if(!/^\d+(?:\.\d{1,3})?$/.test(value))throw Error('请输入大于 0 的价格，最多 3 位小数');
          const price=ClubContract.money(Number(value));
          if(price===r.price)throw Error(p?'和官方价相同，可先取消再恢复官方价':'和官方价相同，无需设置个人价');
          change={since:ClubContract.priceIndex(c.book).get(key).since,meaning:r.meaning,label:r.label,unit:r.unitText,libraryName:r.libraryName,price};
          question+=(p&&!p.orphan?'原个人价 '+p.price+unit+'\n':'')+'拟设个人价 '+price+unit+
            '\n\n只在本机生效，不影响 Club 和其他人。官方调价后仍优先用个人价，可随时恢复。';
          confirmText='保存个人价';
        }else{
          if(!p || p.orphan)return;
          question+='我的价格 '+p.price+unit+'\n\n恢复后，价格将跟随 Club 更新。';confirmText='恢复官方价';
        }
        if(this.openOrder)question+='\n当前订单保留原报价，清空本单后生效。';
      }
      if(!await this.confirm(question,{confirmText}))return;
      if(this.revision!==old || c!==this.applied?.source)throw Error('Club 资料已更新，请重新核对');
      this.editor=null;
      this.commit(s=>{
        const prices=s.clubs.find(x=>x.id===c.id).prices;
        if(change)prices[key]=change;else delete prices[key];
      });
      this.renderPrices();
      a.showSuccess(this.pending?'已保存，清空本单后生效':change?'已设为我的价格':action==='restore'?'已恢复官方价':'已移除旧价格');
    }catch(e){a.showError(e.message);}
  }
  async fill(r,c) {
    const a=this.app;
    const gift=r.unit==='gift';
    const p=c.prices[r.key];
    const price=p&&!p.orphan?p.price:r.price;
    const mode=gift?2:1;
    const switching=a.currentMode!==mode;
    if(switching||this.openOrder) {
      const msg=(switching?'切换到'+(gift?'礼物':'单子')+'码单，':'')+'用「'+r.title+'」替换本单项目'+
        (price==null?'并手动填写金额':'并套用 '+price+' 元 / '+r.unitText)+(gift?'，按 1 个重新填写':'')+'？';
      if(!await this.confirm(msg))return;
    }
    if(this.applied?.source!==c)return a.showInfo('价格有变化，请重新选择');
    if(switching)a.modeFlowFeature.switchMode(mode);
    if(gift){
      a.priceQuickPickFeature.resetGiftState({hideSuggestions:true});
      const set=(k,v)=>a.inputFlowFeature.setInputValue(k,v,{emitInput:true,source:'giftMemory'});
      for(const k of ['type','giftQuantity','autoUnitPrice','totalPrice'])set(k,'');
      set('type',r.title);
      if(price!=null)a.priceQuickPickFeature.applyGiftPriceSuggestion(price,r.title);
    }else{
      a.priceQuickPickFeature.applyPriceMemoryRecord(r.key,{serviceType:r.title,settleType:r.unit,unitPrice:price});
    }
    a.orderFlow.syncGenerationReadiness();a.desk.close(false);
    if(gift)a.desk.focus(price==null?'totalPrice':'giftQuantity');
    a.showSuccess('已填入本单，请核对数量和总价');
  }
}
function structuredClubCopy(value){return JSON.parse(JSON.stringify(value));}
function clubToken(){
  const b=new Uint32Array(3);
  crypto.getRandomValues(b);
  return Array.from(b).join('-');
}
