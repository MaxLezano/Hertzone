-- Cuotas de Storage: límite de 25 MB por archivo y limpieza diaria de adjuntos
-- (los de más de 90 días y los huérfanos: subidas sin mensaje o de mensajes/canales borrados).
-- Storage no deja borrar filas de storage.objects con SQL: la Edge Function
-- `storage-cleanup` borra por la API y estas funciones le dicen qué borrar.
begin;

update storage.buckets set file_size_limit = 26214400 where id = 'attachments';

-- Para buscar rápido si un archivo sigue citado por algún mensaje.
create index if not exists messages_attachments_idx on public.messages using gin (attachments jsonb_path_ops);

-- ─── Control de ejecuciones (una limpieza por intervalo, la llame quien la llame) ─

create table if not exists public.maintenance_runs (
  job text primary key,
  last_run timestamptz not null
);
alter table public.maintenance_runs enable row level security;
revoke all on public.maintenance_runs from anon, authenticated;

create or replace function public.claim_maintenance(p_job text, p_every interval)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_ok boolean;
begin
  insert into public.maintenance_runs (job, last_run) values (p_job, now())
  on conflict (job) do update set last_run = now()
    where public.maintenance_runs.last_run < now() - p_every
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- ─── Qué borrar ────────────────────────────────────────────────────────────

create or replace function public.attachments_to_purge(p_keep interval, p_grace interval, p_limit int)
returns setof text
language sql stable security definer set search_path = public, storage
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'attachments'
    and o.created_at < now() - p_grace
    and (
      o.created_at < now() - p_keep
      or not exists (
        select 1 from public.messages m
        where m.attachments @> jsonb_build_array(jsonb_build_object('path', o.name))
      )
    )
  order by o.created_at
  limit p_limit;
$$;

-- Marca los adjuntos borrados como vencidos: el mensaje queda y el archivo se muestra como no disponible.
create or replace function public.mark_attachments_expired(p_paths text[])
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  update public.messages m
  set attachments = (
    select jsonb_agg(case when a->>'path' = any(p_paths) then a || '{"expired": true}'::jsonb else a end order by ord)
    from jsonb_array_elements(m.attachments) with ordinality as t(a, ord)
  )
  where jsonb_array_length(m.attachments) > 0
    and exists (select 1 from jsonb_array_elements(m.attachments) a where a->>'path' = any(p_paths));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_maintenance(text, interval) from public, anon, authenticated;
revoke all on function public.attachments_to_purge(interval, interval, int) from public, anon, authenticated;
revoke all on function public.mark_attachments_expired(text[]) from public, anon, authenticated;
grant execute on function public.claim_maintenance(text, interval) to service_role;
grant execute on function public.attachments_to_purge(interval, interval, int) to service_role;
grant execute on function public.mark_attachments_expired(text[]) to service_role;

-- ─── Programación diaria (04:17 UTC) ──────────────────────────────────────

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'hertzone-storage-cleanup',
  '17 4 * * *',
  $cron$
    select net.http_post(
      url := 'https://vteyivfkmoslmljkvcef.supabase.co/functions/v1/storage-cleanup',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 60000
    );
  $cron$
);

commit;

notify pgrst, 'reload schema';
