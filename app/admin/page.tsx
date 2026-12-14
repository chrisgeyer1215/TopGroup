'use client';
import {useEffect,useState,useCallback,useRef} from 'react';
import type {FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {connect} from '../../lib/supabase';
import './admin.css';
import AdminNotifications from './admin-notifications';
import ConfirmDialog,{type ConfirmDialogRequest} from '../components/confirm-dialog';
import {ChevronLeft,ChevronRight,Plus,RefreshCw,MoreHorizontal,Trash2,CheckCircle2,RotateCcw} from 'lucide-react';
type Row={id:string|number;username?:string;email?:string;role?:string;suspended?:boolean;approved?:boolean;title?:string;body?:string;message?:string;subject?:string;requester_name?:string;pinned?:boolean;deleted?:boolean;name?:string;color?:string;reason?:string;status?:string;story_id?:string;comment_id?:string;action?:string;target?:string;actor?:string;created_at?:string;updated_at?:string};
const tabs=[['Dashboard',''],['Users','profiles'],['Posts','stories'],['Comments','comments'],['Tags','tags'],['Reports','reports'],['Support requests','support_requests'],['Notifications','notifications'],['Audit log','admin_audit']] as const;
type Table=typeof tabs[number][1];

function isAdminRow(value:unknown):value is Row{
 if(typeof value!=='object'||value===null||!('id' in value))return false;
 return typeof value.id==='string'||typeof value.id==='number';
}
function normalizeAdminRows(value:unknown):Row[]{
 return Array.isArray(value)?value.filter(isAdminRow):[];
}
type TagDraft={id?:string|number;name:string;color:string};
function TagDialog({tag,onClose,onSave}:{tag:TagDraft;onClose:()=>void;onSave:(name:string,color:string)=>Promise<string|null>}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [name,setName]=useState(tag.name),[color,setColor]=useState(tag.color),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false);
 const validColor=/^#[0-9a-f]{6}$/i.test(color);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close()}},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(inFlight.current)return;
  const trimmed=name.trim();
  if(!trimmed||Array.from(trimmed).length>40||/[\x00-\x1f\x7f]/.test(trimmed)){setError('Enter a tag name of 1–40 characters without control characters.');return}
  if(!validColor){setError('Enter a valid hexadecimal color, such as #64748b.');return}
  inFlight.current=true;setSaving(true);setError('');
  try{const failure=await onSave(trimmed,color.toLowerCase());if(failure)setError(failure);else onClose()}
  catch(e){setError((e as {message?:string}).message??String(e))}
  finally{inFlight.current=false;setSaving(false)}
 }
 return <dialog ref={dialog} className="tag-dialog" aria-labelledby="tag-dialog-title" onCancel={e=>{e.preventDefault();if(!inFlight.current)onClose()}}>
  <form onSubmit={submit}>
   <div className="tag-dialog-heading"><h2 id="tag-dialog-title">{tag.id===undefined?'Add tag':'Edit tag'}</h2><button type="button" aria-label="Close tag dialog" disabled={saving} onClick={onClose}>×</button></div>
   <label>Tag name<input autoFocus required maxLength={40} value={name} disabled={saving} onChange={e=>setName(e.target.value)}/></label>
   <div className="tag-dialog-colors"><label>Tag color<input type="color" value={validColor?color:'#64748b'} disabled={saving} onChange={e=>setColor(e.target.value)}/></label><label>Hex color<input required maxLength={7} pattern="#[0-9a-fA-F]{6}" value={color} disabled={saving} onChange={e=>setColor(e.target.value)}/></label></div>
   <div className="tag-dialog-preview"><span className="meta">Preview</span><span className="colored-tag" style={{borderColor:validColor?color:'#64748b'}}><span className="tag-dot" style={{backgroundColor:validColor?color:'#64748b'}}/>{name.trim()||'New tag'}</span></div>
   {error&&<p role="alert" className="error">{error}</p>}
   <div className="tag-dialog-actions"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={saving||!name.trim()||!validColor}>{saving?'Saving…':tag.id===undefined?'Create tag':'Save changes'}</button></div>
  </form>
 </dialog>
}

