begin;
alter table public.profiles add column role text not null default 'user' check(role in ('user','moderator','admin')), add column suspended boolean not null default false;
alter table public.reports add column status text not null default 'pending' check(status in ('pending','resolved','dismissed'));
create table public.admin_audit (id bigint generated always as identity primary key, actor uuid not null, action text not null, target text not null, details jsonb not null default '{}', created_at timestamptz not null default now());
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;
create function public.staff_role() returns text language sql stable security definer set search_path='' as $$ select coalesce((select role from public.profiles where id=auth.uid() and not suspended),'user') $$;
create function public.can_participate() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.profiles where id=auth.uid() and not suspended) $$;
revoke all on function public.staff_role(), public.can_participate() from public;
grant execute on function public.staff_role(), public.can_participate() to authenticated;
-- Restrictive policies combine with existing ownership rules; no privileged column writes are granted.
do $$ declare t text; begin foreach t in array array['profiles','stories','comments','taggings','saved_stories','reports'] loop
execute format('create policy active_insert on public.%I as restrictive for insert to authenticated with check (public.can_participate())',t);
execute format('create policy active_update on public.%I as restrictive for update to authenticated using (public.can_participate()) with check (public.can_participate())',t);
execute format('create policy active_delete on public.%I as restrictive for delete to authenticated using (public.can_participate())',t);
end loop; end $$;
-- The existing SECURITY DEFINER voting RPC bypasses RLS, so guard its writes too.
create function public.guard_vote() returns trigger language plpgsql set search_path='' as $$ begin if auth.uid() is not null and not public.can_participate() then raise exception 'Account suspended'; end if; if tg_op='DELETE' then return old; end if; return new; end $$;
create trigger guard_vote before insert or update or delete on public.votes for each row execute function public.guard_vote();
grant select on public.reports,public.admin_audit to authenticated;
create policy staff_reports on public.reports for select to authenticated using(public.staff_role() in ('admin','moderator'));
create policy staff_audit on public.admin_audit for select to authenticated using(public.staff_role() in ('admin','moderator'));
-- All administrative mutations are checked and audited in one transaction.
create function public.admin_action(p_action text,p_target text,p_data jsonb default '{}') returns void language plpgsql security definer set search_path='' as $$
declare r text; affected integer; target_user public.profiles%rowtype;
begin
perform pg_catalog.pg_advisory_xact_lock(846291);
r:=public.staff_role();
if r not in ('admin','moderator') then raise exception 'Access denied'; end if;
if p_action in ('role','suspend','category_add','category_edit','category_delete','tag_add','tag_edit','tag_delete') and r<>'admin' then raise exception 'Administrator required'; end if;
case p_action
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
revoke all on function public.admin_action(text,text,jsonb) from public;
grant execute on function public.admin_action(text,text,jsonb) to authenticated;
commit;
