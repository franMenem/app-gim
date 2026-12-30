/** La cámara buscando un código. Montado es cámara prendida: para cortarla, se desmonta. */
import { useEffect, useRef } from 'react'
import { readCode } from '../../lib/barcodeReader'

export type CameraFailure = 'denied' | 'unavailable'

const CAMERA: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
}

/** El recuadro, en proporción al video: es lo que se ve y lo que se lee. */
const BOX = { width: 0.8, height: 0.4 }
const PAUSE_MS = 200

const failureOf = (error: unknown): CameraFailure => {
  const name = (error as { name?: string } | undefined)?.name
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable'
}

/** El recuadro del cuadro actual; `undefined` si todavía no hay imagen. */
function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData | undefined {
  const { videoWidth, videoHeight } = video
  const width = Math.round(videoWidth * BOX.width)
  const height = Math.round(videoHeight * BOX.height)
  if (width === 0 || height === 0) return undefined
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return undefined
  context.drawImage(video, Math.round((videoWidth - width) / 2), Math.round((videoHeight - height) / 2), width, height,
    0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

export function Scanner(props: { onRead(text: string): void; onFailure(failure: CameraFailure): void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const callbacks = useRef(props)
  useEffect(() => { callbacks.current = props })

  useEffect(() => {
    const video = videoRef.current!
    const canvas = document.createElement('canvas')
    let request = 0 // cada pedido de cámara lleva un número: solo vale el último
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

    /** `last` es la última lectura: el código vale cuando se repite. Un cuadro sin lectura no la borra. */
    function scan(mine: number, last?: string) {
      timer = window.setTimeout(async () => {
        let text: string | undefined
        try {
          const frame = grab(video, canvas)
          text = frame && (await readCode(frame))
        } catch {
          // un cuadro que no se puede leer no importa: se prueba con el siguiente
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
        // el permiso puede llegar cuando la pantalla ya se fue o la app quedó atrás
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

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted autoPlay className="block w-full" />
      <div aria-hidden className="absolute left-[10%] top-[30%] h-[40%] w-[80%] rounded-lg border-2 border-white" />
    </div>
  )
}
