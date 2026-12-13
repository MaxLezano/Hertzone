-- Hertzone 017: cada canal de voz tiene su propio chat.
--   - messages acepta mensajes en canales de voz (antes sólo en canales de texto).
--   - unread_summary cuenta también los chats de los canales de voz.
--   - Se quita la clase de canal "música": la música es la regla allow_music de cualquier canal de voz.
begin;

-- Igual que la 010, sin exigir que el canal sea de texto.
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_server uuid; v_reply_author uuid;
begin
  select server_id into v_server from public.channels where id = new.channel_id;
  if v_server is null then raise exception 'Canal no encontrado'; end if;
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

-- Un canal nunca abierto cuenta desde que la persona entró a la estación. Ahora, todos los canales.
create or replace function public.unread_summary()
returns table (channel_id uuid, server_id uuid, last_read_at timestamptz, unread int, mentions int)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.server_id, coalesce(r.last_read_at, sm.joined_at),
         count(m.id)::int,
         (count(m.id) filter (where m.mention_all or auth.uid() = any (m.mentions)))::int
    from public.server_members sm
    join public.channels c on c.server_id = sm.server_id
    left join public.channel_reads r on r.channel_id = c.id and r.user_id = sm.user_id
    left join public.messages m on m.channel_id = c.id
                               and m.author_id <> sm.user_id
                               and m.created_at > coalesce(r.last_read_at, sm.joined_at)
   where sm.user_id = auth.uid()
   group by c.id, c.server_id, r.last_read_at, sm.joined_at
$$;
revoke all on function public.unread_summary() from public, anon;
grant execute on function public.unread_summary() to authenticated;

-- Fuera la clase "música" (los canales que la usaban ya tienen allow_music desde la 016).
update public.channels set kind = 'charla', allow_music = true where kind = 'musica';
alter table public.channels drop constraint if exists channels_kind_check;
alter table public.channels add constraint channels_kind_check
  check (kind in ('charla', 'juego', 'afk', 'escenario'));

commit;

notify pgrst, 'reload schema';
