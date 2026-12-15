# Hertzone — guía para Claude

App de escritorio para Windows que reemplaza a Discord en un grupo de amigos de 12 a 15 personas.
Tiene login con Google, "estaciones" (servidores) con canales de voz y de texto, compartir
pantalla con el audio de la PC, roles y moderación. Toda la interfaz está en **español rioplatense**.

Repo: https://github.com/MaxLezano/Hertzone (rama `main`).

## Reglas del usuario (obligatorias)

- Respuestas cortas y en español. Una sola pregunta por vez. Nada de menús de opciones si no hay una decisión real.
- Verificar antes de afirmar o de darle la razón al usuario: mirar el código o la documentación primero.
- Commits con **conventional commits**, sin "Co-Authored-By" ni ninguna atribución a IA. Hacer commit y push sólo si el usuario lo pide.
- **Cero emojis** en el código y en la interfaz.
- Identidad propia, que no se parezca a Discord. Tono serio y adulto, nada infantil.
- Botones con texto (no sólo iconos), loaders visibles en toda acción que tarde, sin saltos al pasar el mouse, sin bordes recortados.
- Antes de proponer cambios visuales, pensar el estado de carga, el estado vacío, el error y el movimiento reducido.

## Stack

- Electron 45 + electron-vite 6 + React 19 + TypeScript. Alias `@` apunta a `src/renderer/src`.
- Supabase (proyecto `vteyivfkmoslmljkvcef`):
  - Auth con Google (callback local `http://127.0.0.1:47821/callback`, PKCE).
  - Postgres con RLS; las acciones sensibles son RPCs `security definer`.
  - Realtime: `postgres_changes` y presencia privada por estación, en el canal `server:<id>`.
  - Storage: bucket privado `attachments`, con rutas `<server_id>/<channel_id>/<uuid>-<nombre>` y URLs firmadas de 1 h.
  - Edge Functions: `livekit-token`, `moderation`, `link-preview` y `storage-cleanup` (la llama pg_cron).
- LiveKit Cloud (`wss://hertzone-85203w8c.livekit.cloud`) con `livekit-client` y `@livekit/components-react`. En el servidor se usa `npm:livekit-server-sdk@2`.
- Helper nativo `native/loopback` (C++, WASAPI process loopback excluyendo el árbol de procesos de Hertzone). Comparte el audio de la PC sin las voces de la llamada. Necesita Windows 10 2004 o superior.
- Helper nativo `native/keys` (`hz-keys.exe`, ganchos WH_KEYBOARD_LL/WH_MOUSE_LL): pulsar para hablar global, también dentro de juegos. Protocolo por stdin (`watch <vk>`, `capture`) y stdout (`down`/`up`/`key <vk>`/`cancel`). Lo maneja `src/main/pushToTalk.ts`; sólo corre en llamadas con pulsar para hablar o al elegir la tecla. No ve teclas si el juego corre como administrador y Hertzone no.
- Fuente Archivo variable (`@fontsource-variable/archivo/wdth.css`). Iconos de `lucide-react`.
- Marca (0.2.0): el logo es una H cuyo travesaño es una onda, con un punto que la recorre (`brand/Emblem.tsx`; la web lo dibuja igual en `site/app.js`). `build/logo.svg` genera los iconos con `npm run icons`.
- Paleta por defecto: neutros cálidos (`#0c0b0a` a `#2c2926`, texto `#f4efe8`), acento `#ff8a2a` y `--signal` derivado del acento (no fijo). Sin aqua. La web usa los mismos tokens.

## Estructura

