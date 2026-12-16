// Never leave the screen on «جاري الحفظ...»: every step has a time limit.
const withTimeout=(promise,ms,code)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>{const e=new Error(code);e.code=code;reject(e)},ms))]);
// supabase-js can wait forever on its session lock (several tabs / a token refresh in progress);
// then read the saved session directly.
function storedSession(){
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(/^sb-.*-auth-token$/.test(key||'')){const v=JSON.parse(localStorage.getItem(key)||'null');const s=v?.currentSession||v;if(s?.access_token)return s}}}catch{/* ignore */}
 return null;
}
export async function requestAdminUsers(client,payload,{signal,timeoutMs=30000}={}){
 let session=null;
 try{const {data}=await withTimeout(client.auth.getSession(),5000,'SESSION_TIMEOUT');session=data?.session}catch{session=storedSession()}
 if(!session){try{const refreshed=await withTimeout(client.auth.refreshSession(),8000,'SESSION_TIMEOUT');session=refreshed.data?.session}catch{session=storedSession()}}
 const send=async current=>{
  if(!current?.access_token){const error=new Error('Invalid session');error.code='INVALID_SESSION';throw error}
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  if(signal)signal.addEventListener('abort',()=>controller.abort(),{once:true});
  try{return await fetch('/api/admin-users',{method:'POST',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${current.access_token}`},body:JSON.stringify(payload)})}
  catch(error){if(error?.name==='AbortError'&&!signal?.aborted){const e=new Error('REQUEST_TIMEOUT');e.code='REQUEST_TIMEOUT';throw e}throw error}
  finally{clearTimeout(timer)}
 };
 let response=await send(session);
 if(response.status===401){let next=null;try{const refreshed=await withTimeout(client.auth.refreshSession(),8000,'SESSION_TIMEOUT');next=refreshed.data?.session}catch{next=storedSession()}response=await send(next)}
 const result=await response.json().catch(()=>({}));
 if(!response.ok){const error=new Error(result.error||'REQUEST_FAILED');error.code=result.code||'';error.details=result;throw error}
 return result;
}

// Serialize loads so an earlier response cannot replace newer account changes.
export function watchUserDirectory({load,onData,onError,onLoading=()=>{},events,visibility,setTimer=setInterval,clearTimer=clearInterval,intervalMs=20000}){
 let stopped=false,running=false,pending=false;
 const controller=new AbortController();
 async function refresh(){
  if(stopped)return;
  if(running){pending=true;return}
  running=true;onLoading(true);
  try{const rows=await load(controller.signal);if(!stopped)onData(rows)}
  catch(error){if(!stopped)onError(error)}
  finally{running=false;if(!stopped){onLoading(false);if(pending){pending=false;refresh()}}}
 }
 const visibleRefresh=()=>{if(visibility.visibilityState!=='hidden')refresh()};
 events.addEventListener('saams:users-updated',refresh);
 events.addEventListener('focus',visibleRefresh);
 visibility.addEventListener('visibilitychange',visibleRefresh);
 const timer=setTimer(visibleRefresh,intervalMs);
 refresh();
 return ()=>{stopped=true;controller.abort();clearTimer(timer);events.removeEventListener('saams:users-updated',refresh);events.removeEventListener('focus',visibleRefresh);visibility.removeEventListener('visibilitychange',visibleRefresh)};
}
