'use client';
import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import {connect} from '../../lib/supabase';
import type {SupabaseClient} from '@supabase/supabase-js';

// Only allow destinations implemented by this application; never redirect off-site.
function destination(){
 const next=new URLSearchParams(window.location.search).get('next')||'/';
 if(next==='/'||next==='/admin'||next==='/profile'||/^\/users\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(next)||next==='/posts/new'||/^\/posts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/edit$/i.test(next))return next;
 if(next.startsWith('/?')){const id=new URLSearchParams(next.slice(2)).get('story');if(id&&/^[0-9a-f-]{36}$/i.test(id))return '/?story='+encodeURIComponent(id)}
 return '/';
}
export default function Login(){
 const [db,setDb]=useState<SupabaseClient|null>(null),[signup,setSignup]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(false);
 async function checkApproval(c:SupabaseClient){const r=await c.rpc('is_approved_member');if(r.error)throw r.error;if(r.data===true){window.location.replace(destination());return}setPending(true);setNotice('Your account is awaiting administrator approval.');}
 useEffect(()=>{let live=true;try{const c=connect();setDb(c);const {data}=c.auth.onAuthStateChange((_,session)=>{if(session)setTimeout(async()=>{try{const r=await c.auth.getUser();if(live&&!r.error&&r.data.user)await checkApproval(c)}catch(e){if(live)setError(String(e))}},0)});return()=>{live=false;data.subscription.unsubscribe()}}catch(e){setError(String(e))}},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!db||busy)return;const f=new FormData(e.currentTarget);setBusy(true);setError('');setNotice('');
  try{const email=String(f.get('email')).trim(),password=String(f.get('password'));const r=signup?await db.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+'/login?next='+encodeURIComponent(destination())}}):await db.auth.signInWithPassword({email,password});if(r.error)throw r.error;if(!r.data.session){setSignup(false);setNotice('Check your email to confirm your account, then sign in.')}else{const user=await db.auth.getUser();if(user.error||!user.data.user)throw new Error('Could not verify your session. Please sign in again.');await checkApproval(db)}}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 return <main className="login-shell"><section className="panel"><div className="brand"><span>◈</span> TopGroup</div><h1>{signup?'Create your account':'Log in'}</h1><p>This community is available to approved members only.</p>{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}{pending?<><button onClick={()=>db&&void checkApproval(db).catch(e=>setError(String(e)))}>Check approval again</button><button onClick={()=>db&&void db.auth.signOut().then(r=>{if(r.error)setError(r.error.message);else{setPending(false);setNotice('')}})}>Log out</button></>:<><form onSubmit={submit}><label>Email<input name="email" type="email" autoComplete="email" required/></label><label>Password<input name="password" type="password" autoComplete={signup?'new-password':'current-password'} minLength={signup?8:undefined} required/></label><button disabled={busy||!db}>{busy?'Please wait…':signup?'Sign up':'Log in'}</button></form><p>{signup?'Already a member?':'Not a member?'} <button type="button" onClick={()=>{setSignup(!signup);setError('');setNotice('')}} disabled={busy}>{signup?'Log in':'Sign up'}</button></p></>}</section></main>
}
