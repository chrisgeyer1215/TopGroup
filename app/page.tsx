'use client';
import {useEffect,useState,useCallback,useMemo,useRef} from 'react';
import type {FormEvent} from 'react';
import type {SupabaseClient,Session} from '@supabase/supabase-js';
import ContentMarkdown from './components/content-markdown';
import CommentEditor from './components/comment-editor';
import Notifications from './components/notifications';
import SupportRequest from './components/support-request';
import ConfirmDialog,{type ConfirmDialogRequest} from './components/confirm-dialog';
import {connect} from '../lib/supabase';
import {Bookmark,ChevronLeft,ChevronRight,Flag,MessageCircle,Pencil,Pin,Plus,Reply,Trash2} from 'lucide-react';

type Story={id:string;user_id:string|null;title:string;url:string|null;description:string;created_at:string;deleted:boolean;pinned?:boolean;pinned_at?:string|null};
type Comment={id:string;story_id:string;user_id:string|null;parent_comment_id:string|null;body:string;created_at:string;deleted:boolean};
type Tag={id:number;name:string;color:string};
type Total={story_id:string;comment_id:string|null;score:number;my_vote:number};
type Profile={id:string;username:string};
type Voter={username:string;vote_value:number};

const POSTS_PER_PAGE=20;
const MAX_FEED_PAGE=500001;
type PageToken=number|'ellipsis';
function getPageTokens(currentPage:number,totalPages:number):PageToken[]{
 if(totalPages<1)return [];
 if(totalPages<=7)return Array.from({length:totalPages},(_,i)=>i+1);
 const current=Math.min(Math.max(1,currentPage),totalPages);
 const pages=new Set<number>([1,totalPages]);
 for(let n=current-2;n<=current+2;n++)if(n>1&&n<totalPages)pages.add(n);
 // Keep seven numbered buttons at the edges as well. Near the beginning,
 // fill forward; near the end, preserve page 2 after page 1 and fill backward.
 if(current<=totalPages/2){
  let candidate=Math.max(...[...pages].filter(n=>n<totalPages))+1;
  while(pages.size<7&&candidate<totalPages)pages.add(candidate++);
 }else{
  if(pages.size<7)pages.add(2);
  let candidate=Math.min(...[...pages].filter(n=>n>2))-1;
  while(pages.size<7&&candidate>1)pages.add(candidate--);
 }
 const ordered=[...pages].sort((a,b)=>a-b);
 const tokens:PageToken[]=[];
 ordered.forEach((n,i)=>{
  if(i>0&&n-ordered[i-1]>1)tokens.push('ellipsis');
  tokens.push(n);
 });
 return tokens;
}

