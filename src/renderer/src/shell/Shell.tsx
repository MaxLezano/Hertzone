import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useParticipants, useTracks } from '@livekit/components-react'
import { Track } from 'livekit-client'
import { Link2, ListMusic, Maximize2, MessageSquare, Minimize2, Network, Plus, Radio, RefreshCw, UserRoundX, Users } from 'lucide-react'
import { signOut } from '@/features/auth/signInWithGoogle'
import { useServers } from '@/features/servers/useServers'
import { useMembers } from '@/features/servers/useMembers'
import { serverApi } from '@/features/servers/serverApi'
import { StationSwitcher } from '@/features/servers/StationSwitcher'
import { CreateServerDialog } from '@/features/servers/CreateServerDialog'
import { JoinServerDialog } from '@/features/servers/JoinServerDialog'
import { hasVoiceChat, useChannels, type Channel, type ChannelPatch } from '@/features/channels/useChannels'
import { ChannelDeck, ChannelStrip } from '@/features/channels/ChannelDeck'
import { ChannelEditor } from '@/features/channels/ChannelEditor'
import { channelNumber } from '@/features/channels/channelMeta'
import { useInvitations } from '@/features/invitations/useInvitations'
import { InvitationsDialog } from '@/features/invitations/InvitationsDialog'
import { useFriends } from '@/features/friends/useFriends'
import { friendsApi } from '@/features/friends/friendsApi'
import { FriendsDialog } from '@/features/friends/FriendsDialog'
import { InviteDialog } from '@/features/servers/InviteDialog'
import { SoundboardReceiver } from '@/features/soundboard/Soundboard'
import { ListenDock } from '@/features/listen/ListenDock'
import { usePresence, type Me } from '@/features/presence/usePresence'
import { PeoplePanel, type PersonActions } from '@/features/presence/PeoplePanel'
import { PersonDropProvider } from '@/features/presence/personDrag'
import { TextChannelView } from '@/features/text/TextChannelView'
import { ConnectionBanner } from './ConnectionBanner'
import { MentionsInbox } from '@/features/text/MentionsInbox'
import { AudioCheckDialog } from '@/features/voice/AudioCheckDialog'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { useUnread } from '@/features/text/useUnread'
import type { Message } from '@/features/text/messagesApi'
import { demoPeople, demoStore, isDemoId, useDemo } from '@/features/dev/demo'
import { buildAccess } from '@/features/servers/roles'
import { useRoles } from '@/features/servers/useRoles'
import { useVoice } from '@/features/voice/VoiceSession'
import { VoiceStage } from '@/features/voice/VoiceStage'
import { SettingsDialog, type SettingsTab } from '@/features/settings/SettingsDialog'
import { StationSettingsDialog, type StationTab } from '@/features/servers/StationSettingsDialog'
import { useFeedback } from '@/shared/ui/feedback'
import { EmptyState, Tuning } from '@/shared/ui/Skeleton'
import { errorMessage } from '@/shared/errors'
import { playSound } from '@/shared/sound/sounds'
import { TopBar } from './TopBar'
import { Transmitter } from './Transmitter'

type Dialog =
  | { kind: 'create' }
  | { kind: 'join'; link?: string }
  | { kind: 'invitations' }
  | { kind: 'friends' }
  | { kind: 'invite' }
  | { kind: 'settings'; tab: SettingsTab }
  | { kind: 'station'; tab: StationTab }
  | null

type EditorState = { channel: Channel | null } | null

