begin;

-- Target the frequent member-profile, saved-feed, and staff-list access paths.
create index if not exists stories_author_recent_idx
  on public.stories(user_id,created_at desc,id desc) where not deleted;
create index if not exists comments_author_recent_idx
  on public.comments(user_id,created_at desc,id desc) where not deleted;
create index if not exists reports_status_recent_idx
  on public.reports(status,created_at desc,id desc);
create index if not exists admin_audit_recent_idx
  on public.admin_audit(created_at desc,id desc);
create index if not exists votes_story_comment_user_idx
  on public.votes(story_id,comment_id,user_id) include(value);

-- One round trip for the staff dashboard summary instead of five independent
-- count requests. Only staff may call this function.
create or replace function public.staff_dashboard_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if public.staff_role() not in ('admin','moderator') then
    raise exception 'Staff access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'users',(select count(*) from public.profiles),
    'posts',(select count(*) from public.stories),
    'comments',(select count(*) from public.comments),
    'pending_reports',(select count(*) from public.reports where status='pending'),
    'open_support_requests',(select count(*) from public.support_requests where status='open')
  );
end;
$$;
revoke all on function public.staff_dashboard_counts() from public,anon;
grant execute on function public.staff_dashboard_counts() to authenticated;

-- Bulk-read only the selected recipient's visible inbox rows.
create or replace function public.read_notifications_bulk(p_ids bigint[])
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare changed integer;
begin
  if not public.is_approved_member() then
    raise exception 'Approved membership required' using errcode='42501';
  end if;
  if p_ids is null or cardinality(p_ids)=0 or cardinality(p_ids)>100 then
    raise exception 'Select between 1 and 100 notifications';
  end if;
  update public.notifications
     set read_at=now()
   where recipient_id=auth.uid()
     and id=any(p_ids)
     and read_at is null;
  get diagnostics changed=row_count;
  return changed;
end;
$$;
revoke all on function public.read_notifications_bulk(bigint[]) from public,anon,authenticated;
grant execute on function public.read_notifications_bulk(bigint[]) to authenticated;

