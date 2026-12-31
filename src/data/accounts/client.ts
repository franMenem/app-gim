/** The account requests. The server writes the error messages (see `server/accounts/routes.py`). */
import { ApiError, isObject } from '../sync/client'
import type { Post } from '../sync/http'
import type { Account } from './device'

const OFFLINE = 'Sin conexión. Entrá cuando tengas señal.'
const SERVER_DOWN = 'El servidor no respondió. Probá de nuevo.'

export class AccountError extends Error {
  constructor(readonly code: string, readonly text: string) {
    super(text)
    this.name = 'AccountError'
  }
}

type Link = { token: string; expiresAt: string }
export type LinkInfo = { kind: 'owner' | 'invite' | 'reset'; username?: string }
export type People = { people: Array<Account & { disabled: boolean }>; pendingInvites: number }

export interface AccountsApi {
  login(username: string, password: string): Promise<Account>
  logout(accountId: string): Promise<void>
  changePassword(current: string, next: string): Promise<void>
  checkLink(token: string): Promise<LinkInfo>
  useLink(token: string, data: { username?: string; password: string }): Promise<void>
  people(): Promise<People>
  invite(): Promise<Link>
  cancelInvites(): Promise<void>
  resetLink(accountId: string): Promise<Link>
  setAccess(accountId: string, enabled: boolean): Promise<void>
}

const isAccount = (v: unknown): v is Account =>
  isObject(v) && typeof v.id === 'string' && v.id !== '' && typeof v.username === 'string' && typeof v.isOwner === 'boolean'
const isLink = (v: unknown): v is Link => isObject(v) && typeof v.token === 'string' && typeof v.expiresAt === 'string'
const isLinkInfo = (v: unknown): v is LinkInfo =>
  isObject(v) && ['owner', 'invite', 'reset'].includes(v.kind as string)
  && (v.username === undefined || typeof v.username === 'string')
const isPeople = (v: unknown): v is People =>
  isObject(v) && typeof v.pendingInvites === 'number' && Array.isArray(v.people)
  && v.people.every(p => isAccount(p) && typeof (p as Record<string, unknown>).disabled === 'boolean')

const serverDown = () => new AccountError('server_error', SERVER_DOWN)

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The error that corresponds to a response that is not the expected one. */
function errorFor(status: number, text: string): AccountError {
  const body = parse(text)
  if (status < 400 || status >= 500 || !isObject(body) || typeof body.code !== 'string' || typeof body.message !== 'string') {
    return serverDown()
  }
  return new AccountError(body.code, body.message)
}

export function createAccountsApi(post: Post): AccountsApi {
  async function send(...args: Parameters<Post>) {
    try {
      return await post(...args)
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'offline') throw new AccountError('offline', OFFLINE)
      throw error
    }
  }

  /** A 200 with the expected shape; anything else (a wifi portal, for example) is no good. */
  async function ask<T>(valid: (v: unknown) => v is T, ...args: Parameters<Post>): Promise<T> {
    const { status, text } = await send(...args)
    if (status !== 200) throw errorFor(status, text)
    const body = parse(text)
    if (!valid(body)) throw serverDown()
    return body
  }

  /** What only answers 204. */
  async function run(...args: Parameters<Post>): Promise<void> {
    const { status, text } = await send(...args)
    if (status !== 204) throw errorFor(status, text)
  }

  const person = (accountId: string) => `/api/people/${encodeURIComponent(accountId)}`

  return {
    async login(username, password) {
      const isLogin = (v: unknown): v is { account: Account } => isObject(v) && isAccount(v.account)
      const { account } = await ask(isLogin, '/api/login', { username, password })
      return { id: account.id, username: account.username, isOwner: account.isOwner }
    },
    async logout(accountId) {
      const { status, text } = await send('/api/logout', undefined, { account: accountId })
      // without a valid cookie it was already signed out
      if (status !== 204 && status !== 401) throw errorFor(status, text)
    },
    changePassword: (current, next) => run('/api/password', { current, next }),
    checkLink: token => ask(isLinkInfo, '/api/links/check', { token }),
    useLink: (token, data) => run('/api/links/use', { token, ...data }),
    people: () => ask(isPeople, '/api/people', undefined, { method: 'GET' }),
    invite: () => ask(isLink, '/api/people/invite'),
    cancelInvites: () => run('/api/people/cancel-invites'),
    resetLink: accountId => ask(isLink, `${person(accountId)}/reset`),
    setAccess: (accountId, enabled) => run(`${person(accountId)}/access`, { enabled }),
  }
}