```
src/main/            ventana sin marco (controles propios), OAuth, deep links hertzone://, IPC, helper de audio, updater.ts
src/preload/         window.hertzone (auth, deepLink, screen, sysAudio, window, shortcuts, update)
src/renderer/src/
  shell/             Shell (orquesta todo), TopBar, Transmitter (barra inferior), WindowControls
  features/auth      login con Google
  features/servers   estaciones, invitaciones, roles (roles.ts), secciones de ajustes de la estación
  features/channels  ChannelMap (mapa con hilos y punto que viaja), ChannelDeck (mapa/lista + tira), ChannelCard, ChannelEditor
  features/text      canal de texto: TextChannelView, useMessages, messagesApi (subida XHR con progreso), Embeds (YouTube, visor)
  features/friends   amistades: friendsApi, useFriends, FriendsDialog (barra superior > Amigos)
  features/soundboard botonera: clip (decodifica y pasa a WAV mono 24 kHz, máx. 6 s, RMS limitado), soundApi, useSounds, player, Soundboard (botón, receptor y sección de ajustes)
  features/listen    escuchar juntos: listenApi, useListen (estado + reloj del servidor), youtubePlayer (control del iframe por postMessage), ListenDock
  features/presence  presencia, PeoplePanel (roles, menú por persona), personDrag (arrastrar gente entre canales)
  features/voice     VoiceSession (Room de LiveKit), VoiceStage/ParticipantTile, compartir pantalla, audio del sistema (worklet)
  features/settings  ajustes personales (SettingsDialog, barra superior > Ajustes), settingsStore (localStorage). Los de cada estación están en features/servers/StationSettingsDialog (botón "Configurar" junto al selector de estación)
  features/update    autoactualización: useUpdate, UpdateButton (barra superior), UpdateStatus (Ajustes > Acerca de)
  features/dev       participantes de prueba (sólo en import.meta.env.DEV)
  shared/            supabase, errors (errorMessage en español), sound (sintetizador WebAudio), ui
  styles/            theme, base, components, layout, voice, settings, text
site/                web estática de descarga (GitHub Pages, workflow .github/workflows/site.yml); trae las versiones en vivo de la API de GitHub Releases
release-notes/       notas en español de cada versión (<versión>.md); scripts/release.mjs las usa al crear la release y la web las muestra
supabase/migrations  ya están TODAS aplicadas en producción (ver la lista más abajo)
supabase/functions   livekit-token, moderation, link-preview, storage-cleanup
```

## Comandos

- `npm run dev`: desarrollo (dejarlo corriendo en segundo plano).
- `npx tsc --noEmit -p tsconfig.json`: chequeo de tipos. Correrlo después de cada cambio.
- `npx electron-vite build`: build de comprobación.
- `npm run native`: compila `resources/hz-loopback.exe` y `resources/hz-keys.exe` (VS Build Tools). `npm run dist` lo hace solo y además genera el instalador (`release/Hertzone-Setup-<versión>.exe`, sin publicar).
- `npm run release` (`scripts/release.mjs`): publica una versión en GitHub Releases. Antes: escribir `release-notes/<versión>.md` (en español, para los amigos) y `npm version patch|minor` (crea commit y tag). Exige el árbol limpio, corre `dist`, hace `git push --follow-tags` y sube el `.exe`, el `.blockmap` y `latest.yml` con `gh`. Publicar es hacia afuera: pedir confirmación al usuario.
- **"Actualizá la versión"**: el usuario ya autoriza todo esto sin preguntar. Pasos, en orden:
  1. `npx tsc --noEmit -p tsconfig.json` y `npx electron-vite build`.
  2. Actualizar CLAUDE.md con lo nuevo y hacer commit (conventional commit) de los cambios pendientes.
  3. Escribir `release-notes/<versión>.md` (minor si hay funciones nuevas, patch si son arreglos) y, si cambia algo que la web cuenta, ajustar `site/index.html`; commit `docs: release notes for <versión> and site update`.
  4. `npm version minor|patch` y `npm run release` (empuja a `main` con el tag; la web se publica sola con el workflow `site.yml`).
- En PowerShell `npx.ps1` está bloqueado: el usuario tiene que usar `npx.cmd`. Desde Bash funciona `npx`.
- Para reiniciar la app de desarrollo:
  1. Detener la tarea en segundo plano.
  2. Matar los `electron.exe` y `node.exe` cuya CommandLine contenga `TRABAJO\Hertzone` y no tenga `--type=`. Hay una sola instancia permitida: si queda una vieja viva, la nueva se cierra al instante.
  3. Volver a correr `npm run dev`.
  - Los cambios del renderer se aplican solos (HMR). Los de `src/main`, `src/preload` e `index.html` (CSP) necesitan reiniciar.

## Supabase: cómo operar

- Desplegar una función (se puede hacer sin pedir permiso):
  `npx -y supabase@3.6.0 functions deploy <fn> --remote=vteyivfkmoslmljkvcef --no-verify-jwt --use-api --yes`
