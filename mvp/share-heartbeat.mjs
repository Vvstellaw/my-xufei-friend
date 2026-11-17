// SSH keepalives do not count as HTTP tunnel activity. Probe the actual public
// HTTP path without admitting a visitor or calling the model.
export function startShareHeartbeat({getOrigin,fetcher=fetch,intervalMs=60000,timeoutMs=10000,onResult=()=>{}}){
  let stopped=false,busy=false,controller=null;
  const probe=async()=>{
    const origin=getOrigin();if(stopped||busy||!origin)return;
    busy=true;controller=new AbortController();const started=Date.now(),timer=setTimeout(()=>controller?.abort(),timeoutMs);
    try{
      const response=await fetcher(origin+'/_share/live',{redirect:'manual',signal:controller.signal,headers:{'User-Agent':'XufeiFriend-Share-Heartbeat/1'}});
      const value=await response.json().catch(()=>null);
      const ok=response.status===200&&value?.service==='xufei-friend-share'&&value?.status==='ok';
      if(!stopped)await onResult({at:new Date().toISOString(),origin,ok,http_status:response.status,ms:Date.now()-started});
    }catch{if(!stopped)await onResult({at:new Date().toISOString(),origin,ok:false,http_status:null,ms:Date.now()-started});}
    finally{clearTimeout(timer);controller=null;busy=false;}
  };
  const timer=setInterval(()=>{void probe().catch(()=>{});},intervalMs);
  return {probe,stop(){stopped=true;clearInterval(timer);controller?.abort();}};
}
