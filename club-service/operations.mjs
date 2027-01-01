// 由 tools/build-club-service.cjs 在本模块前插入与用户页面相同的规则引擎和公开格式。
// 身份仅取自 Access 验证结果。请求中永远不接受“我的权限”“我是某邮箱”等身份字段。
class PublicError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
function expect(ok,message,status){if(!ok)throw new PublicError(message,status);}
function emailKey(input){
  const key=String(input||'').trim().toLowerCase();
  expect(key.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(key),'请填写有效的管理员邮箱');
  return key;
}
const encoder=new TextEncoder();
export async function prepareBook(club,modules,now,previous=null){
  let filtered;
  try{
    filtered=ClubContract.publicModules(modules);
    // 后台先在本地剔除所有未获准字段，服务端再核对，拒绝夹带订单、锁定值和额外私有字段。
    expect(JSON.stringify(filtered)===JSON.stringify(modules),'仅可提交预览中勾选的公开资料');
    validateClubRules(filtered);
  }catch(e){throw new PublicError(e instanceof TypeError?'请检查资料格式':e.message);}
  const book={schema:1,clubId:club.id,label:club.label,revision:club.revision+1,publishedAt:now,modules:filtered};
  if(book.modules.priceLibraries)book.priceSince=ClubContract.priceVersions(book,previous);
  if(book.modules.bossMemory)book.bossSince=ClubContract.bossVersions(book,previous);
  const body=JSON.stringify(book);
  const bytes=encoder.encode(body);
  expect(bytes.length<=ClubContract.maxBytes,'单个版本超过 1 MB，请精简资料');
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  const meta={id:book.clubId,label:book.label,revision:book.revision,publishedAt:book.publishedAt,digest,
    counts:ClubContract.counts(filtered),libraries:(filtered.priceLibraries?.libraries||[]).map(({id,name})=>({id,name}))};
  return {meta,body};
}
export async function executeAdmin(db,owner,verifiedEmail,input){
  const email=emailKey(verifiedEmail),root=email===emailKey(owner);
  const sql=(query,...values)=>values.length?db.prepare(query).bind(...values):db.prepare(query);
  const now=new Date().toISOString();
  const {op,id}=input;
  const allowed='(?=1 OR EXISTS (SELECT 1 FROM grants g WHERE g.club=c.id AND g.email=?))';
  const permission=[Number(root),email];
  const deny='你没有这个 Club 的管理权限，请联系下雪授权';
  if(op==='list'){
    const rows=await sql('SELECT c.id,c.label,c.revision,c.enabled FROM clubs c WHERE '+allowed+' ORDER BY c.id',...permission).all();
    expect(root||rows.results.length,deny,403);
    return {root,email,clubs:rows.results};
  }
  expect(ClubContract.validId(id),'Club 标识需为 2 至 48 位小写英文、数字、短横线或下划线，以字母开头');
  if(op==='create'){
    expect(root,deny,403);
    const label=typeof input.label==='string'?input.label.trim():'';
    expect(label && label.length<=40&&!/[\u0000-\u001f\u007f]/.test(label),'请填写 1 至 40 字的名称');
    const result=await sql('INSERT OR IGNORE INTO clubs(id,label,created_at) SELECT ?,?,? WHERE (SELECT count(*) FROM clubs)<60 AND NOT EXISTS(SELECT 1 FROM clubs WHERE label=?)',id,label,now,label).run();
    expect(result.meta.changes===1,'Club 名称或标识已占用，或已到候选环境数量上限',409);
    return {id};
  }
  const c=await sql('SELECT c.* FROM clubs c WHERE c.id=? AND '+allowed,id,...permission).first();
  expect(c,deny,403);
  if(op==='grant'||op==='revoke'){
    expect(root,'只有总管理员能调整授权',403);
    const member=emailKey(input.member);
    expect(member!==email,'总管理员已经可以管理全部 Club');
    const result=await (op==='grant'
      ?sql('INSERT OR IGNORE INTO grants(club,email,granted_at) VALUES(?,?,?)',id,member,now)
      :sql('DELETE FROM grants WHERE club=? AND email=?',id,member)).run();
    expect(result.meta.changes===1,op==='grant'?'此邮箱已获得授权':'授权已不存在',409);
    return {ok:true};
  }
  if(op==='visibility'){
    expect(root,'只有总管理员可以上架或下架 Club',403);
    expect(typeof input.enabled==='boolean','状态不正确');
    const res=await sql('UPDATE clubs SET enabled=? WHERE id=? AND revision=? AND enabled<>?',Number(input.enabled),id,input.base,Number(input.enabled)).run();
    expect(res.meta.changes===1,'资料或上架状态已经变化，请刷新核对',409);
    return {ok:true};
  }
  const read=async revision=>{
    const row=await sql('SELECT b.body FROM books b JOIN clubs c ON c.id=b.club WHERE b.club=? AND b.revision=? AND '+allowed,id,revision,...permission).first();
    expect(row,'版本不存在或已失去访问权限',404);
    return JSON.parse(row.body);
  };
  if(op==='get'){
    const book=c.revision?await read(c.revision):null;
    const history=(await sql('SELECT revision,published_at,restored_from FROM books WHERE club=? ORDER BY revision DESC LIMIT 50',id).all()).results;
    const members=root?(await sql('SELECT email FROM grants WHERE club=? ORDER BY email',id).all()).results.map(x=>x.email):[];
    return {club:c,book,history,members};
  }
  if(op==='inspect'){
    expect(Number.isSafeInteger(input.revision)&&input.revision>0,'无效版本');
    return {book:await read(input.revision)};
  }
  expect(op==='publish'||op==='rollback','不支持此操作');
  expect(c.enabled===1,'该 Club 已下架，请先联系总管理员重新上架',409);
  expect(input.base===c.revision,'已有新版本发布，请保留草稿并刷新核对',409);
  let modules=input.modules,restored=null;
  if(op==='rollback'){
    restored=input.revision;
    expect(Number.isSafeInteger(restored)&&restored>=1&&restored<c.revision,'请选择此前发布过的版本');
    modules=(await read(restored)).modules;
  }
  const previous=c.revision?await read(c.revision):null;
  const {body,meta}=await prepareBook(c,modules,now,previous);
  if(previous)expect(JSON.stringify(previous.modules)!==JSON.stringify(modules),'内容与当前版本一致，无需重复发布',409);
  // 单条写入再次验证会员关系、上架状态和旧版本，消除预览时授权有效、发布时已撤销的间隙。
  const result=await sql('INSERT INTO books(club,revision,body,meta,published_at,actor,restored_from) SELECT c.id,c.revision+1,?,?,?,?,? FROM clubs c WHERE c.id=? AND c.revision=? AND c.enabled=1 AND '+allowed,
    body,JSON.stringify(meta),now,email,restored,id,input.base,...permission).run();
  expect(result.meta.changes>0,'版本或权限已变化，请刷新后核对',409);
  return {meta};
}
