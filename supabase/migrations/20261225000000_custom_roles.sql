-- Hertzone 019: roles personalizados por estación.
--   - station_roles: nombre, color, posición (más alta = más poder) y permisos tildados.
--   - server_members.role_id (null = el rol por defecto de la estación, "Miembro").
--   - El dueño (servers.owner_id) está por encima de todo y tiene todos los permisos.
--   - Sólo se actúa sobre gente con un rol más bajo que el propio, y sólo se dan o editan roles más bajos.
--   - has_rank / member_rank / can_moderate / role_rank se reemplazan por has_perm, member_level y can_act_on.
begin;

-- ─── Tabla de roles ───────────────────────────────────────────────────────

create table public.station_roles (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 32),
  color text not null default 'slate'
    check (color in ('amber', 'teal', 'violet', 'rose', 'sky', 'lime', 'slate', 'sand')),
  position int not null default 0,
  perms text[] not null default '{}',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  check (perms <@ array[
    'manage_station', 'manage_channels', 'invite', 'manage_roles', 'kick', 'ban',
    'move_members', 'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak', 'manage_sounds'
  ]::text[])
);
create unique index station_roles_default_key on public.station_roles (server_id) where is_default;
create index station_roles_server_idx on public.station_roles (server_id, position);

alter table public.server_members
  add column role_id uuid references public.station_roles (id) on delete set null;

-- Los roles de hoy pasan a ser roles de cada estación: Miembro (por defecto), Moderador y Admin.
insert into public.station_roles (server_id, name, color, position, perms, is_default)
select s.id, 'Miembro', 'slate', 0, '{}', true from public.servers s;
insert into public.station_roles (server_id, name, color, position, perms)
select s.id, 'Moderador', 'sky', 1,
       array['kick', 'move_members', 'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak']
  from public.servers s;
insert into public.station_roles (server_id, name, color, position, perms)
select s.id, 'Admin', 'teal', 2,
       array['manage_channels', 'invite', 'manage_roles', 'kick', 'ban', 'move_members', 'disconnect_members',
             'delete_messages', 'mention_all', 'stage_speak', 'manage_sounds']
  from public.servers s;
update public.server_members m set role_id = r.id
  from public.station_roles r
 where r.server_id = m.server_id and m.role = 'mod' and r.name = 'Moderador' and not r.is_default;
update public.server_members m set role_id = r.id
  from public.station_roles r
 where r.server_id = m.server_id and m.role = 'admin' and r.name = 'Admin' and not r.is_default;

alter table public.station_roles enable row level security;
create policy "roles: members read" on public.station_roles
  for select to authenticated using (public.is_server_member(server_id));
revoke all on public.station_roles from anon, authenticated;
grant select on public.station_roles to authenticated;
alter publication supabase_realtime add table public.station_roles;

-- ─── Funciones base ───────────────────────────────────────────────────────

/** Poder de una persona en la estación: dueño = enorme, miembro = posición de su rol, ajeno = -1. */
create function public.member_level(p_server_id uuid, p_user_id uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.servers where id = p_server_id and owner_id = p_user_id) then 1000000
    when not exists (select 1 from public.server_members where server_id = p_server_id and user_id = p_user_id) then -1
    else coalesce(
      (select r.position from public.server_members m join public.station_roles r on r.id = m.role_id
        where m.server_id = p_server_id and m.user_id = p_user_id),
      (select r.position from public.station_roles r where r.server_id = p_server_id and r.is_default),
      0)
  end
$$;

/** ¿Tengo este permiso en la estación? (el dueño, siempre). */
create function public.has_perm(p_server_id uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.servers where id = p_server_id and owner_id = auth.uid())
      or coalesce(
        (select p_perm = any (coalesce(r.perms, d.perms))
           from public.server_members m
           left join public.station_roles r on r.id = m.role_id
           left join public.station_roles d on d.server_id = m.server_id and d.is_default
          where m.server_id = p_server_id and m.user_id = auth.uid()),
        false)
$$;

