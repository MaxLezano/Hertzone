/** Teclas virtuales de Windows (VK) para "pulsar para hablar" y sus nombres en pantalla. */
export const DEFAULT_PTT_KEY = 0x56 // V

const NAMES: Record<number, string> = {
  0x01: 'Clic izquierdo',
  0x02: 'Clic derecho',
  0x04: 'Botón central del mouse',
  0x05: 'Botón lateral 1 del mouse',
  0x06: 'Botón lateral 2 del mouse',
  0x08: 'Retroceso',
  0x09: 'Tab',
  0x0d: 'Enter',
  0x10: 'Shift',
  0x11: 'Ctrl',
  0x12: 'Alt',
  0x13: 'Pausa',
  0x14: 'Bloq Mayús',
  0x20: 'Espacio',
  0x21: 'Re Pág',
  0x22: 'Av Pág',
  0x23: 'Fin',
  0x24: 'Inicio',
  0x25: 'Flecha izquierda',
  0x26: 'Flecha arriba',
  0x27: 'Flecha derecha',
  0x28: 'Flecha abajo',
  0x2d: 'Insert',
  0x2e: 'Supr',
  0xc0: 'Ñ'
}

export function pttKeyName(vk: number): string {
  if (NAMES[vk]) return NAMES[vk]
  if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a)) return String.fromCharCode(vk)
  if (vk >= 0x60 && vk <= 0x69) return `${vk - 0x60} del teclado numérico`
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`
  return `Tecla ${vk}`
}

/** Equivalencia aproximada para la tecla dentro de la ventana cuando no está el componente global. */
export function matchesKeyboardEvent(vk: number, e: KeyboardEvent): boolean {
  return e.keyCode === vk
}
