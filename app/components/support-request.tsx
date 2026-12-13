'use client';
import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';

export default function SupportRequest({db,open,onClose}:{db:SupabaseClient;open:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [subject,setSubject]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(false);
 useEffect(()=>{const el=dialog.current;if(open&&!el?.open)el?.showModal();if(!open&&el?.open)el.close()},[open]);
 useEffect(()=>{if(!open){setSubject('');setMessage('');setError('');setSuccess(false)}},[open]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{const r=await db.from('support_requests').insert({subject:subject.trim(),message:message.trim()});if(r.error)throw r.error;setSuccess(true);setSubject('');setMessage('')}
  catch(e){setError(e instanceof Error?e.message:'Unable to submit your request.')}
  finally{setBusy(false)}
 }
 return <dialog ref={dialog} className="support-dialog" aria-labelledby="support-dialog-title" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
  <form onSubmit={submit}>
   <div className="support-dialog-heading"><div><h2 id="support-dialog-title">Contact support</h2><p>Send a private request to the TopGroup administrators.</p></div><button type="button" aria-label="Close support dialog" disabled={busy} onClick={onClose}>×</button></div>
   {success?<div className="support-success" role="status"><strong>Request submitted</strong><p>Your message has been delivered to the support team. You can close this window.</p><button type="button" className="primary" onClick={onClose}>Done</button></div>:<>
    <label>Subject<input required minLength={3} maxLength={160} value={subject} disabled={busy} onChange={e=>setSubject(e.target.value)} placeholder="What do you need help with?"/></label>
    <label>Message<textarea required minLength={10} maxLength={4000} rows={7} value={message} disabled={busy} onChange={e=>setMessage(e.target.value)} placeholder="Describe the issue or question. Please don't include passwords or other secrets."/></label>
    <div className="support-form-footer"><small>{message.length}/4000 characters · Only staff can read your request.</small>{error&&<p className="error" role="alert">{error}</p>}<div className="support-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={busy||subject.trim().length<3||message.trim().length<10}>{busy?'Submitting…':'Submit request'}</button></div></div>
   </>}
  </form>
 </dialog>
}
