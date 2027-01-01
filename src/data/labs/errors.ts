import type { SyncOutcome } from '../sync/protocol'

/** The lab report being edited is gone: it was deleted, maybe on another device. It is not brought back. */
export class LabGoneError extends Error {
  constructor() {
    super('El análisis ya no está')
    this.name = 'LabGoneError'
  }
}

/** It changed since the edit began: saving would overwrite that change. */
export class LabChangedError extends Error {
  constructor() {
    super('El análisis cambió mientras se editaba')
    this.name = 'LabChangedError'
  }
}

/** "Borrar todos" needs to sync first, and it did not work. */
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
