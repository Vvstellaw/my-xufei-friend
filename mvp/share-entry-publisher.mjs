export function createEntryPublisher(config,{fetcher=fetch}={}){
  if(!config||!/^https:\/\/[a-z0-9.-]+\.chatgpt\.site$/.test(config.origin)||!/^[a-f0-9]{64}$/.test(config.key||''))throw new Error('固定入口配置无效');
  return async origin=>{
    const response=await fetcher(config.origin+'/_bridge/route',{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json',...(config.serviceToken?{'OAI-Sites-Authorization':'Bearer '+config.serviceToken}:{})},body:JSON.stringify({origin,at:Date.now()}),signal:AbortSignal.timeout(15000)});
    if(!response.ok||(await response.json()).ok!==true)throw new Error('未能更新固定入口的后端地址');
  };
}
