import '@uiw/react-md-editor/markdown-editor.css';
import './style.css';
import type { ReactNode } from 'react';
export const metadata = {title:'TopGroup Next',description:'Community discussion'};
export default function Layout({children}:{children:ReactNode}) {return <html lang="en"><body>{children}</body></html>}
