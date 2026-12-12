-- Más reglas por canal: modo "silencio total" y opciones de entrada, avisos, cámara y pantalla.

-- Nuevo modo de voz: nadie habla ni se escucha nada (canal AFK).
alter table public.channels drop constraint if exists channels_voice_mode_check;
alter table public.channels
  add constraint channels_voice_mode_check check (voice_mode in ('abierto', 'ptt', 'escucha', 'silencio'));

alter table public.channels
  add column if not exists join_muted boolean not null default false,   -- entrar con el micrófono apagado
  add column if not exists quiet boolean not null default false,        -- sin sonidos de entrada/salida
  add column if not exists allow_camera boolean not null default true,
  add column if not exists allow_screen boolean not null default true;

-- Los canales AFK existentes pasan a silencio total.
update public.channels
  set voice_mode = 'silencio', join_muted = true, quiet = true, allow_camera = false, allow_screen = false
  where kind = 'afk';

grant update (join_muted, quiet, allow_camera, allow_screen) on public.channels to authenticated;

notify pgrst, 'reload schema';
