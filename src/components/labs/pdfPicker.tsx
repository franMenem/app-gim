/** Elegir el PDF. El selector se abre dentro del mismo toque, que es lo que pide Safari. */
import { useRef, type ReactNode } from 'react'

/* El archivo pasa de la lista a la pantalla de lectura por acá: en el historial quedaría guardado, con su nombre. */
let picked: File | undefined
export const setPicked = (file: File) => void (picked = file)
export const peekPicked = () => picked
export const clearPicked = () => void (picked = undefined)

export function usePdfPicker(onFile: (file: File) => void): { open(): void; input: ReactNode } {
  const ref = useRef<HTMLInputElement>(null)
  return {
    open: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          // vacío, para que elegir el mismo archivo vuelva a avisar
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    ),
  }
}
