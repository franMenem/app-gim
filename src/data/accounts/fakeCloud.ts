/**
 * The in-memory account server, for the tests: several accounts, each with its `createFakeServer()`, and each
 * device's cookie. It imitates `server/accounts/routes.py` and `server/auth.py` in what the app notices: a private
 * request whose `X-Account` is not the cookie's (or with an old session version) gives 401 without touching it, and the
 * cookie is set only by signing in, syncing and changing the password. Links and "Personas" respond like
 * `accounts/links.py`. Requests go through the real clients.
 * It does not imitate: of the password rules only the minimum is there (missing are the common ones, the one equal
 * to the username and the maximum of 128), links do not expire by themselves and there is no attempt limit (429).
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
type LinkKind = 'owner' | 'invite' | 'reset'

const fail = (status: number, code: string, message: string): Reply => ({ status, body: { code, message } })
const noAccess = () => fail(401, 'no_access', 'Poné tu contraseña para seguir sincronizando.')
const gone = () => fail(410, 'link_gone', 'Este link ya no sirve. Pedí uno nuevo.')
const weakPassword = () => fail(422, 'weak', 'La contraseña tiene que tener 10 caracteres o más.')
const BAD_USERNAME = 'El usuario tiene que tener de 3 a 30 caracteres: letras sin acento, números, punto, guion o guion bajo.'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'

export function createFakeCloud() {
  const byId = new Map<string, FakeAccount>()
  let made = 0
  /** The unused links, by token. */
  const links = new Map<string, { kind: LinkKind; accountId?: string }>()
  let linked = 0

  function add(username: string, password: string, { isOwner = false } = {}): Account {
    const id = `cuenta-${username}${++made > 1 ? `-${made}` : ''}`
    const account = { id, username, isOwner }
    byId.set(id, { account, password, version: 1, disabled: false, server: createFakeServer() })
    return account
  }

  const find = (username: string) =>
    [...byId.values()].find(a => a.account.username.toLowerCase() === username.trim().toLowerCase())

  function get(id: string): FakeAccount {
    const found = byId.get(id)
    if (!found) throw new Error(`no existe la cuenta ${id}`)
    return found
  }

  const cancel = (kind: LinkKind, accountId?: string) => {
    for (const [token, link] of links) if (link.kind === kind && link.accountId === accountId) links.delete(token)
  }

  /** A new link; an `owner` or a `reset` one voids the previous one. */
  function link(kind: LinkKind, accountId?: string): string {
    if (kind !== 'invite') cancel(kind, accountId)
    const token = `token-${kind}-${++linked}`
    links.set(token, { kind, accountId })
    return token
  }

  function usable(token: string) {
    const found = links.get(token)
    const taken = found?.kind === 'owner' && [...byId.values()].some(a => a.account.isOwner)
    return taken ? undefined : found
  }

  function useLink({ token, username, password }: { token: string; username?: string; password: string }): Reply {
    const found = usable(token)
    if (!found) return gone()
    const target = found.accountId ? get(found.accountId) : undefined
    const name = (target ? target.account.username : (username ?? '')).trim()
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(name)) return fail(422, 'weak', BAD_USERNAME)
    if (password.length < 10) return weakPassword()
    if (target) {
      target.password = password
      target.version++
    } else {
      if (find(name)) return fail(409, 'username_taken', 'Ese usuario ya existe. Elegí otro.')
      add(name, password, { isOwner: found.kind === 'owner' })
    }
    links.delete(token)
    return { status: 204 }
  }

  /** The owner account's stuff. */
  function people(me: FakeAccount, path: string, body: unknown): Reply {
    if (!me.account.isOwner) return fail(403, 'not_owner', 'Solo la cuenta dueña puede hacer esto.')
    if (path === '/api/people') {
      const sorted = [...byId.values()].sort((a, b) =>
        Number(b.account.isOwner) - Number(a.account.isOwner) || a.account.username.localeCompare(b.account.username))
      const pendingInvites = [...links.values()].filter(l => l.kind === 'invite').length
      return { status: 200, body: { people: sorted.map(a => ({ ...a.account, disabled: a.disabled })), pendingInvites } }
    }
    if (path === '/api/people/invite') return { status: 200, body: { token: link('invite'), expiresAt: EXPIRES_AT } }
    if (path === '/api/people/cancel-invites') {
      cancel('invite')
      return { status: 204 }
    }
    const [, id, action] = /^\/api\/people\/([^/]+)\/(reset|access)$/.exec(path) ?? []
    const other = id === undefined ? undefined : byId.get(decodeURIComponent(id))
    if (!other) return fail(404, 'not_found', 'Esa cuenta no existe.')
    if (action === 'reset') {
      if (other.account.isOwner) return fail(422, 'is_owner', 'La contraseña de la cuenta dueña se recupera con el comando `reset-link`.')
      return { status: 200, body: { token: link('reset', other.account.id), expiresAt: EXPIRES_AT } }
    }
    if (other.account.isOwner) return fail(422, 'is_owner', 'La cuenta dueña no se puede suspender.')
    other.disabled = !(body as { enabled: boolean }).enabled
    return { status: 204 }
  }

  function handle(cookie: Cookie, header: string | undefined, path: string, body: unknown): Reply {
    if (path === '/api/login') {
      const { username, password } = body as { username: string; password: string }
      const found = find(username)
      if (!found || found.password !== password) return fail(401, 'bad_credentials', 'Usuario o contraseña incorrectos.')
      if (found.disabled) return fail(403, 'disabled', 'Esta cuenta está suspendida. Hablá con quien te invitó.')
      return { status: 200, body: { account: found.account }, cookie: { value: { id: found.account.id, version: found.version } } }
    }
    // links neither ask for a session nor touch it
    if (path === '/api/links/check') {
      const link = usable((body as { token: string }).token)
      if (!link) return gone()
      const username = link.accountId ? get(link.accountId).account.username : undefined
      return { status: 200, body: { kind: link.kind, ...(username ? { username } : {}) } }
    }
    if (path === '/api/links/use') return useLink(body as Parameters<typeof useLink>[0])
    const found = cookie && header === cookie.id ? byId.get(cookie.id) : undefined
    if (!found || found.disabled || found.version !== cookie!.version) return noAccess()
    if (path === '/api/logout') return { status: 204, cookie: { value: undefined } }
    if (path === '/api/password') {
      const { current, next } = body as { current: string; next: string }
      if (current !== found.password) return fail(401, 'bad_credentials', 'La contraseña actual no es correcta.')
      if (next.length < 10) return weakPassword()
      cancel('reset', found.account.id)
      found.password = next
      found.version++
      return { status: 204, cookie: { value: { id: found.account.id, version: found.version } } }
    }
    if (path === '/api/people' || path.startsWith('/api/people/')) return people(found, path, body)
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
    find,
    link,
    server: (id: string) => get(id).server,
    /** The account was deleted and created again: same username and password, another id and nothing saved. */
    recreate(id: string): Account {
      const old = get(id)
      byId.delete(id)
      // as on the server, the deleted account's links go with it
      for (const [token, link] of links) if (link.accountId === id) links.delete(token)
      return add(old.account.username, old.password, { isOwner: old.account.isOwner })
    },

    /** A device: its cookie and its connection. */
    device() {
      const device = {
        cookie: undefined as Cookie,
        online: true,
        /** The next requests fail like this, in order: before reaching the server or without the response arriving. */
        faults: [] as Array<Fault | undefined>,
        /** The requests that went out, in order. */
        requests: [] as Array<{ path: string; account?: string }>,
        beforeServer: undefined as ((path: string) => unknown) | undefined,
        afterServer: undefined as ((path: string) => unknown) | undefined,

        /** The requests of a page open on `accountId`'s database: that account goes in `X-Account`. */
        page(accountId?: string) {
          const post: Post = async (path, body, { account = accountId } = {}) => {
            device.requests.push({ path, account })
            const sent = body === undefined ? undefined : (JSON.parse(JSON.stringify(body)) as unknown)
            const fault = device.faults.shift()
            await device.beforeServer?.(path)
            if (!device.online || fault === 'before') throw new ApiError('offline')
            const reply = handle(device.cookie, account, path, sent)
            await device.afterServer?.(path)
            // with no response the cookie does not arrive either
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
