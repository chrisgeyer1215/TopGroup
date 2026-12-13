begin;

-- Preserve authored content when an account is permanently removed.
alter table public.stories alter column user_id drop not null;
alter table public.comments alter column user_id drop not null;
alter table public.stories drop constraint if exists stories_user_id_fkey;
alter table public.stories add constraint stories_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.comments drop constraint if exists comments_user_id_fkey;
alter table public.comments add constraint comments_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;

-- Staff can pin live posts for the homepage sidebar.
alter table public.stories
  add column if not exists pinned boolean not null default false,
  add column if not exists pinned_at timestamptz;
create index if not exists stories_pinned_recent_idx
  on public.stories(pinned_at desc, created_at desc) where pinned and not deleted;

-- Member support requests are private to their author and staff.
create table public.support_requests (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references public.profiles(id) on delete set null,
  requester_name text not null default 'member',
  subject text not null check(char_length(btrim(subject)) between 3 and 160),
  message text not null check(char_length(btrim(message)) between 10 and 4000),
  status text not null default 'open' check(status in ('open','in_progress','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_requests_status_recent_idx on public.support_requests(status,created_at desc);
alter table public.support_requests enable row level security;
revoke all on public.support_requests from public,anon,authenticated;
grant select,insert(subject,message) on public.support_requests to authenticated;
create policy support_request_own_read on public.support_requests for select to authenticated
  using(user_id=auth.uid() and public.is_approved_member());
create policy support_request_staff_read on public.support_requests for select to authenticated
  using(public.staff_role() in ('admin','moderator'));
create policy support_request_create on public.support_requests for insert to authenticated
  with check(user_id=auth.uid() and public.can_participate());

create function public.set_support_requester_name() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select p.username into new.requester_name from public.profiles p where p.id=new.user_id;
  if new.requester_name is null or btrim(new.requester_name)='' then new.requester_name:='member'; end if;
  return new;
end $$;
revoke all on function public.set_support_requester_name() from public,anon,authenticated;
create trigger support_request_name_before_insert before insert on public.support_requests
  for each row execute function public.set_support_requester_name();

-- A member may remove one inbox item without withdrawing a broadcast announcement.
create function public.delete_notification(p_id bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_approved_member() then raise exception 'Approved membership required'; end if;
  delete from public.notifications where id=p_id and recipient_id=auth.uid();
  if not found then raise exception 'Notification not found'; end if;
end $$;
revoke all on function public.delete_notification(bigint) from public,anon,authenticated;
grant execute on function public.delete_notification(bigint) to authenticated;

-- Voter identities are exposed only through this scoped, read-only RPC.
create function public.post_vote_voters(p_story uuid)
returns table(username text, vote_value smallint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_approved_member() then raise exception 'Approved membership required'; end if;
  if not exists(select 1 from public.stories where id=p_story and not deleted) then
    raise exception 'Post not found';
  end if;
  return query
    select p.username,v.value
    from public.votes v join public.profiles p on p.id=v.user_id
    where v.story_id=p_story and v.comment_id is null and p.approved and not p.suspended
    order by v.value desc,p.username;
end $$;
revoke all on function public.post_vote_voters(uuid) from public,anon;
grant execute on function public.post_vote_voters(uuid) to authenticated;

-- Full staff authorization is enforced in the database, not just the UI.
create or replace function public.admin_action(p_action text,p_target text,p_data jsonb default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare affected integer; target_user public.profiles%rowtype; pin_value boolean;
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
    when 'story_remove' then
      update public.stories set deleted=true where id=p_target::uuid and not deleted;
    when 'story_pin' then
      pin_value:=coalesce((p_data->>'pinned')::boolean,false);
      update public.stories set pinned=pin_value,pinned_at=case when pin_value then now() else null end
        where id=p_target::uuid and not deleted;
    when 'comment_remove' then
      update public.comments set deleted=true where id=p_target::uuid and not deleted;
    when 'report_status' then
      update public.reports set status=p_data->>'status' where id=p_target::bigint
        and p_data->>'status' in ('pending','resolved','dismissed');
    when 'tag_add' then
      insert into public.tags(name,color) values(trim(p_data->>'name'),lower(p_data->>'color'));
    when 'tag_edit' then
      update public.tags set name=trim(p_data->>'name'),color=lower(p_data->>'color') where id=p_target::bigint;
    when 'tag_delete' then
      delete from public.tags where id=p_target::bigint;
    when 'support_status' then
      update public.support_requests set status=p_data->>'status',updated_at=now()
        where id=p_target::bigint and p_data->>'status' in ('open','in_progress','resolved');
    else
      raise exception 'Unknown action';
  end case;
  get diagnostics affected=row_count;
  if affected=0 then raise exception 'No matching record or invalid action'; end if;
  insert into public.admin_audit(actor,action,target,details)
    values(auth.uid(),p_action,p_target,p_data);
end $$;

-- Permanently remove the account but retain all authored posts and comments.
-- Their author FK becomes NULL and the UI labels them "deleted user".
-- Explicit post/comment purge remains available for records staff removed first.
create or replace function public.admin_purge(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  post_ids uuid[] := array[]::uuid[];
  comment_ids uuid[] := array[]::uuid[];
  n_posts integer := 0;
  n_comments integer := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(846291);
  if public.staff_role() not in ('admin','moderator') then
    raise exception 'Administrator or moderator access required';
  end if;
  if p_id is null then raise exception 'Missing record ID'; end if;

  if p_kind='user' then
    if p_id=auth.uid() then raise exception 'Cannot delete your own account'; end if;
    perform 1 from public.profiles where id=p_id and suspended for update;
    if not found then raise exception 'Only suspended accounts can be permanently deleted'; end if;
    perform 1 from auth.users where id=p_id for update;
    if not found then raise exception 'Authentication account not found'; end if;
    select count(*) into n_posts from public.stories where user_id=p_id;
    select count(*) into n_comments from public.comments where user_id=p_id;
    -- Remove personal activity, but retain authored content and reports made by others.
    delete from public.votes where user_id=p_id;
    delete from public.saved_stories where user_id=p_id;
    delete from public.reports where user_id=p_id;
    delete from auth.users where id=p_id;
    if not found then raise exception 'Authentication account not deleted'; end if;
  elsif p_kind='post' then
    perform 1 from public.stories where id=p_id and deleted for update;
    if not found then raise exception 'Only removed posts can be permanently deleted'; end if;
    post_ids:=array[p_id];
    select coalesce(array_agg(id),array[]::uuid[]) into comment_ids
      from (select id from public.comments where story_id=any(post_ids) for update) c;
    n_posts:=1;
    n_comments:=cardinality(comment_ids);
    update public.comments set parent_comment_id=null
      where parent_comment_id=any(comment_ids) and not (id=any(comment_ids));
    delete from public.votes where story_id=any(post_ids) or comment_id=any(comment_ids);
    delete from public.reports where story_id=any(post_ids) or comment_id=any(comment_ids);
    delete from public.saved_stories where story_id=any(post_ids);
    delete from public.taggings where story_id=any(post_ids);
    delete from public.comments where id=any(comment_ids);
    delete from public.stories where id=any(post_ids);
  elsif p_kind='comment' then
    perform 1 from public.comments where id=p_id and deleted for update;
    if not found then raise exception 'Only removed comments can be permanently deleted'; end if;
    comment_ids:=array[p_id];
    n_comments:=1;
    update public.comments set parent_comment_id=null
      where parent_comment_id=any(comment_ids) and id<>p_id;
    delete from public.votes where comment_id=any(comment_ids);
    delete from public.reports where comment_id=any(comment_ids);
    delete from public.comments where id=p_id;
  else
    raise exception 'Unknown purge target';
  end if;

  insert into public.admin_audit(actor,action,target,details)
    values(auth.uid(),p_kind||'_purge',p_id::text,
      jsonb_build_object('posts_deleted',case when p_kind='user' then 0 else n_posts end,
                         'comments_deleted',case when p_kind='user' then 0 else n_comments end,
                         'posts_preserved',case when p_kind='user' then n_posts else 0 end,
                         'comments_preserved',case when p_kind='user' then n_comments else 0 end));
end $$;

-- Staff-only support queue, including a safe requester label after account deletion.
create function public.staff_support_requests(p_limit integer default 50,p_offset integer default 0)
returns table(id bigint,user_id uuid,requester_name text,email text,subject text,message text,status text,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if public.staff_role() not in ('admin','moderator') then raise exception 'Staff access required'; end if;
  return query
    select s.id,s.user_id,s.requester_name,u.email::text,s.subject,s.message,s.status,s.created_at,s.updated_at
    from public.support_requests s left join auth.users u on u.id=s.user_id
    order by case s.status when 'open' then 0 when 'in_progress' then 1 else 2 end,s.created_at desc
    limit least(greatest(coalesce(p_limit,50),1),100)
    offset greatest(coalesce(p_offset,0),0);
end $$;
revoke all on function public.staff_support_requests(integer,integer) from public,anon;
grant execute on function public.staff_support_requests(integer,integer) to authenticated;

-- Extend the feed RPC with a small pinned-post collection for the right sidebar.
create or replace function public.community_page(p_mode text default 'new',p_query text default '',p_tag bigint default null,p_offset integer default 0,p_story uuid default null,p_comment_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; u uuid:=auth.uid();
begin
 if u is null or not public.is_approved_member() then raise exception 'Membership approval required' using errcode='42501'; end if;
 if p_mode is null or p_mode not in ('new','hot','top','saved') or p_offset is null or p_offset<0 or p_comment_limit is null or p_comment_limit not between 100 and 10000 or char_length(coalesce(p_query,''))>200 then raise exception 'Invalid feed parameters'; end if;
 with candidates as (
  select s.id,s.user_id,s.title,s.url,s.created_at,s.deleted,s.pinned,s.pinned_at,
    case when p_story is not null then s.description else '' end as description,
    case when p_story is null and p_mode in ('hot','top') then coalesce((select sum(v.value) from public.votes v where v.story_id=s.id and v.comment_id is null),0) else 0 end as rank_score
  from public.stories s
  where (p_story is not null and s.id=p_story) or (p_story is null and not s.deleted
    and (p_mode<>'saved' or exists(select 1 from public.saved_stories z where z.user_id=u and z.story_id=s.id))
    and (p_tag is null or exists(select 1 from public.taggings t where t.story_id=s.id and t.tag_id=p_tag))
    and (coalesce(p_query,'')='' or strpos(lower(s.title||' '||s.description||' '||coalesce(s.url,'')),lower(p_query))>0))
 ), ranked as (
  select *,case when p_mode='hot' then (rank_score+1)/power(2+greatest(0,extract(epoch from (now()-created_at))/3600),1.5) when p_mode='top' then rank_score::double precision else 0 end as ranking
  from candidates
 ), page_plus as materialized (
  select * from ranked order by ranking desc,created_at desc,id desc limit 31 offset case when p_story is null then p_offset else 0 end
 ), page as materialized (
  select * from page_plus order by ranking desc,created_at desc,id desc limit 30
 ), thread_plus as materialized (
  select c.id,c.story_id,c.user_id,c.parent_comment_id,c.body,c.created_at,c.deleted from public.comments c
  where p_story is not null and c.story_id=p_story and exists(select 1 from page)
  order by c.created_at,c.id limit (p_comment_limit+1)
 ), thread as materialized (
  select * from thread_plus order by created_at,id limit p_comment_limit
 ), pinned_page as materialized (
  select s.id,s.user_id,s.title,s.created_at,s.pinned,s.pinned_at
  from public.stories s where s.pinned and not s.deleted
  order by s.pinned_at desc nulls last,s.created_at desc limit 5
 ), scores as (
  select v.story_id,v.comment_id,sum(v.value) as score,coalesce(max(v.value) filter(where v.user_id=u),0)::integer as my_vote
  from public.votes v where v.story_id in (select id from page)
  and (v.comment_id is null or v.comment_id in(select id from thread)) group by v.story_id,v.comment_id
 )
 select jsonb_build_object(
  'stories',coalesce((select jsonb_agg(to_jsonb(p)-'ranking'-'rank_score' order by p.ranking desc,p.created_at desc,p.id desc) from page p),'[]'::jsonb),
  'comments',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at,c.id) from thread c),'[]'::jsonb),
  'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username)) from public.profiles p
    where p.id=u or p.id in(select user_id from page union select user_id from thread union select user_id from pinned_page)),'[]'::jsonb),
  'tags',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) order by t.name) from public.tags t),'[]'::jsonb),
  'taggings',coalesce((select jsonb_agg(jsonb_build_object('story_id',t.story_id,'tag_id',t.tag_id)) from public.taggings t where t.story_id in(select id from page)),'[]'::jsonb),
  'totals',coalesce((select jsonb_agg(to_jsonb(s)) from scores s),'[]'::jsonb),
  'saved',coalesce((select jsonb_agg(s.story_id) from public.saved_stories s where s.user_id=u and s.story_id in(select id from page)),'[]'::jsonb),
  'counts',coalesce((select jsonb_object_agg(p.id,(select count(*) from public.comments c where c.story_id=p.id and not c.deleted)) from page p),'{}'::jsonb),
  'pinned_stories',coalesce((select jsonb_agg(to_jsonb(p) order by p.pinned_at desc nulls last,p.created_at desc) from pinned_page p),'[]'::jsonb),
  'has_more',(select count(*)>30 from page_plus),
  'has_more_comments',(select count(*)>p_comment_limit from thread_plus)
 ) into result;
 return result;
end $$;
revoke all on function public.community_page(text,text,bigint,integer,uuid,integer) from public,anon;
grant execute on function public.community_page(text,text,bigint,integer,uuid,integer) to authenticated;

commit;
