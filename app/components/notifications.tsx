'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {Check,CheckCheck,ChevronLeft,ChevronRight,RefreshCw,Trash2,X} from 'lucide-react';
import ConfirmDialog,{type ConfirmDialogRequest} from './confirm-dialog';

type Notification={
 id:number;
 story_id:string|null;
 kind:'comment'|'reply'|'announcement';
 announcement:{title:string;message:string;kind:string;destination:string|null}|null;
 created_at:string;
 read_at:string|null;
 actor:{username:string}|null;
 story:{title:string}|null;
};
const PAGE_SIZE=50;
const columns='id,story_id,kind,created_at,read_at,actor:profiles!notifications_actor_id_fkey(username),story:stories(title),announcement:admin_announcements(title,message,kind,destination)';
function safeDestination(value:string){
 try{
  if(/[\s\x00-\x1f\x7f\\]/.test(value))return false;
  if(value.startsWith('/')&&!value.startsWith('//'))return true;
  return value.startsWith('https://')&&new URL(value).protocol==='https:';
 }catch{return false}
}

export default function Notifications({db,uid}:{db:SupabaseClient;uid:string}){
 const [items,setItems]=useState<Notification[]>([]);
 const [count,setCount]=useState(0);
 const [open,setOpen]=useState(false);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [hasMore,setHasMore]=useState(false);
 const [page,setPage]=useState(0);
 const [selectedIds,setSelectedIds]=useState<number[]>([]);
 const [confirmRequest,setConfirmRequest]=useState<ConfirmDialogRequest|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const revision=useRef(0);
 const alive=useRef(false);
 const openRef=useRef(false);

 const refresh=useCallback(async(includeList=true)=>{
  const request=includeList?++revision.current:revision.current;
  if(includeList)setLoading(true);
  try{
   const [list,unread]=await Promise.all([
    includeList
     ?db.from('notifications').select(columns).eq('recipient_id',uid).order('id',{ascending:false}).range(page*PAGE_SIZE,page*PAGE_SIZE+PAGE_SIZE)
     :Promise.resolve(null),
    db.from('notifications').select('id',{count:'exact',head:true}).eq('recipient_id',uid).is('read_at',null)
   ]);
   if(!alive.current||(includeList&&request!==revision.current))return;
   if(list?.error||unread.error)throw new Error(list?.error?.message||unread.error?.message);
   if(list){
    const data=(list.data??[]) as unknown as Notification[];
    setItems(data.slice(0,PAGE_SIZE));
    setHasMore(data.length>PAGE_SIZE);
    setSelectedIds([]);
   }
   setCount(unread.count??0);
   setError('');
  }catch(e){
   if(alive.current&&(!includeList||request===revision.current))setError(e instanceof Error?e.message:String(e));
  }finally{
   if(includeList&&alive.current&&request===revision.current)setLoading(false);
  }
 },[db,uid,page]);

 useEffect(()=>{
  alive.current=true;
  void refresh(false);
  const tick=()=>{
   if(document.visibilityState==='visible')void refresh(openRef.current);
  };
  const timer=setInterval(tick,30000);
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('focus',tick);
  return()=>{
   alive.current=false;
   revision.current++;
   clearInterval(timer);
   document.removeEventListener('visibilitychange',tick);
   window.removeEventListener('focus',tick);
  };
 },[refresh]);

 useEffect(()=>{
  openRef.current=open;
  if(open&&!dialog.current?.open)dialog.current?.showModal();
  else if(!open&&dialog.current?.open)dialog.current.close();
 },[open]);

 useEffect(()=>{
  if(open)void refresh(true);
 },[page,open,refresh]);

 async function mark(id:number|null,through:number|null){
  if(busy)return false;
  setBusy(true);setError('');
  try{
   const r=await db.rpc('read_notifications',{p_id:id,p_through:through});
   if(r.error)throw new Error(r.error.message);
   if(id!==null){setItems(old=>old.map(item=>item.id===id?{...item,read_at:new Date().toISOString()}:item));setCount(current=>Math.max(0,current-1));}
   await refresh(false);
   return true;
  }catch(e){
   setError(e instanceof Error?e.message:String(e));
   return false;
  }finally{setBusy(false)}
 }

 async function markVisible(){
  if(busy||!items.some(item=>!item.read_at))return;
  setBusy(true);setError('');
  try{
   const ids=items.filter(item=>!item.read_at).map(item=>item.id);
   const r=await db.rpc('read_notifications_bulk',{p_ids:ids});
   if(r.error)throw new Error(r.error.message);
   const stamp=new Date().toISOString();setItems(old=>old.map(item=>ids.includes(item.id)?{...item,read_at:stamp}:item));setCount(current=>Math.max(0,current-Number(r.data??0)));
   await refresh(false);
  }catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }

 function removeNotifications(ids:number[],confirmText:string){
  const unique=[...new Set(ids)];
  if(busy||!unique.length)return;
  setConfirmRequest({
   title:unique.length===1?'Delete notification?':`Delete ${unique.length} notifications?`,
   message:confirmText+' This only deletes the selected item(s) from your inbox; it does not withdraw copies from other members.',
   confirmLabel:unique.length===1?'Delete notification':`Delete ${unique.length} notifications`,
   onConfirm:()=>executeRemoveNotifications(unique),
  });
 }
 async function executeRemoveNotifications(ids:number[]){
  if(busy||!ids.length)return;
  setBusy(true);setError('');
  try{
   const r=await db.rpc('delete_notifications',{p_ids:ids});
   if(r.error)throw new Error(r.error.message);
   const remaining=items.length-ids.filter(id=>items.some(item=>item.id===id)).length;
   setSelectedIds([]);
   if(remaining===0&&page>0){setPage(current=>current-1);await refresh(false)}
   else await refresh(true);
  }catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }

 function toggleSelected(id:number,checked:boolean){
  setSelectedIds(old=>checked?[...new Set([...old,id])]:old.filter(x=>x!==id));
 }
 const allSelected=items.length>0&&items.every(item=>selectedIds.includes(item.id));
 const unreadOnPage=items.some(item=>!item.read_at);

 return <>
  <button className="notification-button" aria-label={`Notifications, ${count} unread`} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
   <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeLinecap="round" strokeLinejoin="round"/></svg>
   {count>0&&<span className="notification-count" aria-hidden="true">{count>99?'99+':count}</span>}
  </button>
  <dialog ref={dialog} className="notification-dialog" aria-labelledby="notification-title" onClose={()=>setOpen(false)}>
   <div className="notification-heading">
    <h2 id="notification-title">Notifications ({count} unread)</h2>
    <button className="notification-icon-button" aria-label="Close notifications" title="Close" onClick={()=>setOpen(false)}><X size={18}/></button>
   </div>
   <div className="notification-controls">
    <button disabled={busy||!unreadOnPage} onClick={()=>void markVisible()}><CheckCheck size={16}/> Mark visible as read</button>
    <button className="notification-icon-button" aria-label="Refresh notifications" title="Refresh" disabled={busy} onClick={()=>void refresh(true)}><RefreshCw size={16}/></button>
   </div>
   <div className="notification-bulk-controls">
    <label><input type="checkbox" aria-label="Select all visible notifications" checked={allSelected} onChange={e=>setSelectedIds(e.target.checked?items.map(item=>item.id):[])}/> Select all on this page</label>
    <span>{selectedIds.length} selected</span>
    <button type="button" className="notification-delete-selected" aria-label={`Delete ${selectedIds.length} selected notifications`} title="Delete selected notifications" disabled={busy||!selectedIds.length} onClick={()=>void removeNotifications(selectedIds,`Delete ${selectedIds.length} selected notification${selectedIds.length===1?'':'s'} from your inbox?`)}><Trash2 size={17}/></button>
   </div>
   {error&&<p className="error" role="alert">{error}</p>}
   {loading?<p role="status">Loading notifications…</p>:!items.length?<p>No notifications on this page.</p>:<ul className="notification-list">
    {items.map(item=><li key={item.id} className={`${item.read_at?'':'notification-unread'} ${selectedIds.includes(item.id)?'notification-selected':''}`}>
     <label className="notification-select"><input type="checkbox" aria-label={`Select notification ${item.id}`} checked={selectedIds.includes(item.id)} onChange={e=>toggleSelected(item.id,e.target.checked)}/></label>
     {item.kind==='announcement'
      ?<div className="announcement-inbox">
        <strong>TopGroup Administration · {item.announcement?.kind==='important'?'Important notice':item.announcement?.kind==='system'?'System update':item.announcement?.kind==='reminder'?'Reminder':'Announcement'}</strong>
        <span className="notification-story">{item.announcement?.title}</span>
        <p className="announcement-message">{item.announcement?.message}</p>
        {item.announcement?.destination&&safeDestination(item.announcement.destination)&&<a href={item.announcement.destination} onClick={async e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(item.read_at||await mark(item.id,null))window.location.assign(item.announcement!.destination!)}}>Open link</a>}
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
       </div>
      :<a href={`/?story=${encodeURIComponent(item.story_id??'')}`} onClick={async e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(item.read_at||await mark(item.id,null))window.location.assign(`/?story=${encodeURIComponent(item.story_id??'')}`)}}>
        <strong>{item.actor?.username??'A member'}</strong> {item.kind==='reply'?'replied to your comment':'commented on your post'}
        <span className="notification-story">{item.story?.title??'View discussion'}</span>
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
       </a>}
     <div className="notification-item-actions">
      {!item.read_at&&<button className="notification-icon-button" aria-label="Mark as read" title="Mark as read" disabled={busy} onClick={()=>void mark(item.id,null)}><Check size={16}/></button>}
      <button className="notification-delete notification-icon-button" type="button" disabled={busy} aria-label="Delete notification" title="Delete notification" onClick={()=>void removeNotifications([item.id],'Delete this notification from your inbox?')}><Trash2 size={16}/></button>
     </div>
    </li>)}
   </ul>}
   <div className="notification-pagination">
    <button className="notification-icon-button" aria-label="Previous notification page" title="Previous page" disabled={busy||loading||page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}><ChevronLeft size={18}/></button>
    <span>Page {page+1}</span>
    <button className="notification-icon-button" aria-label="Next notification page" title="Next page" disabled={busy||loading||!hasMore} onClick={()=>setPage(p=>p+1)}><ChevronRight size={18}/></button>
   </div>
  </dialog>
  <ConfirmDialog request={confirmRequest} busy={busy} onCancel={()=>setConfirmRequest(null)} onConfirm={()=>{const action=confirmRequest?.onConfirm;setConfirmRequest(null);if(action)void action()}}/>
 </>;
}
