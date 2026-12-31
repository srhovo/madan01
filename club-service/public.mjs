// 公开服务只读，不解析 Cookie、登录信息或请求正文。管理站不和它共用域名、路由或 CORS。
const headers = {
  'Content-Type':'application/json; charset=utf-8',
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers':'If-None-Match',
  'Access-Control-Expose-Headers':'ETag',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Cache-Control':'no-store'
};
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    const respond=(body,status=200,extra={})=>new Response(request.method==='HEAD'?null:body,{status,headers:{...headers,...extra}});
    if(request.method==='OPTIONS')return respond(null,204);
    if(!['GET','HEAD'].includes(request.method))return respond('{}',405,{Allow:'GET, HEAD, OPTIONS'});
    try{
      let body,etag;
      if(path==='/v1/clubs'){
        const {results}=await env.DB.prepare(
          'SELECT b.meta FROM clubs c JOIN books b ON b.club=c.id AND b.revision=c.revision WHERE c.enabled=1 ORDER BY c.id'
        ).all();
        const clubs=results.map(row=>JSON.parse(row.meta));
        body=JSON.stringify({schema:1,clubs});
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));
        etag='"'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')+'"';
      }else{
        const match=path.match(/^\/v1\/books\/([a-z][a-z0-9_-]{1,47})\/([1-9]\d{0,8})\.json$/);
        if(!match)return respond('{}',404);
        const row=await env.DB.prepare(
          'SELECT b.body,b.meta FROM books b JOIN clubs c ON c.id=b.club WHERE c.enabled=1 AND b.club=? AND b.revision=? AND b.revision=c.revision'
        ).bind(match[1],Number(match[2])).first();
        if(!row)return respond('{}',404);
        etag='"'+JSON.parse(row.meta).digest+'"';
        body=row.body;
      }
      const cache={'Cache-Control':path==='/v1/clubs'?'public, no-cache, must-revalidate':'public, max-age=86400, immutable',ETag:etag};
      if(request.headers.get('If-None-Match')===etag)return respond(null,304,cache);
      return respond(body,200,cache);
    }catch{return respond('{"error":"暂时无法读取 Club 资料"}',503);}
  }
};
