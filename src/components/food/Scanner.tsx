/** The camera looking for a code. Mounted means camera on: to cut it off, it is unmounted. */
import { useEffect, useRef } from 'react'
import { readCode } from '../../lib/barcodeReader'
import { scanCrop } from '../../lib/scanCrop'

export type CameraFailure = 'denied' | 'unavailable'

const CAMERA: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
}

const PAUSE_MS = 200

const failureOf = (error: unknown): CameraFailure => {
  const name = (error as { name?: string } | undefined)?.name
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable'
}

/** The framed region of the current video frame; `undefined` if there is no image yet. */
function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData | undefined {
  const crop = scanCrop(video.videoWidth, video.videoHeight)
  if (!crop) return undefined
  const { x, y, width, height } = crop
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return undefined
  context.drawImage(video, x, y, width, height, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

export function Scanner(props: { onRead(text: string): void; onFailure(failure: CameraFailure): void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const callbacks = useRef(props)
  useEffect(() => { callbacks.current = props })

  useEffect(() => {
    const video = videoRef.current!
    const canvas = document.createElement('canvas')
    let request = 0 // each camera request carries a number: only the last one counts
    let stream: MediaStream | undefined
    let timer: number | undefined
    let done = false

    function stop() {
      request++
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      stream = undefined
      video.srcObject = null
    }

    function fail(failure: CameraFailure) {
      done = true
      stop()
      callbacks.current.onFailure(failure)
    }

    /** `last` is the last reading: the code counts when it repeats. A frame without a reading does not erase it. */
    function scan(mine: number, last?: string) {
      timer = window.setTimeout(async () => {
        let text: string | undefined
        try {
          const frame = grab(video, canvas)
          text = frame && (await readCode(frame))
        } catch {
          // a frame that cannot be read does not matter: the next one is tried
        }
        if (mine !== request) return
        if (text !== undefined && text === last) {
          done = true
          callbacks.current.onRead(text)
          return
        }
        scan(mine, text ?? last)
      }, PAUSE_MS)
    }

    async function start() {
      if (done || document.hidden) return
      stop()
      const mine = request
      if (!navigator.mediaDevices?.getUserMedia) return fail('unavailable')
      try {
        const asked = await navigator.mediaDevices.getUserMedia(CAMERA)
        // the permission may arrive when the screen is already gone or the app was left behind
        if (mine !== request) return asked.getTracks().forEach((track) => track.stop())
        stream = asked
        asked.getTracks().forEach((track) =>
          track.addEventListener('ended', () => { if (mine === request) fail('unavailable') }))
        video.srcObject = asked
        await video.play()
        if (mine === request) scan(mine)
      } catch (error) {
        if (mine === request) fail(failureOf(error))
      }
    }

    const onVisibility = () => { if (document.hidden) stop(); else void start() }
    document.addEventListener('visibilitychange', onVisibility)
    void start()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [])

  // the height comes from the width and not from the image: held upright, the iPhone sends vertical video
  return (
    <div className="relative aspect-[4/3] w-full flex-none overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-cover" />
      {/* the same proportions as `BOX` */}
      <div aria-hidden className="absolute left-[10%] top-[30%] h-[40%] w-[80%] rounded-lg border-2 border-white" />
    </div>
  )
}