- Consultas de sólo lectura (sin permiso):
  `npx -y supabase@3.6.0 db query --remote=vteyivfkmoslmljkvcef --read-only --yes "<sql>"`
- Aplicar SQL en producción **requiere aprobación explícita del usuario**:
  `npx -y supabase@3.6.0 db query --remote=vteyivfkmoslmljkvcef --yes -f supabase/migrations/<archivo>.sql`
  - Envolver cada migración en `begin; ... commit;` y terminar con `notify pgrst, 'reload schema';`.
- Secrets (sólo en Supabase, jamás en `.env` ni en el cliente): `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Las variables `VITE_*` terminan dentro del bundle. No pedir al usuario que pegue secretos en el chat.
- Trampas conocidas:
  - En plpgsql, `and` no corta la evaluación: usar `if` anidados.
  - Con RLS, Realtime manda los DELETE sólo con el id: borrar por id sin filtro.
  - El cliente selecciona columnas explícitas; si falta una migración, `errorMessage` lo traduce a "La base de datos está desactualizada".

### Migraciones (orden; todas aplicadas)

1. `20261212000000_init`, `20261212010000_servers_invitations`: servidores, miembros, canales, invitaciones, presencia.
2. `20261212020000_moderation`: vetos, límites anti-spam, vista previa de links públicos.
3. `20261213000000_channel_roles`: tipo, icono, color, descripción, límite y modo de voz de cada canal; orden.
4. `20261213010000_fix_enforce_limits`.
5. `20261213020000_channel_rules`: modo `silencio`, `join_muted`, `quiet`, `allow_camera`, `allow_screen`.
6. `20261213030000_roles_text`:
   - Roles `owner`/`admin`/`mod`/`member`, con `role_rank`, `member_rank`, `has_rank`, `can_moderate` y `set_member_role`.
   - Políticas por rango.
   - `channels.type` (`voz`|`texto`).
   - Tabla `messages` (con trigger que fija servidor, autor y fecha y limita a 10 mensajes cada 10 s).
   - Bucket `attachments` (50 MB por archivo; luego 25 MB) y sus políticas.
7. `20261214000000_unread_mentions`: `messages.mentions`/`mention_all` (los fija el trigger desde `<@uuid>` y `<@todos>`, este último sólo moderadores+), tabla `channel_reads`, RPCs `mark_channel_read` y `unread_summary`.
8. `20261215000000_edit_reply_reactions`: `messages.edited_at`/`reply_to` (el autor citado cuenta como mención), `extract_mentions`, RPC `edit_message` (sólo el autor), tabla `message_reactions` (tipos fijos `mas_uno`, `corazon`, `risa`, `fuego`, `listo`, `visto`, `duda`; 20 cada 10 s) en Realtime.
9. `20261216000000_storage_quotas`: bucket `attachments` a 25 MB, índice GIN en `messages.attachments`, tabla `maintenance_runs` + `claim_maintenance`, `attachments_to_purge` y `mark_attachments_expired` (sólo `service_role`), pg_cron + pg_net con el job `hertzone-storage-cleanup` (04:17 UTC).
10. `20261217000000_mod_delete_rank`: los moderadores sólo borran mensajes y adjuntos de rangos menores.
11. `20261218000000_friends`: tabla `friendships` (una por pareja, `pending`|`accepted`, en Realtime), RPCs `my_friends`, `send_friend_request` (por id si comparten estación o por correo; si ya había una solicitud inversa, acepta), `respond_friend_request`, `remove_friend`, `friends_for_server` (estado `member`|`invited`|`none`) e `invite_friend_to_server` (reusa `invite_to_server`, el correo no llega al cliente); perfiles visibles entre amigos y solicitudes. `servers.icon_path` + bucket público `station-icons` (`<server_id>/<uuid>.webp`, 1 MB, sólo el dueño sube/borra).
12. `20261219000000_soundboard`: tabla `station_sounds` (máx. 48 por estación por trigger, 6 s, en Realtime; leen y agregan miembros, borran autor o admins) y bucket privado `station-sounds` (`<server_id>/<uuid>.wav`, sólo `audio/wav`, 512 KB), con `folder_server(name)` para las políticas.
13. `20261220000000_listen_together`: `listen_queue` (máx. 50 por canal, 10 por minuto por persona) y `listen_state` (`current_id`, `playing`, `offset_sec`, `anchor_at`; posición = offset + (now - anchor) si suena), ambas en Realtime y de sólo lectura para miembros. RPCs `listen_add`, `listen_control` (`play`, `pause`, `seek`, `next` con el id esperado para que avance una sola vez, `remove`, `clear`) y `server_now`.
14. `20261221000000_music_channels` y `20261221010000_music_target_grant`: probaron una clase de canal "música" con destino; quedaron deshechas por la 16.
15. `20261222000000_channel_music`: borra los canales `musica`, `music_target` y su trigger; `channels.type` vuelve a `voz`|`texto`. Nueva regla `channels.allow_music` (con `grant update`; activada en los canales de tipo `musica`). `listen_channel` exige un canal de voz con `allow_music`.
  - Ojo: los permisos de update de `channels` son por columna; cada columna nueva editable necesita su `grant update (...)`.
16. `20261223000000_voice_chat`: cada canal de voz tiene su chat (`messages_before_insert` ya no exige `type = 'texto'`; `unread_summary` cuenta todos los canales). Se quita la clase `musica` (pasa a `charla` con `allow_music`) y `channels_kind_check` queda en `charla`|`juego`|`afk`|`escenario`.
17. `20261224000000_channel_chat_rule`: regla `channels.allow_chat` (por defecto true, con `grant update`); en silencio total nunca hay chat (el trigger de `messages` lo rechaza y `unread_summary` no cuenta esos canales). En el cliente, `hasVoiceChat()` en `useChannels.ts`.
18. `20261225000000_custom_roles`: roles personalizados. Tabla `station_roles` (nombre, color, `position`, `perms text[]`, `is_default`; en Realtime, sólo lectura para miembros) y `server_members.role_id` (null = rol por defecto). Funciones `member_level`, `has_perm`, `can_act_on`, `can_act_with` (las usa `moderation`) y RPCs `create_role`, `update_role`, `delete_role`, `reorder_roles`, `set_member_role(server, user, role_id)`. Reemplaza y borra `has_rank`, `member_rank`, `can_moderate` y `role_rank`. Agrega el `grant update (icon_path)` que faltaba en `servers`.
19. `20261226000000_sound_icons`: `station_sounds.icon` (clave del catálogo `features/soundboard/soundIcons.ts`, por defecto `audio-lines`); el autor o quien tiene `manage_sounds` edita nombre e ícono (política de update y `grant update (name, icon)`).

## Reglas de negocio

- **Roles (personalizados por estación):** el dueño (`servers.owner_id`) está arriba de todo y tiene todos los permisos. Cada estación tiene roles con posición (más alta = más poder) y permisos tildados; "Miembro" es el de por defecto (se renombra, no se borra). Las estaciones nuevas y las viejas arrancan con Miembro, Moderador y Admin.
  - Permisos: `manage_station`, `manage_channels`, `invite`, `manage_roles`, `kick`, `ban`, `move_members`, `disconnect_members`, `delete_messages`, `mention_all`, `stage_speak`, `manage_sounds`. Catálogo y plantillas en `features/servers/roles.ts`.
  - Sólo se actúa sobre gente con un rol más bajo, sólo se dan o editan roles por debajo del propio y sólo se dan permisos que uno tiene. Un rol nuevo queda justo arriba del de por defecto.
  - Borrar la estación: sólo el dueño. En escenario y "sólo escuchar" hablan el dueño y los roles con `stage_speak` (lo decide `livekit-token`).
  - En el cliente, `buildAccess()` (`roles.ts`) calcula nivel y permisos para mostrar u ocultar acciones; la base decide.
- **Mover a alguien:** `moderation` con la acción `move`, que manda un `sendData` del servidor con el topic `hz-move`. El cliente sólo acepta datos sin participante remitente y se reconecta solo. `disconnect` usa `removeParticipant`.
- **`livekit-token`:** rechaza canales de texto, aplica `user_limit` (409), modo silencio (sin publicar ni suscribirse) y fuentes permitidas (cámara/pantalla).
- **Participantes de prueba:** viven en memoria/localStorage (`hertzone.demo.v1`), se mezclan con la gente real en Shell y se mueven, cambian de rol y expulsan localmente. No usar en producción.

## Estado actual (versión inicial terminada)

Funciona:
- Login.
- Estaciones públicas y privadas con invitaciones.
- Mapa de canales con animación de viaje.
- Lista de canales.
- Editor de canal con vista previa.
- Reglas de cada canal.
- Voz, cámara, pantalla (con calidad según la proporción de la pantalla) y audio de la PC sin las voces de la llamada.
- Sonidos propios.
- Roles.
- Mover gente por menú y arrastrando.
- Canales de texto con adjuntos, YouTube embebido, visor con zoom y borrado con feedback.
- Participantes de prueba.
- No leídos por canal y por estación, línea de "Nuevos", menciones con autocompletado (@ y @todos), aviso con sonido, toast y parpadeo de la barra de tareas.
- Editar mensajes (flecha arriba edita el último), responder con cita y salto al original, reacciones con iconos propios.
- Cuotas de Storage: las imágenes JPEG/PNG/BMP de más de 400 KB se pasan a WebP (máx. 2560 px, sin metadatos) antes de subir; límite de 25 MB por archivo (las imágenes más grandes se aceptan si al comprimirlas entran). `storage-cleanup` corre a diario (como mucho cada 12 h, sin sesión): borra adjuntos de más de 90 días y huérfanos de más de 1 día por la API de Storage (SQL no puede borrar en `storage.objects`) y marca `expired: true` en el mensaje, que muestra "Vencido".
- Vista previa de links genéricos (Open Graph): `link-preview` (sólo con sesión, 512 KB y 6 s como máximo, bloquea IPs privadas y redirecciones a ellas) y `LinkEmbed` en `Embeds.tsx` (esqueleto mientras carga; si el sitio no da título ni descripción, no se muestra nada).

- Versión empaquetada probada (2026-12-12, `npx electron-builder --win --dir` y CDP con `--remote-debugging-port`): el YouTube embebido carga desde `file://` gracias al Referer de `src/main/index.ts` (sin Error 153), `hz-loopback.exe` se encuentra en `resources/`, entrega audio y sale solo al detenerlo, y el worklet se carga como archivo propio sin chocar con la CSP.
  - Para probar la empaquetada con la de desarrollo abierta: `release/win-unpacked/Hertzone.exe --user-data-dir=<carpeta temporal>` (evita el bloqueo de instancia única).