/** ¿Puedo actuar sobre esta persona? (miembro, no soy yo, no es el dueño y está más abajo que yo). */
create function public.can_act_on(p_server_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id <> auth.uid()
     and public.member_level(p_server_id, p_user_id) >= 0
     and public.member_level(p_server_id, p_user_id) < 1000000
     and public.member_level(p_server_id, auth.uid()) > public.member_level(p_server_id, p_user_id)
$$;

/** Para las funciones del servidor (mover / desconectar): permiso + jerarquía. */
create function public.can_act_with(p_server_id uuid, p_user_id uuid, p_perm text) returns boolean
language sql stable security definer set search_path = ''
as $$ select public.has_perm(p_server_id, p_perm) and public.can_act_on(p_server_id, p_user_id) $$;

-- ─── Políticas ────────────────────────────────────────────────────────────

drop policy "channels: admins create" on public.channels;
drop policy "channels: admins delete" on public.channels;
drop policy "channels: admins update" on public.channels;
create policy "channels: managers create" on public.channels
  for insert to authenticated with check (public.has_perm(server_id, 'manage_channels'));
create policy "channels: managers delete" on public.channels
  for delete to authenticated using (public.has_perm(server_id, 'manage_channels'));
create policy "channels: managers update" on public.channels
  for update to authenticated using (public.has_perm(server_id, 'manage_channels'))
  with check (public.has_perm(server_id, 'manage_channels'));

drop policy "invitations: invitee or admins read" on public.invitations;
create policy "invitations: invitee or inviters read" on public.invitations
  for select to authenticated using (invited_email = public.my_email() or public.has_perm(server_id, 'invite'));

drop policy "messages: author or mods delete" on public.messages;
create policy "messages: author or moderators delete" on public.messages
  for delete to authenticated
  using (author_id = auth.uid() or (public.has_perm(server_id, 'delete_messages') and public.can_act_on(server_id, author_id)));

drop policy "bans: admins read" on public.server_bans;
create policy "bans: banners read" on public.server_bans
  for select to authenticated using (public.has_perm(server_id, 'ban'));

drop policy "members: leave or kick by rank" on public.server_members;
create policy "members: leave or kick by role" on public.server_members
  for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid() or (public.has_perm(server_id, 'kick') and public.can_act_on(server_id, user_id))));

-- icon_path no tenía permiso de update (la imagen de la estación no se podía guardar).
grant update (icon_path) on public.servers to authenticated;
drop policy "servers: owner updates" on public.servers;
create policy "servers: owner or managers update" on public.servers
  for update to authenticated
  using (owner_id = auth.uid() or public.has_perm(id, 'manage_station'))
  with check (owner_id = auth.uid() or public.has_perm(id, 'manage_station'));

drop policy "sounds: author or admins delete" on public.station_sounds;
create policy "sounds: author or managers delete" on public.station_sounds
  for delete to authenticated using (created_by = auth.uid() or public.has_perm(server_id, 'manage_sounds'));

drop policy "attachments: owner or mods delete" on storage.objects;
create policy "attachments: owner or moderators delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments' and (owner_id = auth.uid()::text
    or (public.has_perm(public.attachment_server(name), 'delete_messages')
        and public.can_act_on(public.attachment_server(name), nullif(owner_id, '')::uuid))));

drop policy "station-sounds: author or admins delete" on storage.objects;
create policy "station-sounds: author or managers delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'station-sounds' and (owner_id = auth.uid()::text or public.has_perm(public.folder_server(name), 'manage_sounds')));

