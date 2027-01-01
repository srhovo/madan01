'use strict';
// 在内存里测试预演页的只读重试。所有数据都是本地样例，不访问正式服务或管理接口。
const assert=require('node:assert/strict');
const fs=require('node:fs');
const fixture=require('./club-fixture.cjs');
const build=require('../tools/build-club-service.cjs');
const create=Function('document','navigator','fetch','setTimeout','clearTimeout',
  build.shared()+'\n'+fs.readFileSync('src/club/demo.js','utf8')+'\nreturn ClubRemote;');
function environment(queue,{online=true}={}){
  const calls=[],display={textContent:''},nav={onLine:online};
  const fetch=async(url,init)=>{
    assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');
    assert.equal(init.referrerPolicy,'no-referrer');assert(!init.body);
    const prefix='https://madan01-clubs.ovosrh.workers.dev/v1/';
    assert.ok(url.startsWith(prefix));
    calls.push([url.slice(prefix.length),display.textContent]);
    assert(queue.length,'不应出现额外请求');
    const entry=queue.shift();
    if(entry==='timeout'){
      assert.equal(init.signal.aborted,true);
      throw new DOMException('test-only','AbortError');
    }
    if(entry==='fail')throw new TypeError('network');
    if(typeof entry==='number')return new Response(null,{status:entry});
    return typeof entry==='string'?new Response(entry):Response.json(entry);
  };
  const remote=create({getElementById:id=>{assert.equal(id,'version');return display;}},nav,fetch,
    (abort,ms)=>{assert(ms>0&&ms<=12000);if(queue[0]==='timeout')abort();return 1;},()=>{});
  return {calls,nav,query:(op,id,params)=>remote.call({op,id,...params})};
}
async function main(){
  const {prepareBook}=await build.logic();
  const C=Function(build.shared()+';return ClubContract')();
  const book=(n,price)=>prepareBook({id:'demo',revision:n-1,label:'样例'},C.publicModules(fixture(price)),'2026-12-31T00:00:00.000Z');
  const a=await book(1,100),b=await book(2,110);
  const list=m=>({schema:1,clubs:[m.meta]});
  const trial=environment(['timeout',list(a),503,a.body]);
  assert.equal((await trial.query('list')).clubs.length,1);
  assert.equal((await trial.query('get','demo')).book.revision,1);
  assert.deepEqual(trial.calls.map(x=>x[0]),['clubs','clubs','books/demo/1.json','books/demo/1.json']);
  assert.match(trial.calls[1][1],/重试/);
  assert.match(trial.calls[3][1],/重试/);
  const lost=environment(['fail','fail',list(a)]);
  assert.equal((await lost.query('list')).offline,true);assert.equal(lost.calls.length,2);
  assert.equal((await lost.query('list')).clubs.length,1);
  const offline=environment([],{online:false});
  assert.equal((await offline.query('list')).offline,true);
  await offline.query('create','local',{label:'本地预演'});
  assert.equal((await offline.query('list')).clubs[0].id,'local');
  assert.equal(offline.calls.length,0);
  const invalid=environment([list(a),a.body.replace('样例','错误')]);
  await invalid.query('list');
  await assert.rejects(invalid.query('get','demo'),/校验失败/);
  assert.equal(invalid.calls.length,2);
  const changed=environment([list(a),404,list(b),b.body]);
  await changed.query('list');
  await changed.query('create','local',{label:'本机新增'});
  await assert.rejects(changed.query('get','demo'),/版本已变化/);
  assert.equal((await changed.query('list')).clubs.length,2);
  assert.equal((await changed.query('get','demo')).book.revision,2);
  assert.equal((await changed.query('get','local')).club.label,'本机新增');
  assert.equal(changed.calls.length,4);
  console.log('PASS 预演 GET 超时、5xx、断网、重试上限、摘要失败、版本切换与本机草稿保留');
}
main().catch(e=>{console.error(e.name,e.message.slice(0,200));process.exitCode=1;});
