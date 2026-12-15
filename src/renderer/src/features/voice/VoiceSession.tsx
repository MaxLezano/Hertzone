import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { DisconnectReason, RemoteParticipant, Room, RoomEvent, Track, type RemoteTrack, type RemoteTrackPublication } from 'livekit-client'
import { startPingReporter } from './ping'
import { RoomAudioRenderer, RoomContext } from '@livekit/components-react'
import { matchesKeyboardEvent } from './pttKeys'
import { config } from '@/shared/config'
import { errorMessage } from '@/shared/errors'
import { playSound, type SoundName } from '@/shared/sound/sounds'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { CHANNEL_COLUMNS, type Channel } from '@/features/channels/useChannels'
import { supabase } from '@/shared/supabase'
import { fetchLivekitToken } from './fetchLivekitToken'
import { participantVolumes } from './participantVolumes'
import { screenWatch } from './screenWatch'

export type VoiceStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting'

type VoiceApi = {
  room: Room | null
  channel: Channel | null
  status: VoiceStatus
  connectedAt: number | null
  selfMuted: boolean
  deafened: boolean
  listenOnly: boolean
  /** Silencio total: no se habla ni se escucha a nadie. */
  silent: boolean
  allowCamera: boolean
  allowScreen: boolean
  pushToTalk: boolean
  talking: boolean
  join: (channel: Channel) => Promise<void>
  cancel: () => void
  leave: () => Promise<void>
  toggleMute: () => void
  toggleDeafen: () => void
  setTalking: (on: boolean) => void
}

const VoiceContext = createContext<VoiceApi | null>(null)

const DISCONNECT_MESSAGES: Partial<Record<DisconnectReason, string>> = {
  [DisconnectReason.PARTICIPANT_REMOVED]: 'Te sacaron del canal de voz.',
  [DisconnectReason.ROOM_DELETED]: 'El canal de voz fue borrado.',
  [DisconnectReason.DUPLICATE_IDENTITY]: 'Entraste a este canal desde otro dispositivo.'
}

