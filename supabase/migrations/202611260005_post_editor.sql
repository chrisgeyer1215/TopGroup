begin;
-- Atomic post and tag changes, under the caller's existing RLS policies.
create function public.save_post(p_id uuid,p_title text,p_url text,p_description text,p_tags bigint[])
returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid;
begin
 if not public.can_participate() then raise exception 'Approved active membership required'; end if;
 if p_id is null then
  insert into public.stories(title,url,description) values(trim(p_title),p_url,p_description) returning id into result;
 else
  update public.stories set title=trim(p_title),url=p_url,description=p_description
  where id=p_id and user_id=auth.uid() and not deleted returning id into result;
  if result is null then raise exception 'Post unavailable or access denied'; end if;
 end if;
 delete from public.taggings where story_id=result;
 insert into public.taggings(story_id,tag_id) select distinct result,t from unnest(coalesce(p_tags,array[]::bigint[])) as tags(t);
 return result;
end $$;
revoke all on function public.save_post(uuid,text,text,text,bigint[]) from public,anon;
grant execute on function public.save_post(uuid,text,text,text,bigint[]) to authenticated;
commit;
