# Hertzone

App de escritorio (Windows) de salas de voz estilo Discord: login con Google, salas persistentes,
voz, cámara y pantalla compartida para grupos de 15+ personas.

**Stack:** Electron + React + TypeScript · Supabase (Auth, Postgres, Realtime, Edge Functions) · LiveKit (SFU de audio/video)

```
src/main/            proceso principal: ventana, login OAuth (callback local), selector de pantalla
src/preload/         puente seguro main <-> renderer (window.hertzone)
src/renderer/src/
  features/auth      login con Google
  features/servers      servidores, invitar, unirse por link (hertzone://join/CODIGO)
  features/channels     canales de voz y texto (mapa, lista, editor)
  features/text         chat de los canales de texto (mensajes, adjuntos, YouTube)
  features/dev          participantes de prueba (sólo en desarrollo)
  features/invitations  invitaciones recibidas (por Gmail)
  features/presence     quién está en qué canal (Realtime Presence privado por servidor)
  features/voice     llamada LiveKit + compartir pantalla
supabase/            migraciones SQL + Edge Functions (livekit-token, moderation)
```

## Puesta en marcha

### 1. LiveKit
Crea un proyecto en https://cloud.livekit.io y anota `URL (wss://...)`, `API Key` y `API Secret`.
> El plan gratis incluye 5.000 minutos-participante/mes (15 personas × 1 h = 900). Para uso diario,
> monta tu propio servidor LiveKit (open source) en un VPS: la app no cambia, sólo la URL y las claves.

### 2. Supabase
1. Crea un proyecto en https://supabase.com.
2. **SQL Editor** → ejecuta, en orden, los archivos de `supabase/migrations/`.
3. **Authentication → Providers → Google**: actívalo con el Client ID/Secret de Google Cloud
   (OAuth client tipo *Web*, con redirect URI `https://TU-PROYECTO.supabase.co/auth/v1/callback`).
4. **Authentication → URL Configuration → Redirect URLs**: agrega `http://127.0.0.1:47821/callback`.
5. Despliega la función y sus secrets (con la CLI de Supabase):
   ```bash
   npx supabase login
   npx supabase link --project-ref TU-PROJECT-REF
   npx supabase secrets set LIVEKIT_URL=https://TU-PROYECTO.livekit.cloud LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=...
   npx supabase functions deploy livekit-token moderation --no-verify-jwt
   ```

### 3. App
```bash
cp .env.example .env   # y completa los valores
npm install
npm run dev            # desarrollo
npm run dist           # instalador .exe en release/
npm run icons          # regenera build/icon.* desde build/logo.svg
```

## Cómo funciona el acceso
- Cada usuario crea sus **servidores** (privados por defecto) e **invita por Gmail**; la invitación aparece en la app del invitado.
- Un servidor **público** además acepta su link `hertzone://join/CODIGO` (regenerable por el dueño).
- Todo lo protege RLS en Postgres: sólo los miembros ven el servidor, sus canales, quién está conectado y obtienen token de voz.

## Notas
- El audio de la PC se comparte con un helper nativo (`native/loopback`, WASAPI process loopback) que
  **excluye el audio de Hertzone** (las voces de la llamada no se retransmiten). Requiere Windows 10 2004+
  y compilarlo con `npm run native` (Visual Studio Build Tools); `npm run dist` lo hace solo.
- Si `npm install` no descarga Electron: `node node_modules/electron/install.js`.
