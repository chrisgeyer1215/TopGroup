'use client';
import {useState} from 'react';
import type {FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import AdvancedEditor from './advanced-editor';

export default function CommentEditor({db,uid,initialValue,busy,onCancel,onSave}:{db:SupabaseClient|null;uid:string;initialValue:string;busy:boolean;onCancel:()=>void;onSave:(value:string)=>Promise<void>}){
 const [value,setValue]=useState(initialValue),[mediaBusy,setMediaBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(busy||mediaBusy)return;
  const body=value.trim();
  if(!body){setError('Write a comment before saving.');return}
  if(body.length>65535){setError('Comments cannot exceed 65,535 characters.');return}
  setError('');
  try{await onSave(body)}catch(e){setError(e instanceof Error?e.message:String(e))}
 }
 return <form className="comment-edit-form" onSubmit={submit}>
  <AdvancedEditor value={value} onChange={setValue} db={db} uid={uid} onBusy={setMediaBusy}/>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="comment-edit-footer"><span className="meta">{value.length.toLocaleString()} / 65,535 characters</span><div><button type="button" disabled={busy||mediaBusy} onClick={onCancel}>Cancel</button><button className="primary" disabled={busy||mediaBusy||!value.trim()}>{busy?'Saving…':mediaBusy?'Uploading…':'Save comment'}</button></div></div>
 </form>
}
