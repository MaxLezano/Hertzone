-- Hertzone 011: amistades e invitar amigos a una estación.
begin;

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (requester <> addressee)
);
-- Una sola relación por pareja, sin importar quién la pidió.
create unique index friendships_pair_idx on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee_idx on public.friendships (addressee);

alter table public.friendships enable row level security;
create policy "friendships: participants read" on public.friendships
  for select to authenticated using (auth.uid() in (requester, addressee));
-- Sin políticas de escritura: todo pasa por las RPCs de abajo.

create function public.is_friend(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and least(requester, addressee) = least(auth.uid(), p_user_id)
      and greatest(requester, addressee) = greatest(auth.uid(), p_user_id)
  )
$$;

-- Amigos y solicitudes (enviadas y recibidas) con nombre y avatar.
create function public.my_friends()
returns table (id uuid, user_id uuid, display_name text, avatar_url text, status text, incoming boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.id,
         p.id,
         p.display_name,
         p.avatar_url,
         f.status,
         f.addressee = auth.uid(),
         coalesce(f.accepted_at, f.created_at)
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  order by p.display_name
$$;

-- Pide amistad por id (alguien con quien compartís estación) o por correo.
-- Si la otra persona ya te había pedido amistad, se aceptan las dos.
create function public.send_friend_request(p_user_id uuid default null, p_email text default null) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_target uuid := p_user_id;
  v_row public.friendships;
begin
  if v_me is null then raise exception 'No autenticado'; end if;
  if v_target is null then
    if coalesce(trim(p_email), '') = '' then raise exception 'Falta el correo'; end if;
    select id into v_target from auth.users where lower(email) = lower(trim(p_email));
    if v_target is null then raise exception 'No hay nadie en Hertzone con ese correo'; end if;
  elsif not public.shares_server(v_target) then
    raise exception 'Sólo podés agregar por nombre a gente de tus estaciones';
  end if;
  if v_target = v_me then raise exception 'No podés agregarte a vos mismo'; end if;

  select * into v_row from public.friendships
  where least(requester, addressee) = least(v_me, v_target)
    and greatest(requester, addressee) = greatest(v_me, v_target);

  if found then
    if v_row.status = 'accepted' then raise exception 'Ya son amigos'; end if;
    if v_row.requester = v_me then return 'pending'; end if;
    update public.friendships set status = 'accepted', accepted_at = now() where id = v_row.id;
    return 'accepted';
  end if;

  if (select count(*) from public.friendships where requester = v_me and status = 'pending') >= 30 then
    raise exception 'Tenés demasiadas solicitudes sin responder';
  end if;
  insert into public.friendships (requester, addressee) values (v_me, v_target);
  return 'pending';
end $$;

create function public.respond_friend_request(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_accept then
    update public.friendships set status = 'accepted', accepted_at = now()
    where id = p_id and addressee = auth.uid() and status = 'pending';
  else
    delete from public.friendships where id = p_id and addressee = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'La solicitud ya no existe'; end if;
end $$;

-- Quita una amistad o cancela una solicitud enviada.
create function public.remove_friend(p_user_id uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from public.friendships
  where least(requester, addressee) = least(auth.uid(), p_user_id)
    and greatest(requester, addressee) = greatest(auth.uid(), p_user_id)
$$;

-- Tus amigos con su estado respecto de una estación: miembro, invitado o nada.
create function public.friends_for_server(p_server_id uuid)
returns table (user_id uuid, display_name text, avatar_url text, state text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_server_member(p_server_id) then raise exception 'No eres miembro de este servidor'; end if;
  return query
  select p.id, p.display_name, p.avatar_url,
         case
           when exists (select 1 from public.server_members m where m.server_id = p_server_id and m.user_id = p.id) then 'member'
           when exists (
             select 1 from public.invitations i join auth.users u on lower(u.email) = i.invited_email
             where i.server_id = p_server_id and i.status = 'pending' and u.id = p.id
           ) then 'invited'
           else 'none'
         end
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)
  order by p.display_name;
end $$;

-- Invita a un amigo sin exponer su correo al cliente.
create function public.invite_friend_to_server(p_server_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if not public.is_friend(p_user_id) then raise exception 'Sólo podés invitar a tus amigos'; end if;
  select lower(email) into v_email from auth.users where id = p_user_id;
  if v_email is null then raise exception 'Esa cuenta no tiene correo'; end if;
  perform public.invite_to_server(p_server_id, v_email);
end $$;

-- Los amigos (y quienes te pidieron amistad) pueden ver tu perfil.
drop policy if exists "profiles: self or shared server" on public.profiles;
create policy "profiles: self, shared server or friends" on public.profiles
  for select to authenticated using (
    id = auth.uid() or public.shares_server(id) or exists (
      select 1 from public.friendships f
      where (f.requester = auth.uid() and f.addressee = profiles.id)
         or (f.addressee = auth.uid() and f.requester = profiles.id)
    )
  );

revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

revoke all on function
  public.is_friend(uuid), public.my_friends(), public.send_friend_request(uuid, text),
  public.respond_friend_request(uuid, boolean), public.remove_friend(uuid),
  public.friends_for_server(uuid), public.invite_friend_to_server(uuid, uuid)
from public, anon;
grant execute on function
  public.is_friend(uuid), public.my_friends(), public.send_friend_request(uuid, text),
  public.respond_friend_request(uuid, boolean), public.remove_friend(uuid),
  public.friends_for_server(uuid), public.invite_friend_to_server(uuid, uuid)
to authenticated;

alter publication supabase_realtime add table public.friendships;

-- ─── Imagen de la estación ─────────────────────────────────────────────────
-- Se guarda la ruta dentro del bucket público station-icons (<server_id>/<archivo>).
alter table public.servers add column icon_path text
  check (icon_path is null or (icon_path like id::text || '/%' and char_length(icon_path) <= 200));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('station-icons', 'station-icons', true, 1048576, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function public.owns_icon_folder(p_name text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare v_id uuid;
begin
  begin
    v_id := (split_part(p_name, '/', 1))::uuid;
  exception when others then
    return false;
  end;
  return public.is_server_owner(v_id);
end $$;
revoke all on function public.owns_icon_folder(text) from public, anon;
grant execute on function public.owns_icon_folder(text) to authenticated;

create policy "station-icons: owner reads" on storage.objects
  for select to authenticated using (bucket_id = 'station-icons' and public.owns_icon_folder(name));
create policy "station-icons: owner uploads" on storage.objects
  for insert to authenticated with check (bucket_id = 'station-icons' and public.owns_icon_folder(name));
create policy "station-icons: owner deletes" on storage.objects
  for delete to authenticated using (bucket_id = 'station-icons' and public.owns_icon_folder(name));

commit;
notify pgrst, 'reload schema';
