// 只供 GitHub 验收页预演。只读请求指向公开服务；新建、授权、编辑和回退全部在本页内存中演示。
const ClubRemote=(()=>{
  const clubs=new Map();
  let initialized=false;
  const clone=x=>JSON.parse(JSON.stringify(x));
  async function publicRead(path,digest){
    const con=new AbortController();
    const timeout=setTimeout(()=>con.abort(),7000);
    try{
      const r=await fetch('https://madan01-clubs.ovosrh.workers.dev/v1/'+path,{
        credentials:'omit',signal:con.signal,referrerPolicy:'no-referrer',redirect:'error',cache:'no-cache'
      });
      if(!r.ok)throw Error('暂时无法读取公开资料');
      const bytes=await r.arrayBuffer();
      if(digest){
        const buffer=await crypto.subtle.digest('SHA-256',bytes);
        const hash=Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
        if(hash!==digest)throw Error('资料校验失败');
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    }finally{clearTimeout(timeout);}
  }
  async function init(){
    if(initialized)return;
    const {clubs:items}=await publicRead('clubs');
    for(const item of items){
      if(!ClubContract.validId(item.id)||!Number.isSafeInteger(item.revision)||!/^[0-9a-f]{64}$/.test(item.digest))continue;
      const club={id:item.id,revision:item.revision,label:item.label,enabled:1};
      clubs.set(item.id,{club,versions:[],members:[],remote:item});
    }
    initialized=true;
  }
  async function run(d){
    const check=ClubContract.check;
    if(d.op==='list'){
      try{await init();}catch{if(!clubs.size)return {clubs:[],root:true,offline:true};}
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
      check(book.clubId===d.id&&book.revision===m.revision,'版本不匹配，请刷新');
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
    versions.unshift({book,restored_from:d.revision||null});
    return {meta:{revision:book.revision}};
  }
  return {demo:true,call:async d=>clone(await run(clone(d)))};
})();
