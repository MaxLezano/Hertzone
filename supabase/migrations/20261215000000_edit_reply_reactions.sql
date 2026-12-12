-- Hertzone 009: editar mensajes, responder y reacciones.
--   - messages.edited_at: cuándo se editó por última vez (null si nunca).
--   - messages.reply_to: mensaje al que responde (mismo canal). El autor citado cuenta como mención.
--   - edit_message(): sólo el autor; recalcula menciones.
--   - message_reactions: reacciones de un conjunto fijo (iconos propios, sin emojis).

begin;

alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists reply_to uuid references public.messages (id) on delete set null;
create index if not exists messages_reply_to_idx on public.messages (reply_to) where reply_to is not null;

/** Miembros mencionados con <@uuid> en el cuerpo, sin contar a quien escribe. */
create or replace function public.extract_mentions(p_server_id uuid, p_body text) returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select array_agg(distinct sm.user_id)
       from regexp_matches(p_body, '<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>', 'g') as t(m)
       join public.server_members sm on sm.server_id = p_server_id and sm.user_id = t.m[1]::uuid
      where sm.user_id <> auth.uid()),
    '{}')
$$;

create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_type text; v_reply_author uuid;
begin
  select server_id, type into v_server, v_type from public.channels where id = new.channel_id;
  if v_server is null then raise exception 'Canal no encontrado'; end if;
  if v_type <> 'texto' then raise exception 'Ese canal no es de texto'; end if;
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
    if not public.has_rank(v_server, 1) then
      raise exception 'Sólo moderadores o más pueden avisar a todos';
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
      if not public.has_rank(v.server_id, 1) then
        raise exception 'Sólo moderadores o más pueden avisar a todos';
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

-- ─── Reacciones ────────────────────────────────────────────────────────────

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('mas_uno', 'corazon', 'risa', 'fuego', 'visto', 'listo', 'duda')),
  server_id uuid not null references public.servers (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, kind)
);
create index if not exists message_reactions_channel_idx on public.message_reactions (channel_id);
create index if not exists message_reactions_user_idx on public.message_reactions (user_id, created_at desc);

-- Canal, estación, autor y fecha los pone la base. Límite: 20 reacciones cada 10 s.
create or replace function public.reactions_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_channel uuid;
begin
  select server_id, channel_id into v_server, v_channel from public.messages where id = new.message_id;
  if v_server is null then raise exception 'El mensaje ya no existe'; end if;
  new.server_id := v_server;
  new.channel_id := v_channel;
  new.user_id := auth.uid();
  new.created_at := now();
  if (select count(*) from public.message_reactions
      where user_id = auth.uid() and created_at > now() - interval '10 seconds') >= 20 then
    raise exception 'Vas muy rápido, espera unos segundos';
  end if;
  return new;
end $$;
drop trigger if exists message_reactions_insert on public.message_reactions;
create trigger message_reactions_insert before insert on public.message_reactions
  for each row execute function public.reactions_before_insert();

alter table public.message_reactions enable row level security;
drop policy if exists "reactions: members read" on public.message_reactions;
drop policy if exists "reactions: members write" on public.message_reactions;
drop policy if exists "reactions: own delete" on public.message_reactions;
create policy "reactions: members read" on public.message_reactions
  for select to authenticated using (public.is_server_member(server_id));
create policy "reactions: members write" on public.message_reactions
  for insert to authenticated with check (user_id = auth.uid() and public.is_server_member(server_id));
create policy "reactions: own delete" on public.message_reactions
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.message_reactions from anon, authenticated;
grant select, insert, delete on public.message_reactions to authenticated;

alter publication supabase_realtime add table public.message_reactions;

-- ─── Permisos ──────────────────────────────────────────────────────────────

revoke all on function public.extract_mentions(uuid, text) from public, anon, authenticated;
revoke all on function public.edit_message(uuid, text) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;

commit;

notify pgrst, 'reload schema';
