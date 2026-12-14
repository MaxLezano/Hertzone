-- Hertzone 020: ícono de cada sonido de la botonera.
--   - station_sounds.icon: clave de un ícono del catálogo del cliente (features/soundboard/soundIcons.ts).
--   - Lo pueden cambiar (junto con el nombre) quien subió el sonido o quien tiene "manage_sounds".
begin;

alter table public.station_sounds
  add column icon text not null default 'audio-lines' check (icon ~ '^[a-z0-9-]{1,40}$');

create policy "sounds: author or managers edit" on public.station_sounds
  for update to authenticated
  using (created_by = auth.uid() or public.has_perm(server_id, 'manage_sounds'))
  with check (created_by = auth.uid() or public.has_perm(server_id, 'manage_sounds'));

-- Permisos por columna: sólo se edita el nombre y el ícono.
grant update (name, icon) on public.station_sounds to authenticated;

commit;

notify pgrst, 'reload schema';
