-- Hertzone 014: canales de música. La cola de YouTube pasa a vivir en un canal propio (tipo 'musica')
-- que suena en un canal de voz de la misma estación (music_target). No es un participante de LiveKit:
-- cada persona que está en ese canal de voz reproduce el video en su PC, sincronizado.
begin;

alter table public.channels drop constraint channels_type_check;
alter table public.channels add constraint channels_type_check check (type in ('voz', 'texto', 'musica'));

alter table public.channels add column music_target uuid references public.channels (id) on delete set null;
-- Un solo canal de música por canal de voz.
create unique index channels_music_target_key on public.channels (music_target) where music_target is not null;

-- El destino tiene que ser un canal de voz de la misma estación; los demás tipos no tienen destino.
create function public.channels_check_music() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.type <> 'musica' then
    new.music_target := null;
    return new;
  end if;
  if new.music_target is not null then
    if not exists (
      select 1 from public.channels where id = new.music_target and server_id = new.server_id and type = 'voz'
    ) then
      raise exception 'El canal donde suena la música tiene que ser de voz y de la misma estación';
    end if;
  end if;
  return new;
end $$;
create trigger channels_music before insert or update of type, music_target, server_id on public.channels
  for each row execute function public.channels_check_music();

-- La cola anterior colgaba de canales de voz: se descarta.
delete from public.listen_state;
delete from public.listen_queue;

create or replace function public.listen_channel(p_channel uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  select server_id into v_server from public.channels where id = p_channel and type = 'musica';
  if v_server is null then raise exception 'Canal de música no encontrado'; end if;
  if not public.is_server_member(v_server) then raise exception 'No eres miembro de este servidor'; end if;
  insert into public.listen_state (channel_id, server_id) values (p_channel, v_server) on conflict (channel_id) do nothing;
  return v_server;
end $$;

commit;
notify pgrst, 'reload schema';
