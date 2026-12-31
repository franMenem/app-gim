import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

type Props = {
  /** Accessible name of the dialog. */
  label: string
  title: string
  description?: string
  children: ReactNode
  /** Bottom buttons: they stay fixed while the list scrolls. */
  footer: ReactNode
  onClose: () => void
  /** For long names: they break anywhere and the title scrolls with the body, so there is room to read. */
  longNames?: boolean
  /**
   * What is visible without the keyboard (`useVisibleArea`): in sheets with fields, so it does not cover the buttons.
   */
  area?: CSSProperties
}

/** Bottom sheet with a dimmed backdrop. It closes with Escape or by tapping outside. */
export function Sheet({ label, title, description, children, footer, onClose, longNames, area }: Props) {
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => dialog.current?.focus(), [])

  const heading = (
    <div className="flex flex-none flex-col gap-1">
      <h2 className="m-0 font-display text-[26px] font-bold leading-[1.1] [overflow-wrap:anywhere]">{title}</h2>
      {description && <p className="m-0 text-[15px] text-muted">{description}</p>}
    </div>
  )

  return (
    <div className={`fixed z-30 flex items-end bg-black/60 ${area ? 'inset-x-0 top-0 h-dvh' : 'inset-0'}`} style={area} onClick={onClose}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className={`mx-auto flex max-h-[min(88dvh,100%)] w-full max-w-[480px] flex-col gap-4 rounded-t-[20px] border-t border-line bg-surface px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2.5 outline-none${longNames ? ' [overflow-wrap:anywhere]' : ''}`}
      >
        <div className="h-[5px] w-10 flex-none self-center rounded-[3px] bg-line2" />
        {!longNames && heading}
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto [overflow-wrap:anywhere]">
          {longNames && heading}
          {children}
        </div>
        <div className="flex flex-none flex-col gap-2">{footer}</div>
      </div>
    </div>
  )
}

// grows with the text: a long exercise name takes several lines on narrow screens
export const primaryButton = 'flex min-h-14 flex-none items-center justify-center rounded-xl bg-accent px-3 py-2 text-center text-[17px] font-bold leading-tight text-onaccent disabled:opacity-40'
export const secondButton = 'flex min-h-14 flex-none items-center justify-center rounded-xl border border-line2 px-3 py-2 text-center text-[17px] font-semibold leading-tight'
export const cancelButton = 'flex h-12 items-center justify-center font-semibold text-soft'
