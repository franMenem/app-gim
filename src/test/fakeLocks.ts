/**
 * A test `navigator.locks` (jsdom has none): exclusive turns go one at a time and shared ones are granted
 * right away. Whatever is requested from the test acts as another tab. How it differs from the real Web Locks: it
 * ignores `signal` (the wait is not cut off) and a shared request does not wait for an earlier exclusive one of the
 * same name.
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
