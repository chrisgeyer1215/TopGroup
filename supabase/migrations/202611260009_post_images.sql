begin;
-- Never make community images publicly accessible.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('post-images','post-images',false,5242880,array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy topgroup_images_read on storage.objects for select to authenticated
using (bucket_id='post-images' and public.is_approved_member());
create policy topgroup_images_insert on storage.objects for insert to authenticated
with check (bucket_id='post-images' and public.can_participate() and (storage.foldername(name))[1]=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|gif)$');
-- Restrictive policies also protect this bucket if another permissive storage policy exists.
create policy topgroup_images_read_guard on storage.objects as restrictive for select to authenticated
using (bucket_id<>'post-images' or public.is_approved_member());
create policy topgroup_images_insert_guard on storage.objects as restrictive for insert to authenticated
with check (bucket_id<>'post-images' or (public.can_participate() and (storage.foldername(name))[1]=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|gif)$'));
create policy topgroup_images_anon_guard on storage.objects as restrictive for all to anon
using (bucket_id<>'post-images') with check (bucket_id<>'post-images');
create policy topgroup_images_update_guard on storage.objects as restrictive for update to authenticated
using (bucket_id<>'post-images') with check (bucket_id<>'post-images');
create policy topgroup_images_delete_guard on storage.objects as restrictive for delete to authenticated
using (bucket_id<>'post-images');
commit;
