-- Hertzone 003: moderación, vetos, invitaciones sólo del dueño y vista previa de links.

-- ─── Vetos ─────────────────────────────────────────────────────────────────

create table public.server_bans (
  server_id uuid not null references public.servers (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  email text not null,
  banned_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
alter table public.server_bans enable row level security;
create policy "bans: owner reads" on public.server_bans
  for select to authenticated using (public.is_server_owner(server_id));
revoke all on public.server_bans from anon, authenticated;
grant select on public.server_bans to authenticated;

create function public.is_banned(p_server_id uuid, p_user_id uuid, p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.server_bans
    where server_id = p_server_id and (user_id = p_user_id or email = lower(p_email))
  )
$$;

-- ─── Invitaciones: sólo el dueño las ve y las envía ────────────────────────

drop policy "invitations: invitee or members read" on public.invitations;
create policy "invitations: invitee or owner read" on public.invitations
  for select to authenticated using (invited_email = public.my_email() or public.is_server_owner(server_id));

create or replace function public.invite_to_server(p_server_id uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text := lower(trim(p_email));
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede invitar'; end if;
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

create or replace function public.respond_invitation(p_invitation_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  select server_id into v_server from public.invitations
  where id = p_invitation_id and invited_email = public.my_email() and status = 'pending'
  for update;
  if v_server is null then raise exception 'Invitación no encontrada'; end if;
  if p_accept and public.is_banned(v_server, auth.uid(), public.my_email()) then
    raise exception 'Estás vetado en este servidor';
  end if;
  update public.invitations set status = case when p_accept then 'accepted' else 'declined' end
  where id = p_invitation_id;
  if p_accept then
    insert into public.server_members (server_id, user_id) values (v_server, auth.uid()) on conflict do nothing;
  end if;
  return v_server;
end $$;

-- ─── Links públicos ────────────────────────────────────────────────────────

create or replace function public.join_server_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select id into v_server from public.servers where invite_code = trim(p_code) and is_public;
  if v_server is null then
    raise exception 'Link inválido o el servidor es privado (necesitas una invitación)';
  end if;
  if public.is_banned(v_server, auth.uid(), public.my_email()) then
    raise exception 'Estás vetado en este servidor';
  end if;
  insert into public.server_members (server_id, user_id) values (v_server, auth.uid()) on conflict do nothing;
  return v_server;
end $$;

/** Nombre y cantidad de miembros de un servidor público, para confirmar antes de unirse. */
create function public.server_preview_by_code(p_code text)
returns table (server_id uuid, name text, member_count bigint, already_member boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.name,
    (select count(*) from public.server_members m where m.server_id = s.id),
    public.is_server_member(s.id)
  from public.servers s
  where s.invite_code = trim(p_code) and s.is_public and auth.uid() is not null
$$;

-- ─── Vetar (lo llama la edge function "moderation" con el JWT del dueño) ──

create function public.ban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede vetar'; end if;
  if p_user_id = auth.uid() then raise exception 'No puedes vetarte a ti mismo'; end if;
  select lower(email) into v_email from auth.users where id = p_user_id;
  insert into public.server_bans (server_id, user_id, email) values (p_server_id, p_user_id, coalesce(v_email, ''))
  on conflict do nothing;
  delete from public.server_members where server_id = p_server_id and user_id = p_user_id;
  delete from public.invitations where server_id = p_server_id and invited_email = v_email and status = 'pending';
  update public.servers set invite_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
  where id = p_server_id;
end $$;

create function public.unban_member(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_server_owner(p_server_id) then raise exception 'Sólo el dueño puede hacerlo'; end if;
  delete from public.server_bans where server_id = p_server_id and user_id = p_user_id;
end $$;

-- ─── Límites anti-spam ─────────────────────────────────────────────────────

create function public.enforce_limits() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'channels' and (select count(*) from public.channels where server_id = new.server_id) >= 30 then
    raise exception 'Máximo 30 canales por servidor';
  end if;
  if tg_table_name = 'servers' and (select count(*) from public.servers where owner_id = new.owner_id) >= 20 then
    raise exception 'Máximo 20 servidores propios';
  end if;
  return new;
end $$;
create trigger channels_limit before insert on public.channels for each row execute function public.enforce_limits();
create trigger servers_limit before insert on public.servers for each row execute function public.enforce_limits();

-- ─── Permisos ──────────────────────────────────────────────────────────────

revoke execute on function
  public.server_preview_by_code(text), public.ban_member(uuid, uuid), public.unban_member(uuid, uuid),
  public.is_banned(uuid, uuid, text)
from public, anon;
grant execute on function
  public.server_preview_by_code(text), public.ban_member(uuid, uuid), public.unban_member(uuid, uuid)
to authenticated;
