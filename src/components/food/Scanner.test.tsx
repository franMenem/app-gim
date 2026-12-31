import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readCode } from '../../lib/barcodeReader'
import { Scanner } from './Scanner'

vi.mock('../../lib/barcodeReader', () => ({ loadReader: vi.fn(), readCode: vi.fn() }))

const read = vi.mocked(readCode)
const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>()
const drawImage = vi.fn()
const onRead = vi.fn()
const onFailure = vi.fn()

/** A fake camera with a single track. */
function camera() {
  const track = Object.assign(new EventTarget(), { stop: vi.fn() })
  return { track, stream: { getTracks: () => [track] } as unknown as MediaStream }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

let hidden = false
async function setHidden(value: boolean) {
  hidden = value
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function open() {
  const view = render(<Scanner onRead={onRead} onFailure={onFailure} />)
  await wait(0)
  return view
}
const readings = (...texts: (string | undefined)[]) => texts.forEach((text) => read.mockResolvedValueOnce(text))

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1920)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(1080)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    { drawImage, getImageData: () => ({}) as ImageData } as unknown as CanvasRenderingContext2D as never)
  read.mockResolvedValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('camera', () => {
  test('asks for the rear camera without audio and the video is playsinline', async () => {
    const { stream } = camera()
    getUserMedia.mockResolvedValue(stream)
    const { container } = await open()
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false,
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } })
    const video = container.querySelector('video')!
    expect(video.hasAttribute('playsinline')).toBe(true)
    expect(video.autoplay).toBe(true)
    expect(video.muted).toBe(true)
    expect(video.srcObject).toBe(stream)
  })

  test.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'unavailable'],
    ['NotReadableError', 'unavailable'],
  ])('%s → %s', async (name, failure) => {
    getUserMedia.mockRejectedValue(new DOMException('no', name))
    await open()
    expect(onFailure.mock.calls).toEqual([[failure]])
  })

  test('without mediaDevices there is no camera', async () => {
    vi.stubGlobal('navigator', {})
    await open()
    expect(onFailure.mock.calls).toEqual([['unavailable']])
  })

  test('track ended', async () => {
    const { stream, track } = camera()
    getUserMedia.mockResolvedValue(stream)
    await open()
    await act(async () => { track.dispatchEvent(new Event('ended')) })
    expect(onFailure.mock.calls).toEqual([['unavailable']])
  })

  test('on unmount it stops the tracks', async () => {
    const { stream, track } = camera()
    getUserMedia.mockResolvedValue(stream)
    const view = await open()
    expect(track.stop).not.toHaveBeenCalled()
    view.unmount()
    expect(track.stop).toHaveBeenCalled()
  })

  test('unmounted before the permission, it stops the tracks when they arrive', async () => {
    const { stream, track } = camera()
    const asked = deferred<MediaStream>()
    getUserMedia.mockReturnValue(asked.promise)
    const view = await open()
    view.unmount()
    await act(async () => asked.resolve(stream))
    expect(track.stop).toHaveBeenCalled()
  })

  test('hidden stops, visible asks again', async () => {
    const first = camera()
    const second = camera()
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream)
    await open()
    await setHidden(true)
    expect(first.track.stop).toHaveBeenCalled()
    await setHidden(false)
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(second.track.stop).not.toHaveBeenCalled()
  })

  test('hidden and visible before the first request resolves: only one is left alive', async () => {
    const first = camera()
    const second = camera()
    const asked = [deferred<MediaStream>(), deferred<MediaStream>()]
    getUserMedia.mockReturnValueOnce(asked[0].promise).mockReturnValueOnce(asked[1].promise)
    await open()
    await setHidden(true)
    await setHidden(false)
    await act(async () => asked[1].resolve(second.stream))
    await act(async () => asked[0].resolve(first.stream))
    expect(first.track.stop).toHaveBeenCalled()
    expect(second.track.stop).not.toHaveBeenCalled()
  })
})

describe('reading', () => {
  beforeEach(() => getUserMedia.mockResolvedValue(camera().stream))

  test('analyzes the central box of what is seen', async () => {
    const { container } = await open()
    await wait(200)
    expect(drawImage).toHaveBeenCalledWith(container.querySelector('video'), 384, 324, 1152, 432, 0, 0, 1152, 432)
  })

  test('the frame is 4:3 even without an image, and the video fills it without distortion', async () => {
    const { container } = await open()
    const video = container.querySelector('video')!
    expect(video.parentElement).toHaveClass('aspect-[4/3]', 'w-full')
    expect(video).toHaveClass('absolute', 'h-full', 'w-full', 'object-cover')
  })

  test('A, B, B: notifies once, with B, and reads no more', async () => {
    readings('A', 'B', 'B', 'B', 'B')
    await open()
    await wait(2000)
    expect(onRead.mock.calls).toEqual([['B']])
    expect(read).toHaveBeenCalledTimes(3)
  })

  test('a frame without a reading does not reset the count', async () => {
    readings('A', undefined, 'A')
    await open()
    await wait(600)
    expect(onRead.mock.calls).toEqual([['A']])
  })

  test('a different reading does', async () => {
    readings('A', 'B', 'A')
    await open()
    await wait(1000)
    expect(onRead).not.toHaveBeenCalled()
  })

  test('if readCode fails, it keeps reading', async () => {
    read.mockRejectedValueOnce(new Error('broken frame'))
    readings('A', 'A')
    await open()
    await wait(600)
    expect(onRead.mock.calls).toEqual([['A']])
  })

  test('does not start another reading with one unfinished, and the next one goes out 200 ms later', async () => {
    const slow = deferred<string | undefined>()
    read.mockReturnValueOnce(slow.promise)
    await open()
    await wait(2000)
    expect(read).toHaveBeenCalledTimes(1)
    await act(async () => slow.resolve(undefined))
    await wait(199)
    expect(read).toHaveBeenCalledTimes(1)
    await wait(1)
    expect(read).toHaveBeenCalledTimes(2)
  })
})
