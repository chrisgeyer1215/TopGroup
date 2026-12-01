begin;
alter table public.profiles add column approved boolean not null default false;
-- Preserve existing staff access; all ordinary accounts require explicit approval.
update public.profiles set approved=true where role in ('admin','moderator');
create function public.is_approved_member() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.profiles where id=auth.uid() and approved) $$;
revoke all on function public.is_approved_member() from public,anon;
grant execute on function public.is_approved_member() to authenticated;
create or replace function public.staff_role() returns text language sql stable security definer set search_path='' as $$ select coalesce((select role from public.profiles where id=auth.uid() and approved and not suspended),'user') $$;
create or replace function public.can_participate() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.profiles where id=auth.uid() and approved and not suspended) $$;
do $$ declare t text; begin
 foreach t in array array['profiles','categories','tags','stories','taggings','comments','saved_stories','reports','votes','admin_audit'] loop
 execute format('create policy approved_read on public.%I as restrictive for select to authenticated using (public.is_approved_member())',t);
 end loop;
end $$;
create or replace function public.cast_vote(p_story uuid,p_comment uuid,p_value integer) returns void language plpgsql security definer set search_path='' as $$ declare u uuid:=auth.uid(); old_value smallint; begin if not public.can_participate() or u is null or p_value not in (-1,1) or p_value is null then raise exception 'Invalid vote'; end if; if not exists(select 1 from public.stories where id=p_story and not deleted) or (p_comment is not null and not exists(select 1 from public.comments where id=p_comment and story_id=p_story and not deleted)) then raise exception 'Invalid target'; end if; perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||p_story::text||coalesce(p_comment::text,''),0)); select value into old_value from public.votes where user_id=u and story_id=p_story and comment_id is not distinct from p_comment; if old_value=p_value then delete from public.votes where user_id=u and story_id=p_story and comment_id is not distinct from p_comment; else insert into public.votes values(u,p_story,p_comment,p_value) on conflict(user_id,story_id,comment_id) do update set value=excluded.value; end if; end $$;
create or replace function public.vote_totals(p_story uuid default null) returns table(story_id uuid,comment_id uuid,score bigint,my_vote integer) language sql stable security definer set search_path='' as $$
 select v.story_id,v.comment_id,sum(v.value),coalesce(max(v.value) filter(where v.user_id=auth.uid()),0)::integer
 from public.votes v where public.is_approved_member() and (p_story is null or v.story_id=p_story) group by v.story_id,v.comment_id
$$;
create or replace function public.admin_action(p_action text,p_target text,p_data jsonb default '{}') returns void language plpgsql security definer set search_path='' as $$
declare r text; affected integer; target_user public.profiles%rowtype;
begin
perform pg_catalog.pg_advisory_xact_lock(846291);
r:=public.staff_role();
if r not in ('admin','moderator') then raise exception 'Access denied'; end if;
if p_action in ('approval','role','suspend','category_add','category_edit','category_delete','tag_add','tag_edit','tag_delete') and r<>'admin' then raise exception 'Administrator required'; end if;
case p_action
when 'approval' then
 update public.profiles set approved=(p_data->>'approved')::boolean where id=p_target::uuid and id<>auth.uid();
when 'role','suspend' then
 select * into target_user from public.profiles where id=p_target::uuid for update;
 if not found or target_user.id=auth.uid() then raise exception 'Cannot change your own access or unknown user'; end if;
 if p_action='role' then update public.profiles set role=p_data->>'role' where id=target_user.id;
 else update public.profiles set suspended=(p_data->>'suspended')::boolean where id=target_user.id; end if;
when 'story_remove' then update public.stories set deleted=true where id=p_target::uuid and not deleted;
when 'comment_remove' then update public.comments set deleted=true where id=p_target::uuid and not deleted;
when 'report_status' then update public.reports set status=p_data->>'status' where id=p_target::bigint;
when 'category_add' then insert into public.categories(name) values(nullif(trim(p_data->>'name'),''));
when 'category_edit' then update public.categories set name=nullif(trim(p_data->>'name'),'') where id=p_target::bigint;
when 'category_delete' then delete from public.categories where id=p_target::bigint;
when 'tag_add' then insert into public.tags(name,category_id) values(nullif(trim(p_data->>'name'),''),(p_data->>'category_id')::bigint);
when 'tag_edit' then update public.tags set name=nullif(trim(p_data->>'name'),''),category_id=(p_data->>'category_id')::bigint where id=p_target::bigint;
when 'tag_delete' then delete from public.tags where id=p_target::bigint;
else raise exception 'Unknown action';
end case;
get diagnostics affected=row_count;
if affected=0 then raise exception 'No matching record'; end if;
insert into public.admin_audit(actor,action,target,details) values(auth.uid(),p_action,p_target,p_data);
end $$;
commit;
