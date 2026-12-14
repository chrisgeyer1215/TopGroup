'use client';

import {useEffect,useId,useRef} from 'react';
import {AlertTriangle} from 'lucide-react';

export type ConfirmDialogRequest = {
 title:string;
 message:string;
 confirmLabel?:string;
 onConfirm:()=>void|Promise<void>;
};

export default function ConfirmDialog({
 request,
 busy=false,
 onCancel,
 onConfirm,
}:{
 request:ConfirmDialogRequest|null;
 busy?:boolean;
 onCancel:()=>void;
 onConfirm:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const titleId=useId();
 const messageId=useId();

 useEffect(()=>{
  const element=dialog.current;
  if(!element)return;
  if(request&&!element.open)element.showModal();
  else if(!request&&element.open)element.close();
 },[request]);

 if(!request)return null;

 return <dialog
  ref={dialog}
  className="app-confirm-dialog"
  aria-labelledby={titleId}
  aria-describedby={messageId}
  aria-modal="true"
  onCancel={event=>{event.preventDefault();if(!busy)onCancel()}}
  onClick={event=>{if(event.target===event.currentTarget&&!busy)onCancel()}}
  onClose={()=>onCancel()}
 >
  <div className="app-confirm-icon" aria-hidden="true"><AlertTriangle size={21}/></div>
  <div className="app-confirm-content">
   <h2 id={titleId}>{request.title}</h2>
   <p id={messageId}>{request.message}</p>
  </div>
  <div className="app-confirm-actions">
   <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
   <button type="button" className="app-confirm-danger" disabled={busy} onClick={onConfirm}>
    {busy?'Working…':request.confirmLabel??'Delete'}
   </button>
  </div>
 </dialog>;
}
