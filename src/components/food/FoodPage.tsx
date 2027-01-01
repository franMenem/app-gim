import type { ReactNode } from 'react'

/** The width of the "Comida" screens without a menu; the bottom button stays at the foot. */
export function FoodPage({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-4 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">{children}</main>
}
