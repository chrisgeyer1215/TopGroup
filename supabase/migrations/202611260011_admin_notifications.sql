begin;
create table public.admin_announcements (
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 title text not null check(char_length(title) between 1 and 160),
 message text not null check(char_length(message) between 1 and 4000),
 kind text not null check(kind in ('announcement','important','system','reminder')),
 destination text,
 audience text not null check(audience in ('all','selected','staff')),
 created_at timestamptz not null default now()
);
alter table public.admin_announcements enable row level security;
revoke all on public.admin_announcements from public,anon,authenticated;
alter table public.notifications alter column story_id drop not null, alter column comment_id drop not null;
alter table public.notifications add column announcement_id bigint references public.admin_announcements(id) on delete cascade;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (
 (kind in ('comment','reply') and story_id is not null and comment_id is not null and announcement_id is null)
 or (kind='announcement' and story_id is null and comment_id is null and announcement_id is not null));
create unique index notifications_announcement_recipient on public.notifications(announcement_id,recipient_id) where announcement_id is not null;
-- A recipient may read only announcements delivered to their own inbox.
grant select on public.admin_announcements to authenticated;
create policy announcement_recipient on public.admin_announcements for select to authenticated using (
 public.is_approved_member() and exists(select 1 from public.notifications n where n.announcement_id=admin_announcements.id and n.recipient_id=auth.uid()));
drop policy own_notifications on public.notifications;
create policy own_notifications on public.notifications for select to authenticated using (
 recipient_id=auth.uid() and public.is_approved_member() and (
 kind='announcement' or (exists(select 1 from public.stories s where s.id=story_id and not s.deleted)
 and exists(select 1 from public.comments c where c.id=comment_id and not c.deleted))));
create function public.admin_send_notification(p_title text,p_message text,p_kind text,p_destination text,p_audience text,p_recipients uuid[] default '{}') returns integer
language plpgsql security definer set search_path='' as $$
declare aid bigint; delivered integer; dest text:=nullif(btrim(p_destination),'');
begin
 if public.staff_role()<>'admin' then raise exception 'Administrator access required'; end if;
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
create function public.admin_notification_history(p_offset integer default 0) returns table(id bigint,title text,message text,kind text,destination text,audience text,created_at timestamptz,delivered bigint,read_count bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if public.staff_role()<>'admin' then raise exception 'Administrator access required'; end if;
 return query select a.id,a.title,a.message,a.kind,a.destination,a.audience,a.created_at,count(n.id),count(n.read_at)
 from public.admin_announcements a left join public.notifications n on n.announcement_id=a.id group by a.id order by a.id desc limit 51 offset greatest(0,coalesce(p_offset,0));
end $$;
create function public.admin_delete_notification(p_id bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if public.staff_role()<>'admin' then raise exception 'Administrator access required'; end if;
 delete from public.admin_announcements where id=p_id;
 if not found then raise exception 'Notification not found'; end if;
 insert into public.admin_audit(actor,action,target) values(auth.uid(),'notification_delete',p_id::text);
end $$;
revoke all on function public.admin_send_notification(text,text,text,text,text,uuid[]),public.admin_notification_history(integer),public.admin_delete_notification(bigint) from public,anon,authenticated;
grant execute on function public.admin_send_notification(text,text,text,text,text,uuid[]),public.admin_notification_history(integer),public.admin_delete_notification(bigint) to authenticated;
commit;
