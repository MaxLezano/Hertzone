import {
  AudioLines, BookOpen, Code, Coffee, Film, Gamepad2, Hash, Headphones, Image, Link, Megaphone, MessageSquare, Mic, Moon, Music, Pin,
  Presentation, Radio, Swords, Trophy, Users, Waves,
  type LucideIcon
} from 'lucide-react'

export type ChannelKind = 'charla' | 'juego' | 'afk' | 'escenario'
export type ChannelColor = 'amber' | 'teal' | 'violet' | 'rose' | 'sky' | 'lime' | 'slate' | 'sand'
export type ChannelType = 'voz' | 'texto'
export type VoiceMode = 'abierto' | 'ptt' | 'escucha' | 'silencio'

/** Reglas extra de un canal (se aplican en el servidor al dar el token de LiveKit). */
export type ChannelRules = {
  join_muted: boolean; quiet: boolean; allow_camera: boolean; allow_screen: boolean; allow_music: boolean
  /** El canal de voz tiene su propio chat (nunca en silencio total). */
  allow_chat: boolean
}

export const ICONS: Record<string, LucideIcon> = {
  'audio-lines': AudioLines, mic: Mic, 'gamepad-2': Gamepad2, swords: Swords, music: Music, headphones: Headphones,
  radio: Radio, coffee: Coffee, moon: Moon, presentation: Presentation, code: Code, film: Film,
  'book-open': BookOpen, trophy: Trophy, users: Users, waves: Waves,
  hash: Hash, 'message-square': MessageSquare, megaphone: Megaphone, image: Image, link: Link, pin: Pin
}

export const COLORS: Record<ChannelColor, { name: string; hex: string }> = {
  amber: { name: 'Ámbar', hex: '#FFB547' },
  teal: { name: 'Turquesa', hex: '#2EC4B6' },
  violet: { name: 'Violeta', hex: '#9B7BFF' },
  rose: { name: 'Rosa', hex: '#FF5E7E' },
  sky: { name: 'Cielo', hex: '#4EA8FF' },
  lime: { name: 'Lima', hex: '#9BD83A' },
  slate: { name: 'Pizarra', hex: '#8A94A1' },
  sand: { name: 'Arena', hex: '#D9B98C' }
}

const OPEN: ChannelRules = { join_muted: false, quiet: false, allow_camera: true, allow_screen: true, allow_music: false, allow_chat: true }

export const KINDS: Record<ChannelKind, { name: string; hint: string; icon: string; color: ChannelColor; mode: VoiceMode; rules: ChannelRules }> = {
  charla: { name: 'Charla', hint: 'Para hablar de todo, micrófono abierto.', icon: 'audio-lines', color: 'amber', mode: 'abierto', rules: OPEN },
  juego: { name: 'Juego', hint: 'Partidas en grupo. Ideal con límite de personas.', icon: 'gamepad-2', color: 'sky', mode: 'abierto', rules: OPEN },
  afk: {
    name: 'AFK', hint: 'Silencio total: nadie habla ni se escucha nada.', icon: 'moon', color: 'slate', mode: 'silencio',
    rules: { join_muted: true, quiet: true, allow_camera: false, allow_screen: false, allow_music: false, allow_chat: false }
  },
  escenario: {
    name: 'Escenario', hint: 'Hablan dueño, admins y moderadores; el resto escucha.', icon: 'presentation', color: 'rose', mode: 'escucha',
    rules: { ...OPEN, join_muted: true }
  }
}

/** Clase de un canal de voz; una que ya no existe (como la vieja "música") se ve como charla. */
export const kindOf = (kind: string) => KINDS[kind as ChannelKind] ?? KINDS.charla

export const VOICE_MODES: Record<VoiceMode, string> = {
  abierto: 'Abierto',
  ptt: 'Pulsar para hablar',
  escucha: 'Sólo escuchar',
  silencio: 'Silencio total'
}

export const VOICE_MODE_HINTS: Record<VoiceMode, string> = {
  abierto: 'Todos pueden hablar libremente.',
  ptt: 'Para hablar hay que mantener apretada la tecla elegida en Ajustes > Atajos (V si no la cambiaste) o el botón de la barra inferior.',
  escucha: 'Hablan dueño, admins y moderadores; el resto escucha.',
  silencio: 'Nadie habla y no se escucha nada. Ideal para quedar AFK.'
}

export const channelNumber = (index: number) => `CH ${String(index + 1).padStart(2, '0')}`