- Autoactualización (`src/main/updater.ts`, `electron-updater` con GitHub Releases del repo público, sin token en el cliente):
  - Sólo en la versión empaquetada. Busca a los 5 s de abrir y cada 4 h, descarga sola (paquete diferencial con `.blockmap`) y se instala al salir de la app (no al ocultarla en la bandeja).
  - Con la descarga lista aparece "Actualizar" (flecha de descarga, la versión en la burbuja) a la izquierda de Menciones (si estás en llamada pide confirmación); instala en silencio y reabre la app.
  - Ajustes > Acerca de muestra la versión real, el estado, el progreso y "Buscar actualizaciones".
- Bandeja (`src/main/tray.ts`, 0.7.0): con `settings.closeToTray` (por defecto true, Ajustes > Aplicación; el renderer lo manda con `window:set-close-to-tray`) cerrar la ventana la oculta y la llamada sigue; la primera vez sale un globo (marca en `userData/tray-hint-shown`). Clic en el ícono la muestra; el menú tiene "Abrir Hertzone", "Ajustes" (abre Ajustes > Aplicación), y en llamada "Silenciar micrófono"/"Ensordecer" (estado por `tray:call-state` desde `VoiceSession`, acciones por el canal `shortcut`) y "Salir de Hertzone". `before-quit` (actualizador incluido) y `query-session-end` dejan cerrar de verdad. El ícono es `icon.ico` (va en `extraResources`).
  - Probado empaquetado (2026-12-12): sin releases muestra "Todavía no hay versiones publicadas.".
  - Primera release publicada: `v0.1.0` (2026-12-12), instalada en la PC del usuario en `%LOCALAPPDATA%\Programs\Hertzone`. Las copias anteriores no tenían actualizador; desde esta, las siguientes llegan solas. `app-update.yml` sólo se genera con el target NSIS, no con `--dir`.
