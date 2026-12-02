'use client';
import dynamic from 'next/dynamic';
const VisualEditor=dynamic(()=>import('./visual-editor'),{ssr:false,loading:()=> <p role="status">Loading editor…</p>});
export default VisualEditor;
