/**
 * Un `navigator.locks` de prueba (jsdom no trae): los turnos exclusivos van de a uno y los compartidos se dan
 * enseguida. Lo que se pida desde la prueba hace de otra pestaña. En qué difiere de los Web Locks reales: ignora
 * `signal` (la espera no se corta) y un pedido compartido no espera a un exclusivo anterior del mismo nombre.
 */
export function installFakeLocks(): () => void {
  const held: Array<{ name: string }> = []
  const tails = new Map<string, Promise<unknown>>()
  const request = (name: string, ...args: unknown[]) => {
    const run = args[args.length - 1] as () => unknown
    const shared = args.length > 1 && (args[0] as LockOptions).mode === 'shared'
    const result = (shared ? Promise.resolve() : (tails.get(name) ?? Promise.resolve())).then(async () => {
      const lock = { name }
      held.push(lock)
      try {
        return await run()
      } finally {
        held.splice(held.indexOf(lock), 1)
      }
    })
    if (!shared) tails.set(name, result.catch(() => undefined))
    return result
  }
  const query = async () => ({ held: [...held], pending: [] })
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request, query } })
  return () => void Reflect.deleteProperty(navigator, 'locks')
}
