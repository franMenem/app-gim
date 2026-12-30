/** La foto de la etiqueta, achicada en el teléfono. Al volver a codificarla se van la ubicación y los demás metadatos. */

export const LABEL_MAX_SIDE = 1600
export const LABEL_MAX_BYTES = 1_500_000
const QUALITIES = [0.85, 0.7, 0.55]

export class PhotoError extends Error {}

/** El tamaño que entra en `max` de lado largo, sin agrandar ni dejar un lado en 0. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** JPEG de lado largo hasta 1.600 y hasta 1.500.000 bytes; si no se puede, `PhotoError`. */
export async function prepareLabelPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  // del tamaño final, nunca del de la foto: iOS limita el área y la memoria de un canvas
  const canvas = document.createElement('canvas')
  try {
    // el `<img>` ya respeta la orientación EXIF, y las medidas naturales vienen giradas
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight, LABEL_MAX_SIDE)
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new PhotoError()
    context.fillStyle = '#fff' // lo transparente saldría negro en un JPEG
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

/** El contenido en base64, sin el prefijo `data:`. */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => fail(new PhotoError())
    reader.readAsDataURL(blob)
  })
}
