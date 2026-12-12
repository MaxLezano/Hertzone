-- Hertzone 002: servidores con miembros, canales de voz e invitaciones.
-- Reemplaza la lista blanca (allowed_emails) y la tabla rooms de la migración inicial.

drop table if exists public.rooms cascade;
drop policy if exists "members read profiles" on public.profiles;
drop function if exists public.is_member();
drop table if exists public.allowed_emails;

-- ─── Tablas ────────────────────────────────────────────────────────────────

create table public.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 50),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  is_public boolean not null default false,
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at timestamptz not null default now()
);

create table public.server_members (
  server_id uuid not null references public.servers (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index server_members_user_idx on public.server_members (user_id);

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create index channels_server_idx on public.channels (server_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers (id) on delete cascade,
  invited_email text not null check (invited_email = lower(invited_email)),
  invited_by uuid references public.profiles (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);
create unique index invitations_one_pending_idx on public.invitations (server_id, invited_email) where status = 'pending';
create index invitations_email_idx on public.invitations (invited_email) where status = 'pending';

-- ─── Helpers (security definer para evitar recursión en RLS) ───────────────

create function public.my_email() returns text
language sql stable set search_path = ''
as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create function public.is_server_member(p_server_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.server_members where server_id = p_server_id and user_id = auth.uid())
$$;

create function public.is_server_owner(p_server_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.servers where id = p_server_id and owner_id = auth.uid())
$$;

create function public.shares_server(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.server_members a
    join public.server_members b on a.server_id = b.server_id
    where a.user_id = auth.uid() and b.user_id = p_user_id
  )
$$;

-- ─── RLS ───────────────────────────────────────────────────────────────────

alter table public.servers enable row level security;
alter table public.server_members enable row level security;
alter table public.channels enable row level security;
alter table public.invitations enable row level security;

create policy "profiles: self or shared server" on public.profiles
  for select to authenticated using (id = auth.uid() or public.shares_server(id));

create policy "servers: members read" on public.servers
  for select to authenticated using (public.is_server_member(id));
create policy "servers: owner updates" on public.servers
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "servers: owner deletes" on public.servers
  for delete to authenticated using (owner_id = auth.uid());

create policy "members: members read" on public.server_members
  for select to authenticated using (public.is_server_member(server_id));
create policy "members: leave or kick (never the owner)" on public.server_members
  for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid() or public.is_server_owner(server_id)));

create policy "channels: members read" on public.channels
  for select to authenticated using (public.is_server_member(server_id));
create policy "channels: owner creates" on public.channels
  for insert to authenticated with check (public.is_server_owner(server_id));
create policy "channels: owner renames" on public.channels
  for update to authenticated using (public.is_server_owner(server_id)) with check (public.is_server_owner(server_id));
create policy "channels: owner deletes" on public.channels
  for delete to authenticated using (public.is_server_owner(server_id));

create policy "invitations: invitee or members read" on public.invitations
  for select to authenticated using (invited_email = public.my_email() or public.is_server_member(server_id));

-- ─── RPCs ──────────────────────────────────────────────────────────────────

create function public.create_server(p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into public.servers (name, owner_id) values (trim(p_name), auth.uid()) returning id into v_id;
  insert into public.server_members (server_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.channels (server_id, name) values (v_id, 'General');
  return v_id;
end $$;

create function public.invite_to_server(p_server_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text := lower(trim(p_email));
begin
  if not public.is_server_member(p_server_id) then raise exception 'No eres miembro de este servidor'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email inválido'; end if;
  if exists (
    select 1 from public.server_members m join auth.users u on u.id = m.user_id
    where m.server_id = p_server_id and lower(u.email) = v_email
  ) then raise exception 'Esa persona ya es miembro'; end if;
  insert into public.invitations (server_id, invited_email, invited_by)
  values (p_server_id, v_email, auth.uid())
  on conflict (server_id, invited_email) where status = 'pending' do nothing;
end $$;

create function public.my_invitations()
returns table (id uuid, server_id uuid, server_name text, invited_by_name text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select i.id, s.id, s.name, p.display_name, i.created_at
  from public.invitations i
  join public.servers s on s.id = i.server_id
  left join public.profiles p on p.id = i.invited_by
  where i.invited_email = public.my_email() and i.status = 'pending'
  order by i.created_at desc
$$;

create function public.respond_invitation(p_invitation_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  select server_id into v_server from public.invitations
  where id = p_invitation_id and invited_email = public.my_email() and status = 'pending'
  for update;
  if v_server is null then raise exception 'Invitación no encontrada'; end if;
  update public.invitations set status = case when p_accept then 'accepted' else 'declined' end
  where id = p_invitation_id;
  if p_accept then
    insert into public.server_members (server_id, user_id) values (v_server, auth.uid())
    on conflict do nothing;
  end if;
  return v_server;
end $$;

create function public.join_server_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select id into v_server from public.servers where invite_code = trim(p_code) and is_public;
  if v_server is null then
    raise exception 'Link inválido o el servidor es privado (necesitas una invitación)';
  end if;
  insert into public.server_members (server_id, user_id) values (v_server, auth.uid())
  on conflict do nothing;
  return v_server;
end $$;

create function public.regenerate_invite_code(p_server_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede hacerlo'; end if;
  update public.servers set invite_code = v_code where id = p_server_id;
  return v_code;
end $$;

-- ─── Permisos ──────────────────────────────────────────────────────────────

revoke all on public.servers, public.server_members, public.channels, public.invitations from anon, authenticated;
grant select, delete on public.servers to authenticated;
grant update (name, is_public) on public.servers to authenticated;
grant select, delete on public.server_members to authenticated;
grant select, insert, delete on public.channels to authenticated;
grant update (name) on public.channels to authenticated;
grant select on public.invitations to authenticated;

revoke execute on function
  public.create_server(text), public.invite_to_server(uuid, text), public.my_invitations(),
  public.respond_invitation(uuid, boolean), public.join_server_by_code(text), public.regenerate_invite_code(uuid)
from public, anon;
grant execute on function
  public.create_server(text), public.invite_to_server(uuid, text), public.my_invitations(),
  public.respond_invitation(uuid, boolean), public.join_server_by_code(text), public.regenerate_invite_code(uuid),
  public.is_server_member(uuid), public.is_server_owner(uuid), public.shares_server(uuid), public.my_email()
to authenticated;

-- ─── Realtime ──────────────────────────────────────────────────────────────

alter publication supabase_realtime add table public.servers, public.server_members, public.channels, public.invitations;

-- Presencia (quién está en qué canal) por canal privado "server:<uuid>", sólo para miembros.
create function public.can_access_topic(p_topic text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_topic ~ '^server:[0-9a-f-]{36}$' then
    return public.is_server_member(substr(p_topic, 8)::uuid);
  end if;
  return false;
end $$;
grant execute on function public.can_access_topic(text) to authenticated;

create policy "hertzone presence read" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'presence' and public.can_access_topic(realtime.topic()));
create policy "hertzone presence write" on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension = 'presence' and public.can_access_topic(realtime.topic()));
