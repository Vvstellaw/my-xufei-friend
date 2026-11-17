import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';

export async function startStyleWorker(root){
  const bundled=path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
  const python=process.env.XUFEI_PYTHON||(existsSync(bundled)?bundled:'python');
  const child=spawn(python,['-u',path.join(root,'scripts/serve_style_reference.py')],{
    cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONUTF8:'1'},
  });
  const pending=new Map();
  let closed=false,readyResolve,readyReject;
  const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject;});
  const startupTimer=setTimeout(()=>fail(new Error('本地风格检索启动超时')),45000);
  function fail(error){
    if(closed)return;
    closed=true;clearTimeout(startupTimer);readyReject(error);
    for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(error);}
    pending.clear();child.kill();
  }
  // Model libraries may log startup diagnostics; never forward them into HTTP or chat logs.
  child.stderr.resume();
  child.on('error',()=>fail(new Error('无法启动本地风格检索，请检查Python运行环境')));
  child.on('exit',()=>fail(new Error('本地风格检索已停止，请重启聊天服务')));
  child.stdin.on('error',()=>fail(new Error('本地风格检索连接中断')));
  createInterface({input:child.stdout}).on('line',line=>{
    try{
      const result=JSON.parse(line);
      if('ready' in result){
        if(!result.ready)return fail(new Error('本地风格索引不可用，请检查冻结资料和模型缓存'));
        clearTimeout(startupTimer);readyResolve();return;
      }
      const entry=pending.get(result.id);if(!entry)return;
      pending.delete(result.id);clearTimeout(entry.timer);
      if(result.error)entry.reject(new Error('这次未能读取风格参考，请重试。'));
      else entry.resolve(result.reference);
    }catch{fail(new Error('本地风格检索返回格式错误'));}
  });
  await ready;
  return {
    available:()=>!closed,
    search(messages,signal){
      if(closed)return Promise.reject(new Error('本地风格检索已停止，请重启聊天服务'));
      if(signal?.aborted)return Promise.reject(new DOMException('Aborted','AbortError'));
      return new Promise((resolve,reject)=>{
        const id=randomUUID();
        const cleanup=()=>signal?.removeEventListener('abort',cancel);
        const cancel=()=>{
          const entry=pending.get(id);if(!entry)return;
          clearTimeout(entry.timer);pending.delete(id);cleanup();reject(new DOMException('Aborted','AbortError'));
        };
        pending.set(id,{resolve:value=>{cleanup();resolve(value);},reject:error=>{cleanup();reject(error);},
          timer:setTimeout(()=>{pending.delete(id);cleanup();reject(new Error('本地风格检索超时，请重试。'));},20000)});
        signal?.addEventListener('abort',cancel,{once:true});
        child.stdin.write(JSON.stringify({id,messages})+'\n');
      });
    },
    close(){fail(new Error('聊天服务已停止'));},
  };
}
