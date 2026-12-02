'use client';
import {useEffect,useMemo,useState,memo} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import Markdown from 'react-markdown';
import type {Components} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

export const PRIVATE_IMAGE=/^\/topgroup-media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp|gif))$/i;
export function PrivateImage({db,path,alt}:{db:SupabaseClient|null;path:string;alt:string}){
 const [source,setSource]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{let live=true,url='';setSource('');setFailed(false);if(db){void (async()=>{try{const r=await db.storage.from('post-images').download(path);if(!live)return;if(r.error||!r.data||!['image/png','image/jpeg','image/webp','image/gif'].includes(r.data.type)){setFailed(true);return}url=URL.createObjectURL(r.data);setSource(url)}catch{if(live)setFailed(true)}})()}return()=>{live=false;if(url)URL.revokeObjectURL(url)}},[db,path]);
 if(!db||failed)return <span className="image-placeholder">Image unavailable: {alt||'attachment'}</span>;
 if(!source)return <span className="image-placeholder">Loading image…</span>;
 return <img className="post-image" src={source} alt={alt} decoding="async" loading="lazy"/>;
}
/** Shared renderer for discussions and preview. Private images use authenticated downloads. */
function ContentMarkdown({children,db=null}:{children:string;db?:SupabaseClient|null}){
 const components=useMemo<Components>(()=>({img:({src,alt})=>{const match=typeof src==='string'?PRIVATE_IMAGE.exec(src):null;return match?<PrivateImage key={match[1]} db={db} path={match[1]} alt={alt??''}/>:<span className="image-placeholder">External image not loaded: {alt||'image'}</span>},table:({node,...props})=><div className="markdown-table-scroll"><table {...props}/></div>}),[db]);
 return <div className="content-markdown"><Markdown remarkPlugins={[remarkGfm,remarkBreaks]} components={components}>{children}</Markdown></div>
}

export default memo(ContentMarkdown);
