import { useEffect, useRef } from 'react'
import { plural } from '../lib/format'
import { box, link, outline } from './accountStyles'
import type { Actions, Question } from './useAccountActions'

/** "En este teléfono hay 1 rutina y 42 sesiones sin cuenta." Las series solo se nombran si no hay otra cosa. */
function countsText({ routines, sessions, sets, profile }: Extract<Question, { kind: 'ask' }>['counts']): string {
  const parts = [
    ...(routines > 0 ? [plural(routines, 'rutina', 'rutinas')] : []),
    ...(sessions > 0 ? [plural(sessions, 'sesión', 'sesiones')] : []),
  ]
  if (!parts.length && (sets > 0 || !profile)) parts.push(plural(sets, 'serie', 'series'))
  if (profile) parts.push('datos de tu perfil')
  const last = parts.pop()!
  return `En este teléfono hay ${parts.length ? `${parts.join(', ')} y ${last}` : last} sin cuenta.`
}

/** Sin opción elegida de antemano: las dos respuestas son iguales y el foco queda en la pregunta. */
export function QuestionBox({ question, actions: { cloud, doing, run }, onCancel }: {
  question: Question; actions: Actions; onCancel?(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const ask = question.kind === 'ask'
  const answer = (join: boolean) => void run('answer', () => cloud.answer(question.account, join))

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="cuenta-pregunta" className={box}>
      <div id="cuenta-pregunta" className="flex flex-col gap-1 text-sm font-semibold">
        {question.kind === 'ask' ? (
          <>
            <p className="m-0">{countsText(question.counts)}</p>
            <p className="m-0">¿Son tuyas?</p>
          </>
        ) : (
          <p className="m-0">Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?</p>
        )}
      </div>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(true)} className={outline}>
        {ask ? 'Sí, sumarlas a mi cuenta' : 'Sí'}
      </button>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(false)} className={outline}>
        {ask ? 'No, dejarlas aparte' : 'No'}
      </button>
      {onCancel && (
        <button type="button" disabled={Boolean(doing)} onClick={onCancel} className={`${link} disabled:opacity-40`}>Cancelar</button>
      )}
    </div>
  )
}
