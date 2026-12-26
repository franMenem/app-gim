/** Con qué base y contra qué servidor trabaja la nube. Sin `CloudProvider`, los de la app. */
import { createContext, useContext } from 'react'
import { db, type GymDb } from './db'
import { createSyncApi, type SyncApi } from './sync/client'

export type Cloud = { db: GymDb; api: SyncApi }

export const appCloud: Cloud = { db, api: createSyncApi() }
export const CloudContext = createContext<Cloud>(appCloud)
export const useCloudContext = (): Cloud => useContext(CloudContext)
