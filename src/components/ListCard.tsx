import { Children, useId, type ReactNode } from 'react'

export function ListCard({ children }: { children: ReactNode }) {
  return <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0">{children}</ul>
}

/** A row that can be tapped. It is named by `label`: `detail` and `describedBy` describe it. */
export function ListRow({ label, detail, onClick, disabled, describedBy, expanded, chevron, danger, children }: {
  label: string
  detail?: string
  onClick(): void
  disabled?: boolean
  describedBy?: string
  expanded?: boolean
  chevron?: boolean
  danger?: boolean
  children?: ReactNode
}) {
  const id = useId()
  const labelId = `${id}label`
  const detailId = `${id}detail`
  const description = [detail && detailId, describedBy].filter(Boolean).join(' ')

  return (
    <li className="min-w-0">
      <button
        type="button"
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={description || undefined}
        aria-expanded={expanded}
        onClick={onClick}
        className={`flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left disabled:opacity-40 ${danger ? 'text-warn' : 'text-fg'}`}
      >
        <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
          <span id={labelId} className="font-semibold">{label}</span>
          {detail && <span id={detailId} className="text-sm text-muted">{detail}</span>}
        </span>
        {chevron && (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none text-muted ${expanded ? 'rotate-90' : ''}`}>
            <path d="M9 5l7 7-7 7" />
          </svg>
        )}
      </button>
      {Children.toArray(children).length > 0 && <div className="flex flex-col gap-2 px-4 pb-4">{children}</div>}
    </li>
  )
}
