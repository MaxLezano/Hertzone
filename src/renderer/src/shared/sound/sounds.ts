import { settingsStore } from '@/features/settings/settingsStore'

/**
 * Sonidos de interfaz sintetizados con WebAudio (sin archivos).
 *
 * Criterio: avisos discretos, no efectos de juego. Sólo ondas senoidales/triangulares
 * (sin sierras, cuadradas ni ruido), registro medio-grave (220–740 Hz), ataques suaves,
 * filtro pasa-bajos general y una cola de eco cálida y corta.
 *
 * Identidad: el "acorde de estación" (La mayor: A, C#, E). Entrar sube como quien
 * sintoniza (cada nota arranca levemente desafinada y se asienta); salir baja.
 */

type Out = { dry: AudioNode; wet: AudioNode }
type Recipe = (ac: AudioContext, out: Out, t0: number) => void

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12)
const A3 = midi(57)
const D4 = midi(62)
const E4 = midi(64)
const A4 = midi(69)
const B4 = midi(71)
const CS5 = midi(73)
const E5 = midi(76)
const FS5 = midi(78)

type Tone = {
  freq: number
  peak: number
  /** ms hasta silencio */
  decay: number
  attack?: number
  /** desafinación inicial en cents que se asienta a 0 (efecto "sintonizar") */
  glide?: number
  glideMs?: number
  /** brillo: nivel del armónico de octava (0..0.3) */
  shimmer?: number
  wave?: OscillatorType
}

/** Nota tipo campana suave: fundamental + octava tenue, envolvente percusiva. */
function tone(ac: AudioContext, dest: AudioNode, t: number, o: Tone) {
  const attack = (o.attack ?? 10) / 1000
  const end = t + attack + o.decay / 1000
  const g = ac.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(o.peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, end)
  g.connect(dest)

  const partials: [number, number, OscillatorType][] = [
    [1, 1, o.wave ?? 'sine'],
    [2, o.shimmer ?? 0.12, 'sine']
  ]
  for (const [mult, level, type] of partials) {
    if (level <= 0) continue
    const osc = ac.createOscillator()
    osc.type = type
    osc.frequency.value = o.freq * mult
    if (o.glide) {
      osc.detune.setValueAtTime(o.glide, t)
      osc.detune.linearRampToValueAtTime(0, t + (o.glideMs ?? 70) / 1000)
    }
    const lg = ac.createGain()
    lg.gain.value = level
    osc.connect(lg).connect(g)
    osc.start(t)
    osc.stop(end + 0.05)
  }
}

/** Golpe corto y apagado (interruptor suave), sin ruido. */
function tick(ac: AudioContext, dest: AudioNode, t: number, from: number, to: number, peak: number) {
  const osc = ac.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, t)
  osc.frequency.exponentialRampToValueAtTime(to, t + 0.09)
  const g = ac.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12)
  osc.connect(g).connect(dest)
  osc.start(t)
  osc.stop(t + 0.16)
}

// ─── Recetas ─────────────────────────────────────────────────────────────────

