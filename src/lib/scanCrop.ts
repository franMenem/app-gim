/** El video se muestra en un marco fijo con `object-cover`; el recuadro va en proporción al marco. */
const FRAME_ASPECT = 4 / 3
const BOX = { width: 0.8, height: 0.4 }

export type Crop = { x: number; y: number; width: number; height: number }

/** Lo que se ve dentro del recuadro, en píxeles del video; `undefined` si todavía no hay imagen. */
export function scanCrop(videoWidth: number, videoHeight: number): Crop | undefined {
  // la parte visible, centrada: `object-cover` recorta lo que sobra de un lado
  const visibleWidth = Math.min(videoWidth, videoHeight * FRAME_ASPECT)
  const visibleHeight = Math.min(videoHeight, videoWidth / FRAME_ASPECT)
  const width = Math.round(visibleWidth * BOX.width)
  const height = Math.round(visibleHeight * BOX.height)
  if (width === 0 || height === 0) return undefined
  return { x: Math.round((videoWidth - width) / 2), y: Math.round((videoHeight - height) / 2), width, height }
}
