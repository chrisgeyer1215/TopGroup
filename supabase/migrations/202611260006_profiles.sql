begin;
alter table public.profiles
 add column display_name text not null default '' check(char_length(display_name)<=80),
 add column bio text not null default '' check(char_length(bio)<=2000),
 add column location text not null default '' check(char_length(location)<=100),
 add column website text not null default '' check(char_length(website)<=250 and (website='' or website ~ '^https?://[^[:space:]]+$'));
grant update(display_name,bio,location,website) on public.profiles to authenticated;
-- Existing restrictive approval and participation policies still apply.
create index on public.stories(user_id,created_at desc) where not deleted;
create index on public.comments(user_id,created_at desc) where not deleted;
create function public.member_profile_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_approved_member() or not exists(select 1 from public.profiles where id=p_user and approved) then raise exception 'Access denied'; end if;
 return jsonb_build_object(
 'posts',(select count(*) from public.stories where user_id=p_user and not deleted),
 'comments',(select count(*) from public.comments c join public.stories s on s.id=c.story_id where c.user_id=p_user and not c.deleted and not s.deleted),
 'score',(select coalesce(sum(v.value),0) from public.votes v join public.stories s on s.id=v.story_id left join public.comments c on c.id=v.comment_id where not s.deleted and ((v.comment_id is null and s.user_id=p_user) or (c.user_id=p_user and not c.deleted))));
end $$;
revoke all on function public.member_profile_stats(uuid) from public,anon;
grant execute on function public.member_profile_stats(uuid) to authenticated;
commit;
