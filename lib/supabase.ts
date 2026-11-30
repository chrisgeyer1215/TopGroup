import {createClient} from '@supabase/supabase-js';
export function connect(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key) throw new Error('Configure Supabase in .env.local first.');return createClient(url,key);}
