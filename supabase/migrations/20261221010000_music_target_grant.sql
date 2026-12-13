-- Hertzone 015: los admins pueden cambiar dónde suena un canal de música (los permisos de
-- update en channels son por columna y music_target había quedado afuera).
begin;
grant update (music_target) on public.channels to authenticated;
commit;
notify pgrst, 'reload schema';
