import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { shareOrDownload } from './share'

const file = () => new File(['{"a":1}'], 'respaldo-gimnasio-2026-10-21.json', { type: 'application/json' })
const nav = navigator as unknown as Record<string, unknown>
let createObjectURL: ReturnType<typeof vi.fn>
let revokeObjectURL: ReturnType<typeof vi.fn>
let clicked: HTMLAnchorElement[]

beforeEach(() => {
  vi.useFakeTimers()
  createObjectURL = vi.fn(() => 'blob:fake-url')
  revokeObjectURL = vi.fn()
  Object.assign(URL, { createObjectURL, revokeObjectURL })
  clicked = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this)
  })
})

afterEach(() => {
  delete nav.canShare
  delete nav.share
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('shareOrDownload', () => {
  test('with support for sharing files it uses the share sheet and returns "shared"', async () => {
    const f = file()
    nav.canShare = vi.fn(() => true)
    nav.share = vi.fn(async () => undefined)

    await expect(shareOrDownload(f)).resolves.toBe('shared')

    expect(nav.canShare).toHaveBeenCalledWith({ files: [f] })
    expect(nav.share).toHaveBeenCalledWith(expect.objectContaining({ files: [f] }))
    expect(clicked).toHaveLength(0)
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  test('if the person closes the share sheet it returns "cancelled" and does not download', async () => {
    nav.canShare = vi.fn(() => true)
    nav.share = vi.fn(async () => { throw new DOMException('Share canceled', 'AbortError') })

    await expect(shareOrDownload(file())).resolves.toBe('cancelled')
    expect(clicked).toHaveLength(0)
  })

  test('if sharing fails for another reason (for example the gesture expired) it downloads anyway', async () => {
    nav.canShare = vi.fn(() => true)
    nav.share = vi.fn(async () => { throw new DOMException('no gesture', 'NotAllowedError') })

    await expect(shareOrDownload(file())).resolves.toBe('downloaded')
    expect(clicked).toHaveLength(1)
  })

  test('without canShare it downloads with an <a download> link and releases the URL afterwards', async () => {
    const f = file()
    await expect(shareOrDownload(f)).resolves.toBe('downloaded')

    expect(createObjectURL).toHaveBeenCalledWith(f)
    expect(clicked).toHaveLength(1)
    expect(clicked[0].download).toBe('respaldo-gimnasio-2026-10-21.json')
    expect(clicked[0].getAttribute('href')).toBe('blob:fake-url')
    expect(document.body.contains(clicked[0])).toBe(false)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url')
  })

  test('if canShare says it cannot handle files, it downloads', async () => {
    nav.canShare = vi.fn(() => false)
    nav.share = vi.fn()

    await expect(shareOrDownload(file())).resolves.toBe('downloaded')
    expect(nav.share).not.toHaveBeenCalled()
    expect(clicked).toHaveLength(1)
  })
})
