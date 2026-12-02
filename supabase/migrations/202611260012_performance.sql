begin;
-- Scope community data to the requested feed page or discussion. Keep the
-- approval guard explicit because this function aggregates private votes.
create index if not exists stories_live_recent_idx on public.stories(created_at desc,id desc) where not deleted;
create index if not exists taggings_tag_story_idx on public.taggings(tag_id,story_id);
create index if not exists comments_story_order_idx on public.comments(story_id,created_at,id);
create index if not exists comments_live_story_idx on public.comments(story_id) where not deleted;
create index if not exists votes_story_only_idx on public.votes(story_id) include(value,user_id) where comment_id is null;

create function public.community_page(p_mode text default 'new',p_query text default '',p_tag bigint default null,p_offset integer default 0,p_story uuid default null,p_comment_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; u uuid:=auth.uid();
begin
 if u is null or not public.is_approved_member() then raise exception 'Membership approval required' using errcode='42501'; end if;
 if p_mode is null or p_mode not in ('new','hot','top','saved') or p_offset is null or p_offset<0 or p_comment_limit is null or p_comment_limit not between 100 and 10000 or char_length(coalesce(p_query,''))>200 then raise exception 'Invalid feed parameters'; end if;
 with candidates as (
  select s.id,s.user_id,s.title,s.url,s.created_at,s.deleted,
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
 ), scores as (
  select v.story_id,v.comment_id,sum(v.value) as score,coalesce(max(v.value) filter(where v.user_id=u),0)::integer as my_vote
  from public.votes v where v.story_id in (select id from page)
  and (v.comment_id is null or v.comment_id in(select id from thread)) group by v.story_id,v.comment_id
 )
 select jsonb_build_object(
  'stories',coalesce((select jsonb_agg(to_jsonb(p)-'ranking'-'rank_score' order by p.ranking desc,p.created_at desc,p.id desc) from page p),'[]'::jsonb),
  'comments',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at,c.id) from thread c),'[]'::jsonb),
  'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username)) from public.profiles p where p.id=u or p.id in(select user_id from page union select user_id from thread)),'[]'::jsonb),
  'tags',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) order by t.name) from public.tags t),'[]'::jsonb),
  'taggings',coalesce((select jsonb_agg(jsonb_build_object('story_id',t.story_id,'tag_id',t.tag_id)) from public.taggings t where t.story_id in(select id from page)),'[]'::jsonb),
  'totals',coalesce((select jsonb_agg(to_jsonb(s)) from scores s),'[]'::jsonb),
  'saved',coalesce((select jsonb_agg(s.story_id) from public.saved_stories s where s.user_id=u and s.story_id in(select id from page)),'[]'::jsonb),
  'counts',coalesce((select jsonb_object_agg(p.id,(select count(*) from public.comments c where c.story_id=p.id and not c.deleted)) from page p),'{}'::jsonb),
  'has_more',(select count(*)>30 from page_plus),
  'has_more_comments',(select count(*)>p_comment_limit from thread_plus)
 ) into result;
 return result;
end $$;
revoke all on function public.community_page(text,text,bigint,integer,uuid,integer) from public,anon;
grant execute on function public.community_page(text,text,bigint,integer,uuid,integer) to authenticated;
commit;
