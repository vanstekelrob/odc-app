-- Instructievideo's in de app (Rob 2026-12-09): privé-bucket `uitleg` met spelers.mp4 en staf.mp4 (720p, ±5 MB).
-- Elk actief teamlid ziet de spelervideo; de stafvideo alleen spelercoach, coach en trainer (can_edit()).
-- Uploaden kan alleen via beheer (service role / dashboard): er zijn bewust geen insert-, update- of delete-policies.
-- Niet in de PGlite-test (daar bestaat geen storage-schema).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uitleg', 'uitleg', false, 20971520, array['video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists uitleg_read on storage.objects;
create policy uitleg_read on storage.objects for select to authenticated
  using (bucket_id = 'uitleg' and public.is_member() and (name = 'spelers.mp4' or (name = 'staf.mp4' and public.can_edit())));
