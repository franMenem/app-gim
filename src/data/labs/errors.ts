import type { SyncOutcome } from '../sync/protocol'

/** El análisis que se editaba ya no está: se borró, quizás en otro dispositivo. No se revive. */
export class LabGoneError extends Error {
  constructor() {
    super('El análisis ya no está')
    this.name = 'LabGoneError'
  }
}

/** Cambió desde que empezó la edición: guardar pisaría ese cambio. */
export class LabChangedError extends Error {
  constructor() {
    super('El análisis cambió mientras se editaba')
    this.name = 'LabChangedError'
  }
}

/** "Borrar todos" necesita sincronizar antes, y no salió. */
export class LabRemoveAllError extends Error {
  constructor(readonly outcome: Exclude<SyncOutcome, 'ok' | 'not_connected'>) {
    super(
      outcome === 'offline'
        ? 'Para borrar todos tus análisis hace falta señal. No se borró nada.'
        : 'No se pudo sincronizar antes de borrar. No se borró nada.',
    )
    this.name = 'LabRemoveAllError'
  }
}
