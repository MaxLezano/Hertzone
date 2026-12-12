import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { DisconnectReason, RemoteParticipant, Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client'
import { RoomAudioRenderer, RoomContext } from '@livekit/components-react'
import { config } from '@/shared/config'
import { errorMessage } from '@/shared/errors'
import { playSound, type SoundName } from '@/shared/sound/sounds'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { CHANNEL_COLUMNS, type Channel } from '@/features/channels/useChannels'
import { supabase } from '@/shared/supabase'
import { fetchLivekitToken } from './fetchLivekitToken'
import { participantVolumes } from './participantVolumes'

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

  const reset = () => {
    roomRef.current = null
    channelRef.current = null
    setRoom(null)
    setChannel(null)
    setStatus('idle')
    setConnectedAt(null)
    setListenOnly(false)
    setGrant({ silent: false, allowCamera: true, allowScreen: true })
    setTalkingState(false)
  }

  const join = useCallback(async (ch: Channel) => {
    if (ch.type === 'texto') return
    if (channelRef.current?.id === ch.id) return // ya conectado o conectando a este canal
    const seq = ++joinSeq.current
    const previous = roomRef.current
    roomRef.current = null
    channelRef.current = ch
    setRoom(null)
    setChannel(ch)
    setStatus('connecting')
    setConnectedAt(null)
    setTalkingState(false)
    if (ch.join_muted || ch.voice_mode === 'silencio') setSelfMuted(true)
    if (previous) await previous.disconnect()

    const timeout = setTimeout(() => {
      if (seq !== joinSeq.current || roomRef.current) return
      joinSeq.current++
      reset()
      onErrorRef.current('La conexión tardó demasiado. Revisa tu internet e inténtalo de nuevo.')
    }, CONNECT_TIMEOUT_MS)

    try {
      const { token, listenOnly: lo, silent, allowCamera, allowScreen } = await fetchLivekitToken(ch.id)
      if (seq !== joinSeq.current) return
      const s = settingsStore.get()
      const music = ch.kind === 'musica'
      const r = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          deviceId: s.audioInputId || undefined,
          echoCancellation: s.echoCancellation,
          noiseSuppression: music ? false : s.noiseSuppression,
          autoGainControl: music ? false : s.autoGainControl
        },
        videoCaptureDefaults: { deviceId: s.videoInputId || undefined },
        audioOutput: { deviceId: s.audioOutputId || undefined },
        publishDefaults: { dtx: !music, red: true }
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
        .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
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
      reset()
      onErrorRef.current(`No se pudo entrar al canal: ${errorMessage(e)}`)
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
    const music = state.current.channel?.kind === 'musica'
    void track
      ?.restartTrack({
        deviceId: settings.audioInputId || undefined,
        echoCancellation: settings.echoCancellation,
        noiseSuppression: music ? false : settings.noiseSuppression,
        autoGainControl: music ? false : settings.autoGainControl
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!roomRef.current) return
      // Pulsar para hablar: mantener V (fuera de campos de texto).
      if (state.current.channel?.voice_mode === 'ptt' && e.code === 'KeyV' && !e.repeat && !isTyping()) {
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
    return () => window.removeEventListener('beforeunload', bye)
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
