-- Hertzone 006: roles por estación (dueño, admin, moderador, miembro), canales de texto
-- con mensajes y adjuntos (Storage), y permisos según rango.
--
-- Rango: owner 3 > admin 2 > mod 1 > member 0
--   admin: canales, invitaciones, link, roles (hasta moderador), expulsar y vetar a rangos menores
--   mod:   mover y desconectar de la voz, expulsar miembros, borrar mensajes ajenos

begin;

-- ─── Roles ─────────────────────────────────────────────────────────────────

alter table public.server_members drop constraint if exists server_members_role_check;
alter table public.server_members
  add constraint server_members_role_check check (role in ('owner', 'admin', 'mod', 'member'));

create or replace function public.role_rank(p_role text) returns int
language sql immutable set search_path = ''
as $$ select case p_role when 'owner' then 3 when 'admin' then 2 when 'mod' then 1 else 0 end $$;

create or replace function public.member_rank(p_server_id uuid, p_user_id uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select public.role_rank(role) from public.server_members where server_id = p_server_id and user_id = p_user_id),
    -1)
$$;

/** ¿El que llama tiene al menos ese rango en la estación? */
create or replace function public.has_rank(p_server_id uuid, p_min int) returns boolean
language sql stable security definer set search_path = ''
as $$ select public.member_rank(p_server_id, auth.uid()) >= p_min $$;

/** ¿El que llama puede moderar a esa persona? (mod+ y rango estrictamente mayor) */
create or replace function public.can_moderate(p_server_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id <> auth.uid()
    and public.member_rank(p_server_id, auth.uid()) >= 1
    and public.member_rank(p_server_id, auth.uid()) > public.member_rank(p_server_id, p_user_id)
    and public.member_rank(p_server_id, p_user_id) >= 0
$$;

create or replace function public.set_member_role(p_server_id uuid, p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_me int := public.member_rank(p_server_id, auth.uid());
begin
  if p_role not in ('admin', 'mod', 'member') then raise exception 'Rol inválido'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes cambiar tu propio rol'; end if;
  if v_me < 2 then raise exception 'Sólo dueño o admins pueden cambiar roles'; end if;
  if public.member_rank(p_server_id, p_user_id) < 0 then raise exception 'No es miembro de la estación'; end if;
  if public.member_rank(p_server_id, p_user_id) >= v_me then raise exception 'No puedes cambiar el rol de alguien de tu mismo rango o superior'; end if;
  if public.role_rank(p_role) >= v_me then raise exception 'No puedes dar un rol igual o superior al tuyo'; end if;
  update public.server_members set role = p_role where server_id = p_server_id and user_id = p_user_id;
end $$;

-- ─── Políticas que pasan de "sólo dueño" a "admin o más" ──────────────────

drop policy if exists "channels: owner creates" on public.channels;
drop policy if exists "channels: owner renames" on public.channels;
drop policy if exists "channels: owner deletes" on public.channels;
create policy "channels: admins create" on public.channels
  for insert to authenticated with check (public.has_rank(server_id, 2));
create policy "channels: admins update" on public.channels
  for update to authenticated using (public.has_rank(server_id, 2)) with check (public.has_rank(server_id, 2));
create policy "channels: admins delete" on public.channels
  for delete to authenticated using (public.has_rank(server_id, 2));

-- Salir uno mismo, o expulsar a alguien de rango menor (mod+). El dueño nunca.
drop policy if exists "members: leave or kick (never the owner)" on public.server_members;
create policy "members: leave or kick by rank" on public.server_members
  for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid() or public.can_moderate(server_id, user_id)));

drop policy if exists "bans: owner reads" on public.server_bans;
create policy "bans: admins read" on public.server_bans
  for select to authenticated using (public.has_rank(server_id, 2));

drop policy if exists "invitations: invitee or owner read" on public.invitations;
create policy "invitations: invitee or admins read" on public.invitations
  for select to authenticated using (invited_email = public.my_email() or public.has_rank(server_id, 2));

