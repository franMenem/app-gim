/** Un `PhoneReminders` de mentira para las pantallas: el estado se cambia a mano y las acciones son espías. */
import { vi } from 'vitest'
import type { PhoneReminders, PhoneState } from '../data/reminders/phone'

export function fakePhone(initial: Partial<PhoneState> = {}) {
  let state: PhoneState = { status: 'off', busy: false, hasKey: true, noticeHidden: false, wasOn: false, ...initial }
  const listeners = new Set<() => void>()
  const set = (patch: Partial<PhoneState>) => {
    state = { ...state, ...patch }
    listeners.forEach(listener => listener())
  }
  const phone = {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getState: () => state,
    loadKey: vi.fn(async () => undefined),
    enable: vi.fn(async () => undefined),
    disable: vi.fn(async () => undefined),
    sendTest: vi.fn(async () => true),
    hideNotice: vi.fn(() => set({ noticeHidden: true })),
    start: () => () => undefined,
    check: async () => undefined,
    leave: async () => undefined,
    accessRenewed: () => undefined,
    accessDenied: async () => undefined,
  } satisfies PhoneReminders
  return { phone, set }
}
