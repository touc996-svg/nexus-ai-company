import React,{useEffect,useRef,useState} from 'react'
import {account,authenticatePasskey,ContactVerification,type User} from './access'
import {translate} from '../lib/languages'

export const reauthCompleteEvent='nexus:verification-complete'
// Observe only explicit authorization denials from this application's API.
// Never queue, replay, or retry a request (including a failed external mutation).
export function observeReauthentication(fetcher:typeof fetch,notify:(uid:string)=>void,origin:string):typeof fetch{
 return async(input,init)=>{
  const response=await fetcher(input,init)
  if(response.status===403){
   const request=typeof Request!=='undefined'&&input instanceof Request?input:undefined
   const url=new URL(request?request.url:String(input),origin)
   const headers=new Headers(init?.headers||request?.headers)
   const uid=headers.get('X-Nexus-Account')||''
   if(url.origin===origin&&url.pathname.startsWith('/api/')&&/^\d+$/.test(uid)&&Number(uid)>0){
    try{
     const result=await response.clone().json()
     if(result.error==='reauth'||result.error==='mfa_required')notify(uid)
    }catch{/* Non-JSON failures are not verification denials. */}
   }
  }
  return response
 }
}

export default function ReauthenticationBoundary({children}:{children:React.ReactNode}){
 const [user,setUser]=useState<User|null>(null)
 const [channels,setChannels]=useState<{email:boolean;sms:boolean}>()
 const [notice,setNotice]=useState('')
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const open=useRef(false)
 const dialog=useRef<HTMLDialogElement>(null)
 const t=translate('en')
 useEffect(()=>{
  const previous=globalThis.fetch
  let active=true
  async function prompt(uid:string){
   if(open.current)return
   open.current=true
   try{
    const response=await previous.call(globalThis,'/api/session',{cache:'no-store'})
    const s=await response.json()
    if(!active)return
    if(!response.ok||String(s.user?.id)!==uid){open.current=false;return}
    setChannels(s.contactAuth);setUser(s.user);setNotice('');setError('')
   }catch{open.current=false}
  }
  const observer=observeReauthentication(previous.bind(globalThis),uid=>void prompt(uid),window.location.origin)
  globalThis.fetch=observer
  return ()=>{active=false;if(globalThis.fetch===observer)globalThis.fetch=previous}
 },[])
 useEffect(()=>{
  const element=dialog.current
  if(user&&element&&!element.open){
   if(typeof element.showModal==='function')element.showModal()
   else element.setAttribute('open','')
  }
 },[user])
 function close(){
  dialog.current?.close?.()
  open.current=false;setUser(null);setError('')
 }
 function done(){
  close()
  setNotice('Administrative verification completed. Review the interrupted action, then submit it again if still needed. Nothing was automatically replayed.')
  window.dispatchEvent(new Event(reauthCompleteEvent))
  try{localStorage.setItem('nexus:session',String(Date.now()))}catch{}
 }
 return <>
  {children}
  {notice&&<div className="nx-reauth-notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss verification notice">×</button></div>}
  {user&&<dialog ref={dialog} className="nx-reauth-dialog" aria-labelledby="nx-reauth-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
   <h2 id="nx-reauth-title">Verify administrative access</h2>
   <p>Your verification is missing or expired. Verify a registered factor to continue. The previous action will not be submitted automatically.</p>
   {user.contactChannel&&<ContactVerification purpose="stepup" uid={user.id} channels={channels} preferredChannel={user.contactChannel} onDone={done} t={t}/>}
   {user.passkey&&<button className="primary" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await authenticatePasskey(user.id);done()}catch{setError('Passkey verification failed or was cancelled.')}finally{setBusy(false)}}}>Verify with passkey / Touch ID</button>}
   {user.passwordStepUp&&<form className="stack" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await account({op:'stepUp',password:new FormData(e.currentTarget).get('password')},user.id);done()}catch{setError('Password verification failed.')}finally{setBusy(false)}}}><label>Current password<input name="password" required type="password" autoComplete="current-password" maxLength={160}/></label><button className="primary" disabled={busy}>Verify password</button></form>}
   {!user.contactChannel&&!user.passwordStepUp&&!user.passkey&&<p>Use a saved recovery credential or contact the operator for independently verified account recovery.</p>}
   {error&&<p role="alert">{error}</p>}
   <button className="ghost" disabled={busy} onClick={close}>Cancel verification</button>
  </dialog>}
 </>
}
