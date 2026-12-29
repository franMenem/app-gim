import { Dexie } from 'dexie'
import { useLiveQuery as useDexieLiveQuery } from 'dexie-react-hooks'

/*
 * El `liveQuery` de Dexie 4.0.11 empieza a escuchar los cambios recién cuando terminó la primera lectura. Lo que se
 * guarde mientras tanto (la sincronización, al abrir la app) no la repite, y la pantalla queda vieja hasta recargar.
 * Acá se cuentan las escrituras desde que carga la página y, si hubo alguna durante esa primera lectura, se vuelve a
 * leer. De ahí en más escucha Dexie.
 */
let writes = 0
Dexie.on('storagemutated', () => void writes++)

export function useLiveQuery<T>(querier: () => T | Promise<T>, deps: unknown[]): T | undefined {
  let runs = 0
  let listening = false
  return useDexieLiveQuery(async () => {
    const run = ++runs
    for (;;) {
      const before = writes
      const result = await querier()
      if (!listening && writes !== before) continue
      // una lectura que Dexie ya reemplazó por otra no cuenta: su resultado se descarta y todavía no escucha
      if (run === runs) listening = true
      return result
    }
  }, deps)
}