export default function Home(){
 const [db,setDb]=useState<SupabaseClient|null>(null),[session,setSession]=useState<Session|null>(null),[stories,setStories]=useState<Story[]>([]),[comments,setComments]=useState<Comment[]>([]),[profiles,setProfiles]=useState<Profile[]>([]),[tags,setTags]=useState<Tag[]>([]),[taggings,setTaggings]=useState<{story_id:string;tag_id:number}[]>([]),[totals,setTotals]=useState<Total[]>([]),[saved,setSaved]=useState<string[]>([]),[pinnedStories,setPinnedStories]=useState<Story[]>([]);
 const [selected,setSelected]=useState(''),[mode,setMode]=useState('new'),[query,setQuery]=useState(''),[filter,setFilter]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true),[reply,setReply]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const uid=session?.user.id;
 const [page,setPage]=useState(1),[search,setSearch]=useState(''),[totalCount,setTotalCount]=useState(0),[commentLimit,setCommentLimit]=useState(100),[counts,setCounts]=useState<Record<string,number>>({}),[hasMoreComments,setHasMoreComments]=useState(false);
 const [editingComment,setEditingComment]=useState<string|null>(null),[supportOpen,setSupportOpen]=useState(false),[confirmRequest,setConfirmRequest]=useState<ConfirmDialogRequest|null>(null);
 const [voterLists,setVoterLists]=useState<Record<string,Voter[]>>({}),[voterLoading,setVoterLoading]=useState<Record<string,boolean>>({}),[votePending,setVotePending]=useState<Record<string,boolean>>({});
 const requestId=useRef(0);
 const [loadedStory,setLoadedStory]=useState<string|null>(null);
 function feedHref(next:{story?:string;tag?:string;page?:number;mode?:string;q?:string}={}){
  const params=new URLSearchParams();
  params.set('page',String(Math.min(MAX_FEED_PAGE,Math.max(1,Math.floor(next.page??page)))));
  const nextMode=next.mode??mode,nextTag=next.tag??filter,nextStory=next.story??selected,nextQuery=next.q??search;
  if(nextMode!=='new')params.set('mode',nextMode);
  if(nextTag)params.set('tag',nextTag);
  if(nextStory)params.set('story',nextStory);
  if(nextQuery)params.set('q',nextQuery);
  return `/?${params.toString()}`;
 }
 const writeFeedUrl=useCallback((next:{story?:string;tag?:string;page?:number;mode?:string;q?:string}={},replace=false)=>{
  const href=feedHref(next);
  if(replace)history.replaceState({},'',href);else history.pushState({},'',href);
 },[page,mode,filter,selected,search]);
 useEffect(()=>{const timer=setTimeout(()=>{if(query!==search){setSearch(query);setPage(1);setTotalCount(0);setSelected('');setReply(null);setEditingComment(null);writeFeedUrl({story:'',page:1,q:query},true)}},300);return()=>clearTimeout(timer)},[query,search,filter,mode,selected,page,writeFeedUrl]);
 const [authReady,setAuthReady]=useState(false);
 const [loadedFor,setLoadedFor]=useState('');
 const [staffId,setStaffId]=useState('');
 useEffect(()=>{let active=true;setStaffId('');if(db&&uid)void db.rpc('staff_role').then(({data,error})=>{if(active&&!error&&(data==='admin'||data==='moderator'))setStaffId(uid)});return()=>{active=false}},[db,uid]);
 useEffect(()=>{let live=true;let revision=0;let checkingId='';try{const c=connect();setDb(c);const {data}=c.auth.onAuthStateChange((_,s)=>{if(!live)return;if(s&&checkingId===s.user.id)return;const n=++revision;checkingId=s?.user.id??'';if(!s){setSession(null);setAuthReady(true);window.location.replace('/login?next='+encodeURIComponent(location.pathname+location.search));return}setAuthReady(false);setLoadedFor('');setSession(null);setReply(null);setTimeout(async()=>{if(!live||n!==revision)return;try{const r=await c.auth.getUser();if(!live||n!==revision)return;if(r.error||!r.data.user||r.data.user.id!==s.user.id){setSession(null);window.location.replace('/login?next='+encodeURIComponent(location.pathname+location.search));return}const approval=await c.rpc('is_approved_member');if(!live||n!==revision)return;if(approval.error||approval.data!==true){setSession(null);window.location.replace('/login?next='+encodeURIComponent(location.pathname+location.search));return}setSession(s);setAuthReady(true)}catch(e){if(live&&n===revision){checkingId='';setError(String(e))}}},0)});return()=>{live=false;data.subscription.unsubscribe()}}catch(e){setError(String(e));}},[]);
 const reload=useCallback(async()=>{
  if(!db||!uid||!authReady)return;
  const n=++requestId.current;
  try{
   const r=await db.rpc('community_page',{p_mode:mode,p_query:search,p_tag:filter?Number(filter):null,p_offset:(page-1)*POSTS_PER_PAGE,p_story:selected||null,p_comment_limit:commentLimit});
   if(n!==requestId.current)return;
   if(r.error){if(r.error.code==='42501'){setLoadedFor('');setSession(null);window.location.replace('/login?next='+encodeURIComponent(location.pathname+location.search));return}throw new Error(r.error.message)}
   const d=r.data;
   const nextTotalCount=Number(d.total_count??0);
   const nextTotalPages=Math.min(MAX_FEED_PAGE,Math.max(1,Math.ceil(nextTotalCount/POSTS_PER_PAGE)));
   if(!selected&&page>nextTotalPages){setPage(nextTotalPages);writeFeedUrl({page:nextTotalPages},true);return}
   setStories(d.stories);setComments(d.comments);setProfiles(d.profiles);setTags(d.tags);setTaggings(d.taggings);setTotals(d.totals);setSaved(d.saved);setCounts(d.counts);setPinnedStories(d.pinned_stories??[]);setTotalCount(nextTotalCount);setHasMoreComments(d.has_more_comments);setLoadedStory(selected);setLoadedFor(uid);
  }catch(e){if(n===requestId.current)setError(e instanceof Error?e.message:String(e))}
  finally{if(n===requestId.current)setLoading(false)}
 },[db,uid,authReady,mode,search,filter,page,selected,commentLimit,writeFeedUrl]);
 const latestReload=useRef(reload);
 useEffect(()=>{latestReload.current=reload;setLoading(true);void reload();return()=>{requestId.current++}},[reload]);
 useEffect(()=>{if(!db||!uid||!authReady)return;let live=true;const verify=async()=>{const r=await db.rpc('is_approved_member');if(live&&(r.error||r.data!==true)){setLoadedFor('');setSession(null);window.location.replace('/login?next='+encodeURIComponent(location.pathname+location.search))}};const tick=()=>{if(document.visibilityState==='visible')void verify()};const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);window.addEventListener('focus',tick);return()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',tick)}},[db,uid,authReady]);
 useEffect(()=>{const sync=()=>{
  const params=new URLSearchParams(location.search);
  const rawPage=Number(params.get('page')??'1');
  const nextPage=Number.isSafeInteger(rawPage)&&rawPage>0?Math.min(rawPage,MAX_FEED_PAGE):1;
  const requestedMode=params.get('mode')??'new';
  const nextMode=['hot','new','top','saved'].includes(requestedMode)?requestedMode:'new';
  const nextTag=params.get('tag')??'',nextStory=params.get('story')??'',nextQuery=params.get('q')??'';
  setSelected(nextStory);setFilter(nextTag);setPage(nextPage);setMode(nextMode);setSearch(nextQuery);setQuery(nextQuery);setTotalCount(0);
  setCommentLimit(100);setReply(null);setEditingComment(null);
  const canonical=new URLSearchParams();canonical.set('page',String(nextPage));
  if(nextMode!=='new')canonical.set('mode',nextMode);if(nextTag)canonical.set('tag',nextTag);if(nextStory)canonical.set('story',nextStory);if(nextQuery)canonical.set('q',nextQuery);
  const href=`/?${canonical.toString()}`;
  if(location.pathname!=='/'||location.search!==`?${canonical.toString()}`)history.replaceState({},'',href);
 };sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync)},[]);
 function route(story:string,tag=filter,nextPage=page){writeFeedUrl({story,tag,page:nextPage});setSelected(story);setFilter(tag);setPage(nextPage);setReply(null);setEditingComment(null);setCommentLimit(100)}
 function open(id:string){if(id===selected)return;route(id,filter,page)}
 function selectTag(id:string){setTotalCount(0);route('',id,1)}
 function changePage(nextPage:number){const next=Math.min(MAX_FEED_PAGE,Math.max(1,nextPage),Math.max(1,Math.ceil(totalCount/POSTS_PER_PAGE)));if(next===page)return;setPage(next);writeFeedUrl({page:next})}
 function changeMode(nextMode:string){if(nextMode==='saved'&&!requireUser())return;setMode(nextMode);setSelected('');setTotalCount(0);setPage(1);setReply(null);setEditingComment(null);writeFeedUrl({story:'',mode:nextMode,page:1})}
 function goHome(){setMode('new');setSearch('');setQuery('');setFilter('');setSelected('');setTotalCount(0);setPage(1);setReply(null);setEditingComment(null);writeFeedUrl({story:'',tag:'',mode:'new',q:'',page:1})}
 const names=useMemo(()=>new Map(profiles.map(p=>[p.id,p.username])),[profiles]);
 const scores=useMemo(()=>new Map(totals.map(t=>[`${t.story_id}:${t.comment_id??''}`,t])),[totals]);
 const tagMap=useMemo(()=>{const byId=new Map(tags.map(t=>[t.id,t])),out=new Map<string,Tag[]>();for(const g of taggings){const t=byId.get(g.tag_id);if(t){const list=out.get(g.story_id)??[];list.push(t);out.set(g.story_id,list)}}return out},[tags,taggings]);
 const children=useMemo(()=>{const out=new Map<string,Comment[]>();for(const c of comments){const key=`${c.story_id}:${c.parent_comment_id??''}`,list=out.get(key)??[];list.push(c);out.set(key,list)}return out},[comments]);
 function name(id:string|null){return id?names.get(id)??'member':'deleted user'}
 function author(id:string|null){return id?<a href={`/users/${id}`}>{name(id)}</a>:<span className="deleted-author">deleted user</span>}
 function score(s:string,c:string|null=null){return scores.get(`${s}:${c??''}`)??{score:0,my_vote:0}}
 function storyTags(id:string){return tagMap.get(id)??[]}
 function requireUser(){if(!uid){window.location.replace('/login');return false}return true}
 async function vote(s:string,c:string|null,v:number){
  if(!requireUser()||!db)return;const key=`${s}:${c??''}`;if(votePending[key])return;
  const current=score(s,c),next=current.my_vote===v?0:v,delta=next-current.my_vote;
  setVotePending(old=>({...old,[key]:true}));setError('');
  setTotals(old=>{const found=old.some(x=>x.story_id===s&&x.comment_id===c);return found?old.map(x=>x.story_id===s&&x.comment_id===c?{...x,score:x.score+delta,my_vote:next}:x):[...old,{story_id:s,comment_id:c,score:delta,my_vote:next}]});
  setVoterLists(old=>{const copy={...old};delete copy[s];return copy});
  try{const r=await db.rpc('cast_vote',{p_story:s,p_comment:c,p_value:v});if(r.error)throw r.error;}
  catch(e){setError(e instanceof Error?e.message:String(e));await latestReload.current()}
  finally{setVotePending(old=>({...old,[key]:false}))}
 }
 async function loadVoters(story:string){if(!db||Object.prototype.hasOwnProperty.call(voterLists,story)||voterLoading[story])return;setVoterLoading(old=>({...old,[story]:true}));try{const r=await db.rpc('post_vote_voters',{p_story:story});if(r.error)throw r.error;setVoterLists(old=>({...old,[story]:(r.data??[]) as Voter[]}))}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setVoterLoading(old=>({...old,[story]:false}))}}
 function voting(s:string,c:string|null=null,showVoters=false){const v=score(s,c);const voters=voterLists[s]??[];return <div className={`votes ${showVoters?'votes-with-voters':''}`}><button disabled={busy||votePending[`${s}:${c??''}`]} aria-label="Upvote" aria-pressed={v.my_vote===1} title="Upvote" className={`vote-button vote-up ${v.my_vote===1?'active':''}`} onClick={()=>vote(s,c,1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 14 7-7 7 7"/></svg></button><div className="vote-score" tabIndex={showVoters?0:undefined} aria-label={`${v.score} net votes`} onMouseEnter={()=>{if(showVoters)void loadVoters(s)}}><b>{v.score}</b>{showVoters&&<div className="vote-voters-tooltip" role="tooltip"><strong>People who voted</strong>{voterLoading[s]?<span>Loading…</span>:!voters.length?<span>No votes yet.</span>:<><div><b>Upvoted ({voters.filter(x=>x.vote_value===1).length})</b>{voters.filter(x=>x.vote_value===1).map((x,i)=><span key={`u${i}`}>{x.username}</span>)}</div><div><b>Downvoted ({voters.filter(x=>x.vote_value===-1).length})</b>{voters.filter(x=>x.vote_value===-1).map((x,i)=><span key={`d${i}`}>{x.username}</span>)}</div></>}</div>}</div><button disabled={busy||votePending[`${s}:${c??''}`]} aria-label="Downvote" aria-pressed={v.my_vote===-1} title="Downvote" className={`vote-button vote-down ${v.my_vote===-1?'active':''}`} onClick={()=>vote(s,c,-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 10 7 7 7-7"/></svg></button></div>}
 async function addComment(e:FormEvent<HTMLFormElement>,story:string,parent:string|null){
  e.preventDefault();if(!db||!uid||busy)return;
  const form=e.currentTarget,body=String(new FormData(form).get('body')??'').trim();
  if(!body)return;
  setBusy(true);setError('');setNotice('');
  try{
   const r=await db.from('comments').insert({story_id:story,parent_comment_id:parent,body})
    .select('id,story_id,user_id,parent_comment_id,body,created_at,deleted').single();
   if(r.error)throw r.error;
   setComments(old=>[...old,r.data as Comment]);
   setCounts(old=>({...old,[story]:(old[story]??0)+1}));
   form.reset();setReply(null);setNotice('Comment posted.');
  }catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }
 async function saveEditedComment(id:string,body:string){
  if(!db||busy)return;setBusy(true);setError('');
  try{
   const r=await db.from('comments').update({body}).eq('id',id);
   if(r.error)throw r.error;
   setComments(old=>old.map(c=>c.id===id?{...c,body}:c));
   setEditingComment(null);setNotice('Comment updated.');
  }catch(e){setError(e instanceof Error?e.message:String(e));throw e}
  finally{setBusy(false)}
 }
 function report(s:string,c:string|null){
  if(!db||!requireUser()||busy)return;
  const reason=prompt('Why are you reporting this content?');
  if(!reason?.trim())return;
  setBusy(true);setError('');setNotice('');
  void (async()=>{try{const r=await db.from('reports').insert({story_id:s,comment_id:c,reason:reason.trim()});if(r.error)throw r.error;setNotice('Report submitted.')}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}})();
 }
 function save(s:string){
  if(!db||!uid){requireUser();return}if(busy)return;
  const wasSaved=saved.includes(s);setBusy(true);setError('');
  void (async()=>{try{const r=wasSaved?await db.from('saved_stories').delete().eq('story_id',s).eq('user_id',uid):await db.from('saved_stories').insert({story_id:s});if(r.error)throw r.error;setSaved(old=>wasSaved?old.filter(id=>id!==s):[...old,s])}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}})();
 }
 function togglePin(story:Story){
  if(!db||!uid||staffId!==uid||busy)return;
  const pinned=!story.pinned,now=new Date().toISOString();setBusy(true);setError('');
  void (async()=>{try{const r=await db.rpc('admin_action',{p_action:'story_pin',p_target:story.id,p_data:{pinned}});if(r.error)throw r.error;const updated={...story,pinned,pinned_at:pinned?now:null};setStories(old=>old.map(item=>item.id===story.id?updated:item));setPinnedStories(old=>pinned?[updated,...old.filter(item=>item.id!==story.id)]:old.filter(item=>item.id!==story.id))}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}})();
 }
 function remove(table:'stories'|'comments',id:string){
  if(!db||busy)return;
  const kind=table==='stories'?'post':'comment';
  setConfirmRequest({
   title:`Delete ${kind}?`,
   message:`This removes your ${kind} from the community. Its content will be hidden and marked as deleted. This action may not be reversible from your account.`,
   confirmLabel:`Delete ${kind}`,
   onConfirm:()=>executeRemove(table,id),
  });
 }
 async function executeRemove(table:'stories'|'comments',id:string){
  if(!db||busy)return;
  setBusy(true);setError('');
  try{
   const r=await db.from(table).update({deleted:true}).eq('id',id);
   if(r.error)throw r.error;
   if(table==='stories'){
    setStories(old=>old.map(item=>item.id===id?{...item,deleted:true,title:'[deleted]',description:'',url:null,pinned:false,pinned_at:null}:item));
    setPinnedStories(old=>old.filter(item=>item.id!==id));
   }else setComments(old=>old.map(item=>item.id===id?{...item,deleted:true,body:'[deleted]'}:item));
   setNotice('Content removed.');
  }catch(e){setError(e instanceof Error?e.message:String(e))}
  finally{setBusy(false)}
 }
 function editor(s:string,p:string|null){return <form className="comment-form" onSubmit={e=>addComment(e,s,p)}><textarea name="body" required maxLength={65535} placeholder="Write a thoughtful reply (Markdown supported)"/><button disabled={busy}>Post comment</button>{p&&<button type="button" onClick={()=>setReply(null)}>Cancel</button>}</form>}
 function branch(s:string,parent:string|null,depth=0):React.ReactNode{return (children.get(`${s}:${parent??''}`)??[]).map(c=><article className="comment" key={c.id}><div className="comment-row">{!c.deleted&&voting(s,c.id)}<div className="content"><div className="meta">{author(c.user_id)} · {new Date(c.created_at).toLocaleString()}</div>{editingComment===c.id?<CommentEditor key={c.id} db={db} uid={uid??''} initialValue={c.body} busy={busy} onCancel={()=>setEditingComment(null)} onSave={body=>saveEditedComment(c.id,body)}/>:<ContentMarkdown db={db}>{c.deleted?'[deleted]':c.body}</ContentMarkdown>}{!c.deleted&&<div className="actions"><div className="content-icon-actions">{depth<18&&<button className="content-icon-button" aria-label="Reply" title="Reply" onClick={()=>requireUser()&&setReply(c.id)}><Reply size={15}/></button>}<button className="content-icon-button" aria-label="Report comment" title="Report" onClick={()=>report(s,c.id)}><Flag size={15}/></button>{uid===c.user_id&&<><button className="content-icon-button" aria-label="Edit comment" title="Edit" onClick={()=>setEditingComment(c.id)}><Pencil size={15}/></button><button className="content-icon-button danger" aria-label="Delete comment" title="Delete" onClick={()=>remove('comments',c.id)}><Trash2 size={15}/></button></>}</div></div>}{reply===c.id&&editor(s,c.id)}</div></div>{branch(s,c.id,depth+1)}</article>)}
 const visible=stories.filter(s=>!s.deleted);
 const totalPages=Math.min(MAX_FEED_PAGE,Math.max(1,Math.ceil(totalCount/POSTS_PER_PAGE)));
 const pageTokens=getPageTokens(page,totalPages);
 const current=loadedStory===selected?stories.find(s=>s.id===selected):undefined;
 function storyRow(s:Story){return <div className="story" key={s.id}>{!s.deleted&&voting(s.id,null,true)}<div className="content"><h2>{s.url&&!s.deleted?<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>:<button className="title-link" onClick={()=>open(s.id)}>{s.title}</button>}{s.pinned&&<span className="pinned-label">Pinned</span>}{staffId===uid&&<button type="button" className="post-pin-action" title={s.pinned?'Unpin post':'Pin post'} aria-label={s.pinned?'Unpin post':'Pin post'} disabled={busy} onClick={()=>togglePin(s)}><Pin size={16}/></button>}</h2><div className="tags">{storyTags(s.id).map(t=><button className="colored-tag" style={{borderColor:t.color}} key={t.id} onClick={()=>selectTag(String(t.id))}><span className="tag-dot" style={{backgroundColor:t.color}}/>{t.name}</button>)}</div><div className="meta">by {author(s.user_id)} · {new Date(s.created_at).toLocaleDateString()} · <button className="content-icon-button" aria-label={`${counts[s.id]??0} comments`} title="Open discussion" onClick={()=>open(s.id)}><MessageCircle size={15}/><span>{counts[s.id]??0}</span></button> · <button className="content-icon-button" aria-label={saved.includes(s.id)?'Unsave post':'Save post'} title={saved.includes(s.id)?'Unsave':'Save'} aria-pressed={saved.includes(s.id)} onClick={()=>save(s.id)}><Bookmark size={15}/></button> · <button className="content-icon-button" aria-label="Report post" title="Report" onClick={()=>report(s.id,null)}><Flag size={15}/></button>{uid===s.user_id&&!s.deleted&&<> · <button className="content-icon-button" aria-label="Edit post" title="Edit" onClick={()=>window.location.assign(`/posts/${s.id}/edit`)}><Pencil size={15}/></button> · <button className="content-icon-button danger" aria-label="Delete post" title="Delete" onClick={()=>remove('stories',s.id)}><Trash2 size={15}/></button></>}</div></div></div>}
 if(!authReady||!uid)return <main><p role="status">Checking membership…</p>{error&&<p role="alert" className="error">{error}</p>}</main>;
 if(loadedFor!==uid)return <main><p role="status">Loading discussions…</p>{error&&<><p role="alert" className="error">{error}</p><button onClick={()=>void reload()}>Retry</button></>}</main>;
 return <main><header><button className="brand" onClick={goHome}><span>◈</span> TopGroup</button><nav>{['hot','new','top','saved'].map(m=><button key={m} className={mode===m?'chosen':''} onClick={()=>changeMode(m)}>{m}</button>)}</nav><div className="account">{uid&&db&&<Notifications key={uid} db={db} uid={uid}/>}<details className="site-menu"><summary aria-label="Open account menu" title="Account menu"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></summary><div className="site-menu-panel">{uid&&<><a href="/profile">My profile · {name(uid)}</a><button type="button" onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setSupportOpen(true)}}>Contact support</button>{staffId===uid&&<a href="/admin">Administration</a>}<button type="button" onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');if(db)void (async()=>{const r=await db.auth.signOut();if(r.error)setError(r.error.message);else{setSession(null);window.location.replace('/login')}})()}}>Log out</button></>}</div></details></div></header><section className="toolbar"><input aria-label="Search posts" placeholder="Search posts…" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Filter tags" value={filter} onChange={e=>selectTag(e.target.value)}><option value="">All tags</option>{[...tags].sort((a,b)=>a.name.localeCompare(b.name)).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><button className="primary" onClick={()=>requireUser()&&window.location.assign('/posts/new')}><Plus size={16}/> New post</button></section>{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}<div className="community-layout"><div className="community-main">{selected?current?<section><button onClick={()=>open('')}>← All posts</button>{storyRow(current)}{!current.deleted&&<div className="description"><ContentMarkdown db={db}>{current.description}</ContentMarkdown></div>}<h3>Discussion</h3>{!current.deleted&&(uid?editor(current.id,null):<a href="/login">Log in to comment</a>)}{branch(current.id,null)}{hasMoreComments&&<button disabled={loading||commentLimit>=10000} onClick={()=>setCommentLimit(n=>Math.min(n+100,10000))}>{commentLimit>=10000?'Discussion display limit reached':'Load more comments'}</button>}</section>:<p>{loading?'Loading discussion…':'Post not found.'}</p>:<section>{loading||loadedStory!==''?<p role="status">Loading posts…</p>:<>{visible.map(storyRow)}{!visible.length&&<p>No posts found.</p>}</>}{totalCount>0&&<nav className="feed-pagination" aria-label="Post list pages">
 <button className="feed-page-arrow" type="button" aria-label="Previous page" title="Previous page" disabled={loading||page<=1} onClick={()=>changePage(page-1)}><ChevronLeft size={17}/></button>
 {pageTokens.map((token,index)=>token==='ellipsis'?<span className="feed-page-ellipsis" key={`ellipsis-${index}`} aria-hidden="true">…</span>:<button key={token} type="button" className={`feed-page-number${token===page?' is-current':''}`} aria-label={`Page ${token}`} aria-current={token===page?'page':undefined} disabled={loading||token===page} onClick={()=>changePage(token)}>{token}</button>)}
 <button className="feed-page-arrow" type="button" aria-label="Next page" title="Next page" disabled={loading||page>=totalPages} onClick={()=>changePage(page+1)}><ChevronRight size={17}/></button>
 <span className="feed-page-status">Page {page} of {totalPages}</span>
 </nav>}</section>}</div><aside className="pinned-sidebar"><h3><span aria-hidden="true">📌</span> Pinned posts</h3>{pinnedStories.length?<ul>{pinnedStories.map(post=><li key={post.id}><a href={feedHref({story:post.id})} onClick={e=>{e.preventDefault();open(post.id)}}>{post.title}</a><small>by {name(post.user_id)}</small></li>)}</ul>:<p className="meta">No pinned posts yet.</p>}</aside></div><footer>Community discussions · Based on the TopGroup project</footer>{db&&<SupportRequest db={db} open={supportOpen} onClose={()=>setSupportOpen(false)}/>}<ConfirmDialog request={confirmRequest} busy={busy} onCancel={()=>setConfirmRequest(null)} onConfirm={()=>{const action=confirmRequest?.onConfirm;setConfirmRequest(null);if(action)void action()}}/></main>
}