function PasswordResetDialog({username,onClose,onSubmit}:{username:string;onClose:()=>void;onSubmit:(password:string)=>Promise<string|null>}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close()}},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(inFlight.current)return;
  if(password.length<6||password.length>128){setError('Use a password between 6 and 128 characters.');return}
  if(password!==confirmation){setError('The passwords do not match.');return}
  inFlight.current=true;setSaving(true);setError('');
  try{const failure=await onSubmit(password);if(failure)setError(failure);else onClose()}
  catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{inFlight.current=false;setSaving(false)}
 }
 return <dialog ref={dialog} className="password-reset-dialog" aria-labelledby="password-reset-title" onCancel={e=>{e.preventDefault();if(!inFlight.current)onClose()}}>
  <form onSubmit={submit}>
   <div className="password-reset-heading"><h2 id="password-reset-title">Reset member password</h2><button type="button" aria-label="Close password reset dialog" disabled={saving} onClick={onClose}>×</button></div>
   <p>Set a new password for <strong>{username}</strong>. The member must use this password the next time they sign in with email and password.</p>
   <label>New password<input type="password" name="new-password" autoComplete="new-password" minLength={6} maxLength={128} required value={password} disabled={saving} onChange={e=>setPassword(e.target.value)}/></label>
   <label>Confirm new password<input type="password" name="confirm-password" autoComplete="new-password" minLength={6} maxLength={128} required value={confirmation} disabled={saving} onChange={e=>setConfirmation(e.target.value)}/></label>
   <small>Simple passwords are allowed. Use 6–128 characters. Supabase Auth password rules may still require a stronger password. The password is sent only to the server and is never written to the audit log.</small>
   {error&&<p role="alert" className="error">{error}</p>}
   <div className="password-reset-actions"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={saving||password.length<6||password!==confirmation}>{saving?'Updating…':'Set new password'}</button></div>
  </form>
 </dialog>
}

