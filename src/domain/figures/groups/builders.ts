/* Shared pieces for building figures. */
import type { BodyFigure, Gear, Phase, Pose, Shape, SketchFigure } from '../types'
import { BASE } from './base'
import { feet, lower, reps } from './common'
import { previous } from './previous'
import { FROM_ABOVE } from './closeUp'

export const barCurl = previous('Curl con barra recta de pie')

export const base = (name: string) => BASE.find((f) => f.name.startsWith(name))!

export const lateralRaise = previous('Elevaciones laterales')

/** From the side, standing or sitting: two poses, there and back. */
export function move(name: string, from: Pose, to: Pose, times: [number, number, number], texts: [string, string, string], gear: Gear[], cues: string[], extra: Partial<BodyFigure> = {}): BodyFigure {
  return {
    name,
    aliases: [],
    view: 'side',
    anchor: 'nearAnkle',
    fixed: [...feet],
    poses: [from, to],
    phases: reps(...times, texts),
    still: 1,
    gear,
    zone: lower,
    cues,
    ...extra,
  }
}

export function sketch(name: string, poses: Shape[][], phases: Phase[], cues: string[], viewLabel = FROM_ABOVE): SketchFigure {
  return { name, aliases: [], view: 'sketch', viewLabel, poses, phases, still: 1, cues }
}

export const squat = base('Back Squat')