const CONNECT_TIMEOUT_MS = 20_000

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export function VoiceProvider({ children, onError, onNotice }: { children: ReactNode; onError: (msg: string) => void; onNotice?: (msg: string) => void }) {
  const settings = useSettings()
  const [room, setRoom] = useState<Room | null>(null)
  const [channel, setChannel] = useState<Channel | null>(null)
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [connectedAt, setConnectedAt] = useState<number | null>(null)
  const [selfMuted, setSelfMuted] = useState(false)
  const [deafened, setDeafened] = useState(false)
  const [listenOnly, setListenOnly] = useState(false)
  const [grant, setGrant] = useState({ silent: false, allowCamera: true, allowScreen: true })
  const [talking, setTalkingState] = useState(false)

  const roomRef = useRef<Room | null>(null)
  const channelRef = useRef<Channel | null>(null)
  const joinSeq = useRef(0)
  const state = useRef({ selfMuted, deafened, listenOnly, talking, channel })
  state.current = { selfMuted, deafened, listenOnly, talking, channel }
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const onNoticeRef = useRef(onNotice)
  onNoticeRef.current = onNotice
  const joinRef = useRef<(ch: Channel) => Promise<void>>(async () => undefined)
  /** Un moderador me movió: buscar el canal destino y reconectar ahí. */
  const movedTo = async (channelId: string) => {
    const { data } = await supabase.from('channels').select(CHANNEL_COLUMNS).eq('id', channelId).maybeSingle()
    const target = data as Channel | null
    if (!target || target.type === 'texto') return
    onNoticeRef.current?.(`Un moderador te movió a ${target.name}`)
    await joinRef.current(target)
  }

  const pushToTalk = channel?.voice_mode === 'ptt'

  const sound = (name: SoundName) => {
    if (!state.current.channel?.quiet) void playSound(name)
  }

  /** El micrófono debe estar encendido si no estoy silenciado/ensordecido (o mientras hablo en PTT). */
  const micShouldBeOn = () => {
    const s = state.current
    if (s.listenOnly || s.deafened) return false
    if (s.channel?.voice_mode === 'ptt') return s.talking
    return !s.selfMuted
  }

  const syncMic = useCallback(async () => {
    const r = roomRef.current
    if (!r) return
    const on = micShouldBeOn()
    try {
      await r.localParticipant.setMicrophoneEnabled(on)
    } catch (e) {
      setSelfMuted(true)
      onErrorRef.current(`No se pudo usar el micrófono: ${errorMessage(e)}`)
    }
  }, [])

  const publishDeafened = (value: boolean) => {
    void roomRef.current?.localParticipant.setAttributes({ deafened: value ? '1' : '0' }).catch(() => undefined)
  }

  /**
   * Cómo estaba yo (micrófono y audio) antes de entrar a un canal que me silencia solo
   * (silencio total o "entrar silenciado"). Al salir a un canal normal o cortar, vuelvo a eso.
   */
  const ownAudio = useRef<{ muted: boolean; deafened: boolean } | null>(null)

  const setAudioState = (muted: boolean, deaf: boolean) => {
    setSelfMuted(muted)
    setDeafened(deaf)
    state.current = { ...state.current, selfMuted: muted, deafened: deaf }
  }

  /** Aplica lo que impone el canal y recuerda (o devuelve) mi estado propio. */
  const applyChannelAudio = (ch: Channel) => {
    const silent = ch.voice_mode === 'silencio'
    const forcesMute = silent || ch.join_muted
    const cur = { muted: state.current.selfMuted, deafened: state.current.deafened }
    if (forcesMute) ownAudio.current ??= cur
    const base = ownAudio.current ?? cur
    if (!forcesMute) ownAudio.current = null
    setAudioState(forcesMute || base.muted, silent || base.deafened)
  }

  const restoreOwnAudio = () => {
    const own = ownAudio.current
    if (state.current.channel?.voice_mode === 'silencio') return
    ownAudio.current = null
    if (own) setAudioState(own.muted, own.deafened)
  }

  const reset = () => {
    restoreOwnAudio()
    roomRef.current = null
    channelRef.current = null
    setRoom(null)
    setChannel(null)
    setStatus('idle')
    setConnectedAt(null)
    setListenOnly(false)
    setGrant({ silent: false, allowCamera: true, allowScreen: true })
    setTalkingState(false)
    screenWatch.clear()
  }

  const join = useCallback(async (ch: Channel) => {
    if (ch.type === 'texto') return
    if (channelRef.current?.id === ch.id) return // ya conectado o conectando a este canal
    const seq = ++joinSeq.current
    // La sala actual sigue viva hasta tener el permiso del canal nuevo: si el canal está lleno
    // o el servidor rechaza, se vuelve a la llamada anterior en vez de quedar afuera de todo.
    const previous = roomRef.current
    const previousChannel = channelRef.current
    channelRef.current = ch
    setChannel(ch)
    setStatus('connecting')
    let previousClosed = !previous

    /** Falló el intento: volver a la llamada anterior si sigue abierta; si no, quedar sin llamada. */
    const fail = (msg: string) => {
      joinSeq.current++
      if (!previousClosed && previous && previousChannel && roomRef.current === previous) {
        channelRef.current = previousChannel
        setChannel(previousChannel)
        setStatus('connected')
      } else {
        reset()
      }
      onErrorRef.current(msg)
    }

    const timeout = setTimeout(() => {
      if (seq !== joinSeq.current || (roomRef.current && roomRef.current !== previous)) return
      fail('La conexión tardó demasiado. Revisá tu internet y probá de nuevo.')
    }, CONNECT_TIMEOUT_MS)

    try {
      const { token, listenOnly: lo, silent, allowCamera, allowScreen } = await fetchLivekitToken(ch.id)
      if (seq !== joinSeq.current) return
      // Con el permiso en mano, ahora sí se deja la llamada anterior.
      roomRef.current = null
      channelRef.current = ch // por si la sala anterior se cayó sola mientras tanto
      setChannel(ch)
      setStatus('connecting')
      setRoom(null)
      setConnectedAt(null)
      setTalkingState(false)
      applyChannelAudio(ch)
      previousClosed = true
      if (previous) await previous.disconnect()
      if (seq !== joinSeq.current) return
      const s = settingsStore.get()
      const r = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          deviceId: s.audioInputId || undefined,
          echoCancellation: s.echoCancellation,
          noiseSuppression: s.noiseSuppression,
          autoGainControl: s.autoGainControl
        },
        videoCaptureDefaults: { deviceId: s.videoInputId || undefined },
        audioOutput: { deviceId: s.audioOutputId || undefined },
        publishDefaults: { dtx: true, red: true }
      })

      r.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (roomRef.current !== r) return
        reset()
        void playSound('leave')
        const msg = reason !== undefined ? DISCONNECT_MESSAGES[reason] : undefined
        if (msg) onErrorRef.current(msg)
        else if (reason !== DisconnectReason.CLIENT_INITIATED) onErrorRef.current('Se perdió la conexión de voz.')
      })
        .on(RoomEvent.Reconnecting, () => roomRef.current === r && setStatus('reconnecting'))
        .on(RoomEvent.Reconnected, () => roomRef.current === r && setStatus('connected'))
        .on(RoomEvent.ParticipantConnected, () => sound('peerJoin'))
        .on(RoomEvent.ParticipantDisconnected, () => sound('peerLeave'))
        // Las pantallas ajenas no se reciben hasta tocar "Ver" (ver screenWatch.ts).
        .on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication) => screenWatch.gate(pub))
        .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
          screenWatch.gate(pub)
          if (track.kind === Track.Kind.Audio && track.source === Track.Source.Microphone) {
            participant.setVolume(participantVolumes.get(participant.identity))
          }
        })
        .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
          // Sólo se aceptan órdenes enviadas por el servidor (sin participante remitente).
          if (participant || topic !== 'hz-move' || roomRef.current !== r) return
          try {
            const msg = JSON.parse(new TextDecoder().decode(payload)) as { type?: string; channelId?: unknown }
            if (msg.type === 'hz-move' && typeof msg.channelId === 'string') void movedTo(msg.channelId)
          } catch {
            // mensaje inválido: se ignora
          }
        })
        .on(RoomEvent.MediaDevicesError, (e: Error) => onErrorRef.current(`Problema con un dispositivo: ${e.message}`))

      await r.connect(config.livekitUrl, token)
      if (seq !== joinSeq.current) {
        await r.disconnect()
        return
      }
      clearTimeout(timeout)
      for (const rp of r.remoteParticipants.values()) rp.trackPublications.forEach((pub) => screenWatch.gate(pub))
      roomRef.current = r
      setRoom(r)
      setListenOnly(lo)
      setGrant({ silent, allowCamera, allowScreen })
      state.current.listenOnly = lo
      setStatus('connected')
      setConnectedAt(Date.now())
      sound('join')
      publishDeafened(state.current.deafened)
      await syncMic()
    } catch (e) {
      clearTimeout(timeout)
      if (seq !== joinSeq.current) return
      fail(`No se pudo entrar al canal: ${errorMessage(e)}`)
    }
  }, [syncMic])

  joinRef.current = join

  const cancel = useCallback(() => {
    joinSeq.current++
    const r = roomRef.current
    reset()
    void r?.disconnect()
  }, [])

  const leave = useCallback(async () => {
    joinSeq.current++
    const r = roomRef.current
    reset()
    if (r) {
      await r.disconnect()
      void playSound('leave')
    }
  }, [])

  const toggleMute = useCallback(() => {
    if (state.current.channel?.voice_mode === 'silencio') return // en silencio total no se toca nada
    ownAudio.current = null // lo eligió a mano: ya no hay estado propio que devolver
    const { selfMuted: m, deafened: d } = state.current
    if (d) {
      // Activar el micrófono estando ensordecido también devuelve el audio.
      setDeafened(false)
      setSelfMuted(false)
      state.current = { ...state.current, deafened: false, selfMuted: false }
      publishDeafened(false)
      void syncMic()
      void playSound('undeafen')
      return
    }
    setSelfMuted(!m)
    state.current = { ...state.current, selfMuted: !m }
    void syncMic()
    void playSound(m ? 'unmute' : 'mute')
  }, [syncMic])

  const toggleDeafen = useCallback(() => {
    if (state.current.channel?.voice_mode === 'silencio') return
    ownAudio.current = null
    const next = !state.current.deafened
    setDeafened(next)
    state.current = { ...state.current, deafened: next }
    publishDeafened(next)
    void syncMic()
    void playSound(next ? 'deafen' : 'undeafen')
  }, [syncMic])

  const setTalking = useCallback(
    (on: boolean) => {
      if (state.current.talking === on) return
      setTalkingState(on)
      state.current = { ...state.current, talking: on }
      void syncMic()
    },
    [syncMic]
  )

  // Cambios de dispositivo en caliente (único lugar donde se cambian).
  // Cada uno mide su latencia con el servidor y la publica para que la vean los demás.
  useEffect(() => (room ? startPingReporter(room) : undefined), [room])
  useEffect(() => {
    if (room && settings.audioInputId) void room.switchActiveDevice('audioinput', settings.audioInputId).catch(() => undefined)
  }, [room, settings.audioInputId])
  useEffect(() => {
    if (room) void room.switchActiveDevice('audiooutput', settings.audioOutputId || 'default').catch(() => undefined)
  }, [room, settings.audioOutputId])
  useEffect(() => {
    if (room && settings.videoInputId) void room.switchActiveDevice('videoinput', settings.videoInputId).catch(() => undefined)
  }, [room, settings.videoInputId])

  // Cambios en el procesamiento de audio: reiniciar la pista del micrófono.
  useEffect(() => {
    const track = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack
    void track
      ?.restartTrack({
        deviceId: settings.audioInputId || undefined,
        echoCancellation: settings.echoCancellation,
        noiseSuppression: settings.noiseSuppression,
        autoGainControl: settings.autoGainControl
      })
      .catch(() => undefined)
  }, [room, settings.echoCancellation, settings.noiseSuppression, settings.autoGainControl])

  // Atajos: sólo actúan durante una llamada.
  const actions = useRef({ toggleMute, toggleDeafen })
  actions.current = { toggleMute, toggleDeafen }
  useEffect(() => {
    void window.hertzone.shortcuts.setEnabled(settings.globalShortcuts).then((ok) => {
      if (settings.globalShortcuts && !ok) onErrorRef.current('Otro programa ya usa Ctrl+Shift+M o Ctrl+Shift+D.')
    })
  }, [settings.globalShortcuts])
  useEffect(
    () =>
      window.hertzone.shortcuts.onShortcut((action) => {
        if (!roomRef.current) return
        if (action === 'toggle-mute') actions.current.toggleMute()
        else actions.current.toggleDeafen()
      }),
    []
  )
  // Menú de la bandeja: muestra silenciar y ensordecer sólo durante una llamada.
  useEffect(() => {
    void window.hertzone.tray.setCallState({ inCall: !!room, muted: selfMuted, deafened })
  }, [room, selfMuted, deafened])
  // Pulsar para hablar global: el componente nativo avisa aunque el foco esté en un juego.
  // Sólo se vigila la tecla mientras estoy en una llamada con pulsar para hablar.
  const globalPtt = useRef(false)
  useEffect(() => {
    if (!room || !pushToTalk) return
    let alive = true
    void window.hertzone.pushToTalk.watch(settings.pttKey).then((ok) => {
      if (alive) globalPtt.current = ok
    })
    const off = window.hertzone.pushToTalk.onState((s) => {
      if (!roomRef.current) return
      // Escribiendo en Hertzone, la tecla es texto (si es una letra) y no habla.
      if (s === 'down' && document.hasFocus() && isTyping()) return
      setTalking(s === 'down')
    })
    return () => {
      alive = false
      globalPtt.current = false
      off()
      void window.hertzone.pushToTalk.watch(0)
      setTalking(false)
    }
  }, [room, pushToTalk, settings.pttKey, setTalking])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!roomRef.current) return
      // Pulsar para hablar dentro de la ventana, si no está el componente global (fuera de campos de texto).
      if (
        !globalPtt.current &&
        state.current.channel?.voice_mode === 'ptt' &&
        matchesKeyboardEvent(settingsStore.get().pttKey, e) &&
        !e.repeat &&
        !isTyping()
      ) {
        setTalking(e.type === 'keydown')
        return
      }
      if (settings.globalShortcuts || e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return
      if (e.code === 'KeyM') actions.current.toggleMute()
      else if (e.code === 'KeyD') actions.current.toggleDeafen()
      else return
      e.preventDefault()
    }
    const release = () => state.current.talking && setTalking(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', release)
    }
  }, [settings.globalShortcuts, setTalking])

  useEffect(() => {
    const bye = () => void roomRef.current?.disconnect()
    window.addEventListener('beforeunload', bye)
    return () => {
      window.removeEventListener('beforeunload', bye)
      // Al desmontarse (por ejemplo, la sesión se cerró en otra PC) se corta la llamada:
      // si no, los demás te seguirían escuchando mientras ves la pantalla de login.
      joinSeq.current++
      const r = roomRef.current
      roomRef.current = null
      channelRef.current = null
      void r?.disconnect()
      void window.hertzone.shortcuts.setEnabled(false)
    }
  }, [])

  const api: VoiceApi = {
    room, channel, status, connectedAt, selfMuted, deafened, listenOnly, pushToTalk, talking, ...grant,
    join, cancel, leave, toggleMute, toggleDeafen, setTalking
  }

  return (
    <VoiceContext.Provider value={api}>
      <RoomContext.Provider value={room ?? undefined}>
        {children}
        {room && <RoomAudioRenderer room={room} muted={deafened || grant.silent} />}
      </RoomContext.Provider>
    </VoiceContext.Provider>
  )
}

export function useVoice(): VoiceApi {
  const ctx = useContext(VoiceContext)
  if (!ctx) throw new Error('useVoice fuera de VoiceProvider')
  return ctx
}