export default function Admin(){
 const [db,setDb]=useState<SupabaseClient|null>(null),[role,setRole]=useState(''),[uid,setUid]=useState(''),[tab,setTab]=useState<Table>(''),[rows,setRows]=useState<Row[]>([]),[counts,setCounts]=useState<number[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[page,setPage]=useState(0),[more,setMore]=useState(false),[loading,setLoading]=useState(true);
 const [tagDraft,setTagDraft]=useState<TagDraft|null>(null),[passwordTarget,setPasswordTarget]=useState<Row|null>(null),[confirmRequest,setConfirmRequest]=useState<ConfirmDialogRequest|null>(null);
 useEffect(()=>{if(!['admin','moderator'].includes(role)||tab!=='tags')setTagDraft(null);if(!['admin','moderator'].includes(role)||tab!=='profiles')setPasswordTarget(null)},[role,tab,uid]);
 useEffect(()=>{try{const c=connect();setDb(c);let live=true;let seq=0;let current='';let pending=false;
 const refresh=async(id:string)=>{if(!live||!id||pending||id!==current)return;pending=true;const n=seq;try{const approval=await c.rpc('is_approved_member');if(!live||n!==seq)return;if(approval.error||approval.data!==true){setRole('');setRows([]);window.location.replace('/login?next=%2Fadmin');return}const r=await c.rpc('staff_role');if(!live||n!==seq)return;if(r.error||!['admin','moderator'].includes(r.data)){setRows([]);setCounts([]);setRole('user');setError(r.error?.message??'')}else{setRole(r.data)}setLoading(false)}catch(e){if(live&&n===seq){setRole('');setRows([]);setError(String(e));setLoading(false)}}finally{if(n===seq)pending=false}};
 const {data}=c.auth.onAuthStateChange((_,s)=>{if(!live)return;const id=s?.user.id??'';if(!id){++seq;current='';pending=false;setRole('');setRows([]);setCounts([]);setLoading(true);window.location.replace('/login?next=%2Fadmin');return}if(id!==current){++seq;current=id;pending=false;setRole('');setUid(id);setRows([]);setCounts([]);setLoading(true)}setTimeout(()=>{if(live&&current===id)void refresh(id)},0)});
 const verifyOnFocus=()=>{if(document.visibilityState==='visible')void refresh(current)};const timer=setInterval(verifyOnFocus,60000);window.addEventListener('focus',verifyOnFocus);document.addEventListener('visibilitychange',verifyOnFocus);return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',verifyOnFocus);document.removeEventListener('visibilitychange',verifyOnFocus);data.subscription.unsubscribe()}}catch(e){setError(String(e));setLoading(false)}},[]);
 const staff=role==='admin'||role==='moderator';
 const load=useCallback(async()=>{if(!db||!staff||tab==='notifications')return;setBusy(true);setError('');try{if(!tab){const r=await db.rpc('staff_dashboard_counts');if(r.error)throw r.error;const d=(r.data??{}) as Record<string,number>;setCounts([d.users??0,d.posts??0,d.comments??0,d.pending_reports??0,d.open_support_requests??0]);}else if(tab==='profiles'){const r=await db.rpc('staff_user_directory',{p_query:null,p_limit:51,p_offset:page*50});if(r.error)throw r.error;const data=(r.data??[]) as Row[];setRows(data.slice(0,50));setMore(data.length>50);}else if(tab==='support_requests'){const r=await db.rpc('staff_support_requests',{p_limit:51,p_offset:page*50});if(r.error)throw r.error;const data=(r.data??[]) as Row[];setRows(data.slice(0,50));setMore(data.length>50);}else{const projections:Record<string,{columns:string;order:string;ascending:boolean}>={stories:{columns:'id,title,user_id,created_at,deleted,pinned',order:'created_at',ascending:false},comments:{columns:'id,story_id,user_id,body,created_at,deleted',order:'created_at',ascending:false},tags:{columns:'id,name,color',order:'name',ascending:true},reports:{columns:'id,story_id,comment_id,reason,status,created_at',order:'created_at',ascending:false},admin_audit:{columns:'id,actor,action,target,details,created_at',order:'created_at',ascending:false}};const config=projections[tab];if(!config)throw new Error('Unsupported administration list.');const r=await db.from(tab).select(config.columns).order(config.order,{ascending:config.ascending}).range(page*50,page*50+50);if(r.error)throw r.error;const data=normalizeAdminRows(r.data);setRows(data.slice(0,50));setMore(data.length>50);}}catch(e){setError((e as {message?:string}).message??String(e))}finally{setBusy(false)}},[db,staff,tab,page]);
 useEffect(()=>{void load()},[load]);
 async function act(action:string,target:string|number,data:Record<string,unknown>={}){if(!db||busy)return;setBusy(true);setError('');setNotice('');try{const r=await db.rpc('admin_action',{p_action:action,p_target:String(target),p_data:data});if(r.error)throw r.error;setNotice('Change saved.');await load()}catch(e){setError((e as {message?:string}).message??String(e))}finally{setBusy(false)}}
 function purge(kind:'user'|'post'|'comment',row:Row){
  if(!db||busy||!staff)return;
  const warning=kind==='user'
   ?'This permanently deletes the suspended account. The member’s posts and comments will be preserved and attributed to “deleted user”. Personal votes, bookmarks and submitted reports will be removed. The account will no longer be able to sign in.'
   :kind==='post'
    ?'This permanently deletes the removed post and all its comments, votes, reports and bookmarks.'
    :'This permanently deletes the removed comment and its votes and reports. Any surviving replies will become top-level comments.';
  setConfirmRequest({
   title:kind==='user'?'Permanently delete member?':kind==='post'?'Permanently delete post?':'Permanently delete comment?',
   message:warning+' This action cannot be undone.',
   confirmLabel:'Delete permanently',
   onConfirm:()=>executePurge(kind,row),
  });
 }
 async function executePurge(kind:'user'|'post'|'comment',row:Row){
  if(!db||busy||!staff)return;
  setBusy(true);setError('');setNotice('');
  try{const r=await db.rpc('admin_purge',{p_kind:kind,p_id:String(row.id)});if(r.error)throw r.error;setNotice('Permanently deleted.');await load()}
  catch(e){setError((e as {message?:string}).message??String(e))}finally{setBusy(false)}
 }
 function requestAdminDelete(kind:'post'|'comment'|'tag',row:Row){
  if(busy)return;
  const isTag=kind==='tag';
  setConfirmRequest({
   title:isTag?'Delete tag?':kind==='post'?'Remove post?':'Remove comment?',
   message:isTag
    ?`Delete the tag “${row.name??'this tag'}”? This action cannot be undone.`
    :`Remove this ${kind} from the community? Its content will be erased, but the record will remain until an administrator permanently deletes it.`,
   confirmLabel:isTag?'Delete tag':`Remove ${kind}`,
   onConfirm:()=>act(isTag?'tag_delete':kind==='post'?'story_remove':'comment_remove',row.id),
  });
 }
 async function submitPasswordReset(target:Row,password:string):Promise<string|null>{
  if(!db||!staff)return 'Staff access is required.';
  try{
   const sessionResult=await db.auth.getSession();
   if(sessionResult.error||!sessionResult.data.session)return 'Your session has expired. Sign in again.';
   const response=await fetch('/api/admin/users/password',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${sessionResult.data.session.access_token}`},body:JSON.stringify({userId:String(target.id),password})});
   const result=await response.json().catch(()=>({error:'The server returned an invalid response.'})) as {error?:string;warning?:string};
   if(!response.ok)return result.error??'Password reset failed.';
   setNotice(result.warning??`Password for ${target.username??'the selected member'} was reset successfully.`);
   return null;
  }catch(e){return e instanceof Error?e.message:'Password reset failed.'}
 }
 function taxonomy(row?:Row){setTagDraft({id:row?.id,name:row?.name??'',color:row?.color??'#64748b'})}
 async function saveTag(name:string,color:string):Promise<string|null>{
  if(!db||!staff||!tagDraft)return 'Staff access is required.';
  setNotice('');setError('');
  const result=await db.rpc('admin_action',{p_action:tagDraft.id===undefined?'tag_add':'tag_edit',p_target:String(tagDraft.id??'new'),p_data:{name,color}});
  if(result.error)return result.error.message;
  setNotice('Tag saved.');await load();return null;
 }
 const date=(v?:string)=>v?new Date(v).toLocaleString():'';
 return <main className="admin-shell"><header><a className="brand" href="/">◈ TopGroup</a><strong>Administration</strong><a className="account" href="/">Back to community</a></header>{error&&<p role="alert" className="error">{error}</p>}{loading?<p>Checking access…</p>:!staff?<section className="panel"><h1>Access restricted</h1><p>{uid?'Your account does not have an active staff role.':'Sign in with a staff account on the homepage.'}</p><a href="/">Return to homepage</a></section>:<div className="admin-layout"><aside><p className="meta">Signed in as {role}</p>{tabs.map(([label,key])=><button key={label} className={tab===key?'selected':''} onClick={()=>{setRows([]);setPage(0);setTab(key);setNotice('')}}>{label}</button>)}</aside><section className="admin-content"><div className="admin-heading"><h1>{tabs.find(t=>t[1]===tab)?.[0]}</h1>{tab!=='notifications'&&<button className="admin-icon-action" aria-label="Refresh list" title="Refresh" disabled={busy} onClick={()=>void load()}><RefreshCw size={17}/></button>}</div>{notice&&<p role="status">{notice}</p>}{busy&&<p className="meta">Loading…</p>}{tab==='notifications'?(staff&&db?<AdminNotifications key={uid} db={db}/>:<p>Administrator access required.</p>):!tab?<div className="admin-stats">{['Users','Posts (all)','Comments (all)','Pending reports','Open support requests'].map((s,i)=><div key={s}><span>{s}</span><strong>{counts[i]??'—'}</strong></div>)}</div>:<>{staff&&(tab==='tags')&&<button className="admin-icon-action" aria-label="Add tag" title="Add tag" disabled={busy} onClick={()=>taxonomy()}><Plus size={18}/></button>}<div className="admin-table"><table><thead><tr><th>Record</th>{tab==='profiles'&&<th>Email</th>}<th>Details</th><th>Actions</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{tab==='stories'?<a className="admin-record-link" href={`/?story=${encodeURIComponent(String(row.id))}`}>{row.title??String(row.id)}</a>:<strong>{tab==='support_requests'?row.subject:row.username??row.title??row.name??row.action??String(row.id)}</strong>}<small>{String(row.id)}</small></td>{tab==='profiles'&&<td className="user-email">{row.email??'—'}</td>}<td>{tab==='profiles'?`${row.role} · ${row.approved?'Approved':'Pending approval'} · ${row.suspended?'Suspended':'Active'}`:tab==='support_requests'?<><strong>{row.requester_name??row.username??'member'}</strong><small>{row.status?.replace('_',' ')??'open'} · {row.email??'email unavailable'}</small><p className="support-request-message">{row.message}</p></>:tab==='reports'?<>{row.reason}<small>{row.status} · <a href={'/?story='+row.story_id}>View post</a>{row.comment_id&&` · comment ${row.comment_id}`}</small></>:tab==='comments'?<>{row.deleted?'Removed · ':''}{row.body}<small><a href={'/?story='+row.story_id}>View post</a></small></>:tab==='tags'?<span className="colored-tag" style={{borderColor:row.color}}><span className="tag-dot" style={{backgroundColor:row.color}}/>{row.color}</span>:tab==='admin_audit'?`${row.actor} → ${row.target}`:tab==='stories'&&row.pinned?'📌 Pinned':row.deleted?'Removed':''}<small>{date(row.created_at)}</small></td><td>{tab==='profiles'&&staff&&row.id!==uid&&<details className="user-actions-menu"><summary aria-label="User actions" title="User actions"><MoreHorizontal size={19}/></summary><div className="user-actions-list"><button type="button" disabled={busy} onClick={()=>{if(confirm(row.approved?'Revoke membership approval?':'Approve this member?'))void act('approval',row.id,{approved:!row.approved})}}>{row.approved?'Revoke approval':'Approve member'}</button><label>Change role<select aria-label={`Change role for ${row.username??'member'}`} value={row.role??'user'} disabled={busy} onChange={e=>{const next=e.target.value;if(confirm('Change this user’s role?'))void act('role',row.id,{role:next});else e.currentTarget.value=row.role??'user'}}>{['user','moderator','admin'].map(r=><option key={r} value={r}>{r}</option>)}</select></label><button type="button" disabled={busy} onClick={()=>{if(confirm(row.suspended?'Reinstate this account?':'Suspend this account?'))void act('suspend',row.id,{suspended:!row.suspended})}}>{row.suspended?'Reinstate account':'Suspend account'}</button><button type="button" disabled={busy} onClick={()=>setPasswordTarget(row)}>Reset password</button>{row.suspended&&<button type="button" className="danger" disabled={busy} onClick={()=>void purge('user',row)}>Delete permanently</button>}</div></details>}{tab==='stories'&&!row.deleted&&<button type="button" className="admin-icon-action" disabled={busy} aria-label={row.pinned?'Unpin post':'Pin post'} title={row.pinned?'Unpin post':'Pin post'} onClick={()=>void act('story_pin',row.id,{pinned:!row.pinned})}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-4 1-4 4-1 6-2-2-4 4-2-2 4-4-2-2 6-1 4-4z"/></svg></button>}{(tab==='stories'||tab==='comments')&&!row.deleted&&<button type="button" className="admin-icon-action danger" disabled={busy} aria-label="Remove content" title="Remove" onClick={()=>requestAdminDelete(tab==='stories'?'post':'comment',row)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>}{staff&&(tab==='stories'||tab==='comments')&&row.deleted&&<button type="button" className="admin-icon-action danger" disabled={busy} aria-label="Delete permanently" title="Delete permanently" onClick={()=>void purge(tab==='stories'?'post':'comment',row)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>}{tab==='reports'&&<> {['resolved','dismissed','pending'].filter(s=>s!==row.status).map(s=><button className="admin-icon-action" key={s} disabled={busy} aria-label={`${s} report`} title={s==='resolved'?'Resolve report':s==='dismissed'?'Dismiss report':'Reopen report'} onClick={()=>void act('report_status',row.id,{status:s})}>{s==='resolved'?<CheckCircle2 size={16}/>:s==='dismissed'?<Trash2 size={16}/>:<RotateCcw size={16}/>}</button>)}</>}{tab==='support_requests'&&<div className="support-status-actions"> {(['open','in_progress','resolved'] as const).filter(s=>s!==row.status).map(s=><button className="admin-icon-action" key={s} disabled={busy} aria-label={s==='open'?'Reopen request':s==='in_progress'?'Mark in progress':'Resolve request'} title={s==='open'?'Reopen':s==='in_progress'?'In progress':'Resolve'} onClick={()=>void act('support_status',row.id,{status:s})}>{s==='open'?<RotateCcw size={16}/>:s==='in_progress'?<RefreshCw size={16}/>:<CheckCircle2 size={16}/>}</button>)}</div>}{staff&&(tab==='tags')&&<details className="user-actions-menu"><summary aria-label="Tag actions" title="Tag actions"><MoreHorizontal size={19}/></summary><div className="user-actions-list"><button type="button" disabled={busy} onClick={()=>taxonomy(row)}>Edit tag</button><button type="button" className="danger" disabled={busy} onClick={()=>requestAdminDelete('tag',row)}>Delete tag</button></div></details>}</td></tr>)}</tbody></table>{!rows.length&&!busy&&<p>No records.</p>}</div><div className="admin-pagination"><button className="admin-icon-action" aria-label="Previous page" title="Previous page" disabled={busy||page===0} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={18}/></button><span>Page {page+1}</span><button className="admin-icon-action" aria-label="Next page" title="Next page" disabled={busy||!more} onClick={()=>setPage(p=>p+1)}><ChevronRight size={18}/></button></div></>}</section></div>}{staff&&tab==='tags'&&tagDraft&&<TagDialog tag={tagDraft} onClose={()=>setTagDraft(null)} onSave={saveTag}/>}{staff&&tab==='profiles'&&passwordTarget&&<PasswordResetDialog username={passwordTarget.username??'member'} onClose={()=>setPasswordTarget(null)} onSubmit={password=>submitPasswordReset(passwordTarget,password)}/>}<ConfirmDialog request={confirmRequest} busy={busy} onCancel={()=>setConfirmRequest(null)} onConfirm={()=>{const action=confirmRequest?.onConfirm;setConfirmRequest(null);if(action)void action()}}/></main>
}
