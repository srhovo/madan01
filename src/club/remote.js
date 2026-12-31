const ClubRemote={
  demo:false,
  async call(data){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),20000);
    let response;
    try {
      response=await fetch('/api',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Club-Editor':'1'},body:JSON.stringify(data),signal:controller.signal});
    }catch{throw Error('网络或登录异常。请保留当前页面，重新连接并核对版本后再操作。');}
    finally{clearTimeout(timer);}
    if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('登录状态已变化，请重新登录。');
    const value=await response.json();
    if(!response.ok)throw Error(value.error||'操作失败，请稍后重试');
    return value;
  }
};
