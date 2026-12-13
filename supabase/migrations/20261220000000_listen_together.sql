-- Hertzone 013: escuchar juntos (cola de YouTube sincronizada por canal de voz).
-- Cada cliente reproduce el video con el reproductor embebido; acá sólo vive la cola y el estado.
-- Posición actual = offset_sec + (now() - anchor_at) si playing, u offset_sec si está en pausa.
begin;

create table public.listen_queue (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels (id) on delete cascade,
  server_id uuid not null references public.servers (id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(title) between 1 and 200),
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index listen_queue_channel_idx on public.listen_queue (channel_id, created_at);

create table public.listen_state (
  channel_id uuid primary key references public.channels (id) on delete cascade,
  server_id uuid not null references public.servers (id) on delete cascade,
  current_id uuid references public.listen_queue (id) on delete set null,
  playing boolean not null default false,
  offset_sec double precision not null default 0 check (offset_sec >= 0),
  anchor_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.listen_queue enable row level security;
alter table public.listen_state enable row level security;
create policy "listen_queue: members read" on public.listen_queue
  for select to authenticated using (public.is_server_member(server_id));
create policy "listen_state: members read" on public.listen_state
  for select to authenticated using (public.is_server_member(server_id));
-- Sin políticas de escritura: todo pasa por las RPCs.

create function public.server_now() returns timestamptz
language sql stable set search_path = ''
as $$ select clock_timestamp() $$;

-- Valida el canal de voz y devuelve su estación (crea el estado si no existe).
create function public.listen_channel(p_channel uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  select server_id into v_server from public.channels where id = p_channel and type = 'voz';
  if v_server is null then raise exception 'Canal de voz no encontrado'; end if;
  if not public.is_server_member(v_server) then raise exception 'No eres miembro de este servidor'; end if;
  insert into public.listen_state (channel_id, server_id) values (p_channel, v_server) on conflict (channel_id) do nothing;
  return v_server;
end $$;

-- Pasa al siguiente de la cola (borra el actual). Uso interno.
create function public.listen_advance(p_channel uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_current uuid; v_next uuid;
begin
  select current_id into v_current from public.listen_state where channel_id = p_channel for update;
  if v_current is not null then delete from public.listen_queue where id = v_current; end if;
  select id into v_next from public.listen_queue where channel_id = p_channel order by created_at limit 1;
  update public.listen_state
  set current_id = v_next, playing = v_next is not null, offset_sec = 0, anchor_at = clock_timestamp(),
      updated_by = auth.uid(), updated_at = clock_timestamp()
  where channel_id = p_channel;
end $$;

create function public.listen_add(p_channel uuid, p_video text, p_title text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid := public.listen_channel(p_channel); v_id uuid;
begin
  if (select count(*) from public.listen_queue where channel_id = p_channel) >= 50 then
    raise exception 'La cola ya tiene 50 videos';
  end if;
  if (select count(*) from public.listen_queue where added_by = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Vas muy rápido, espera unos segundos';
  end if;
  insert into public.listen_queue (channel_id, server_id, video_id, title, added_by)
  values (p_channel, v_server, p_video, left(coalesce(nullif(trim(p_title), ''), 'Video de YouTube'), 200), auth.uid())
  returning id into v_id;
  -- Si no había nada sonando, arranca con este.
  update public.listen_state
  set current_id = v_id, playing = true, offset_sec = 0, anchor_at = clock_timestamp(), updated_by = auth.uid(), updated_at = clock_timestamp()
  where channel_id = p_channel and current_id is null;
  return v_id;
end $$;

-- Acciones: play, pause, seek (p_value = segundos), next (p_item = el que debía estar sonando,
-- para que varios clientes que terminan a la vez avancen una sola vez), remove (p_item), clear.
create function public.listen_control(p_channel uuid, p_action text, p_value double precision default null, p_item uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid := public.listen_channel(p_channel); s public.listen_state;
begin
  select * into s from public.listen_state where channel_id = p_channel for update;
  if p_action = 'play' then
    if not s.playing and s.current_id is not null then
      update public.listen_state set playing = true, anchor_at = clock_timestamp(), updated_by = auth.uid(), updated_at = clock_timestamp()
      where channel_id = p_channel;
    end if;
  elsif p_action = 'pause' then
    if s.playing then
      update public.listen_state
      set playing = false, offset_sec = s.offset_sec + extract(epoch from clock_timestamp() - s.anchor_at),
          anchor_at = clock_timestamp(), updated_by = auth.uid(), updated_at = clock_timestamp()
      where channel_id = p_channel;
    end if;
  elsif p_action = 'seek' then
    if p_value is null or p_value < 0 then raise exception 'Posición inválida'; end if;
    update public.listen_state set offset_sec = p_value, anchor_at = clock_timestamp(), updated_by = auth.uid(), updated_at = clock_timestamp()
    where channel_id = p_channel;
  elsif p_action = 'next' then
    if p_item is null or s.current_id is not distinct from p_item then
      perform public.listen_advance(p_channel);
    end if;
  elsif p_action = 'remove' then
    if p_item is null then raise exception 'Falta el video'; end if;
    if s.current_id = p_item then
      perform public.listen_advance(p_channel);
    else
      delete from public.listen_queue where id = p_item and channel_id = p_channel;
    end if;
  elsif p_action = 'clear' then
    update public.listen_state set current_id = null, playing = false, offset_sec = 0, anchor_at = clock_timestamp(),
      updated_by = auth.uid(), updated_at = clock_timestamp()
    where channel_id = p_channel;
    delete from public.listen_queue where channel_id = p_channel;
  else
    raise exception 'Acción inválida';
  end if;
end $$;

revoke all on public.listen_queue, public.listen_state from anon, authenticated;
grant select on public.listen_queue, public.listen_state to authenticated;

revoke all on function
  public.server_now(), public.listen_channel(uuid), public.listen_advance(uuid),
  public.listen_add(uuid, text, text), public.listen_control(uuid, text, double precision, uuid)
from public, anon, authenticated;
grant execute on function
  public.server_now(), public.listen_add(uuid, text, text), public.listen_control(uuid, text, double precision, uuid)
to authenticated;

alter publication supabase_realtime add table public.listen_queue, public.listen_state;

commit;
notify pgrst, 'reload schema';
