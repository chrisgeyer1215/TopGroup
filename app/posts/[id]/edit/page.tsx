'use client';
import {useParams} from 'next/navigation';
import PostEditor from '../../post-editor';
export default function EditPost(){const {id}=useParams<{id:string}>();return <PostEditor key={id} id={id}/>}
