begin;

-- Delete only the selected recipient's own inbox rows.
-- Broadcast announcement records remain available to other recipients.
create or replace function public.delete_notifications(p_ids bigint[])
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare deleted_count integer;
begin
  if not public.is_approved_member() then
    raise exception 'Approved membership required' using errcode='42501';
  end if;
  if p_ids is null or cardinality(p_ids)=0 or cardinality(p_ids)>100 then
    raise exception 'Select between 1 and 100 notifications';
  end if;
  delete from public.notifications
   where recipient_id=auth.uid()
     and id=any(p_ids);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.delete_notifications(bigint[]) from public,anon,authenticated;
grant execute on function public.delete_notifications(bigint[]) to authenticated;

commit;
