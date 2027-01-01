import {createRemoteJWKSet,jwtVerify} from 'jose';

// 未配置 Access 时关闭管理服务。浏览器没有管理密钥，且不接受来自其他源的写操作。
const registry=new Map();
export async function verifyIdentity(request,env){
  const team=env.TEAM_DOMAIN, audience=env.ACCESS_AUD;
  expect(env.OWNER_EMAIL && /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) && audience,
    '验收后台尚未启用登录',503);
  const jwt=request.headers.get('Cf-Access-Jwt-Assertion');
  expect(jwt,'请先通过 Cloudflare Access 登录',401);
  const issuer='https://'+team;
  if(!registry.has(issuer))registry.set(issuer,createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs')));
  try{
    const {payload}=await jwtVerify(jwt,registry.get(issuer),{
      algorithms:['RS256'],issuer,audience,requiredClaims:['exp','sub','email','iat']
    });
    expect(payload.type==='app','请使用个人登录身份',401);
    return emailKey(payload.email);
  }catch{throw new PublicError('登录已过期，请重新登录',401);}
}
const headers={
  'Cache-Control':'private, no-store',
  'X-Frame-Options':'DENY',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':ADMIN_POLICY
};
export default {
  async fetch(request,env){
    const json=(data,status=200)=>Response.json(data,{status,headers});
    try{
      const url=new URL(request.url);
      const email=await verifyIdentity(request,env);
      if(url.pathname==='/' && request.method==='GET'){
        await executeAdmin(env.DB,env.OWNER_EMAIL,email,{op:'list'});
        return new Response(ADMIN_PAGE,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
      }
      expect(url.pathname==='/api'&&request.method==='POST','请求路径不正确',404);
      expect(request.headers.get('Origin')===url.origin && request.headers.get('X-Club-Editor')==='1'
        && request.headers.get('Content-Type')?.split(';')[0]==='application/json','请在管理站内操作',403);
      const max=ClubContract.maxBytes+2048;
      expect(Number(request.headers.get('Content-Length'))<=max,'提交内容过大',413);
      const raw=await request.arrayBuffer();
      expect(raw.byteLength<=max,'提交内容过大',413);
      let action;
      try{action=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{}
      expect(action&&typeof action.op==='string','请求格式无效');
      const result=await executeAdmin(env.DB,env.OWNER_EMAIL,email,action);
      return json(result);
    }catch(e){
      if(e instanceof PublicError && e.status===403 && request.method==='GET' && new URL(request.url).pathname==='/'){
        return new Response(DENIED_PAGE,{status:403,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
      }
      if(e instanceof PublicError)return json({error:e.message},e.status);
      return json({error:'未能确认操作结果，请保留草稿并重新检查当前版本'},503);
    }
  }
};
