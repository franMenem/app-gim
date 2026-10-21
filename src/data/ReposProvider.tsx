import { createContext, useContext, useState, type ReactNode } from 'react'
import { createRepos } from './createRepos'
import type { Repos } from './repositories'

const ReposContext = createContext<Repos | undefined>(undefined)

export function ReposProvider({ repos, children }: { repos?: Repos; children: ReactNode }) {
  const [fallback] = useState(() => repos ?? createRepos())
  return <ReposContext.Provider value={repos ?? fallback}>{children}</ReposContext.Provider>
}

export function useRepos(): Repos {
  const repos = useContext(ReposContext)
  if (!repos) throw new Error('useRepos tiene que usarse dentro de ReposProvider')
  return repos
}
