begin;
create table public.notifications (
 id bigint generated always as identity primary key,
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 actor_id uuid not null references public.profiles(id) on delete cascade,
 story_id uuid not null references public.stories(id) on delete cascade,
 comment_id uuid not null references public.comments(id) on delete cascade,
 kind text not null check(kind in ('comment','reply')),
 created_at timestamptz not null default now(),
 read_at timestamptz,
 unique(recipient_id,comment_id)
);
create index notifications_recipient_recent on public.notifications(recipient_id,id desc);
create index notifications_unread on public.notifications(recipient_id,id) where read_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
grant select on public.notifications to authenticated;
create policy own_notifications on public.notifications for select to authenticated using (
 recipient_id=auth.uid() and public.is_approved_member()
 and exists(select 1 from public.stories s where s.id=story_id and not s.deleted)
 and exists(select 1 from public.comments c where c.id=comment_id and not c.deleted)
);
create function public.notify_comment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.deleted then return new; end if;
 insert into public.notifications(recipient_id,actor_id,story_id,comment_id,kind)
 select target.recipient,new.user_id,new.story_id,new.id,target.kind
 from (
   select c.user_id as recipient,'reply'::text as kind,1 as priority
   from public.comments c where c.id=new.parent_comment_id and c.story_id=new.story_id and not c.deleted
   union all
   select s.user_id,'comment',2 from public.stories s where s.id=new.story_id and not s.deleted
 ) target join public.profiles p on p.id=target.recipient and p.approved
 where target.recipient<>new.user_id
 and exists(select 1 from public.stories s where s.id=new.story_id and not s.deleted)
 order by target.priority
 on conflict(recipient_id,comment_id) do nothing;
 return new;
end $$;
revoke all on function public.notify_comment() from public,anon,authenticated;
create trigger notify_new_comment after insert on public.comments for each row execute function public.notify_comment();
create function public.read_notifications(p_id bigint default null,p_through bigint default null) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_approved_member() then raise exception 'Membership required'; end if;
 if (p_id is null) = (p_through is null) then raise exception 'Specify one notification or a cutoff'; end if;
 update public.notifications set read_at=now() where recipient_id=auth.uid() and read_at is null
 and (id=p_id or (p_id is null and id<=p_through));
end $$;
revoke all on function public.read_notifications(bigint,bigint) from public,anon,authenticated;
grant execute on function public.read_notifications(bigint,bigint) to authenticated;
commit;
