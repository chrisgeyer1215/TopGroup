'use client';
import MDEditor, {commands} from '@uiw/react-md-editor';

/** Use the library's native icon commands; uploads remain controlled by TopGroup. */
export default function MarkdownInput({value,onChange,onImages,onTable}:{value:string;onChange:(value:string)=>void;onImages:()=>void;onTable:()=>void}) {
 return <MDEditor value={value} onChange={v=>onChange(v??'')} preview="edit" height={400} visibleDragbar={true} extraCommands={[]} commands={[
  commands.bold,commands.italic,commands.strikethrough,commands.title,commands.quote,commands.divider,
  commands.unorderedListCommand,commands.orderedListCommand,commands.checkedListCommand,commands.code,commands.codeBlock,commands.hr,commands.divider,
  commands.link,
  {name:'topgroup-table',keyCommand:'topgroup-table',icon:commands.table.icon,buttonProps:{type:'button',title:'Insert table','aria-label':'Insert table'},execute:onTable},
  {...commands.image,name:'topgroup-image',keyCommand:'topgroup-image',shortcuts:undefined,buttonProps:{type:'button',title:'Attach images','aria-label':'Attach images'},execute:onImages}
 ]} textareaProps={{'aria-label':'Description',maxLength:65535,placeholder:'Write your post here…'}}/>;
}