-- La imagen de la estación: el dueño o quien tenga "editar la estación".
create or replace function public.owns_icon_folder(p_name text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare v_id uuid;
begin
  begin
    v_id := (split_part(p_name, '/', 1))::uuid;
  exception when others then
    return false;
  end;
  return public.has_perm(v_id, 'manage_station');
end $$;

-- ─── Funciones que usaban el rango ────────────────────────────────────────

create or replace function public.create_server(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into public.servers (name, owner_id) values (trim(p_name), auth.uid()) returning id into v_id;
  insert into public.server_members (server_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.station_roles (server_id, name, color, position, perms, is_default)
  values (v_id, 'Miembro', 'slate', 0, '{}', true),
         (v_id, 'Moderador', 'sky', 1, array['kick', 'move_members', 'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak']),
         (v_id, 'Admin', 'teal', 2, array['manage_channels', 'invite', 'manage_roles', 'kick', 'ban', 'move_members',
           'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak', 'manage_sounds']);
  insert into public.channels (server_id, name) values (v_id, 'General');
  return v_id;
end $$;

create or replace function public.ban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.has_perm(p_server_id, 'ban') then raise exception 'No tienes permiso para vetar'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes vetarte a ti mismo'; end if;
  if not public.can_act_on(p_server_id, p_user_id) then raise exception 'No puedes vetar a alguien de tu mismo rol o superior'; end if;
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

create or replace function public.unban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_perm(p_server_id, 'ban') then raise exception 'No tienes permiso para hacerlo'; end if;
  delete from public.server_bans where server_id = p_server_id and user_id = p_user_id;
end $$;

create or replace function public.invite_to_server(p_server_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text := lower(trim(p_email));
begin
  if not public.has_perm(p_server_id, 'invite') then raise exception 'No tienes permiso para invitar'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email inválido'; end if;
  if exists (select 1 from public.server_bans where server_id = p_server_id and email = v_email) then
    raise exception 'Esa persona está vetada en este servidor';
  end if;
  if exists (
    select 1 from public.server_members m join auth.users u on u.id = m.user_id
    where m.server_id = p_server_id and lower(u.email) = v_email
  ) then raise exception 'Esa persona ya es miembro'; end if;
  if (select count(*) from public.invitations where server_id = p_server_id and status = 'pending') >= 50 then
    raise exception 'Demasiadas invitaciones pendientes';
  end if;
  insert into public.invitations (server_id, invited_email, invited_by)
  values (p_server_id, v_email, auth.uid())
  on conflict (server_id, invited_email) where status = 'pending' do nothing;
end $$;

create or replace function public.regenerate_invite_code(p_server_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
begin
  if not public.has_perm(p_server_id, 'invite') then raise exception 'No tienes permiso para hacerlo'; end if;
  update public.servers set invite_code = v_code where id = p_server_id;
  return v_code;
end $$;

create or replace function public.reorder_channels(p_server_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_perm(p_server_id, 'manage_channels') then raise exception 'No tienes permiso para ordenar los canales'; end if;
  update public.channels c set position = o.ord - 1
  from unnest(p_ids) with ordinality as o(id, ord)
  where c.id = o.id and c.server_id = p_server_id;
end $$;

create or replace function public.edit_message(p_id uuid, p_body text) returns public.messages
language plpgsql security definer set search_path = ''
as $$
declare v public.messages; v_all boolean; v_mentions uuid[]; v_reply_author uuid;
begin
  select * into v from public.messages where id = p_id;
  if v.id is null then raise exception 'El mensaje ya no existe'; end if;
  if v.author_id <> auth.uid() then raise exception 'Sólo puedes editar tus propios mensajes'; end if;
  if not public.is_server_member(v.server_id) then raise exception 'No eres miembro de esta estación'; end if;
  if char_length(p_body) > 4000 then raise exception 'El mensaje supera los 4000 caracteres'; end if;
  if char_length(trim(p_body)) = 0 then
    if jsonb_array_length(v.attachments) = 0 then raise exception 'El mensaje no puede quedar vacío'; end if;
  end if;
  if p_body = v.body then return v; end if;
  v_all := p_body like '%<@todos>%';
  if v_all then
    if not v.mention_all then
      if not public.has_perm(v.server_id, 'mention_all') then
        raise exception 'No tienes permiso para avisar a todos';
      end if;
    end if;
  end if;
  v_mentions := public.extract_mentions(v.server_id, p_body);
  if v.reply_to is not null then
    select author_id into v_reply_author from public.messages where id = v.reply_to;
    if v_reply_author is not null then
      if v_reply_author <> auth.uid() then
        if not (v_reply_author = any (v_mentions)) then v_mentions := v_mentions || v_reply_author; end if;
      end if;
    end if;
  end if;
  update public.messages
     set body = p_body, edited_at = now(), mentions = v_mentions, mention_all = v_all
   where id = p_id
  returning * into v;
  return v;
end $$;

create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_type text; v_chat boolean; v_mode text; v_reply_author uuid;
begin
  select server_id, type, allow_chat, voice_mode into v_server, v_type, v_chat, v_mode
    from public.channels where id = new.channel_id;
  if v_server is null then raise exception 'Canal no encontrado'; end if;
  if v_type = 'voz' then
    if not v_chat or v_mode = 'silencio' then raise exception 'Este canal no tiene chat'; end if;
  end if;
  new.server_id := v_server;
  new.author_id := auth.uid();
  new.created_at := now();
  new.edited_at := null;
  if (select count(*) from public.messages
      where author_id = auth.uid() and created_at > now() - interval '10 seconds') >= 10 then
    raise exception 'Vas muy rápido, espera unos segundos';
  end if;
  new.mentions := public.extract_mentions(v_server, new.body);
  new.mention_all := new.body like '%<@todos>%';
  if new.mention_all then
    if not public.has_perm(v_server, 'mention_all') then
      raise exception 'No tienes permiso para avisar a todos';
    end if;
  end if;
  if new.reply_to is not null then
    select author_id into v_reply_author from public.messages
     where id = new.reply_to and channel_id = new.channel_id;
    if v_reply_author is null then raise exception 'El mensaje que respondes ya no existe'; end if;
    if v_reply_author <> auth.uid() then
      if not (v_reply_author = any (new.mentions)) then
        new.mentions := new.mentions || v_reply_author;
      end if;
    end if;
  end if;
  return new;
end $$;

-- ─── Gestión de roles ─────────────────────────────────────────────────────

/** Los permisos que se dan tienen que ser míos (el dueño los tiene todos). */
create function public.perms_within_mine(p_server_id uuid, p_perms text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(bool_and(public.has_perm(p_server_id, x)), true) from unnest(p_perms) as x
$$;

/** Rol nuevo: queda justo arriba de "Miembro" (el resto sube un lugar para hacerle espacio). */
create function public.create_role(p_server_id uuid, p_name text, p_color text, p_perms text[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.has_perm(p_server_id, 'manage_roles') then raise exception 'No tienes permiso para gestionar roles'; end if;
  if not public.perms_within_mine(p_server_id, p_perms) then raise exception 'No puedes dar permisos que no tienes'; end if;
  if (select count(*) from public.station_roles where server_id = p_server_id) >= 20 then
    raise exception 'Máximo 20 roles por estación';
  end if;
  update public.station_roles set position = position + 1 where server_id = p_server_id and position >= 1;
  insert into public.station_roles (server_id, name, color, position, perms)
  values (p_server_id, trim(p_name), p_color, 1, coalesce(p_perms, '{}'))
  returning id into v_id;
  return v_id;
end $$;

create function public.update_role(p_role_id uuid, p_name text, p_color text, p_perms text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.station_roles;
begin
  select * into v from public.station_roles where id = p_role_id;
  if v.id is null then raise exception 'El rol ya no existe'; end if;
  if not public.has_perm(v.server_id, 'manage_roles') then raise exception 'No tienes permiso para gestionar roles'; end if;
  if v.position >= public.member_level(v.server_id, auth.uid()) then
    raise exception 'Sólo puedes editar roles por debajo del tuyo';
  end if;
  if not public.perms_within_mine(v.server_id, p_perms) then raise exception 'No puedes dar permisos que no tienes'; end if;
  update public.station_roles set name = trim(p_name), color = p_color, perms = coalesce(p_perms, '{}') where id = p_role_id;
end $$;

create function public.delete_role(p_role_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.station_roles;
begin
  select * into v from public.station_roles where id = p_role_id;
  if v.id is null then raise exception 'El rol ya no existe'; end if;
  if v.is_default then raise exception 'El rol por defecto no se puede borrar'; end if;
  if not public.has_perm(v.server_id, 'manage_roles') then raise exception 'No tienes permiso para gestionar roles'; end if;
  if v.position >= public.member_level(v.server_id, auth.uid()) then
    raise exception 'Sólo puedes borrar roles por debajo del tuyo';
  end if;
  delete from public.station_roles where id = p_role_id; -- quienes lo tenían vuelven al rol por defecto
end $$;

/**
 * Nuevo orden de los roles que puedo tocar, del más bajo al más alto (sin el de por defecto).
 * Se reparten entre ellos las mismas posiciones que ya tenían, así nadie sube por encima de mí.
 */
create function public.reorder_roles(p_server_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_level int := public.member_level(p_server_id, auth.uid()); v_n int;
begin
  if not public.has_perm(p_server_id, 'manage_roles') then raise exception 'No tienes permiso para gestionar roles'; end if;
  select count(*) into v_n from public.station_roles
   where server_id = p_server_id and id = any (p_ids) and not is_default and position < v_level;
  if v_n <> coalesce(array_length(p_ids, 1), 0) then raise exception 'Sólo puedes ordenar roles por debajo del tuyo'; end if;
  with slots as (
    select position, row_number() over (order by position) as n
      from public.station_roles where id = any (p_ids)
  ), wanted as (
    select id, ord from unnest(p_ids) with ordinality as o(id, ord)
  )
  update public.station_roles r set position = s.position
    from wanted w join slots s on s.n = w.ord
   where r.id = w.id;
end $$;

/** Asignar un rol (null = el de por defecto). Sólo a gente por debajo mío y con roles por debajo del mío. */
drop function public.set_member_role(uuid, uuid, text);
create function public.set_member_role(p_server_id uuid, p_user_id uuid, p_role_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_pos int;
begin
  if not public.has_perm(p_server_id, 'manage_roles') then raise exception 'No tienes permiso para cambiar roles'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes cambiar tu propio rol'; end if;
  if not public.can_act_on(p_server_id, p_user_id) then
    raise exception 'No puedes cambiar el rol de alguien de tu mismo rol o superior';
  end if;
  if p_role_id is not null then
    select position into v_pos from public.station_roles where id = p_role_id and server_id = p_server_id;
    if v_pos is null then raise exception 'Ese rol no existe en esta estación'; end if;
    if v_pos >= public.member_level(p_server_id, auth.uid()) then
      raise exception 'No puedes dar un rol igual o superior al tuyo';
    end if;
  end if;
  update public.server_members set role_id = p_role_id where server_id = p_server_id and user_id = p_user_id;
end $$;

-- ─── Permisos de ejecución y limpieza ─────────────────────────────────────

revoke all on function
  public.member_level(uuid, uuid), public.has_perm(uuid, text), public.can_act_on(uuid, uuid),
  public.can_act_with(uuid, uuid, text), public.perms_within_mine(uuid, text[]),
  public.create_role(uuid, text, text, text[]), public.update_role(uuid, text, text, text[]),
  public.delete_role(uuid), public.reorder_roles(uuid, uuid[]), public.set_member_role(uuid, uuid, uuid)
from public, anon;
grant execute on function
  public.member_level(uuid, uuid), public.has_perm(uuid, text), public.can_act_on(uuid, uuid),
  public.can_act_with(uuid, uuid, text), public.perms_within_mine(uuid, text[]),
  public.create_role(uuid, text, text, text[]), public.update_role(uuid, text, text, text[]),
  public.delete_role(uuid), public.reorder_roles(uuid, uuid[]), public.set_member_role(uuid, uuid, uuid)
to authenticated;

-- Si algo todavía dependiera de los rangos viejos, esto falla y no se aplica nada.
drop function public.can_moderate(uuid, uuid);
drop function public.has_rank(uuid, int);
drop function public.member_rank(uuid, uuid);
drop function public.role_rank(text);

commit;

notify pgrst, 'reload schema';
