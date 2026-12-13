-- Hertzone 012: botonera de sonidos por estación.
-- Los clips se convierten en el cliente a WAV mono de hasta 6 s; se disparan por LiveKit (topic hz-sound).
begin;

create table public.station_sounds (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 24),
  path text not null unique,
  duration_ms int not null check (duration_ms between 100 and 6000),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (path like server_id::text || '/%' and char_length(path) <= 200)
);
create index station_sounds_server_idx on public.station_sounds (server_id, created_at);

alter table public.station_sounds enable row level security;
create policy "sounds: members read" on public.station_sounds
  for select to authenticated using (public.is_server_member(server_id));
create policy "sounds: members add" on public.station_sounds
  for insert to authenticated with check (public.is_server_member(server_id) and created_by = auth.uid());
create policy "sounds: author or admins delete" on public.station_sounds
  for delete to authenticated using (created_by = auth.uid() or public.has_rank(server_id, 2));

create function public.limit_station_sounds() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.station_sounds where server_id = new.server_id) >= 48 then
    raise exception 'La estación ya tiene 48 sonidos: borrá alguno para agregar otro';
  end if;
  new.name := trim(new.name);
  new.created_at := now();
  return new;
end $$;
create trigger station_sounds_limit before insert on public.station_sounds
  for each row execute function public.limit_station_sounds();

revoke all on public.station_sounds from anon, authenticated;
grant select, insert, delete on public.station_sounds to authenticated;
alter publication supabase_realtime add table public.station_sounds;

-- ─── Archivos ──────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('station-sounds', 'station-sounds', false, 524288, array['audio/wav'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Id de la estación a partir de la carpeta (<server_id>/archivo); null si no es válido.
create function public.folder_server(p_name text) returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return (split_part(p_name, '/', 1))::uuid;
exception when others then
  return null;
end $$;
revoke all on function public.folder_server(text) from public, anon;
grant execute on function public.folder_server(text) to authenticated;

create policy "station-sounds: members read" on storage.objects
  for select to authenticated using (bucket_id = 'station-sounds' and public.is_server_member(public.folder_server(name)));
create policy "station-sounds: members upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'station-sounds' and public.is_server_member(public.folder_server(name)));
create policy "station-sounds: author or admins delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'station-sounds' and (owner_id = auth.uid()::text or public.has_rank(public.folder_server(name), 2))
  );

commit;
notify pgrst, 'reload schema';
