begin;
-- A separate, admin-only RPC. All dependent deletes and audit logging are atomic.
create function public.admin_purge(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  post_ids uuid[] := array[]::uuid[];
  comment_ids uuid[] := array[]::uuid[];
  n_posts integer;
  n_comments integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(846291);
  if public.staff_role() is distinct from 'admin' then
    raise exception 'Administrator required';
  end if;
  if p_id is null then raise exception 'Missing record ID'; end if;
  if p_kind = 'user' then
    if p_id = auth.uid() then raise exception 'Cannot delete your own account'; end if;
    perform 1 from public.profiles where id=p_id and suspended for update;
    if not found then raise exception 'Only suspended accounts can be permanently deleted'; end if;
    -- Lock the auth record too; deleting it cascades to the profile and auth sessions.
    perform 1 from auth.users where id=p_id for update;
    if not found then raise exception 'Authentication account not found'; end if;
    select coalesce(array_agg(id),array[]::uuid[]) into post_ids from
      (select id from public.stories where user_id=p_id for update) s;
  elsif p_kind = 'post' then
    perform 1 from public.stories where id=p_id and deleted for update;
    if not found then raise exception 'Only removed posts can be permanently deleted'; end if;
    post_ids := array[p_id];
  elsif p_kind = 'comment' then
    perform 1 from public.comments where id=p_id and deleted for update;
    if not found then raise exception 'Only removed comments can be permanently deleted'; end if;
  else
    raise exception 'Unknown purge target';
  end if;

  select coalesce(array_agg(id),array[]::uuid[]) into comment_ids from
    (select id from public.comments where story_id=any(post_ids)
      or (p_kind='user' and user_id=p_id)
      or (p_kind='comment' and id=p_id) for update) c;
  n_posts := cardinality(post_ids);
  n_comments := cardinality(comment_ids);
  -- Preserve replies by other members on surviving posts, promoting them to roots.
  update public.comments set parent_comment_id=null
    where parent_comment_id=any(comment_ids) and not (id=any(comment_ids));
  delete from public.votes where story_id=any(post_ids) or comment_id=any(comment_ids)
    or (p_kind='user' and user_id=p_id);
  delete from public.reports where story_id=any(post_ids) or comment_id=any(comment_ids)
    or (p_kind='user' and user_id=p_id);
  delete from public.saved_stories where story_id=any(post_ids)
    or (p_kind='user' and user_id=p_id);
  delete from public.taggings where story_id=any(post_ids);
  delete from public.comments where id=any(comment_ids);
  delete from public.stories where id=any(post_ids);
  if p_kind='user' then
    delete from auth.users where id=p_id;
    if not found then raise exception 'Authentication account not deleted'; end if;
  end if;
  insert into public.admin_audit(actor,action,target,details)
    values(auth.uid(),p_kind||'_purge',p_id::text,
      jsonb_build_object('posts_deleted',n_posts,'comments_deleted',n_comments));
end $$;
revoke all on function public.admin_purge(text,uuid) from public,anon,authenticated;
grant execute on function public.admin_purge(text,uuid) to authenticated;
commit;
