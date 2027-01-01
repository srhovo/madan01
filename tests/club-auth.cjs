'use strict';
// 只在内存产生一次性测试身份，验证打包后的入口、Access 接入、跨域和撤权。不会连接真实登录服务。
const assert=require('node:assert/strict');
const {database}=require('./club-db.cjs');
const {service}=require('../tools/build-club-service.cjs');
async function run(){
 const {generateKeyPair,exportJWK,SignJWT}=await import('jose');
 const {binding,db}=database();
 const orig=globalThis.fetch;
 const base='https://admin.invalid',issuer='https://qa-club.cloudflareaccess.com',audience='test-audience';
 const owner='qa-owner@example.invalid',member='qa-member@example.invalid';
 const env={DB:binding,TEAM_DOMAIN:new URL(issuer).host,ACCESS_AUD:audience,OWNER_EMAIL:owner};
 let reads=0;
 try{
   const {publicKey,privateKey}=await generateKeyPair('RS256');
   const jwk={...await exportJWK(publicKey),kid:'test',alg:'RS256',use:'sig'};
   globalThis.fetch=async url=>{
     assert.equal(String(url),issuer+'/cdn-cgi/access/certs');reads++;
     return Response.json({keys:[jwk]});
   };
   const worker=(await import('data:text/javascript;base64,'+Buffer.from(service()).toString('base64'))).default;
   const identity=(email,aud=audience,type='app',expiry='10m')=>new SignJWT({type,email})
    .setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer(issuer).setAudience(aud)
    .setIssuedAt().setSubject('qa-user').setExpirationTime(expiry).sign(privateKey);
   const request=(jwt,data,opt={})=>{
     const headers={Origin:base,'Content-Type':'application/json','X-Club-Editor':'1',...opt.headers};
     if(jwt)headers['Cf-Access-Jwt-Assertion']=jwt;
     const req=new Request(base+(data?'/api':'/'),{headers,...(data?{method:'POST',body:JSON.stringify(data)}:{})});
     return worker.fetch(req,opt.env||env);
   };
   const list={op:'list'};
   assert.equal((await request(null,null,{env:{DB:binding}})).status,503);
   assert.equal((await request(null,list,{headers:{'Cf-Access-Authenticated-User-Email':owner}})).status,401);
   assert.equal(reads,0);
   const boss=await identity(owner),editor=await identity(member);
   for(const token of [await identity(owner,'other'),await identity(owner,audience,'service'),await identity(owner,audience,'app','-1h')]){
     assert.equal((await request(token,list)).status,401);
   }
   const page=await request(boss);
   assert.equal(page.status,200);
   assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'/);
   assert.equal(page.headers.get('Cache-Control'),'private, no-store');
   const markup=await page.text();
   assert.ok(!markup.includes(owner)&&!markup.includes(boss)&&!markup.includes('workers.dev'));
   assert.equal((await request(boss,list,{headers:{Origin:'https://other.invalid'}})).status,403);
   assert.equal((await request(boss,list,{headers:{'X-Club-Editor':'0'}})).status,403);
   assert.equal((await request(boss,list,{headers:{'Content-Type':'text/plain'}})).status,403);
   const post=async(token,data,status=200)=>{
     const response=await request(token,data);
     assert.equal(response.status,status,data.op+' '+status);
     assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
     return response.json();
   };
   await post(editor,list,403);
   for(const id of ['sun','moon'])await post(boss,{op:'create',id,label:id});
   await post(boss,{op:'grant',id:'sun',member});
   const mine=await post(editor,{op:'list',email:owner,root:true});
   assert.deepEqual(mine.clubs.map(x=>x.id),['sun']);assert.equal(mine.root,false);
   await post(editor,{op:'get',id:'moon'},403);
   await post(editor,{op:'grant',id:'sun',member:owner},403);
   await post(boss,{op:'revoke',id:'sun',member});
   await post(editor,{op:'get',id:'sun'},403);
   const denied=await request(editor);
   assert.equal(denied.status,403);
   assert.equal(denied.headers.get('Cache-Control'),'private, no-store');
   const message=await denied.text();
   assert.match(message,/退出并切换邮箱/);
   assert(!message.includes('id="editor"')&&!message.includes(member)&&!message.includes(owner));
   assert.ok(reads>=1);
   console.log('PASS 后台实际构建入口。未启用关闭、Access 测试身份、同源校验、越权拒绝、即时撤权');
 }finally{db.close();globalThis.fetch=orig;}
}
run().catch(e=>{console.error('FAIL',e.name,String(e.message).slice(0,170));process.exitCode=1;});
