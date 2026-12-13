'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
type Notification={id:number;story_id:string|null;kind:'comment'|'reply'|'announcement';announcement:{title:string;message:string;kind:string;destination:string|null}|null;created_at:string;read_at:string|null;actor:{username:string}|null;story:{title:string}|null};
function safeDestination(value:string){try{if(/[\s\x00-\x1f\x7f\\]/.test(value))return false;if(value.startsWith('/')&&!value.startsWith('//'))return true;return value.startsWith('https://')&&new URL(value).protocol==='https:'}catch{return false}}
export default function Notifications({db,uid}:{db:SupabaseClient;uid:string}){
 const [items,setItems]=useState<Notification[]>([]),[count,setCount]=useState(0),[open,setOpen]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[older,setOlder]=useState(false),[offset,setOffset]=useState(50),[loadingOlder,setLoadingOlder]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),revision=useRef(0),alive=useRef(false),openRef=useRef(false);
 const refresh=useCallback(async(includeList=true)=>{
  const n=++revision.current;
  try{
   const [list,unread]=await Promise.all([
    includeList?db.from('notifications').select('id,story_id,kind,created_at,read_at,actor:profiles!notifications_actor_id_fkey(username),story:stories(title),announcement:admin_announcements(title,message,kind,destination)').eq('recipient_id',uid).order('id',{ascending:false}).limit(51):Promise.resolve(null),
    db.from('notifications').select('id',{count:'exact',head:true}).eq('recipient_id',uid).is('read_at',null)
   ]);
   if(!alive.current||n!==revision.current)return;
   if(list?.error||unread.error)throw new Error(list?.error?.message||unread.error?.message);
   if(list){const data=(list.data??[]) as unknown as Notification[];setItems(data.slice(0,50));setOlder(data.length>50);setOffset(50)}setCount(unread.count??0);setError('');
  }catch(e){if(alive.current&&n===revision.current)setError(e instanceof Error?e.message:String(e))}
  finally{if(includeList&&alive.current&&n===revision.current)setLoading(false)}
 },[db,uid]);
 useEffect(()=>{alive.current=true;void refresh(false);const tick=()=>{if(document.visibilityState==='visible')void refresh(openRef.current)};const timer=setInterval(tick,15000);document.addEventListener('visibilitychange',tick);return()=>{alive.current=false;revision.current++;clearInterval(timer);document.removeEventListener('visibilitychange',tick)}},[refresh]);
 useEffect(()=>{openRef.current=open;if(open&&!dialog.current?.open)dialog.current?.showModal();else if(!open&&dialog.current?.open)dialog.current.close()},[open]);
 async function mark(id:number|null,through:number|null){
  if(busy)return false;setBusy(true);setError('');
  try{const r=await db.rpc('read_notifications',{p_id:id,p_through:through});if(r.error)throw new Error(r.error.message);await refresh();return true}catch(e){setError(e instanceof Error?e.message:String(e));return false}finally{setBusy(false)}
 }
 async function removeNotification(id:number){
  if(busy)return;if(!confirm('Delete this notification from your inbox?'))return;setBusy(true);setError('');
  try{const r=await db.rpc('delete_notification',{p_id:id});if(r.error)throw new Error(r.error.message);setItems(old=>old.filter(item=>item.id!==id));await refresh(false)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 async function loadOlder(){
  if(loadingOlder||!older)return;setLoadingOlder(true);setError('');
  try{const r=await db.from('notifications').select('id,story_id,kind,created_at,read_at,actor:profiles!notifications_actor_id_fkey(username),story:stories(title),announcement:admin_announcements(title,message,kind,destination)').eq('recipient_id',uid).order('id',{ascending:false}).range(offset,offset+50);if(r.error)throw r.error;const data=(r.data??[]) as unknown as Notification[];setItems(old=>{const seen=new Set(old.map(x=>x.id));return [...old,...data.filter(x=>!seen.has(x.id))]});setOlder(data.length>50);setOffset(offset+50)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setLoadingOlder(false)}
 }
 return <><button className="notification-button" aria-label={`Notifications, ${count} unread`} aria-haspopup="dialog" onClick={()=>{openRef.current=true;setOpen(true);void refresh()}}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeLinecap="round" strokeLinejoin="round"/></svg>{count>0&&<span className="notification-count" aria-hidden="true">{count>99?'99+':count}</span>}</button>
 <dialog ref={dialog} className="notification-dialog" aria-labelledby="notification-title" onClose={()=>setOpen(false)}><div className="notification-heading"><h2 id="notification-title">Notifications {count>0&&`(${count} unread)`}</h2><button aria-label="Close notifications" onClick={()=>setOpen(false)}>✕</button></div><div className="notification-controls"><button disabled={busy||!items.length||!count} onClick={()=>void mark(null,items[0]?.id??null)}>Mark all as read</button><button onClick={()=>void refresh()}>Refresh</button></div>{error&&<p className="error" role="alert">{error}</p>}{loading?<p role="status">Loading notifications…</p>:!items.length?<p>No notifications yet.</p>:<ul className="notification-list">{items.map(item=><li key={item.id} className={item.read_at?'':'notification-unread'}>{item.kind==='announcement'?<div className="announcement-inbox"><strong>TopGroup Administration · {item.announcement?.kind==='important'?'Important notice':item.announcement?.kind==='system'?'System update':item.announcement?.kind==='reminder'?'Reminder':'Announcement'}</strong><span className="notification-story">{item.announcement?.title}</span><p className="announcement-message">{item.announcement?.message}</p>{item.announcement?.destination&&safeDestination(item.announcement.destination)&&<a href={item.announcement.destination} onClick={async e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(item.read_at||await mark(item.id,null))window.location.assign(item.announcement!.destination!)}}>Open link</a>}<time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></div>:<a href={`/?story=${encodeURIComponent(item.story_id??'')}`} onClick={async e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(item.read_at||await mark(item.id,null))window.location.assign(`/?story=${encodeURIComponent(item.story_id??'')}`)}}><strong>{item.actor?.username??'A member'}</strong> {item.kind==='reply'?'replied to your comment':'commented on your post'}<span className="notification-story">{item.story?.title??'View discussion'}</span><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></a>}<div className="notification-item-actions">{!item.read_at&&<button disabled={busy} onClick={()=>void mark(item.id,null)}>Mark as read</button>}<button className="notification-delete" disabled={busy} aria-label="Delete notification" title="Delete notification" onClick={()=>void removeNotification(item.id)}>Delete</button></div></li>)}</ul>}{older&&<div className="notification-load-older"><button disabled={loadingOlder} onClick={()=>void loadOlder()}>{loadingOlder?'Loading…':'Load older notifications'}</button></div>}</dialog></>;
}
