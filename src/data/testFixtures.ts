import type { RoutineDraft } from '../domain/types'

/** Rutina de ejemplo para las pruebas de datos: 2 días, 5 ejercicios, un par con grupo y alternativas. */
export function sampleDraft(): RoutineDraft {
  return {
    days: [
      {
        name: 'Lunes',
        title: 'Gym A',
        notice: 'Calentá 10 minutos antes de empezar.',
        items: [
          {
            block: 'Fuerza', name: 'Back Squat', sets: 4, reps: '5', tempo: '30X0', targetLoad: '75 kg',
            restSeconds: 20, groupKey: 'A', notes: 'Profundidad completa',
            alternatives: [{ name: 'Front Squat', note: 'si la espalda molesta' }, { name: 'Goblet Squat' }],
          },
          { block: 'Fuerza', name: 'Box Jump', sets: 4, reps: '3', restSeconds: 180, groupKey: 'A', alternatives: [{ name: 'Step up al cajón' }] },
          { block: 'Accesorios', name: 'Press Militar', sets: 3, reps: '8-10', alternatives: [] },
        ],
      },
      {
        name: 'Martes',
        items: [
          { block: 'Pecho', name: 'Press Banca', sets: 4, reps: '6', restSeconds: 120, alternatives: [] },
          { block: 'Pecho', name: 'Plancha', sets: 3, reps: '30 seg', alternatives: [] },
        ],
      },
    ],
  }
}
