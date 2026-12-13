-- Hertzone 016: la música vuelve a vivir dentro del canal de voz, como una regla del canal
-- (allow_music). Se descartan los canales de tipo 'musica' de la 014 y su destino.
begin;

-- Fuera la clase de canal "música".
delete from public.listen_state;
delete from public.listen_queue;
delete from public.channels where type = 'musica';
drop trigger channels_music on public.channels;
drop function public.channels_check_music();
drop index public.channels_music_target_key;
alter table public.channels drop column music_target;
alter table public.channels drop constraint channels_type_check;
alter table public.channels add constraint channels_type_check check (type in ('voz', 'texto'));

-- Nueva regla: se puede poner música en este canal de voz.
alter table public.channels add column allow_music boolean not null default false;
grant update (allow_music) on public.channels to authenticated;
update public.channels set allow_music = true where type = 'voz' and kind = 'musica';

create or replace function public.listen_channel(p_channel uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_allowed boolean;
begin
  select server_id, allow_music into v_server, v_allowed from public.channels where id = p_channel and type = 'voz';
  if v_server is null then raise exception 'Canal de voz no encontrado'; end if;
  if not public.is_server_member(v_server) then raise exception 'No eres miembro de este servidor'; end if;
  if not v_allowed then raise exception 'Este canal no permite poner música'; end if;
  insert into public.listen_state (channel_id, server_id) values (p_channel, v_server) on conflict (channel_id) do nothing;
  return v_server;
end $$;

commit;
notify pgrst, 'reload schema';
