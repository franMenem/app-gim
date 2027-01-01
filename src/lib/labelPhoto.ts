/** The label photo, shrunk on the phone. Re-encoding it drops the location and the other metadata. */

export const LABEL_MAX_SIDE = 1600
export const LABEL_MAX_BYTES = 1_500_000
const QUALITIES = [0.85, 0.7, 0.55]

export class PhotoError extends Error {}

/** The size that fits within `max` on the long side, without enlarging or leaving a side at 0. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** A JPEG with a long side of up to 1,600 and up to 1,500,000 bytes; if that is not possible, `PhotoError`. */
export async function prepareLabelPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  // at the final size, never the photo's: iOS limits the area and memory of a canvas
  const canvas = document.createElement('canvas')
  try {
    // the `<img>` already honors the EXIF orientation, and the natural dimensions come rotated
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight, LABEL_MAX_SIDE)
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new PhotoError()
    context.fillStyle = '#fff' // transparency would come out black in a JPEG
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
      if (!blob) break
      if (blob.size <= LABEL_MAX_BYTES) return blob
    }
    throw new PhotoError()
  } catch (error) {
    throw error instanceof PhotoError ? error : new PhotoError()
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

/** The content in base64, without the `data:` prefix. */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => fail(new PhotoError())
    reader.readAsDataURL(blob)
  })
}
