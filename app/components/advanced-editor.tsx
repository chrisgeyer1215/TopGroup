'use client';
import {useRef,useState,useEffect} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import ContentMarkdown from './content-markdown';
import dynamic from 'next/dynamic';
const MarkdownInput=dynamic(()=>import('./markdown-input'),{ssr:false,loading:()=> <p role="status">Loading editor…</p>});

const IMAGE_TYPES:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
const MAX_IMAGE=5*1024*1024;
export default function AdvancedEditor({value,onChange,db,uid,onBusy}:{value:string;onChange:(s:string)=>void;db:SupabaseClient|null;uid:string;onBusy:(b:boolean)=>void}){
 const editor=useRef<HTMLDivElement>(null),fileInput=useRef<HTMLInputElement>(null),selection=useRef({start:0,end:0}),latest=useRef(value),uploading=useRef(false),mounted=useRef(true);
 const [preview,setPreview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[rows,setRows]=useState(3),[cols,setCols]=useState(3),[tableOpen,setTableOpen]=useState(false);
 latest.current=value;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 function area(){return editor.current?.querySelector<HTMLTextAreaElement>('textarea')}
 function remember(){const a=area();if(a)selection.current={start:a.selectionStart,end:a.selectionEnd}}
 function insert(before:string,after='',fallback='',block=false,replaceSelection=false){
  const text=latest.current;const start=Math.min(selection.current.start,text.length),end=Math.min(selection.current.end,text.length);const selected=replaceSelection?'':text.slice(start,end)||fallback;
  const prefix=block&&start>0?'\n\n':'';const suffix=block?'\n\n':'';const addition=prefix+before+selected+after+suffix;const next=text.slice(0,start)+addition+text.slice(end);
  if(next.length>65535){setError('Post content cannot exceed 65,535 characters.');return false}
  setError('');latest.current=next;onChange(next);const from=start+prefix.length+before.length;selection.current={start:from,end:from+selected.length};requestAnimationFrame(()=>{area()?.focus();area()?.setSelectionRange(selection.current.start,selection.current.end)});return true;
 }
 function table(){const line=(items:string[])=>'| '+items.join(' | ')+' |';const text=[line(Array.from({length:cols},(_,i)=>`Column ${i+1}`)),line(Array(cols).fill('---')),...Array.from({length:rows},()=>line(Array(cols).fill('Cell')))].join('\n');if(insert(text,'','',true,true))setTableOpen(false)}
 async function upload(files:FileList|File[]){if(!db||!uid||uploading.current||!files.length)return;uploading.current=true;setBusy(true);onBusy(true);setError('');const errors:string[]=[];try{for(const file of Array.from(files)){if(!IMAGE_TYPES[file.type]||file.size>MAX_IMAGE||!file.size){errors.push(`${file.name}: choose a PNG, JPEG, WebP or GIF up to 5 MB.`);continue}const path=`${uid}/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`;const result=await db.storage.from('post-images').upload(path,file,{contentType:file.type,upsert:false});if(result.error){errors.push(`${file.name}: ${result.error.message}`);continue}if(!mounted.current)return;const alt=file.name.replace(/[\[\]\\\r\n]/g,' ').slice(0,100);const text=latest.current;const addition=`\n\n![${alt}](/topgroup-media/${path})\n\n`;if(text.length+addition.length>65535){errors.push(`${file.name}: post is too long; image uploaded but not inserted.`);continue}const next=text+addition;latest.current=next;onChange(next);selection.current={start:next.length,end:next.length};}}catch(e){errors.push(e instanceof Error?e.message:String(e))}finally{uploading.current=false;if(mounted.current){setBusy(false);onBusy(false);setError(errors.join('\n'));if(fileInput.current)fileInput.current.value=''}}}
 function update(next:string){if(next.length>65535){setError('Post content cannot exceed 65,535 characters.');return}latest.current=next;onChange(next);setError('')}
 return <div className="advanced-editor uiw-editor"><div className="editor-tabs" role="group" aria-label="Editor mode"><button type="button" aria-pressed={!preview} onClick={()=>setPreview(false)}>Write</button><button type="button" aria-pressed={preview} onClick={()=>setPreview(true)}>Preview</button></div>
 {tableOpen&&!preview&&<div className="editor-table-options"><label>Columns <select value={cols} onChange={e=>setCols(Number(e.target.value))}>{[2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label><label>Body rows <select value={rows} onChange={e=>setRows(Number(e.target.value))}>{[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n}>{n}</option>)}</select></label><button type="button" onClick={table}>Insert table</button><button type="button" onClick={()=>setTableOpen(false)}>Cancel</button></div>}
 <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e=>{if(e.target.files)void upload(e.target.files)}}/>
 <div hidden={preview} ref={editor} onPasteCapture={e=>{const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();e.stopPropagation();void upload(files)}}} onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}} onDropCapture={e=>{if(e.dataTransfer.files.length){e.preventDefault();e.stopPropagation();void upload(e.dataTransfer.files)}}}><MarkdownInput value={value} onChange={update} onImages={()=>fileInput.current?.click()} onTable={()=>{remember();setTableOpen(v=>!v)}}/></div>
 {preview&&<div className="description editor-preview"><ContentMarkdown db={db}>{value||'Nothing to preview yet.'}</ContentMarkdown></div>}

 {busy&&<p role="status">Uploading images…</p>}{error&&<p role="alert" className="error" style={{whiteSpace:'pre-line'}}>{error}</p>}<p className="meta">Markdown supported. Attach, paste or drop images (PNG, JPEG, WebP, GIF; 5 MB each). Images are stored privately and inserted at the end of the post. {value.length.toLocaleString()} / 65,535 characters.</p></div>
}
