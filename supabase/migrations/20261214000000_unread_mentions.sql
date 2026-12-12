-- Hertzone 008: mensajes no leídos y menciones.
--   - messages.mentions / mention_all: los fija la base a partir de los tokens <@uuid> y <@todos> del cuerpo.
--   - channel_reads: hasta cuándo leyó cada persona cada canal de texto.
--   - mark_channel_read(): marca un canal como leído (hora del servidor).
--   - unread_summary(): no leídos y menciones por canal de texto de todas mis estaciones.

begin;

alter table public.messages
  add column if not exists mentions uuid[] not null default '{}',
  add column if not exists mention_all boolean not null default false;

-- Igual que antes, más la extracción de menciones. "@todos" es sólo para moderadores o más.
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

  new.mentions := coalesce(
    (select array_agg(distinct sm.user_id)
       from regexp_matches(new.body, '<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>', 'g') as t(m)
       join public.server_members sm on sm.server_id = v_server and sm.user_id = t.m[1]::uuid
      where sm.user_id <> auth.uid()),
    '{}');
  new.mention_all := new.body like '%<@todos>%';
  if new.mention_all then
    if not public.has_rank(v_server, 1) then
      raise exception 'Sólo moderadores o más pueden avisar a todos';
    end if;
  end if;
  return new;
end $$;

create table if not exists public.channel_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
create index if not exists channel_reads_channel_idx on public.channel_reads (channel_id);

alter table public.channel_reads enable row level security;
drop policy if exists "channel_reads: own" on public.channel_reads;
create policy "channel_reads: own" on public.channel_reads
  for select to authenticated using (user_id = auth.uid());
revoke all on public.channel_reads from anon, authenticated;
grant select on public.channel_reads to authenticated;

create or replace function public.mark_channel_read(p_channel_id uuid) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_now timestamptz := now();
begin
  select server_id into v_server from public.channels where id = p_channel_id;
  if v_server is null then raise exception 'Canal no encontrado'; end if;
  if not public.is_server_member(v_server) then raise exception 'No eres miembro de esta estación'; end if;
  insert into public.channel_reads (user_id, channel_id, last_read_at)
  values (auth.uid(), p_channel_id, v_now)
  on conflict (user_id, channel_id) do update set last_read_at = greatest(public.channel_reads.last_read_at, excluded.last_read_at);
  return v_now;
end $$;
revoke all on function public.mark_channel_read(uuid) from public, anon;
grant execute on function public.mark_channel_read(uuid) to authenticated;

-- Un canal nunca abierto cuenta desde que la persona entró a la estación.
create or replace function public.unread_summary()
returns table (channel_id uuid, server_id uuid, last_read_at timestamptz, unread int, mentions int)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.server_id, coalesce(r.last_read_at, sm.joined_at),
         count(m.id)::int,
         (count(m.id) filter (where m.mention_all or auth.uid() = any (m.mentions)))::int
    from public.server_members sm
    join public.channels c on c.server_id = sm.server_id and c.type = 'texto'
    left join public.channel_reads r on r.channel_id = c.id and r.user_id = sm.user_id
    left join public.messages m on m.channel_id = c.id
                               and m.author_id <> sm.user_id
                               and m.created_at > coalesce(r.last_read_at, sm.joined_at)
   where sm.user_id = auth.uid()
   group by c.id, c.server_id, r.last_read_at, sm.joined_at
$$;
revoke all on function public.unread_summary() from public, anon;
grant execute on function public.unread_summary() to authenticated;

commit;

notify pgrst, 'reload schema';
