'use client';
import {useRef,useState} from 'react';
import type {KeyboardEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import ContentMarkdown from './content-markdown';

export default function CommentEditor({db,initialValue,busy,onCancel,onSave}:{db:SupabaseClient|null;initialValue:string;busy:boolean;onCancel:()=>void;onSave:(value:string)=>Promise<void>}){
 const [value,setValue]=useState(initialValue),[preview,setPreview]=useState(false),[error,setError]=useState('');
 const area=useRef<HTMLTextAreaElement>(null);
 function insert(before:string,after=''){
  const el=area.current;if(!el)return;const start=el.selectionStart,end=el.selectionEnd,selected=value.slice(start,end)||'text';
  const next=value.slice(0,start)+before+selected+after+value.slice(end);setValue(next);
  requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+before.length,start+before.length+selected.length)});
 }
 function prefix(mark:string){const el=area.current;if(!el)return;const start=el.selectionStart,end=el.selectionEnd;const lineStart=value.lastIndexOf('\n',start-1)+1;const lineEnd=value.indexOf('\n',end);const stop=lineEnd<0?value.length:lineEnd;const selected=value.slice(lineStart,stop);const changed=selected.split('\n').map(line=>line.startsWith(mark)?line.slice(mark.length):mark+line).join('\n');setValue(value.slice(0,lineStart)+changed+value.slice(stop));requestAnimationFrame(()=>{el.focus();el.setSelectionRange(lineStart,lineStart+changed.length)})}
 async function save(){if(busy)return;const body=value.trim();if(!body){setError('Comment cannot be empty.');return}if(body.length>65535){setError('Comment is too long.');return}setError('');try{await onSave(body)}catch(e){setError(e instanceof Error?e.message:String(e))}}
 function keys(e:KeyboardEvent<HTMLTextAreaElement>){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();void save()}if(e.key==='Escape'){e.preventDefault();onCancel()}}
 return <div className="comment-edit-panel">
  <div className="comment-editor-heading"><strong>Edit comment</strong><span className="meta">Markdown supported</span></div>
  <div className="comment-editor-tabs"><button type="button" className={!preview?'selected':''} onClick={()=>setPreview(false)}>Write</button><button type="button" className={preview?'selected':''} onClick={()=>setPreview(true)}>Preview</button></div>
  {!preview?<><div className="comment-editor-toolbar" aria-label="Comment formatting">
   <button type="button" title="Bold" aria-label="Bold" onClick={()=>insert('**','**')}><strong>B</strong></button>
   <button type="button" title="Italic" aria-label="Italic" onClick={()=>insert('*','*')}><em>I</em></button>
   <button type="button" title="Inline code" aria-label="Inline code" onClick={()=>insert('`','`')}>`</button>
   <button type="button" title="Link" aria-label="Insert link" onClick={()=>insert('[','](https://example.com)')}>↗</button>
   <button type="button" title="Quote" aria-label="Quote" onClick={()=>prefix('> ')}>❞</button>
   <button type="button" title="Bullet list" aria-label="Bullet list" onClick={()=>prefix('- ')}>• List</button>
  </div><textarea ref={area} value={value} onChange={e=>setValue(e.target.value)} onKeyDown={keys} maxLength={65535} rows={5} disabled={busy} aria-label="Edit comment text"/></>:<div className="comment-editor-preview"><ContentMarkdown db={db}>{value||'Nothing to preview yet.'}</ContentMarkdown></div>}
  {error&&<p role="alert" className="error">{error}</p>}
  <div className="comment-editor-footer"><small>{value.length.toLocaleString()} / 65,535 · Ctrl+Enter to save · Esc to cancel</small><div><button type="button" disabled={busy} onClick={onCancel}>Cancel</button><button type="button" className="primary" disabled={busy||!value.trim()} onClick={()=>void save()}>{busy?'Saving…':'Save changes'}</button></div></div>
 </div>
}
