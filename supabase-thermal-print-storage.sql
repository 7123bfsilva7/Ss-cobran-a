-- SS Cobranças: armazenamento temporário dos cupons térmicos do PractiPrint
-- Execute uma única vez no Supabase > SQL Editor.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thermal-print-jobs', 'thermal-print-jobs', false, 10485760, array['image/png'])
on conflict (id) do update
set public = false, file_size_limit = 10485760, allowed_mime_types = array['image/png'];

drop policy if exists "SS users upload own thermal print jobs" on storage.objects;
create policy "SS users upload own thermal print jobs"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'thermal-print-jobs'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "SS users read own thermal print jobs" on storage.objects;
create policy "SS users read own thermal print jobs"
on storage.objects for select to authenticated
using (
  bucket_id = 'thermal-print-jobs'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "SS users replace own thermal print jobs" on storage.objects;
create policy "SS users replace own thermal print jobs"
on storage.objects for update to authenticated
using (
  bucket_id = 'thermal-print-jobs'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'thermal-print-jobs'
  and (storage.foldername(name))[1] = auth.uid()::text
);