const SOUNDS = {
  /** Yo entro: acorde de estación que sube y se "sintoniza". */
  join: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: A4, peak: 0.14, decay: 420, glide: -40, glideMs: 90 })
    tone(ac, out.wet, t + 0.09, { freq: CS5, peak: 0.12, decay: 420, glide: -40, glideMs: 90 })
    tone(ac, out.wet, t + 0.18, { freq: E5, peak: 0.11, decay: 620, glide: -40, glideMs: 90 })
  },
  /** Yo salgo: el mismo acorde, bajando y apagándose. */
  leave: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: E5, peak: 0.1, decay: 320, shimmer: 0.06 })
    tone(ac, out.wet, t + 0.1, { freq: CS5, peak: 0.1, decay: 320, shimmer: 0.06 })
    tone(ac, out.wet, t + 0.2, { freq: A4, peak: 0.11, decay: 520, shimmer: 0.04 })
  },
  /** Entra alguien: dos notas que suben, claras pero más suaves que mi propia entrada. */
  peerJoin: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: CS5, peak: 0.12, decay: 240, shimmer: 0.1 })
    tone(ac, out.wet, t + 0.09, { freq: FS5, peak: 0.11, decay: 380, shimmer: 0.1 })
  },
  /** Sale alguien: las mismas dos notas, bajando. */
  peerLeave: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: FS5, peak: 0.1, decay: 220, shimmer: 0.05 })
    tone(ac, out.wet, t + 0.09, { freq: CS5, peak: 0.1, decay: 260, shimmer: 0.05 })
    tone(ac, out.wet, t + 0.18, { freq: A4, peak: 0.09, decay: 380, shimmer: 0.03 })
  },
  mute: (ac, out, t) => tick(ac, out.dry, t, 360, 250, 0.12),
  unmute: (ac, out, t) => tick(ac, out.dry, t, 250, 380, 0.12),
  deafen: (ac, out, t) => {
    tone(ac, out.dry, t, { freq: D4, peak: 0.12, decay: 200, shimmer: 0, wave: 'triangle' })
    tone(ac, out.dry, t + 0.07, { freq: A3, peak: 0.12, decay: 280, shimmer: 0, wave: 'triangle' })
  },
  undeafen: (ac, out, t) => {
    tone(ac, out.dry, t, { freq: A3, peak: 0.12, decay: 200, shimmer: 0, wave: 'triangle' })
    tone(ac, out.dry, t + 0.07, { freq: D4, peak: 0.12, decay: 280, shimmer: 0, wave: 'triangle' })
  },
  shareStart: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: E4, peak: 0.1, decay: 260 })
    tone(ac, out.wet, t + 0.06, { freq: A4, peak: 0.1, decay: 260 })
    tone(ac, out.wet, t + 0.12, { freq: CS5, peak: 0.09, decay: 420 })
  },
  shareStop: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: CS5, peak: 0.09, decay: 220, shimmer: 0.05 })
    tone(ac, out.wet, t + 0.06, { freq: A4, peak: 0.09, decay: 220, shimmer: 0.05 })
    tone(ac, out.wet, t + 0.12, { freq: E4, peak: 0.1, decay: 360, shimmer: 0.03 })
  },
  /** Invitación nueva: campana cálida de dos notas, un poco más larga. */
  notify: (ac, out, t) => {
    tone(ac, out.wet, t, { freq: B4, peak: 0.11, decay: 600, shimmer: 0.15 })
    tone(ac, out.wet, t + 0.14, { freq: E5, peak: 0.1, decay: 800, shimmer: 0.15 })
  },
  /** Prueba de altavoces: el acorde completo, sostenido. */
  test: (ac, out, t) => {
    ;[A3, E4, A4, CS5].forEach((f, i) =>
      tone(ac, out.wet, t + i * 0.12, { freq: f, peak: 0.09, decay: 1400 - i * 150, attack: 25, glide: -30, glideMs: 120 })
    )
  }
} satisfies Record<string, Recipe>

export type SoundName = keyof typeof SOUNDS

// ─── Motor ───────────────────────────────────────────────────────────────────

type Engine = { ac: AudioContext; master: GainNode; out: Out; sink: string }
let engine: Engine | null = null

function createEngine(): Engine {
  const ac = new AudioContext()
  const master = ac.createGain()
  master.connect(ac.destination)

  // Pasa-bajos general: nada agudo ni chillón.
  const tone = ac.createBiquadFilter()
  tone.type = 'lowpass'
  tone.frequency.value = 2600
  tone.Q.value = 0.5
  tone.connect(master)

  const comp = ac.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.ratio.value = 3
  comp.attack.value = 0.005
  comp.release.value = 0.2
  comp.connect(tone)

  // Eco corto y oscuro para dar calidez (la señal "wet" suena seca + eco).
  const wet = ac.createGain()
  wet.connect(comp)
  const delay = ac.createDelay(1)
  delay.delayTime.value = 0.17
  const feedback = ac.createGain()
  feedback.gain.value = 0.18
  const fbFilter = ac.createBiquadFilter()
  fbFilter.type = 'lowpass'
  fbFilter.frequency.value = 1500
  const wetLevel = ac.createGain()
  wetLevel.gain.value = 0.12
  wet.connect(delay)
  delay.connect(fbFilter).connect(feedback).connect(delay)
  delay.connect(wetLevel).connect(comp)

  return { ac, master, out: { dry: comp, wet }, sink: '' }
}

async function getEngine(): Promise<Engine> {
  engine ??= createEngine()
  if (engine.ac.state === 'suspended') await engine.ac.resume()
  const sink = settingsStore.get().audioOutputId
  const withSink = engine.ac as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  if (sink !== engine.sink && withSink.setSinkId) {
    await withSink.setSinkId(sink).catch(() => undefined)
    engine.sink = sink
  }
  return engine
}

export async function playSound(name: SoundName, opts: { force?: boolean } = {}) {
  const { sounds, soundVolume } = settingsStore.get()
  if ((!sounds && !opts.force) || soundVolume <= 0) return
  const e = await getEngine()
  e.master.gain.setValueAtTime(soundVolume * 1.1, e.ac.currentTime)
  ;(SOUNDS[name] as Recipe)(e.ac, e.out, e.ac.currentTime + 0.01)
}
