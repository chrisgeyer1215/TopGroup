begin;

-- Moderators are full staff administrators. Keep the role label distinct,
-- but grant the same server-side capabilities to active, approved moderators.
create or replace function public.admin_action(p_action text,p_target text,p_data jsonb default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare affected integer; target_user public.profiles%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(846291);
  if public.staff_role() not in ('admin','moderator') then raise exception 'Access denied'; end if;
  case p_action
    when 'approval' then
      update public.profiles set approved=(p_data->>'approved')::boolean where id=p_target::uuid and id<>auth.uid();
    when 'role','suspend' then
      select * into target_user from public.profiles where id=p_target::uuid for update;
      if not found or target_user.id=auth.uid() then raise exception 'Cannot change your own access or unknown user'; end if;
      if p_action='role' then
        update public.profiles set role=p_data->>'role' where id=target_user.id;
      else
        update public.profiles set suspended=(p_data->>'suspended')::boolean where id=target_user.id;
      end if;
    when 'story_remove' then update public.stories set deleted=true where id=p_target::uuid and not deleted;
    when 'comment_remove' then update public.comments set deleted=true where id=p_target::uuid and not deleted;
    when 'report_status' then update public.reports set status=p_data->>'status' where id=p_target::bigint;
    when 'tag_add' then insert into public.tags(name,color) values(trim(p_data->>'name'),lower(p_data->>'color'));
    when 'tag_edit' then update public.tags set name=trim(p_data->>'name'),color=lower(p_data->>'color') where id=p_target::bigint;
    when 'tag_delete' then delete from public.tags where id=p_target::bigint;
    else raise exception 'Unknown action';
  end case;
  get diagnostics affected=row_count;
  if affected=0 then raise exception 'No matching record'; end if;
  insert into public.admin_audit(actor,action,target,details) values(auth.uid(),p_action,p_target,p_data);
end $$;

-- Permanent deletion is also available to moderators, with the same safeguards.
create or replace function public.admin_purge(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  post_ids uuid[] := array[]::uuid[];
  comment_ids uuid[] := array[]::uuid[];
  n_posts integer;
  n_comments integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(846291);
  if public.staff_role() not in ('admin','moderator') then
    raise exception 'Administrator or moderator access required';
  end if;
  if p_id is null then raise exception 'Missing record ID'; end if;
  if p_kind = 'user' then
    if p_id = auth.uid() then raise exception 'Cannot delete your own account'; end if;
    perform 1 from public.profiles where id=p_id and suspended for update;
    if not found then raise exception 'Only suspended accounts can be permanently deleted'; end if;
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

-- Moderator access includes announcement creation, history, and withdrawal.
create or replace function public.admin_send_notification(p_title text,p_message text,p_kind text,p_destination text,p_audience text,p_recipients uuid[] default '{}') returns integer
language plpgsql security definer set search_path='' as $$
declare aid bigint; delivered integer; dest text:=nullif(btrim(p_destination),'');
begin
  if public.staff_role() not in ('admin','moderator') then raise exception 'Staff access required'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_message is null or char_length(btrim(p_message)) not between 1 and 4000 then raise exception 'Invalid title or message'; end if;
  if p_kind is null or p_kind not in ('announcement','important','system','reminder') or p_audience is null or p_audience not in ('all','selected','staff') then raise exception 'Invalid notification type or audience'; end if;
  if dest is not null and (char_length(dest)>2048 or dest ~ '[[:space:][:cntrl:]]' or strpos(dest,chr(92))>0 or not (dest ~ '^https://[^/?#]+([/?#].*)?$' or (left(dest,1)='/' and left(dest,2)<>'//'))) then raise exception 'Use an HTTPS URL or a local path'; end if;
  if p_audience='selected' and coalesce(cardinality(p_recipients),0)=0 then raise exception 'Select at least one member'; end if;
  insert into public.admin_announcements(actor_id,title,message,kind,destination,audience) values(auth.uid(),btrim(p_title),btrim(p_message),p_kind,dest,p_audience) returning id into aid;
  insert into public.notifications(recipient_id,actor_id,kind,announcement_id)
  select p.id,auth.uid(),'announcement',aid from public.profiles p where p.approved and not p.suspended and
    (p_audience='all' or (p_audience='staff' and p.role in ('admin','moderator')) or (p_audience='selected' and p.id=any(p_recipients)));
  get diagnostics delivered=row_count;
  if delivered=0 then raise exception 'No eligible recipients'; end if;
  insert into public.admin_audit(actor,action,target,details) values(auth.uid(),'notification_send',aid::text,jsonb_build_object('audience',p_audience,'delivered',delivered,'kind',p_kind));
  return delivered;
end $$;

create or replace function public.admin_notification_history(p_offset integer default 0) returns table(id bigint,title text,message text,kind text,destination text,audience text,created_at timestamptz,delivered bigint,read_count bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if public.staff_role() not in ('admin','moderator') then raise exception 'Staff access required'; end if;
  return query select a.id,a.title,a.message,a.kind,a.destination,a.audience,a.created_at,count(n.id),count(n.read_at)
    from public.admin_announcements a left join public.notifications n on n.announcement_id=a.id
    group by a.id order by a.id desc limit 51 offset greatest(0,coalesce(p_offset,0));
end $$;

create or replace function public.admin_delete_notification(p_id bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.staff_role() not in ('admin','moderator') then raise exception 'Staff access required'; end if;
  delete from public.admin_announcements where id=p_id;
  if not found then raise exception 'Notification not found'; end if;
  insert into public.admin_audit(actor,action,target) values(auth.uid(),'notification_delete',p_id::text);
end $$;

-- Email addresses are private Auth data. Expose them only to active staff
-- through a narrowly scoped, paginated security-definer function.
create or replace function public.staff_user_directory(
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0
) returns table(
  id uuid,
  username text,
  email text,
  role text,
  suspended boolean,
  approved boolean,
  created_at timestamptz
)
language plpgsql stable security definer set search_path='' as $$
declare q text:=nullif(btrim(p_query),'');
begin
  if public.staff_role() not in ('admin','moderator') then
    raise exception 'Staff access required';
  end if;
  return query
    select p.id,p.username,u.email::text,p.role,p.suspended,p.approved,p.created_at
    from public.profiles p
    join auth.users u on u.id=p.id
    where q is null or p.username ilike '%'||q||'%' or coalesce(u.email,'') ilike '%'||q||'%'
    order by p.created_at desc,p.username
    limit least(greatest(coalesce(p_limit,50),1),100)
    offset greatest(coalesce(p_offset,0),0);
end $$;

revoke all on function public.staff_user_directory(text,integer,integer) from public,anon;
grant execute on function public.staff_user_directory(text,integer,integer) to authenticated;

commit;
