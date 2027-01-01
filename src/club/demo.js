// 只供 GitHub 验收页预演。只读请求指向公开服务；新建、授权、编辑和回退全部在本页内存中演示。
const ClubRemote=(()=>{
  const clubs=new Map();
  let initialized=false;
  const clone=x=>JSON.parse(JSON.stringify(x));
  // 重试只发生在预演公开 GET。没有写入、登录或角色变更请求，校验失败也不会换源。
  const version=document.getElementById('version');
  version.textContent='本机预演 · 正在连接公开资料…';
  async function publicRead(path,digest){
    const previous=version.textContent;
    const what=digest?'Club 资料':'Club 清单';
    try{
      for(let attempt=0;attempt<2;attempt++){
        if(!navigator.onLine)throw Error('当前离线，请联网后重新加载');
        version.textContent=attempt?'连接较慢，正在重试'+what+'…':'正在读取'+what+'…';
        const con=new AbortController();
        const timer=setTimeout(()=>con.abort(),12000);
        let bytes;
        try{
          const r=await fetch('https://madan01-clubs.ovosrh.workers.dev/v1/'+path,{
            method:'GET',credentials:'omit',signal:con.signal,referrerPolicy:'no-referrer',redirect:'error',
            cache:digest?'default':'no-cache'
          });
          if(r.status>=500&&attempt===0)continue;
          if(!r.ok){
            if(r.status===404&&digest){
              // 读取清单后管理员可能刚刚发了新版。下次只重新获取尚未载入的公开资料。
              initialized=false;
              throw Error('公开版本已变化，请重新加载最新清单');
            }
            throw Error('暂时无法读取公开资料，请稍后重试');
          }
          if(Number(r.headers.get('Content-Length'))>ClubContract.maxBytes)throw Error('文件过大，已停止读取');
          bytes=await r.arrayBuffer();
        }catch(e){
          if(!(e instanceof TypeError)&&e.name!=='AbortError')throw e;
          if(attempt===0&&navigator.onLine)continue;
          throw Error('连接失败，请检查网络后重新加载');
        }finally{clearTimeout(timer);}
        if(bytes.byteLength>ClubContract.maxBytes)throw Error('文件过大，已停止读取');
        if(digest){
          const buffer=await crypto.subtle.digest('SHA-256',bytes);
          const hash=Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
          if(hash!==digest)throw Error('资料校验失败，请重新加载');
        }
        return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      }
    }finally{version.textContent=previous;}
  }
  async function init(){
    if(initialized)return;
    const {schema,clubs:items}=await publicRead('clubs');
    ClubContract.check(schema===1&&Array.isArray(items),'清单格式不兼容');
    // 仅替换还没打开的远程条目，保留本次预演已创建和编辑的 Club。
    for(const [id,c] of clubs)if(c.remote)clubs.delete(id);
    for(const item of items){
      if(clubs.has(item.id))continue;
      if(!ClubContract.validId(item.id)||!Number.isSafeInteger(item.revision)||!/^[0-9a-f]{64}$/.test(item.digest))continue;
      const club={id:item.id,revision:item.revision,label:item.label,enabled:1};
      clubs.set(item.id,{club,versions:[],members:[],remote:item});
    }
    initialized=true;
  }
  async function run(d){
    const check=ClubContract.check;
    if(d.op==='list'){
      try{if(!clubs.size||navigator.onLine)await init();}catch{if(!clubs.size)return {clubs:[],root:true,offline:true};}
      return {clubs:Array.from(clubs.values(),v=>v.club),root:true};
    }
    if(d.op==='create'){
      check(ClubContract.validId(d.id)&&d.label?.trim(),'请核对名称与标识');
      check(!clubs.has(d.id)&&!Array.from(clubs.values()).some(x=>x.club.label===d.label),'名称或标识已存在');
      clubs.set(d.id,{club:{id:d.id,label:d.label,revision:0,enabled:1},versions:[],members:[]});return {id:d.id};
    }
    const c=clubs.get(d.id);
    check(c,'请选择 Club');
    const {club,versions}=c;
    if(c.remote){
      const m=c.remote;
      const book=await publicRead('books/'+m.id+'/'+m.revision+'.json',m.digest);
      check(book.schema===1&&book.clubId===d.id&&book.label===m.label&&book.revision===m.revision,'版本不匹配，请刷新');
      const modules=ClubContract.publicModules(book.modules);
      check(JSON.stringify(modules)===JSON.stringify(book.modules),'资料含不支持的字段');
      validateClubRules(modules);
      versions.push({book,restored_from:null});c.remote=null;
    }
    if(d.op==='get')return {club,book:versions[0]?.book||null,members:c.members,history:versions.map(v=>({
      revision:v.book.revision,published_at:v.book.publishedAt,restored_from:v.restored_from
    }))};
    if(d.op==='grant'){
      check(!c.members.includes(d.member),'此邮箱已有授权');c.members.push(d.member);return {ok:true};
    }
    if(d.op==='revoke'){c.members=c.members.filter(x=>x!==d.member);return {ok:true};}
    if(d.op==='visibility'){club.enabled=Number(d.enabled);return {ok:true};}
    if(d.op==='inspect')return {book:versions.find(v=>v.book.revision===d.revision).book};
    check(d.op==='publish'||d.op==='rollback','操作无效');
    check(d.base===club.revision&&club.enabled,'请检查上架状态与最新版本');
    const raw=d.op==='rollback'?versions.find(v=>v.book.revision===d.revision).book.modules:d.modules;
    const modules=ClubContract.publicModules(raw);
    validateClubRules(modules);
    const book={schema:1,label:club.label,clubId:club.id,publishedAt:new Date().toISOString(),revision:++club.revision,modules};
    if(modules.priceLibraries)book.priceSince=ClubContract.priceVersions(book,versions[0]?.book);
    if(modules.bossMemory)book.bossSince=ClubContract.bossVersions(book,versions[0]?.book);
    versions.unshift({book,restored_from:d.revision||null});
    return {meta:{revision:book.revision}};
  }
  return {demo:true,call:async d=>clone(await run(clone(d)))};
})();