- En "Aplicaciones instaladas" de Windows figura sólo "Hertzone" (`nsis.uninstallDisplayName`; por defecto electron-builder agrega la versión al nombre).
- Firma del instalador: lista pero sin certificado. Si se definen `CSC_LINK` (ruta o base64 del `.pfx`) y `CSC_KEY_PASSWORD`, electron-builder firma con SHA-256 y sello de tiempo de DigiCert. Sin firma, SmartScreen avisa al instalar. Al firmar, agregar `win.publisherName` para que el updater verifique la firma de las actualizaciones (no antes: rechazaría las versiones sin firmar).

- Revisión de QA y UX/UI (2026-12-12), arreglos aplicados:
  - Sólo la URL exacta de `out/renderer/index.html` cuenta como propia (IPC, permisos, navegación) y la ventana ignora archivos soltados fuera del chat.
  - Al desmontarse `VoiceProvider` (sesión cerrada) se corta la llamada; al cambiar de canal se pide el token antes de dejar el anterior (canal lleno = seguís donde estabas).
  - Error al cargar estaciones muestra "Reintentar"; tema Papel usa `--accent-text` (`:root[data-theme=papel]`).
- Agregado tras la revisión: pulsar para hablar global con tecla configurable (Ajustes > Atajos, `settings.pttKey`), aviso flotante de conexión (`ConnectionBanner`), chat lateral dentro de la llamada (es el chat propio del canal de voz, con mensajes en `messages` con su `channel_id`; los canales de texto son aparte y sólo se abren desde el mapa o la lista), prueba de audio antes de la primera llamada (`AudioCheckDialog`, `settings.audioChecked`), volumen por persona para todos desde el panel de gente, bandeja de menciones (`MentionsInbox`), vista automática "quien habla" desde 7 tarjetas, separadores del chat con estilo de dial.
- Textos en voseo en toda la app y en las edge functions. Los mensajes de las funciones SQL siguen en "tú" en la base; `errorMessage` (`shared/errors.ts`) los traduce a voseo.
- Barra inferior: bajo 1240 px los botones usan un texto corto (`TxLabel` en `Transmitter.tsx`: "Pantalla", "Fuente", "Dejar", "Mantené V"), nunca sólo el icono; la columna derecha nunca se achica por debajo de su contenido (probado a 960 px, el mínimo de la ventana).
- Pendientes de la revisión, resueltos (2026-12-13):
  - Chat: cada mensaje es un `MessageRow` memorizado (escribir no redibuja la lista). Un solo punto de Tab en la lista; flechas, Inicio/Fin, R responde, E edita, Supr borra, Escape vuelve al compositor.
  - Subidas cancelables ("Cancelar subida"); si una falla o se cancela, se cortan las demás y se borra lo ya subido (`discardUploads`). Se cancelan al salir del canal.
  - `link-preview`: IPv6 expandida (incluye `::ffff:` en hex, NAT64, 6to4, Teredo, compatibles), más rangos IPv4 reservados, sólo puertos 80/443 y DNS que falla = no se pide.
  - Presencia firmada: `presence-ticket` firma `{ sub, exp }` con Ed25519 (secret `PRESENCE_SIGNING_KEY`, 12 h); la clave pública va en `features/presence/presenceKey.ts`. Sólo cuentan las entradas cuya clave = `userId` = `sub` del ticket verificado; Shell además filtra a miembros y toma nombre y avatar de la base. Los clientes anteriores a esta versión no aparecen en la presencia de los nuevos.

