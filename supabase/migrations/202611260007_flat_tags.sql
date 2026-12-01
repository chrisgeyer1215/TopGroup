begin;
-- Preserve every existing tag ID and post association. Category data is removed.
alter table public.tags add column color text not null default '#64748b';
alter table public.tags add constraint tags_valid_color check (color ~ '^#[0-9a-fA-F]{6}$');
-- Retain existing tags even if their names exceed the new creation limit.
-- Case-insensitive uniqueness: fail safely if legacy names collide; no silent merges.
create unique index tags_normalized_name_unique on public.tags(lower(trim(name)));
create or replace function public.admin_action(p_action text,p_target text,p_data jsonb default '{}') returns void language plpgsql security definer set search_path='' as $$
declare r text; affected integer; target_user public.profiles%rowtype;
begin
perform pg_catalog.pg_advisory_xact_lock(846291);
r:=public.staff_role();
if r not in ('admin','moderator') then raise exception 'Access denied'; end if;
if p_action in ('approval','role','suspend','tag_add','tag_edit','tag_delete') and r<>'admin' then raise exception 'Administrator required'; end if;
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
when 'tag_add' then insert into public.tags(name,color) values(trim(p_data->>'name'),lower(p_data->>'color'));
when 'tag_edit' then update public.tags set name=trim(p_data->>'name'),color=lower(p_data->>'color') where id=p_target::bigint;
when 'tag_delete' then delete from public.tags where id=p_target::bigint;
else raise exception 'Unknown action';
end case;
get diagnostics affected=row_count;
if affected=0 then raise exception 'No matching record'; end if;
insert into public.admin_audit(actor,action,target,details) values(auth.uid(),p_action,p_target,p_data);
end $$;
alter table public.tags drop column category_id;
drop table public.categories;
create function public.create_member_tag(p_name text,p_color text) returns public.tags
language plpgsql security definer set search_path='' as $$
declare result public.tags; normalized text:=trim(p_name);
begin
 if not public.can_participate() then raise exception 'Approved active membership required'; end if;
 if normalized is null or char_length(normalized) not between 1 and 40 or normalized ~ '[[:cntrl:]]' then raise exception 'Tag name must contain 1–40 characters and no control characters'; end if;
 if p_color is null or p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid tag color'; end if;
 insert into public.tags(name,color) values(normalized,lower(p_color))
 on conflict (lower(trim(name))) do nothing returning * into result;
 if result.id is null then select * into result from public.tags where lower(trim(name))=lower(normalized); end if;
 if result.id is null then raise exception 'Tag unavailable; try again'; end if;
 return result;
end $$;
revoke all on function public.create_member_tag(text,text) from public,anon;
grant execute on function public.create_member_tag(text,text) to authenticated;
commit;
