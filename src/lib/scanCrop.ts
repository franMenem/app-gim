/** The video is shown in a fixed frame with `object-cover`; the box is proportional to the frame. */
const FRAME_ASPECT = 4 / 3
const BOX = { width: 0.8, height: 0.4 }

export type Crop = { x: number; y: number; width: number; height: number }

/** What is seen inside the box, in video pixels; `undefined` if there is no image yet. */
export function scanCrop(videoWidth: number, videoHeight: number): Crop | undefined {
  // the visible part, centered: `object-cover` crops what is left over on one side
  const visibleWidth = Math.min(videoWidth, videoHeight * FRAME_ASPECT)
  const visibleHeight = Math.min(videoHeight, videoWidth / FRAME_ASPECT)
  const width = Math.round(visibleWidth * BOX.width)
  const height = Math.round(visibleHeight * BOX.height)
  if (width === 0 || height === 0) return undefined
  return { x: Math.round((videoWidth - width) / 2), y: Math.round((videoHeight - height) / 2), width, height }
}
