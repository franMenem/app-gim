/**
 * El servidor de cuentas en memoria, para las pruebas: varias cuentas, cada una con su `createFakeServer()`, y la
 * cookie de cada dispositivo. Imita `server/accounts/routes.py` y `server/auth.py` en lo que la app nota: un pedido
 * privado cuyo `X-Account` no es el de la cookie (o con una versión de sesión vieja) da 401 sin tocarla, y la cookie
 * la ponen solo entrar, sincronizar y cambiar la contraseña. Los pedidos pasan por los clientes reales.
 * No imita: de las reglas de contraseña solo está el mínimo (faltan las comunes, la igual al usuario y el máximo de
 * 128), y no hay límite de intentos (429).
 */
import { createSyncApi, ApiError } from '../sync/client'
import { createFakeServer, type Fault, type FakeServer } from '../sync/fakeServer'
import type { Post } from '../sync/http'
import type { SyncRequest } from '../sync/protocol'
import { createAccountsApi } from './client'
import type { Account } from './device'

type FakeAccount = { account: Account; password: string; version: number; disabled: boolean; server: FakeServer }
type Cookie = { id: string; version: number } | undefined
type Reply = { status: number; body?: unknown; cookie?: { value: Cookie } }

const fail = (status: number, code: string, message: string): Reply => ({ status, body: { code, message } })
const noAccess = () => fail(401, 'no_access', 'Poné tu contraseña para seguir sincronizando.')

export function createFakeCloud() {
  const byId = new Map<string, FakeAccount>()
  let made = 0

  function add(username: string, password: string, { isOwner = false } = {}): Account {
    const id = `cuenta-${username}${++made > 1 ? `-${made}` : ''}`
    const account = { id, username, isOwner }
    byId.set(id, { account, password, version: 1, disabled: false, server: createFakeServer() })
    return account
  }

  const find = (username: string) => [...byId.values()].find(a => a.account.username === username.trim().toLowerCase())

  function get(id: string): FakeAccount {
    const found = byId.get(id)
    if (!found) throw new Error(`no existe la cuenta ${id}`)
    return found
  }

  function handle(cookie: Cookie, header: string | undefined, path: string, body: unknown): Reply {
    if (path === '/api/login') {
      const { username, password } = body as { username: string; password: string }
      const found = find(username)
      if (!found || found.password !== password) return fail(401, 'bad_credentials', 'Usuario o contraseña incorrectos.')
      if (found.disabled) return fail(403, 'disabled', 'Esta cuenta está suspendida. Hablá con quien te invitó.')
      return { status: 200, body: { account: found.account }, cookie: { value: { id: found.account.id, version: found.version } } }
    }
    const found = cookie && header === cookie.id ? byId.get(cookie.id) : undefined
    if (!found || found.disabled || found.version !== cookie!.version) return noAccess()
    if (path === '/api/logout') return { status: 204, cookie: { value: undefined } }
    if (path === '/api/password') {
      const { current, next } = body as { current: string; next: string }
      if (current !== found.password) return fail(401, 'bad_credentials', 'La contraseña actual no es correcta.')
      if (next.length < 10) return fail(422, 'weak', 'La contraseña tiene que tener 10 caracteres o más.')
      found.password = next
      found.version++
      return { status: 204, cookie: { value: { id: found.account.id, version: found.version } } }
    }
    if (path === '/api/sync') {
      try {
        return { status: 200, body: found.server.handle(body as SyncRequest), cookie: { value: cookie } }
      } catch (error) {
        const update = error instanceof ApiError && error.kind === 'update_required'
        return update ? fail(409, 'update_required', 'Hay una versión nueva.') : fail(500, 'server_error', 'Algo falló.')
      }
    }
    return fail(404, 'not_found', 'Esa ruta no existe.')
  }

  return {
    add,
    account: get,
    server: (id: string) => get(id).server,
    /** La cuenta se borró y se volvió a crear: mismo usuario y contraseña, otro id y nada guardado. */
    recreate(id: string): Account {
      const old = get(id)
      byId.delete(id)
      return add(old.account.username, old.password, { isOwner: old.account.isOwner })
    },

    /** Un dispositivo: su cookie y su señal. */
    device() {
      const device = {
        cookie: undefined as Cookie,
        online: true,
        /** Los próximos pedidos fallan así, en orden: antes de llegar al servidor o sin que llegue la respuesta. */
        faults: [] as Array<Fault | undefined>,
        /** Los pedidos que salieron, en orden. */
        requests: [] as Array<{ path: string; account?: string }>,
        beforeServer: undefined as ((path: string) => unknown) | undefined,
        afterServer: undefined as ((path: string) => unknown) | undefined,

        /** Los pedidos de una página abierta en la base de `accountId`: esa cuenta va en `X-Account`. */
        page(accountId?: string) {
          const post: Post = async (path, body, { account = accountId } = {}) => {
            device.requests.push({ path, account })
            const sent = body === undefined ? undefined : (JSON.parse(JSON.stringify(body)) as unknown)
            const fault = device.faults.shift()
            await device.beforeServer?.(path)
            if (!device.online || fault === 'before') throw new ApiError('offline')
            const reply = handle(device.cookie, account, path, sent)
            await device.afterServer?.(path)
            // sin respuesta tampoco llega la cookie
            if (fault === 'after') throw new ApiError('offline')
            if (reply.cookie) device.cookie = reply.cookie.value
            return { status: reply.status, text: reply.body === undefined ? '' : JSON.stringify(reply.body) }
          }
          return { accounts: createAccountsApi(post), api: createSyncApi(post) }
        },
      }
      return device
    },
  }
}

export type FakeCloud = ReturnType<typeof createFakeCloud>
export type FakeDevice = ReturnType<FakeCloud['device']>
