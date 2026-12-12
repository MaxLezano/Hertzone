-- Arreglo: en PL/pgSQL "a and b" no corta antes de evaluar b, así que al insertar un canal
-- se intentaba leer new.owner_id (que sólo existe en servers) y fallaba la creación de canales.
create or replace function public.enforce_limits() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'channels' then
    if (select count(*) from public.channels where server_id = new.server_id) >= 30 then
      raise exception 'Máximo 30 canales por estación';
    end if;
  elsif tg_table_name = 'servers' then
    if (select count(*) from public.servers where owner_id = new.owner_id) >= 20 then
      raise exception 'Máximo 20 estaciones propias';
    end if;
  end if;
  return new;
end $$;
