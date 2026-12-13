-- Hertzone 018: el chat de un canal de voz es una regla del canal (allow_chat, activada por defecto).
-- En silencio total nunca hay chat.
begin;

alter table public.channels add column if not exists allow_chat boolean not null default true;
grant update (allow_chat) on public.channels to authenticated;
update public.channels set allow_chat = false where type = 'voz' and voice_mode = 'silencio';

-- Igual que la 017, más: un canal de voz sólo acepta mensajes si tiene chat.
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

-- No leídos: los canales de voz sin chat no cuentan.
create or replace function public.unread_summary()
returns table (channel_id uuid, server_id uuid, last_read_at timestamptz, unread int, mentions int)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.server_id, coalesce(r.last_read_at, sm.joined_at),
         count(m.id)::int,
         (count(m.id) filter (where m.mention_all or auth.uid() = any (m.mentions)))::int
    from public.server_members sm
    join public.channels c on c.server_id = sm.server_id
                          and (c.type = 'texto' or (c.allow_chat and c.voice_mode <> 'silencio'))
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
