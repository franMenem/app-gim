/** Choose the PDF. The picker opens within the same tap, which is what Safari asks for. */
import { useRef, type ReactNode } from 'react'

/* The file goes from the list to the reading screen through here: in history it would be saved, with its name. */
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
          // emptied, so that choosing the same file notifies again
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    ),
  }
}
