import { AudioPresets, LocalAudioTrack, Track, type LocalParticipant } from 'livekit-client'
import workletUrl from './pcmWorklet.js?url'

/**
 * Audio de la PC para compartir pantalla, sin el audio de Hertzone: lo captura hz-loopback
 * en el proceso principal y acá se convierte en una pista "audio de pantalla" de LiveKit.
 */
type Active = { participant: LocalParticipant; track: LocalAudioTrack; ctx: AudioContext; off: (() => void)[] }
let active: Active | null = null

export const isSystemAudioActive = () => !!active

export async function startSystemAudio(participant: LocalParticipant, onEnded: (reason: string) => void): Promise<void> {
  if (active?.participant === participant) return
  await stopSystemAudio()

  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
  const off: (() => void)[] = []
  try {
    await ctx.audioWorklet.addModule(workletUrl)
    const player = new AudioWorkletNode(ctx, 'hz-pcm-player', { numberOfInputs: 0, outputChannelCount: [2] })
    const dest = ctx.createMediaStreamDestination()
    dest.channelCount = 2
    player.connect(dest)

    off.push(
      window.hertzone.sysAudio.onData((chunk) => {
        const copy = chunk.slice().buffer
        player.port.postMessage(copy, [copy])
      }),
      window.hertzone.sysAudio.onEnded((reason) => {
        void stopSystemAudio()
        onEnded(reason)
      })
    )
    await window.hertzone.sysAudio.start()

    const track = new LocalAudioTrack(dest.stream.getAudioTracks()[0], undefined, true)
    await participant.publishTrack(track, {
      source: Track.Source.ScreenShareAudio,
      name: 'audio-pc',
      audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true,
      dtx: false,
      red: false
    })
    active = { participant, track, ctx, off }
  } catch (e) {
    off.forEach((f) => f())
    void window.hertzone.sysAudio.stop()
    void ctx.close()
    throw e
  }
}

export async function stopSystemAudio(): Promise<void> {
  const a = active
  active = null
  if (!a) return
  a.off.forEach((f) => f())
  await window.hertzone.sysAudio.stop().catch(() => undefined)
  try {
    await a.participant.unpublishTrack(a.track, true)
  } catch {
    // la sala ya pudo haberse cerrado
  }
  void a.ctx.close()
}