function CallHeader({
  label,
  extra = 0,
  onMap,
  chat,
  music
}: {
  label: string
  extra?: number
  onMap: () => void
  chat?: { open: boolean; unread: number; onToggle: () => void }
  /** El canal permite música: mostrarla u ocultarla para mí. */
  music?: { on: boolean; onToggle: () => void }
}) {
  const count = useParticipants().length + extra
  const settings = useSettings()
  // "Ocultar participantes" sólo tiene sentido si alguien comparte pantalla o tiene la cámara prendida.
  const hasVideo = useTracks([Track.Source.ScreenShare, Track.Source.Camera]).some((t) => !t.publication.isMuted)
  return (
    <div className="stage-head">
      <span className="live-dot" />
      <span className="small on-air">En llamada</span>
      <h1 className="ellipsis">{label}</h1>
      <span className="grow" />
      <span className="chip"><Users size={12} /> {count}</span>
      {chat && (
        <button className={`btn sm ${chat.open ? '' : 'ghost'}`} onClick={chat.onToggle} aria-pressed={chat.open}>
          <MessageSquare size={14} /> {chat.open ? 'Ocultar chat' : 'Chat'}
          {!chat.open && chat.unread > 0 && <span className="count-badge">{chat.unread > 99 ? '99+' : chat.unread}</span>}
        </button>
      )}
      {music && (
        <button className={`btn sm ${music.on ? '' : 'ghost'}`} onClick={music.onToggle} aria-pressed={music.on}>
          <ListMusic size={14} /> {music.on ? 'Ocultar música' : 'Música'}
        </button>
      )}
      {hasVideo && <button
        className={`btn sm ${settings.stageParticipants ? 'ghost' : ''}`}
        onClick={() => settingsStore.set({ stageParticipants: !settings.stageParticipants })}
        aria-pressed={!settings.stageParticipants}
        data-tip={settings.stageParticipants ? 'Deja sólo las pantallas y cámaras encendidas' : undefined}
      >
        {settings.stageParticipants ? <UserRoundX size={14} /> : <Users size={14} />} {settings.stageParticipants ? 'Ocultar participantes' : 'Mostrar participantes'}
      </button>}
      <button
        className={`btn sm ${settings.callWide ? '' : 'ghost'}`}
        onClick={() => settingsStore.set({ callWide: !settings.callWide })}
        aria-pressed={settings.callWide}
        data-tip={settings.callWide ? undefined : 'Oculta la columna de gente y la fila de canales'}
      >
        {settings.callWide ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {settings.callWide ? 'Vista normal' : 'Ampliar'}
      </button>
      <button className="btn ghost sm" onClick={onMap}>
        <Network size={14} /> Ver mapa
      </button>
    </div>
  )
}

export function Shell({ session }: { session: Session }) {
  const { toast, confirm } = useFeedback()
  const voice = useVoice()
  const settings = useSettings()
  const meta = session.user.user_metadata
  const email = session.user.email ?? ''
  const me: Me = useMemo(
    () => ({
      userId: session.user.id,
      name: (meta.full_name ?? meta.name ?? email ?? 'Anónimo') as string,
      avatarUrl: (meta.avatar_url ?? null) as string | null
    }),
    [session.user.id, meta.full_name, meta.name, meta.avatar_url, email]
  )

  const { servers, loaded, error: serversError, reload: reloadServers } = useServers(me.userId)
  const [retryingServers, setRetryingServers] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = servers.find((s) => s.id === selectedId) ?? null
  const { channels, loading: channelsLoading, error: channelsError, create, update, reorder } = useChannels(selected?.id ?? null)
  const { members: realMembers } = useMembers(selected?.id ?? null)
  const { roles: stationRoles, error: rolesError, reload: reloadRoles } = useRoles(selected?.id ?? null)
  const [openTextId, setOpenTextId] = useState<string | null>(null)
  /** Canal abierto a pantalla completa: uno de texto o, desde una mención, el chat de un canal de voz. */
  const openText = channels.find((c) => c.id === openTextId && (c.type === 'texto' || hasVoiceChat(c))) ?? null
  /** El chat abierto a pantalla completa es el de mi llamada. */
  const openingCallChat = !!openText && !!voice.room && openText.id === voice.channel?.id
  /** Canal a abrir al llegar a otra estación (desde la bandeja de menciones). */
  const openAfterSwitch = useRef<{ serverId: string; channelId: string } | null>(null)
  // "Ajustes" desde el menú de la bandeja.
  useEffect(() => window.hertzone.tray.onOpenSettings(() => setDialog({ kind: 'settings', tab: 'app' })), [])
  useEffect(() => {
    const pending = openAfterSwitch.current
    openAfterSwitch.current = null
    setOpenTextId(pending && pending.serverId === selected?.id ? pending.channelId : null)
  }, [selected?.id])
  const openMention = (serverId: string, channelId: string) => {
    // Una mención en el chat de mi llamada se abre al costado de la llamada.
    if (voice.room && voice.channel?.id === channelId) {
      setOpenTextId(null)
      setSelectedId(serverId)
      setCallView('stage')
      setCallChatOpen(true)
      return
    }
    if (serverId === selected?.id) return setOpenTextId(channelId)
    openAfterSwitch.current = { serverId, channelId }
    setSelectedId(serverId)
  }
  const onInvitationsError = useCallback((m: string) => toast(m, 'error'), [toast])
  const { invitations, loaded: invitationsLoaded, respond } = useInvitations(email, onInvitationsError)
  const [dialog, setDialog] = useState<Dialog>(null)
  const friends = useFriends(me.userId)
  const [editor, setEditor] = useState<EditorState>(null)
  const [callView, setCallView] = useState<'stage' | 'map'>('stage')
  /** Chat lateral dentro de la llamada: el propio del canal de voz (los canales de texto van aparte). */
  const [callChatOpen, setCallChatOpen] = useState(false)
  // El canal de la llamada al día (nombre, reglas) si es de la estación que miro.
  const callChannel = voice.channel ? (channels.find((c) => c.id === voice.channel!.id) ?? voice.channel) : null
  const showingStage = !!voice.room && !!voice.channel && selected?.id === voice.channel.server_id && callView === 'stage' && !openText
  const callHasChat = !!callChannel && hasVoiceChat(callChannel)
  const callChat = callChatOpen && showingStage && callHasChat ? callChannel : null

  // No leídos y menciones de todas mis estaciones.
  const mentionCtx = useRef({ servers, channels, selectedId: selected?.id ?? null, members: realMembers })
  mentionCtx.current = { servers, channels, selectedId: selected?.id ?? null, members: realMembers }
  const onMention = useCallback(
    (m: Message) => {
      const ctx = mentionCtx.current
      const station = ctx.servers.find((s) => s.id === m.server_id)?.name
      const here = ctx.selectedId === m.server_id
      const channel = here ? ctx.channels.find((c) => c.id === m.channel_id)?.name : undefined
      const author = here ? ctx.members?.find((x) => x.user_id === m.author_id)?.display_name : undefined
      const where = [channel, station].filter(Boolean).join(' · ')
      void playSound('notify')
      void window.hertzone.window.flash()
      toast(`${author ?? 'Alguien'} te mencionó${where ? ` en ${where}` : ''}`, 'info')
    },
    [toast]
  )
  const unread = useUnread({
    userId: me.userId,
    activeId: openText?.id ?? callChat?.id ?? null,
    serversKey: servers.map((s) => s.id).join(','),
    onMention
  })

  const voiceServerId = voice.channel?.server_id ?? null
  const presence = usePresence(
    [selected?.id, voiceServerId],
    me,
    voice.channel && voice.status !== 'connecting' ? { serverId: voice.channel.server_id, channelId: voice.channel.id } : null
  )
  // Yo aparezco en mi canal apenas quedo conectado, sin esperar la vuelta de la presencia.
  const connectedHere = voice.status === 'connected' || voice.status === 'reconnecting'
  const myChannelId = connectedHere && voice.channel?.server_id === selected?.id ? voice.channel?.id ?? null : null

  // Participantes de prueba (sólo en desarrollo) mezclados con la gente real.
  const demo = useDemo()
  const voiceIdsKey = channels.filter((c) => c.type !== 'texto').map((c) => c.id).join(',')
  const fake = useMemo(() => demoPeople(demo, voiceIdsKey ? voiceIdsKey.split(',') : [], myChannelId, stationRoles ?? []), [demo, voiceIdsKey, myChannelId, stationRoles])
  // Sólo miembros de la estación, con el nombre y el avatar de la base (no los que publica cada uno).
  const presenceHere = selected ? presence[selected.id] : undefined
  const realOnline = useMemo(() => {
    if (!presenceHere || !realMembers) return undefined
    const byId = new Map(realMembers.map((m) => [m.user_id, m]))
    return presenceHere.flatMap((u) => {
      const m = byId.get(u.userId)
      return m ? [{ ...u, name: m.display_name, avatarUrl: m.avatar_url }] : []
    })
  }, [presenceHere, realMembers])
  const online = useMemo(() => (realOnline && fake.online.length ? [...realOnline, ...fake.online] : realOnline), [realOnline, fake.online])
  const members = useMemo(() => (realMembers && fake.members.length ? [...realMembers, ...fake.members] : realMembers), [realMembers, fake.members])
  // Roles y permisos (también de la gente de prueba). La base decide; esto sólo muestra u oculta acciones.
  const access = useMemo(() => buildAccess(selected?.owner_id ?? null, members, stationRoles ?? [], me.userId), [selected?.owner_id, members, stationRoles, me.userId])
  const perms = {
    manageChannels: access.me.can('manage_channels'),
    invite: access.me.can('invite'),
    deleteMessages: access.me.can('delete_messages')
  }
  const demoInCall = useMemo(() => fake.online.filter((u) => u.channelId && u.channelId === myChannelId), [fake.online, myChannelId])
  // Los de prueba no pasan por LiveKit: sus entradas y salidas de mi canal suenan desde acá.
  const demoPrev = useRef<{ channel: string | null; ids: Set<string> }>({ channel: null, ids: new Set() })
  useEffect(() => {
    const ids = new Set(demoInCall.map((u) => u.userId))
    const prev = demoPrev.current
    demoPrev.current = { channel: myChannelId, ids }
    // Al entrar o cambiar de canal no suena nada (ya suena mi propia entrada).
    if (!myChannelId || prev.channel !== myChannelId || voice.channel?.quiet) return
    const joined = [...ids].some((id) => !prev.ids.has(id))
    const left = [...prev.ids].some((id) => !ids.has(id))
    if (joined) void playSound('peerJoin')
    else if (left) void playSound('peerLeave')
  }, [demoInCall, myChannelId, voice.channel?.quiet])

  const occupants = useCallback(
    (channelId: string) => {
      const others = (online ?? []).filter((u) => u.channelId === channelId && u.userId !== me.userId)
      return channelId === myChannelId ? [{ ...me, channelId }, ...others] : others
    },
    [online, myChannelId, me]
  )

  useEffect(() => {
    if (serversError) toast(serversError, 'error')
  }, [serversError, toast])

  // Seleccionar la primera estación al cargar o si la elegida desaparece.
  useEffect(() => {
    if (!loaded) return
    if (!selectedId || !servers.some((s) => s.id === selectedId)) setSelectedId(servers[0]?.id ?? null)
    if (voiceServerId && !servers.some((s) => s.id === voiceServerId)) {
      void voice.leave()
      toast('Ya no sos miembro de la estación de esa llamada.', 'info')
    }
  }, [loaded, servers, selectedId, voiceServerId])

  // Al entrar desde el mapa: pasar a la llamada cuando esté conectado Y terminó el viaje del punto
  // (con un tope de seguridad por si la animación no avisa).
  const [awaitStage, setAwaitStage] = useState(false)
  const [travelDone, setTravelDone] = useState(false)
  const prevStatus = useRef(voice.status)
  useEffect(() => {
    const was = prevStatus.current
    prevStatus.current = voice.status
    if (was === 'connecting' && voice.status === 'idle') setAwaitStage(false) // falló la conexión
  }, [voice.status])
  useEffect(() => {
    if (!awaitStage || voice.status !== 'connected') return
    const t = setTimeout(() => (setCallView('stage'), setAwaitStage(false)), travelDone ? 0 : 1800)
    return () => clearTimeout(t)
  }, [awaitStage, travelDone, voice.status])

  const openChannel = (c: Channel) => {
    if (c.type === 'texto') return setOpenTextId(c.id)
    joinFromDeck(c)
  }

  /** Primera llamada: antes se prueba el audio. Después, se entra directo. */
  const [audioCheckFor, setAudioCheckFor] = useState<{ channel: Channel; fromDeck: boolean } | null>(null)
  const joinVoice = (c: Channel, fromDeck = false) => {
    if (!settingsStore.get().audioChecked) return setAudioCheckFor({ channel: c, fromDeck })
    if (fromDeck) joinFromDeck(c)
    else void voice.join(c)
  }

  const joinFromDeck = (c: Channel) => {
    if (!settingsStore.get().audioChecked) return setAudioCheckFor({ channel: c, fromDeck: true })
    setOpenTextId(null)
    setCallView('map')
    setTravelDone(false)
    setAwaitStage(true)
    void voice.join(c)
  }

  // Aviso de solicitudes de amistad nuevas.
  const prevRequests = useRef<number | null>(null)
  useEffect(() => {
    if (!friends.loaded) return
    if (prevRequests.current !== null && friends.incoming.length > prevRequests.current) {
      toast(`${friends.incoming[friends.incoming.length - 1]?.display_name ?? 'Alguien'} te pidió amistad`, 'info')
    }
    prevRequests.current = friends.incoming.length
  }, [friends.incoming, friends.loaded, toast])

  // Aviso de invitaciones nuevas.
  const prevInvites = useRef<number | null>(null)
  useEffect(() => {
    if (!invitationsLoaded) return
    if (prevInvites.current !== null && invitations.length > prevInvites.current) {
      void playSound('notify')
      toast(`Nueva invitación a ${invitations[0]?.server_name ?? 'una estación'}`, 'info')
    }
    prevInvites.current = invitations.length
  }, [invitations, invitationsLoaded, toast])

  // Links hertzone://join/CODIGO: siempre se confirma antes de unirse.
  useEffect(() => {
    const handle = (url: string) => {
      void window.hertzone.deepLink.consumed()
      setDialog({ kind: 'join', link: url })
    }
    void window.hertzone.deepLink.takePending().then((url) => url && handle(url))
    return window.hertzone.deepLink.onLink(handle)
  }, [])

  // Ctrl+, abre los ajustes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === ',') {
        e.preventDefault()
        setDialog((d) => d ?? { kind: 'settings', tab: 'account' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openServer = async (serverId: string) => {
    await reloadServers()
    setSelectedId(serverId)
    setDialog(null)
  }

  const saveChannel = async (target: Channel | null, patch: ChannelPatch & { name: string; type?: Channel['type'] }) => {
    const clean = { ...patch, name: patch.name.trim(), description: patch.description?.trim() || null }
    if (target) await update(target.id, clean)
    else await create(clean)
    toast(target ? 'Canal actualizado' : 'Canal creado', 'success')
  }

  /** Devuelve false si se canceló; lanza si falla (el editor muestra el error). */
  const removeChannel = async (ch: Channel) => {
    const ok = await confirm({
      title: `Borrar ${ch.name}`,
      message: 'Quien esté en este canal será desconectado. No se puede deshacer.',
      confirmLabel: 'Borrar canal',
      danger: true
    })
    if (!ok) return false
    await serverApi.removeChannel(ch.id)
    toast('Canal borrado', 'success')
    return true
  }

  const personActions: PersonActions = {
    move: (userId, name, c) => {
      if (isDemoId(userId)) return demoStore.move(userId, c.id)
      if (!selected) return
      serverApi
        .move(selected.id, userId, c.id)
        .then(() => toast(`${name} va a ${c.name}`, 'success'))
        .catch((e) => toast(errorMessage(e), 'error'))
    },
    disconnect: (userId, name) => {
      if (isDemoId(userId)) return demoStore.move(userId, null)
      if (!selected) return
      serverApi
        .disconnect(selected.id, userId)
        .then(() => toast(`${name} fue desconectado de la voz`, 'success'))
        .catch((e) => toast(errorMessage(e), 'error'))
    },
    setRole: (userId, name, roleId) => {
      if (isDemoId(userId)) return demoStore.setRole(userId, roleId)
      if (!selected) return
      serverApi
        .setRole(selected.id, userId, roleId)
        .then(() => toast(`Rol de ${name} actualizado`, 'success'))
        .catch((e) => toast(errorMessage(e), 'error'))
    },
    addFriend: (userId, name) => {
      friendsApi
        .requestById(userId)
        .then((r) => toast(r === 'accepted' ? `${name} ahora es tu amigo` : `Solicitud de amistad enviada a ${name}`, 'success'))
        .then(() => friends.reload())
        .catch((e) => toast(errorMessage(e), 'error'))
    },
    kick: async (userId, name) => {
      const ok = await confirm({
        title: `Expulsar a ${name}`,
        message: 'Sale de la estación y de cualquier canal. Puede volver si lo invitan de nuevo.',
        confirmLabel: 'Expulsar',
        danger: true
      })
      if (!ok) return
      if (isDemoId(userId)) return demoStore.remove(userId)
      if (!selected) return
      serverApi
        .kick(selected.id, userId)
        .then(() => toast(`${name} fue expulsado`, 'success'))
        .catch((e) => toast(errorMessage(e), 'error'))
    }
  }

  const leaveStation = async () => {
    if (!selected) return
    const ok = await confirm({
      title: `Salir de ${selected.name}`,
      message: 'Para volver vas a necesitar otra invitación (o el link, si es pública).',
      confirmLabel: 'Salir',
      danger: true
    })
    if (!ok) return
    if (voiceServerId === selected.id) await voice.leave()
    await serverApi.leave(selected.id, me.userId)
    setDialog(null)
    await reloadServers()
  }

  const voiceServer = servers.find((s) => s.id === voiceServerId)
  const voiceIndex = voice.channel && selected?.id === voiceServerId ? channels.findIndex((c) => c.id === voice.channel!.id) : -1
  // El nombre y las reglas pueden cambiar durante la llamada: manda callChannel (la lista al día).
  const channelLabel = callChannel
    ? `${voiceIndex >= 0 ? `${channelNumber(voiceIndex)} ` : ''}${callChannel.name}`
    : null
  const inCall = !!voice.room && !!voice.channel
  const callAllowsMusic = !!callChannel?.allow_music
  const showMusic = inCall && callAllowsMusic && !settings.listenHidden
  const watchingCall = inCall && selected?.id === voiceServerId
  // "Ampliar": mientras se mira la llamada, sin columna de gente ni fila de canales.
  const wideCall = settings.callWide && watchingCall && callView === 'stage' && !openText
  const connectingId = voice.status === 'connecting' ? voice.channel?.id ?? null : null
  const editorIndex = editor?.channel ? channels.findIndex((c) => c.id === editor.channel!.id) : channels.length

  let main: React.ReactNode
  if (!loaded) main = <Tuning label="Cargando estaciones" />
  else if (servers.length === 0 && serversError)
    // Sin conexión al abrir: no decir "no tenés estaciones", sino que no se pudieron cargar.
    main = (
      <div className="center">
        <EmptyState title="No pudimos cargar tus estaciones" text={serversError}>
          <button
            className="btn primary"
            disabled={retryingServers}
            onClick={() => {
              setRetryingServers(true)
              void reloadServers().finally(() => setRetryingServers(false))
            }}
          >
            {retryingServers ? <span className="spinner" /> : <RefreshCw size={16} />}
            {retryingServers ? 'Reintentando…' : 'Reintentar'}
          </button>
        </EmptyState>
      </div>
    )
  else if (servers.length === 0)
    main = (
      <div className="center">
        <EmptyState title="Todavía no tenés estaciones" text="Creá una para tu grupo o unite con un link público.">
          <button className="btn primary" onClick={() => setDialog({ kind: 'create' })}>
            <Plus size={16} /> Crear estación
          </button>
          <button className="btn" onClick={() => setDialog({ kind: 'join' })}>
            <Link2 size={16} /> Unirme con un link
          </button>
        </EmptyState>
      </div>
    )
  else if (openText)
    main = (
      <>
        {inCall && voiceServer && !openingCallChat && (
          <button className="call-banner" onClick={() => (setOpenTextId(null), setSelectedId(voiceServer.id), setCallView('stage'))}>
            <Radio size={15} /> Estás en llamada en <strong>{voiceServer.name}</strong> · {callChannel?.name}
            <span className="grow" />
            Volver a la llamada
          </button>
        )}
        <TextChannelView
          key={openText.id}
          channel={openText}
          me={me}
          members={members}
          canModerate={perms.deleteMessages}
          access={access}
          unreadSince={unread.since}
          onBack={() => (openingCallChat ? (setOpenTextId(null), setCallView('stage')) : setOpenTextId(null))}
          backLabel={openingCallChat ? 'Volver a la llamada' : 'Canales'}
        />
      </>
    )
  else if (watchingCall && channelLabel && callView === 'stage')
    main = (
      <>
        <CallHeader
          label={channelLabel}
          extra={demoInCall.length}
          onMap={() => setCallView('map')}
          music={callAllowsMusic ? { on: !settings.listenHidden, onToggle: () => settingsStore.set({ listenHidden: !settings.listenHidden }) } : undefined}
          chat={
            callHasChat
              ? { open: callChatOpen, unread: unread.forChannel(voice.channel!.id).unread, onToggle: () => setCallChatOpen((v) => !v) }
              : undefined
          }
        />
        {!wideCall && <ChannelStrip
          channels={channels}
          occupants={occupants}
          currentId={voice.channel!.id}
          openId={openTextId}
          connectingId={connectingId}
          onJoin={(c) => (c.type === 'texto' ? setOpenTextId(c.id) : joinVoice(c))}
          unread={unread.forChannel}
        />}
        <div className="stage-row">
          <div className="stage">
            <VoiceStage demo={demoInCall} />
          </div>
          {callChat && (
            <aside className="call-chat" aria-label={`Chat de ${callChat.name}`}>
              <TextChannelView
                key={callChat.id}
                channel={callChat}
                me={me}
                members={members}
                canModerate={perms.deleteMessages}
                access={access}
                unreadSince={unread.since}
                onBack={() => setCallChatOpen(false)}
                backLabel="Cerrar chat"
                compact
                onExpand={() => setOpenTextId(callChat.id)}
              />
            </aside>
          )}
        </div>
      </>
    )
  else if (selected)
    main = (
      <>
        {inCall && voiceServer && (
          <button className="call-banner" onClick={() => (setOpenTextId(null), setSelectedId(voiceServer.id), setCallView('stage'))}>
            <Radio size={15} /> Estás en llamada en <strong>{voiceServer.name}</strong> · {callChannel?.name}
            <span className="grow" />
            Volver a la llamada
          </button>
        )}
        <ChannelDeck
          serverId={selected.id}
          channels={channels}
          loading={channelsLoading}
          error={channelsError ? errorMessage(channelsError) : null}
          occupants={occupants}
          currentId={myChannelId}
          openId={openTextId}
          connectingId={connectingId}
          isOwner={perms.manageChannels}
          stationName={selected.name}
          onJoin={openChannel}
          onTravelEnd={() => setTravelDone(true)}
          onChat={(c) => setOpenTextId(c.id)}
          onEdit={(c) => setEditor({ channel: c })}
          onCreate={() => setEditor({ channel: null })}
          onInvite={() => setDialog({ kind: 'invite' })}
          unread={unread.forChannel}
        />
      </>
    )

  return (
    <PersonDropProvider move={personActions.move}>
    <div className={`app ${wideCall ? 'wide' : ''}`}>
      <ConnectionBanner />
      {audioCheckFor && (
        <AudioCheckDialog
          channelName={audioCheckFor.channel.name}
          onClose={() => setAudioCheckFor(null)}
          onJoin={() => {
            const { channel: c, fromDeck } = audioCheckFor
            setAudioCheckFor(null)
            joinVoice(c, fromDeck)
          }}
        />
      )}
      <TopBar
        me={me}
        email={email}
        onAccount={() => setDialog({ kind: 'settings', tab: 'account' })}
        onSignOut={() => {
          setDialog(null)
          void voice.leave().then(() => signOut())
        }}
        onAir={inCall}
        mentions={
          <MentionsInbox
            userId={me.userId}
            unread={Object.values(unread.byServer).reduce((n, x) => n + x.mentions, 0)}
            servers={servers}
            onOpen={openMention}
          />
        }
        pendingInvites={invitations.length}
        onInvitations={() => setDialog({ kind: 'invitations' })}
        friendRequests={friends.incoming.length}
        onFriends={() => setDialog({ kind: 'friends' })}
        onSettings={() => setDialog({ kind: 'settings', tab: 'account' })}
        switcher={
          <StationSwitcher
            servers={servers}
            loaded={loaded}
            selected={selected}
            voiceServerId={voiceServerId}
            unread={unread.byServer}
            onSelect={setSelectedId}
            onCreate={() => setDialog({ kind: 'create' })}
            onJoin={() => setDialog({ kind: 'join' })}
            onSettings={() => setDialog({ kind: 'station', tab: 'invite' })}
          />
        }
      />

      <main className="main">{main}</main>

      <div className="side-col">
      <PeoplePanel
        members={selected ? members : []}
        online={selected ? online : []}
        channels={channels}
        currentChannelId={voice.channel?.id ?? null}
        inCall={inCall}
        myId={me.userId}
        access={access}
        actions={personActions}
        friendState={(id) => friends.stateOf.get(id)}
        canBefriend={(id) => !isDemoId(id)}
      />
      {showMusic && <ListenDock key={voice.channel!.id} channelId={voice.channel!.id} />}
      </div>

      <Transmitter
        channelLabel={channelLabel}
        onTestAudio={() => setDialog({ kind: 'settings', tab: 'voice' })}
        onManageSounds={(serverId) => (setSelectedId(serverId), setDialog({ kind: 'station', tab: 'soundboard' }))}
      />
      <SoundboardReceiver />

      {dialog?.kind === 'create' && <CreateServerDialog onClose={() => setDialog(null)} onCreated={(id) => void openServer(id)} />}
      {dialog?.kind === 'join' && (
        <JoinServerDialog initialLink={dialog.link} onClose={() => setDialog(null)} onJoined={(id) => void openServer(id)} />
      )}
      {dialog?.kind === 'friends' && <FriendsDialog data={friends} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'invite' && selected && (
        <InviteDialog server={selected} canInvite={perms.invite} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'invitations' && (
        <InvitationsDialog
          invitations={invitations}
          loaded={invitationsLoaded}
          onClose={() => setDialog(null)}
          onRespond={async (id, accept) => {
            const serverId = await respond(id, accept)
            if (accept) {
              toast('Te uniste a la estación', 'success')
              await openServer(serverId)
            }
          }}
        />
      )}
      {dialog?.kind === 'settings' && (
        <SettingsDialog
          session={session}
          initialTab={dialog.tab}
          onClose={() => setDialog(null)}
          onSignOut={() => {
            setDialog(null)
            void voice.leave().then(() => signOut())
          }}
        />
      )}
      {dialog?.kind === 'station' && selected && (
        <StationSettingsDialog
          key={selected.id}
          server={selected}
          myId={me.userId}
          access={access}
          roles={stationRoles}
          rolesError={rolesError}
          onRetryRoles={() => void reloadRoles()}
          channels={channels}
          initialTab={dialog.tab}
          onEditChannel={(c) => setEditor({ channel: c })}
          onDeleteChannel={(c) => void removeChannel(c).catch((e) => toast(errorMessage(e), 'error'))}
          onReorderChannels={reorder}
          onLeaveStation={leaveStation}
          onStationChanged={() => void reloadServers()}
          onClose={() => setDialog(null)}
        />
      )}
      {editor && selected && (
        <ChannelEditor
          key={editor.channel?.id ?? 'new'}
          channel={editor.channel}
          serverId={selected.id}
          index={editorIndex < 0 ? channels.length : editorIndex}
          canDelete={!!editor.channel && channels.length > 1}
          onSave={(patch) => saveChannel(editor.channel, patch)}
          onDelete={async () => {
            if (editor.channel && !(await removeChannel(editor.channel))) throw new CancelledError()
          }}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
    </PersonDropProvider>
  )
}

/** Señal para que el editor no se cierre cuando el usuario cancela la confirmación. */
export class CancelledError extends Error {
  constructor() {
    super('')
    this.name = 'CancelledError'
  }
}
