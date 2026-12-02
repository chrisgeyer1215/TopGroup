'use client';
import {useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {EditorContent,useEditor,ReactNodeViewRenderer,NodeViewWrapper} from '@tiptap/react';
import type {NodeViewProps} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {Markdown} from '@tiptap/markdown';
import {TableKit} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import {Bold,Italic,Strikethrough,Heading2,Heading3,Quote,List,ListOrdered,ListChecks,Code,SquareCode,Minus,Link,ImagePlus,Table,Undo2,Redo2,Trash2,Plus} from 'lucide-react';
import {PrivateImage,PRIVATE_IMAGE} from './content-markdown';
const TYPES:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
const LIMIT=65535;
type Props={value:string;onChange:(s:string)=>void;db:SupabaseClient|null;uid:string;onBusy:(b:boolean)=>void};
export default function VisualEditor({value,onChange,db,uid,onBusy}:Props){
 const latest=useRef(value),callbacks=useRef({onChange,onBusy}),fileInput=useRef<HTMLInputElement>(null),mounted=useRef(true),uploading=useRef(false);
 callbacks.current={onChange,onBusy};
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[tableOpen,setTableOpen]=useState(false),[rows,setRows]=useState(3),[cols,setCols]=useState(3);
 const editor=useEditor({immediatelyRender:false,shouldRerenderOnTransaction:true,
  extensions:[StarterKit.configure({link:{openOnClick:false,autolink:true,defaultProtocol:'https'},underline:false}),TableKit.configure({table:{resizable:false}}),TaskList,TaskItem.configure({nested:true}),Image.extend({addNodeView(){return ReactNodeViewRenderer(function SecureImage({node,selected}:NodeViewProps){const match=PRIVATE_IMAGE.exec(String(node.attrs.src??''));return <NodeViewWrapper className={'visual-image'+(selected?' selected':'')} contentEditable={false}>{match?<PrivateImage db={db} path={match[1]} alt={String(node.attrs.alt??'')}/>:<span className="image-placeholder">External image not loaded: {String(node.attrs.alt||'image')}</span>}</NodeViewWrapper>})}}),Markdown.configure({markedOptions:{gfm:true,breaks:true}})],
  content:value,contentType:'markdown',editorProps:{attributes:{'aria-label':'Description',role:'textbox','aria-multiline':'true',class:'visual-content'}},
  onUpdate:({editor:e})=>{const next=e.getMarkdown();if(next.length>LIMIT){setError('Post content cannot exceed 65,535 characters.');e.commands.setContent(latest.current,{contentType:'markdown',emitUpdate:false});return}latest.current=next;callbacks.current.onChange(next);setError('')}
 });
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 // A normal edit must not reset the document or caret. External resets (Discard draft) do.
 useEffect(()=>{if(editor&&value!==latest.current){latest.current=value;editor.commands.setContent(value,{contentType:'markdown',emitUpdate:false})}},[editor,value]);
 useEffect(()=>{if(editor)editor.setEditable(!busy)},[editor,busy]);
 async function upload(files:FileList|File[]){if(!editor||!db||!uid||uploading.current||!files.length)return;uploading.current=true;setBusy(true);callbacks.current.onBusy(true);setError('');const errors:string[]=[];try{for(const file of Array.from(files)){if(!TYPES[file.type]||file.size>5*1024*1024||!file.size){errors.push(`${file.name}: choose PNG, JPEG, WebP or GIF up to 5 MB.`);continue}const path=`${uid}/${crypto.randomUUID()}.${TYPES[file.type]}`;const alt=file.name.replace(/[\[\]\\\r\n]/g,' ').slice(0,100);if(latest.current.length+path.length+alt.length+40>LIMIT){errors.push(`${file.name}: post is too long.`);continue}const r=await db.storage.from('post-images').upload(path,file,{contentType:file.type,upsert:false});if(r.error){errors.push(`${file.name}: ${r.error.message}`);continue}if(!mounted.current||editor.isDestroyed)return;editor.chain().focus('end').setImage({src:`/topgroup-media/${path}`,alt}).run()}}catch(e){errors.push(e instanceof Error?e.message:String(e))}finally{uploading.current=false;if(mounted.current){setBusy(false);callbacks.current.onBusy(false);setError(errors.join('\n'));if(fileInput.current)fileInput.current.value=''}}}
 if(!editor)return <p role="status">Loading editor…</p>;
 function editLink(){if(!editor)return;const previous=editor.getAttributes('link').href??'';const url=window.prompt('Link URL (HTTP or HTTPS)',previous||'https://');if(url===null)return;if(!url.trim()){editor.chain().focus().extendMarkRange('link').unsetLink().run();return}try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))throw new Error();if(editor.state.selection.empty&&!editor.isActive('link'))editor.chain().focus().insertContent({type:'text',text:url,marks:[{type:'link',attrs:{href:url}}]}).run();else editor.chain().focus().extendMarkRange('link').setLink({href:url}).run()}catch{setError('Enter a valid HTTP or HTTPS URL.')}}
 const tools=[
 {Icon:Bold,title:'Bold',active:editor.isActive('bold'),run:()=>editor.chain().focus().toggleBold().run()},
 {Icon:Italic,title:'Italic',active:editor.isActive('italic'),run:()=>editor.chain().focus().toggleItalic().run()},
 {Icon:Strikethrough,title:'Strikethrough',active:editor.isActive('strike'),run:()=>editor.chain().focus().toggleStrike().run()},
 {Icon:Heading2,title:'Heading',active:editor.isActive('heading',{level:2}),run:()=>editor.chain().focus().toggleHeading({level:2}).run()},
 {Icon:Heading3,title:'Subheading',active:editor.isActive('heading',{level:3}),run:()=>editor.chain().focus().toggleHeading({level:3}).run()},
 {Icon:Quote,title:'Quote',active:editor.isActive('blockquote'),run:()=>editor.chain().focus().toggleBlockquote().run()},
 {Icon:List,title:'Bullet list',active:editor.isActive('bulletList'),run:()=>editor.chain().focus().toggleBulletList().run()},
 {Icon:ListOrdered,title:'Numbered list',active:editor.isActive('orderedList'),run:()=>editor.chain().focus().toggleOrderedList().run()},
 {Icon:ListChecks,title:'Checklist',active:editor.isActive('taskList'),run:()=>editor.chain().focus().toggleTaskList().run()},
 {Icon:Code,title:'Inline code',active:editor.isActive('code'),run:()=>editor.chain().focus().toggleCode().run()},
 {Icon:SquareCode,title:'Code block',active:editor.isActive('codeBlock'),run:()=>editor.chain().focus().toggleCodeBlock().run()},
 {Icon:Minus,title:'Divider',run:()=>editor.chain().focus().setHorizontalRule().run()},
 {Icon:Link,title:'Link',active:editor.isActive('link'),run:editLink},
 {Icon:Table,title:'Insert table',active:editor.isActive('table'),run:()=>setTableOpen(v=>!v)},
 {Icon:ImagePlus,title:'Attach images',run:()=>fileInput.current?.click()},
 {Icon:Undo2,title:'Undo',run:()=>editor.chain().focus().undo().run()},
 {Icon:Redo2,title:'Redo',run:()=>editor.chain().focus().redo().run()}];
 return <div className="visual-editor"><div className="visual-toolbar" role="group" aria-label="Formatting toolbar">{tools.map(({Icon,title,active,run})=><button key={title} type="button" disabled={busy} title={title} aria-label={title} aria-pressed={active} onMouseDown={e=>e.preventDefault()} onClick={run}><Icon size={17}/></button>)}</div>
 {tableOpen&&<div className="editor-table-options"><label>Columns <select value={cols} onChange={e=>setCols(Number(e.target.value))}>{[2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label><label>Body rows <select value={rows} onChange={e=>setRows(Number(e.target.value))}>{[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n}>{n}</option>)}</select></label><button type="button" onClick={()=>{editor.chain().focus().insertTable({rows:rows+1,cols,withHeaderRow:true}).run();setTableOpen(false)}}>Insert table</button><button type="button" onClick={()=>setTableOpen(false)}>Cancel</button></div>}
 {editor.isActive('table')&&<div className="visual-toolbar" role="group" aria-label="Table actions"><button type="button" onClick={()=>editor.chain().focus().addRowAfter().run()}><Plus size={14}/> Row</button><button type="button" onClick={()=>editor.chain().focus().addColumnAfter().run()}><Plus size={14}/> Column</button><button type="button" onClick={()=>editor.chain().focus().deleteRow().run()}>Remove row</button><button type="button" onClick={()=>editor.chain().focus().deleteColumn().run()}>Remove column</button><button type="button" onClick={()=>editor.chain().focus().deleteTable().run()}><Trash2 size={14}/> Table</button></div>}
 <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e=>{if(e.target.files)void upload(e.target.files)}}/>
 <div onPasteCapture={e=>{const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();e.stopPropagation();void upload(files)}}} onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}} onDropCapture={e=>{if(e.dataTransfer.files.length){e.preventDefault();e.stopPropagation();void upload(e.dataTransfer.files)}}}><EditorContent editor={editor} className="content-markdown"/></div>
 {busy&&<p role="status">Uploading images…</p>}{error&&<p role="alert" className="error" style={{whiteSpace:'pre-line'}}>{error}</p>}<p className="meta">Format your post directly. Attach, paste or drop images (PNG, JPEG, WebP, GIF; 5 MB each). Images are inserted at the end of the post. {value.length.toLocaleString()} / 65,535 characters.</p></div>
}