create or replace function public.invite_to_server(p_server_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text := lower(trim(p_email));
begin
  if not public.has_rank(p_server_id, 2) then raise exception 'Sólo dueño o admins pueden invitar'; end if;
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
  if not public.has_rank(p_server_id, 2) then raise exception 'Sólo dueño o admins pueden hacerlo'; end if;
  update public.servers set invite_code = v_code where id = p_server_id;
  return v_code;
end $$;

create or replace function public.reorder_channels(p_server_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_rank(p_server_id, 2) then raise exception 'Sólo dueño o admins pueden ordenar los canales'; end if;
  update public.channels c set position = o.ord - 1
  from unnest(p_ids) with ordinality as o(id, ord)
  where c.id = o.id and c.server_id = p_server_id;
end $$;

create or replace function public.ban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.has_rank(p_server_id, 2) then raise exception 'Sólo dueño o admins pueden vetar'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes vetarte a ti mismo'; end if;
  if not public.can_moderate(p_server_id, p_user_id) then raise exception 'No puedes vetar a alguien de tu mismo rango o superior'; end if;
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
  if not public.has_rank(p_server_id, 2) then raise exception 'Sólo dueño o admins pueden hacerlo'; end if;
  delete from public.server_bans where server_id = p_server_id and user_id = p_user_id;
end $$;

-- ─── Canales de texto ──────────────────────────────────────────────────────

alter table public.channels
  add column if not exists type text not null default 'voz' check (type in ('voz', 'texto'));

-- Iconos extra para canales de texto.
alter table public.channels drop constraint if exists channels_icon_check;
alter table public.channels add constraint channels_icon_check check (icon in (
  'audio-lines','mic','gamepad-2','swords','music','headphones','radio','coffee',
  'moon','presentation','code','film','book-open','trophy','users','waves',
  'hash','message-square','megaphone','image','link','pin'));

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels (id) on delete cascade,
  server_id uuid not null references public.servers (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  attachments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  created_at timestamptz not null default now(),
  check (char_length(trim(body)) > 0 or jsonb_array_length(attachments) > 0)
);
create index if not exists messages_channel_idx on public.messages (channel_id, created_at desc);

-- El servidor, el autor y la fecha los pone la base, no el cliente. Sólo en canales de texto.
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_type text;
begin
  select server_id, type into v_server, v_type from public.channels where id = new.channel_id;
  if v_server is null then raise exception 'Canal no encontrado'; end if;
  if v_type <> 'texto' then raise exception 'Ese canal no es de texto'; end if;
  new.server_id := v_server;
  new.author_id := auth.uid();
  new.created_at := now();
  if (select count(*) from public.messages
      where author_id = auth.uid() and created_at > now() - interval '10 seconds') >= 10 then
    raise exception 'Vas muy rápido, espera unos segundos';
  end if;
  return new;
end $$;
drop trigger if exists messages_insert on public.messages;
create trigger messages_insert before insert on public.messages
  for each row execute function public.messages_before_insert();

alter table public.messages enable row level security;
create policy "messages: members read" on public.messages
  for select to authenticated using (public.is_server_member(server_id));
create policy "messages: members write" on public.messages
  for insert to authenticated with check (author_id = auth.uid() and public.is_server_member(server_id));
create policy "messages: author or mods delete" on public.messages
  for delete to authenticated using (author_id = auth.uid() or public.has_rank(server_id, 1));

revoke all on public.messages from anon, authenticated;
grant select, insert, delete on public.messages to authenticated;

alter publication supabase_realtime add table public.messages;

-- ─── Adjuntos (Storage privado: attachments/<server_id>/<channel_id>/<archivo>) ─

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create or replace function public.attachment_server(p_name text) returns uuid
language sql immutable set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then split_part(p_name, '/', 1)::uuid end
$$;

create policy "attachments: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments' and public.is_server_member(public.attachment_server(name)));
create policy "attachments: members upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments' and public.is_server_member(public.attachment_server(name)));
create policy "attachments: owner or mods delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments'
    and (owner_id = auth.uid()::text or public.has_rank(public.attachment_server(name), 1)));

-- ─── Permisos ──────────────────────────────────────────────────────────────

revoke execute on function
  public.member_rank(uuid, uuid), public.has_rank(uuid, int), public.can_moderate(uuid, uuid),
  public.set_member_role(uuid, uuid, text), public.attachment_server(text)
from public, anon;
grant execute on function
  public.role_rank(text), public.member_rank(uuid, uuid), public.has_rank(uuid, int),
  public.can_moderate(uuid, uuid), public.set_member_role(uuid, uuid, text), public.attachment_server(text)
to authenticated;

commit;

notify pgrst, 'reload schema';
