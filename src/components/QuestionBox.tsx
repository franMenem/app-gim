import { useEffect, useRef } from 'react'
import { plural } from '../lib/format'
import { box, link, outline } from './accountStyles'
import type { Actions, Question } from './useAccountActions'

/** "En este teléfono hay 1 rutina y 42 sesiones sin cuenta." Sets are only named if there is nothing else. */
function countsText({ routines, sessions, sets, diet, marks = 0, runs = 0, profile, labs = 0 }: Extract<Question, { kind: 'ask' }>['counts']): string {
  const parts = [
    ...(routines > 0 ? [plural(routines, 'rutina', 'rutinas')] : []),
    ...(sessions > 0 ? [plural(sessions, 'sesión', 'sesiones')] : []),
    ...(runs > 0 ? [plural(runs, 'carrera', 'carreras')] : []),
    ...(labs > 0 ? [plural(labs, 'análisis', 'análisis')] : []),
    ...(diet ? ['una dieta'] : []),
    ...(marks > 0 ? [plural(marks, 'anotado sin calorías', 'anotados sin calorías')] : []),
  ]
  if (!parts.length && (sets > 0 || !profile)) parts.push(plural(sets, 'serie', 'series'))
  if (profile) parts.push('datos de tu perfil')
  const last = parts.pop()!
  return `En este teléfono hay ${parts.length ? `${parts.join(', ')} y ${last}` : last} sin cuenta.`
}

/** No option preselected: the two answers are equal and the focus stays on the question. */
export function QuestionBox({ question, actions: { cloud, doing, run }, onCancel }: {
  question: Question; actions: Actions; onCancel?(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const ask = question.kind === 'ask'
  // with something from the diet or a lab report the question goes in the singular: it is no longer just "ellas"
  const diet = question.kind === 'ask' && Boolean(question.counts.diet || question.counts.marks || question.counts.labs)
  const answer = (join: boolean) => void run('answer', () => cloud.answer(question.account, join))

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="account-question" className={box}>
      <div id="account-question" className="flex flex-col gap-1 text-sm font-semibold">
        {question.kind === 'ask' ? (
          <>
            <p className="m-0">{countsText(question.counts)}</p>
            <p className="m-0">{diet ? '¿Es tuyo?' : '¿Son tuyas?'}</p>
          </>
        ) : (
          <p className="m-0">Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?</p>
        )}
      </div>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(true)} className={outline}>
        {diet ? 'Sí, sumarlo a mi cuenta' : ask ? 'Sí, sumarlas a mi cuenta' : 'Sí'}
      </button>
      <button type="button" disabled={Boolean(doing)} onClick={() => answer(false)} className={outline}>
        {diet ? 'No, dejarlo aparte' : ask ? 'No, dejarlas aparte' : 'No'}
      </button>
      {onCancel && (
        <button type="button" disabled={Boolean(doing)} onClick={onCancel} className={`${link} disabled:opacity-40`}>Cancelar</button>
      )}
    </div>
  )
}
