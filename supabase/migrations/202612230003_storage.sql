-- Phase 1 Migration 3: Supabase Storage bucket for menu item photos
-- Path convention: <restaurant_id>/<filename>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menu-images',
  'menu-images',
  true,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Public read for dish thumbnails
create policy menu_images_public_read on storage.objects
  for select to public
  using (bucket_id = 'menu-images');

-- Admin-only upload/update/delete scoped to their own restaurant folder
create policy menu_images_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'menu-images'
    and public.current_staff_role() = 'admin'
    and (storage.foldername(name))[1] = public.current_staff_restaurant_id()::text
  );

create policy menu_images_admin_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'menu-images'
    and public.current_staff_role() = 'admin'
    and (storage.foldername(name))[1] = public.current_staff_restaurant_id()::text
  )
  with check (
    bucket_id = 'menu-images'
    and public.current_staff_role() = 'admin'
    and (storage.foldername(name))[1] = public.current_staff_restaurant_id()::text
  );

create policy menu_images_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'menu-images'
    and public.current_staff_role() = 'admin'
    and (storage.foldername(name))[1] = public.current_staff_restaurant_id()::text
  );