- Amigos e invitar rápido: botón "Invitar" en la cabecera de canales (`InviteDialog`, reusa `InviteSection` con la lista de amigos), "Amigos" en la barra superior con contador y aviso, "Agregar a amigos" en el menú de cada persona. Imagen de la estación en Configurar > General (recorte cuadrado de 256 px en WebP; `StationMark` acepta `icon`).

- Ping por persona (`features/voice/ping.ts`): cada cliente mide cada 4 s el RTT con LiveKit desde las stats WebRTC de sus pistas (par ICE seleccionado, o RTCP) y lo publica en el atributo `ping` (sólo si cambia 15 % u 8 ms, o cada 30 s). `SignalMeter` muestra barras + ms en las tarjetas (combinado con `connectionQuality`) y en el panel de gente para quienes están en tu llamada. Es la latencia de cada uno con el servidor, no entre personas. Sin pistas (modo silencio) no hay dato: muestra "-- ms".

- Pantalla compartida (`screenQuality.ts`, 2026-12-13): VP8 con una capa extra a la mitad de resolución (simulcast) para que el servidor le pase la liviana a quien no le alcanza la conexión; bitrate según píxeles x cuadros (bpp 0,06 a 0,08, de 1,5 a 14 Mbps); en movimiento `maintain-framerate`, en texto `maintain-resolution`. La tarjeta de la pantalla muestra la calidad real medida (`ScreenStats`: alto, fps, Mbps y si limita la conexión o el procesador).
  - Las pantallas ajenas no se reciben hasta tocar "Ver transmisión" (`screenWatch.ts`): `screenWatch.gate` corta la suscripción automática en `TrackPublished`, `TrackSubscribed` y al conectar; "Dejar de ver" la vuelve a cortar. El audio de la PC (`ScreenShareAudio`) se sigue recibiendo siempre.
  - Medido en Electron 45 en Windows: la codificación es por software (libvpx/OpenH264/libaom); VP8 sostiene 1080p a ~48 fps, VP9 a la mitad, H.264 y AV1 muy por debajo. El codificador por hardware (`--enable-features=D3D12VideoEncodeAccelerator`) arranca pero no manda nada: no usarlo.

