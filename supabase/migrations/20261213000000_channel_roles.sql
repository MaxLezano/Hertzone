-- Hertzone 004: canales con rol (tipo, icono, color, descripción, límite, modo de voz, orden)
-- y correcciones del QA (email vacío en vetos, no borrar el último canal).

alter table public.channels
  add column kind text not null default 'charla'
    check (kind in ('charla', 'juego', 'musica', 'afk', 'escenario')),
  add column icon text not null default 'audio-lines'
    check (icon in ('audio-lines','mic','gamepad-2','swords','music','headphones','radio','coffee',
                    'moon','presentation','code','film','book-open','trophy','users','waves')),
  add column color text not null default 'amber'
    check (color in ('amber', 'teal', 'violet', 'rose', 'sky', 'lime', 'slate', 'sand')),
  add column description text check (char_length(description) <= 120),
  add column user_limit smallint check (user_limit between 2 and 25),
  add column voice_mode text not null default 'abierto'
    check (voice_mode in ('abierto', 'ptt', 'escucha')),
  add column position int not null default 0;

-- Orden inicial según la fecha de creación.
update public.channels c set position = sub.rn
from (select id, row_number() over (partition by server_id order by created_at) - 1 as rn from public.channels) sub
where sub.id = c.id;

create index channels_order_idx on public.channels (server_id, position);

grant update (name, kind, icon, color, description, user_limit, voice_mode, position) on public.channels to authenticated;

-- Los canales nuevos van al final.
create or replace function public.channels_set_position() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select coalesce(max(position) + 1, 0) into new.position from public.channels where server_id = new.server_id;
  return new;
end $$;
create trigger channels_position before insert on public.channels
  for each row execute function public.channels_set_position();

create function public.reorder_channels(p_server_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede ordenar los canales'; end if;
  update public.channels c set position = o.ord - 1
  from unnest(p_ids) with ordinality as o(id, ord)
  where c.id = o.id and c.server_id = p_server_id;
end $$;
revoke execute on function public.reorder_channels(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_channels(uuid, uuid[]) to authenticated;

-- No permitir borrar el último canal de un servidor (salvo al borrar el servidor entero).
create or replace function public.keep_one_channel() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.servers where id = old.server_id)
     and (select count(*) from public.channels where server_id = old.server_id) <= 1 then
    raise exception 'Un servidor necesita al menos un canal';
  end if;
  return old;
end $$;
create trigger channels_keep_one before delete on public.channels
  for each row execute function public.keep_one_channel();

-- Vetos: nunca guardar email vacío (coincidiría con cualquier JWT sin email).
alter table public.server_bans alter column email drop not null;
update public.server_bans set email = null where email = '';

create or replace function public.is_banned(p_server_id uuid, p_user_id uuid, p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.server_bans
    where server_id = p_server_id
      and (user_id = p_user_id or (email is not null and email = nullif(lower(p_email), '')))
  )
$$;

create or replace function public.ban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede vetar'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes vetarte a ti mismo'; end if;
  select nullif(lower(email), '') into v_email from auth.users where id = p_user_id;
  insert into public.server_bans (server_id, user_id, email) values (p_server_id, p_user_id, v_email)
  on conflict do nothing;
  delete from public.server_members where server_id = p_server_id and user_id = p_user_id;
  if v_email is not null then
    delete from public.invitations where server_id = p_server_id and invited_email = v_email and status = 'pending';
  end if;
  update public.servers set invite_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
  where id = p_server_id;
end $$;

-- Que la API vea las columnas nuevas sin esperar.
notify pgrst, 'reload schema';
