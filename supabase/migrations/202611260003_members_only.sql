begin;
-- Remove anonymous access both at the privilege and RLS layers.
do $$ declare t text; begin
 foreach t in array array['profiles','categories','tags','stories','taggings','comments'] loop
  execute format('revoke select on public.%I from public, anon',t);
  execute format('drop policy if exists public_read on public.%I',t);
  execute format('create policy member_read on public.%I for select to authenticated using ((select auth.uid()) is not null)',t);
 end loop;
end $$;
-- SECURITY DEFINER bypasses RLS, so protect the aggregate RPC independently.
create or replace function public.vote_totals(p_story uuid default null) returns table(story_id uuid,comment_id uuid,score bigint,my_vote integer) language sql stable security definer set search_path='' as $$
 select v.story_id,v.comment_id,sum(v.value),coalesce(max(v.value) filter(where v.user_id=auth.uid()),0)::integer
 from public.votes v where auth.uid() is not null and (p_story is null or v.story_id=p_story) group by v.story_id,v.comment_id
$$;
revoke all on function public.vote_totals(uuid) from public,anon;
grant execute on function public.vote_totals(uuid) to authenticated;
commit;