-- Replace correlated per-post vote and comment-count lookups with set-based
-- aggregates scoped to the candidate page.
create or replace function public.community_page(
  p_mode text default 'new',
  p_query text default '',
  p_tag bigint default null,
  p_offset integer default 0,
  p_story uuid default null,
  p_comment_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  result jsonb;
  u uuid:=auth.uid();
begin
  if u is null or not public.is_approved_member() then
    raise exception 'Membership approval required' using errcode='42501';
  end if;
  if p_mode is null or p_mode not in ('new','hot','top','saved')
     or p_offset is null or p_offset<0 or p_offset>100000
     or p_comment_limit is null or p_comment_limit not between 100 and 10000
     or char_length(coalesce(p_query,''))>200 then
    raise exception 'Invalid feed parameters';
  end if;

  with base as materialized (
    select s.id,s.user_id,s.title,s.url,s.created_at,s.deleted,s.pinned,s.pinned_at,
      case when p_story is not null then s.description else '' end as description
    from public.stories s
    where
      (p_story is not null and s.id=p_story)
      or
      (p_story is null and not s.deleted
       and (p_mode<>'saved' or exists(
         select 1 from public.saved_stories z
         where z.user_id=u and z.story_id=s.id
       ))
       and (p_tag is null or exists(
         select 1 from public.taggings t
         where t.tag_id=p_tag and t.story_id=s.id
       ))
       and (coalesce(p_query,'')='' or strpos(
         lower(s.title||' '||s.description||' '||coalesce(s.url,'')),
         lower(p_query)
       )>0)
      )
  ),
  vote_scores as materialized (
    select v.story_id,sum(v.value)::bigint as score
    from public.votes v
    join base b on b.id=v.story_id
    where v.comment_id is null and p_mode in ('hot','top') and p_story is null
    group by v.story_id
  ),
  ranked as (
    select b.*,
      coalesce(vs.score,0)::bigint as rank_score,
      case
        when p_mode='hot' then
          (coalesce(vs.score,0)+1)::double precision /
          power(2+greatest(0,extract(epoch from (now()-b.created_at))/3600),1.5)
        when p_mode='top' then coalesce(vs.score,0)::double precision
        else 0::double precision
      end as ranking
    from base b
    left join vote_scores vs on vs.story_id=b.id
  ),
  page_plus as materialized (
    select * from ranked
    order by ranking desc,created_at desc,id desc
    limit 31 offset case when p_story is null then p_offset else 0 end
  ),
  page as materialized (
    select * from page_plus
    order by ranking desc,created_at desc,id desc
    limit 30
  ),
  thread_plus as materialized (
    select c.id,c.story_id,c.user_id,c.parent_comment_id,c.body,c.created_at,c.deleted
    from public.comments c
    where p_story is not null and c.story_id=p_story and exists(select 1 from page)
    order by c.created_at,c.id
    limit (p_comment_limit+1)
  ),
  thread as materialized (
    select * from thread_plus order by created_at,id limit p_comment_limit
  ),
  pinned_page as materialized (
    select s.id,s.user_id,s.title,s.created_at,s.pinned,s.pinned_at
    from public.stories s
    where s.pinned and not s.deleted
    order by s.pinned_at desc nulls last,s.created_at desc
    limit 5
  ),
  scores as (
    select v.story_id,v.comment_id,sum(v.value)::bigint as score,
      coalesce(max(v.value) filter(where v.user_id=u),0)::integer as my_vote
    from public.votes v
    where v.story_id in(select id from page)
      and (v.comment_id is null or v.comment_id in(select id from thread))
    group by v.story_id,v.comment_id
  ),
  comment_counts as (
    select c.story_id,count(*)::bigint as comment_count
    from public.comments c
    join page p on p.id=c.story_id
    where not c.deleted
    group by c.story_id
  )
  select jsonb_build_object(
    'stories',coalesce((
      select jsonb_agg(to_jsonb(p)-'ranking'-'rank_score'
        order by p.ranking desc,p.created_at desc,p.id desc) from page p
    ),'[]'::jsonb),
    'comments',coalesce((
      select jsonb_agg(to_jsonb(c) order by c.created_at,c.id) from thread c
    ),'[]'::jsonb),
    'profiles',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username))
      from public.profiles p
      where p.id=u or p.id in(
        select user_id from page where user_id is not null
        union select user_id from thread where user_id is not null
        union select user_id from pinned_page where user_id is not null
      )
    ),'[]'::jsonb),
    'tags',coalesce((
      select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) order by t.name)
      from public.tags t
    ),'[]'::jsonb),
    'taggings',coalesce((
      select jsonb_agg(jsonb_build_object('story_id',t.story_id,'tag_id',t.tag_id))
      from public.taggings t where t.story_id in(select id from page)
    ),'[]'::jsonb),
    'totals',coalesce((select jsonb_agg(to_jsonb(s)) from scores s),'[]'::jsonb),
    'saved',coalesce((
      select jsonb_agg(s.story_id) from public.saved_stories s
      where s.user_id=u and s.story_id in(select id from page)
    ),'[]'::jsonb),
    'counts',coalesce((
      select jsonb_object_agg(p.id::text,coalesce(cc.comment_count,0))
      from page p left join comment_counts cc on cc.story_id=p.id
    ),'{}'::jsonb),
    'pinned_stories',coalesce((
      select jsonb_agg(to_jsonb(p) order by p.pinned_at desc nulls last,p.created_at desc)
      from pinned_page p
    ),'[]'::jsonb),
    'has_more',(select count(*)>30 from page_plus),
    'has_more_comments',(select count(*)>p_comment_limit from thread_plus)
  ) into result;
  return result;
end;
$$;
revoke all on function public.community_page(text,text,bigint,integer,uuid,integer) from public,anon;
grant execute on function public.community_page(text,text,bigint,integer,uuid,integer) to authenticated;

commit;
