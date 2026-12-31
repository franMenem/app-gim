export function restEndAt(now: Date, seconds: number): string {
  return new Date(now.getTime() + seconds * 1000).toISOString()
}

/** Seconds left until `endAt`, rounded up; never less than 0. */
export function remainingSeconds(endAt: string, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(endAt) - now.getTime()) / 1000))
}

/** Moves the end of the rest; never leaves it before `now`. */
export function shiftEnd(endAt: string, deltaSeconds: number, now: Date): string {
  const shifted = Date.parse(endAt) + deltaSeconds * 1000
  return new Date(Math.max(shifted, now.getTime())).toISOString()
}
