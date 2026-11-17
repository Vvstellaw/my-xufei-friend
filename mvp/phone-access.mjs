import {randomBytes} from 'node:crypto';
const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(item=>item.trim().split('=')));
export function createPhoneAccess({host,port,clock=Date.now}){
  const invites=new Map(),devices=new Map();let ready=false;
  const clean=()=>{for(const map of [invites,devices])for(const [token,value] of map)if(value.expires<=clock())map.delete(token);};
  const deny=(req,res)=>{
    const api=req.url.startsWith('/api/');
    res.writeHead(403,{'Content-Type':api?'application/json; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"});
    res.end(api?JSON.stringify({error:'请使用电脑上生成的手机内测链接重新配对。'}):'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>手机内测配对</title><body style="background:#f7f5ef;color:#365b49;font-family:system-ui;padding:50px 26px;line-height:2"><h2>先和电脑配对</h2><p>请在电脑网页的「设置」中生成手机内测链接，再用手机打开。</p><p>手机与电脑需要连接同一个 Wi-Fi。链接有效30分钟，仅用于首次配对；电脑服务重启后需重新配对。</p></body></html>');
  };
  return {
    setReady(value){ready=value;},
    available:()=>ready,
    isPhone:req=>!!host&&req.socket.localPort===port&&req.socket.localAddress===host,
    issue(user,qa=false){
      if(!ready)throw Object.assign(new Error('手机入口尚未连接，请检查电脑的Wi-Fi。'),{status:503});
      clean();for(const [token,invite] of invites)if(invite.user===user)invites.delete(token);
      const token=randomBytes(24).toString('hex'),expires=clock()+30*60*1000;
      invites.set(token,{user,qa,expires});return {url:`http://${host}:${port}/pair/${token}`,expires_at:new Date(expires).toISOString()};
    },
    authorize(req,res,url){
      if(!this.isPhone(req))return {handled:false,user:null};
      clean();
      const existingDevice=devices.get(cookies(req).friend_phone_access);
      const pair=url.pathname.match(/^\/pair\/([a-f0-9]{48})$/);
      if(pair&&(req.method==='GET'||req.method==='POST')){
        const invite=invites.get(pair[1]);
        if(!invite){if(existingDevice){res.writeHead(303,{'Location':existingDevice.qa?'/?qa=1#chat':'/#chat','Cache-Control':'no-store'});res.end();return {handled:true,user:null};}deny(req,res);return {handled:true,user:null};}
        if(req.method==='GET'){
          // no-referrer makes native form POSTs send Origin:null. Keep the actual
          // same-origin form Origin while withholding referrers from other sites.
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"});
          res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>在手机上接着聊</title><body style="margin:0;background:#f7f5ef;color:#365b49;font-family:system-ui;line-height:2"><main style="max-width:420px;margin:12vh auto;padding:28px"><div style="font-family:serif;font-size:36px">飞</div><h1 style="font-family:serif;font-size:27px;font-weight:400">在手机上接着聊</h1><p>连接这台电脑的聊天服务，开始你的手机内测。</p><form method="post" action="${url.pathname}"><button style="background:#365b49;color:#fffefa;border:0;border-radius:12px;padding:15px 22px;font-size:16px;width:100%;margin:18px 0">连接这台电脑</button></form><p style="font-size:12px;color:#8a957e">手机和电脑保持同一个Wi-Fi。点击按钮才会完成配对，链接预览不会消耗这次连接。</p></main></body></html>`);
          return {handled:true,user:null};
        }
        invites.delete(pair[1]);const token=randomBytes(32).toString('hex');devices.set(token,{user:invite.user,qa:invite.qa,expires:clock()+12*60*60*1000});
        res.writeHead(303,{'Location':invite.qa?'/?qa=1#chat':'/#chat','Set-Cookie':`friend_phone_access=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return {handled:true,user:null};
      }
      const device=existingDevice;
      if(!device){deny(req,res);return {handled:true,user:null};}
      return {handled:false,user:device.user};
    },
    revoke(user){for(const map of [invites,devices])for(const [token,value] of map)if(value.user===user)map.delete(token);},
  };
}
