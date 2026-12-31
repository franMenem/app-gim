/** The notice that there is a new version, above the menu, in the menu's sections. */
import { matchPath, useLocation } from 'react-router-dom'
import { useOpenSession } from '../data/hooks'
import { applyUpdate, useUpdateState } from '../lib/pwa'
import { RouteErrorBoundary } from './ErrorBoundary'

const SECTIONS = ['/', '/rutina', '/comida', '/progreso', '/rutinas']
const TEXT = {
  waiting: 'Hay una versión nueva',
  applying: 'Actualizando…',
  failed: 'No se pudo. Cerrá la app y volvé a abrirla.',
}

export function UpdateBanner() {
  return (
    // if the database fails the banner disappears, not the app
    <RouteErrorBoundary fallback={null}>
      <Banner />
    </RouteErrorBoundary>
  )
}

function Banner() {
  const { pathname } = useLocation()
  const open = useOpenSession()
  const state = useUpdateState()
  // with an open workout (or not knowing whether there is one) it waits: updating reloads the page
  const shown = state !== 'none' && open === null && SECTIONS.some((path) => matchPath(path, pathname)) ? state : undefined
  // with the long text, the button goes below
  const failed = shown === 'failed'

  return (
    <>
      {/* room at the end of the page, so that the last row can be read and tapped */}
      {shown && (
        <div aria-hidden="true" className={failed ? 'h-[calc(env(safe-area-inset-bottom)+8rem)]' : 'h-[calc(env(safe-area-inset-bottom)+5rem)]'} />
      )}
      {/* 69 px: the menu (57) and 12 of breathing room */}
      <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+69px)] z-10 mx-auto max-w-[456px]">
        <div
          className={
            shown &&
            `flex min-h-16 items-center gap-3 rounded-2xl border border-line2 bg-surface2 py-2.5 pl-4 pr-2.5 shadow-lg shadow-black/40 ${failed ? 'flex-wrap' : ''}`
          }
        >
          {shown && (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none text-accent">
              <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
          )}
          {/* always there: that way the screen reader announces the text when it appears */}
          <p role="status" className={shown ? `m-0 min-w-0 flex-1 text-[15px] font-semibold ${failed ? 'basis-[calc(100%-34px)]' : ''}` : 'sr-only'}>
            {shown && TEXT[shown]}
          </p>
          {shown && shown !== 'applying' && (
            <button type="button" onClick={applyUpdate} className="ml-auto h-11 flex-none rounded-xl bg-accent px-4 text-[15px] font-bold text-onaccent">
              {failed ? 'Probar de nuevo' : 'Actualizar'}
            </button>
          )}
        </div>
      </div>
    </>
  )
}