- Botonera: botón "Sonidos" en la barra inferior (estación de la llamada) y Configurar (estación) > Botonera (subir con recorte, escuchar, borrar). Se dispara con `publishData` topic `hz-sound` (`{ id }`); `SoundboardReceiver` (en Shell) sólo acepta datos de participantes, ids de la estación y 1 cada ~1,5 s por persona; no suena ensordecido ni en silencio, y respeta el volumen por persona. Ajustes > Sonidos: `settings.soundboard` y `soundboardVolume`. La tarjeta del que lo mandó muestra el nombre. Los límites son del cliente.

- Música en el canal de voz (en lugar de bots: Spotify no permite retransmitir y un bot de YouTube viola sus condiciones): regla "Permitir música" (`allow_music`) en el editor del canal. En esos canales, `ListenDock` aparece debajo del panel de gente durante la llamada, con cola de YouTube por canal. Cada cliente reproduce el embed de youtube-nocookie y cada 1 s corrige play/pausa y la posición si se desvía más de 2,5 s; al terminar (o si el video no permite embeber) pide `next`.
  - Controles: anterior (vuelve al principio: la cola borra lo que ya sonó), reproducir/pausar, siguiente y detener (pausa y vuelve a 0), sólo iconos en una fila. El embed va con `controls=0` (el título, el logo y el play de pausa los pone YouTube y no se pueden quitar).
  - Cada uno: volumen (`settings.musicVolume`, arranca en 100; es el volumen del reproductor) y silencio propios (`listenMuted`), "Ocultar" (`settings.listenMinimized`), que achica el recuadro a una fila con el volumen, el ojo para volver a mostrarlo y la X, y la X (`settings.listenHidden`), que desmonta el reproductor sólo para él; se vuelve a mostrar con "Música" en la cabecera de la llamada. "Desconectar" (`clear`) corta la música y vacía la cola para todos.
  - Sólo audio (decisión del usuario, uso personal): el iframe de YouTube sigue montado con 200x200 px pero invisible (`position: fixed` abajo a la derecha, `opacity: 0`, sin clics; con alto 0 Chromium lo frena y no suena); no hay barra de progreso. Mientras carga, un spinner junto a "Lo puso X". Los links de Spotify se rechazan con una explicación.
  - Probado (2026-12-13) en llamada real con una cuenta: agregar, pausa, reanudar, avance automático, ocultar y volver a mostrar (retoma sincronizado), desconectar. Falta probar la sincronización entre dos personas.

Ideas pendientes (preguntar al usuario la prioridad antes de empezar):
- Migrar a un LiveKit propio en un VPS cuando haga falta (sólo cambian la URL y las claves).
