export const qa=new URLSearchParams(location.search).get('qa')==='1';
export const requestHeaders={'Content-Type':'application/json','X-Friend-Space':qa?'qa':'main'};
export async function api<T>(url:string,method='GET',body?:unknown):Promise<T>{
  const response=await fetch(url,{method,headers:requestHeaders,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(typeof value.error==='string'?value.error:'暂时没有接上，请稍后重试。');
  return value as T;
}
export const errorText=(value:unknown)=>value instanceof Error?value.message:'这次未能完成，请重试。';
