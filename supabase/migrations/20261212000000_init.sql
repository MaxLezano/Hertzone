-- Hertzone: esquema inicial

-- Lista blanca: sólo estos emails pueden ver salas y entrar a llamadas.
create table public.allowed_emails (
  email text primary key check (email = lower(email))
);
alter table public.allowed_emails enable row level security;
-- Sin políticas: sólo se gestiona desde el panel de Supabase (service role).

create or replace function public.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_emails
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  avatar_url text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "members read profiles" on public.profiles
  for select to authenticated using (public.is_member());
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 40),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.rooms enable row level security;
create policy "members read rooms" on public.rooms
  for select to authenticated using (public.is_member());
create policy "members create rooms" on public.rooms
  for insert to authenticated with check (public.is_member() and created_by = auth.uid());
create policy "owners delete rooms" on public.rooms
  for delete to authenticated using (public.is_member() and created_by = auth.uid());

-- Permisos del Data API (RLS sigue filtrando las filas)
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, delete on public.rooms to authenticated;
grant execute on function public.is_member() to authenticated;

alter publication supabase_realtime add table public.rooms;

insert into public.rooms (name, created_by) values ('General', null), ('Juegos', null);
