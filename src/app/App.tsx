import { lazy, Suspense, useEffect, type ReactElement } from 'react'
import { matchPath, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BottomNav } from '../components/BottomNav'
import { RouteErrorBoundary } from '../components/ErrorBoundary'
import { UpdateBanner } from '../components/UpdateBanner'
import { useCloudContext } from '../data/cloudContext'
import { useAccount } from '../data/CloudProvider'
import { useHasActiveReminders } from '../data/hooks'
import { Account } from './routes/Account'
import { AccountLink } from './routes/AccountLink'
import { AddRoutine } from './routes/AddRoutine'
import { Close } from './routes/Close'
import { clearDietView } from './dietView'
import { useReturnToDay, useWatchAway } from './foodDay'
import { Diet } from './routes/Diet'
import { DietDay } from './routes/DietDay'
import { DietItem } from './routes/DietItem'
import { DietNotes } from './routes/DietNotes'
import { FoodLine } from './routes/FoodLine'
import { FoodMark } from './routes/FoodMark'
import { Day } from './routes/Day'
import { EditReminder } from './routes/EditReminder'
import { EditItem } from './routes/EditItem'
import { EditRun } from './routes/EditRun'
import { Food } from './routes/Food'
import { FoodAdd } from './routes/FoodAdd'
import { FoodAmount } from './routes/FoodAmount'
import { FoodCalories } from './routes/FoodCalories'
import { FoodCustom } from './routes/FoodCustom'
import { FoodGoal } from './routes/FoodGoal'
import { FoodNoted } from './routes/FoodNoted'
import { History } from './routes/History'
import { LabDetail } from './routes/LabDetail'
import { LabEdit } from './routes/LabEdit'
import { LabPdf } from './routes/LabPdf'
import { LabHistory } from './routes/LabHistory'
import { LabQuestions } from './routes/LabQuestions'
import { Labs } from './routes/Labs'
import { Home } from './routes/Home'
import { Profile } from './routes/Profile'
import { Progress } from './routes/Progress'
import { ReminderHistory } from './routes/ReminderHistory'
import { Reminders } from './routes/Reminders'
import { ReminderStock } from './routes/ReminderStock'
import { Rest } from './routes/Rest'
import { Routine } from './routes/Routine'
import { Routines } from './routes/Routines'
import { Runs } from './routes/Runs'
import { SignIn } from './routes/SignIn'
import { Water } from './routes/Water'
import { WaterSettings } from './routes/WaterSettings'

// the barcode reader is heavy: it is only downloaded on entering
const FoodBarcode = lazy(() => import('./routes/FoodBarcode'))

function Placeholder({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <h1 className="font-display text-3xl font-bold">{title}</h1>
    </main>
  )
}

/** "Análisis" is only for the owner account, also when the address is typed in. */
function OwnerOnly({ children }: { children: ReactElement }) {
  const { account } = useAccount()
  return account?.isOwner ? children : <Navigate to="/cuenta" replace />
}

/** The address that `avisos-sw.js` sends, if it belongs to "Avisos" in this app. */
function reminderPath(data: unknown): string | undefined {
  const { type, url } = (data ?? {}) as { type?: unknown; url?: unknown }
  if (type !== 'AVISOS_NAVEGAR' || typeof url !== 'string') return
  try {
    const { origin, pathname, search } = new URL(url, location.origin)
    if (origin === location.origin && matchPath('/avisos/*', pathname)) return pathname + search
  } catch {
    // it was not an address
  }
}

/** Navigates on tapping a notification with the app open and, with active reminders, readies the key to turn them on. */
function useReminderPhone() {
  const navigate = useNavigate()
  const { phone } = useCloudContext()
  const hasActive = useHasActiveReminders()

  useEffect(() => {
    if (hasActive) void phone.loadKey()
  }, [hasActive, phone])

  useEffect(() => {
    const worker = navigator.serviceWorker
    if (!worker) return
    const onMessage = (event: Event) => {
      const path = reminderPath((event as MessageEvent).data)
      if (path) navigate(path)
    }
    worker.addEventListener('message', onMessage)
    worker.startMessages?.()
    return () => worker.removeEventListener('message', onMessage)
  }, [navigate])
}

export function App() {
  useReminderPhone()
  // read from `localStorage` on load: there is no "loading" state in which to show "Entrar" by mistake
  const { account } = useAccount()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const outside = !account && !matchPath('/cuenta/link', pathname)
  // here and not in "Comida": the app can be hidden on any screen
  useWatchAway()
  useReturnToDay()
  // in another section, the diet guide forgets what it had open
  useEffect(() => {
    if (!matchPath('/comida/*', pathname)) clearDietView()
  }, [pathname])

  // so that signing in lands on "Hoy"
  useEffect(() => {
    if (outside && pathname !== '/') navigate('/', { replace: true })
  }, [outside, pathname, navigate])

  if (outside) {
    return (
      <RouteErrorBoundary>
        <SignIn />
      </RouteErrorBoundary>
    )
  }

  return (
    <>
      <RouteErrorBoundary>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/dia/:dayId" element={<Day />} />
          <Route path="/descanso" element={<Rest />} />
          <Route path="/cierre" element={<Close />} />
          <Route path="/historial/:exerciseKey" element={<History />} />
          <Route path="/rutina" element={<Routine />} />
          <Route path="/progreso" element={<Progress />} />
          <Route path="/rutinas" element={<Routines />} />
          <Route path="/comida" element={<Food />} />
          <Route path="/comida/agregar" element={<FoodAdd />} />
          <Route path="/comida/codigo" element={<Suspense fallback={null}><FoodBarcode /></Suspense>} />
          <Route path="/comida/cantidad" element={<FoodAmount />} />
          <Route path="/comida/anotado/:id" element={<FoodNoted />} />
          <Route path="/comida/alimento" element={<FoodCustom />} />
          <Route path="/comida/alimento/:id" element={<FoodCustom />} />
          <Route path="/comida/objetivo" element={<FoodGoal />} />
          <Route path="/comida/calorias" element={<FoodCalories />} />
          <Route path="/agua" element={<Water />} />
          <Route path="/agua/ajustes" element={<WaterSettings />} />
          <Route path="/comida/dieta" element={<Diet />} />
          <Route path="/comida/dieta/:id" element={<DietDay />} />
          <Route path="/comida/dieta/renglon" element={<DietItem />} />
          <Route path="/comida/dieta/pautas" element={<DietNotes />} />
          <Route path="/comida/dieta/agregar" element={<FoodAdd />} />
          <Route path="/comida/dieta/cantidad" element={<FoodAmount />} />
          <Route path="/comida/dieta/alimento" element={<FoodCustom />} />
          <Route path="/comida/dieta/alimento/:id" element={<FoodCustom />} />
          <Route path="/comida/renglon" element={<FoodLine />} />
          <Route path="/comida/marca/:id" element={<FoodMark />} />
          <Route path="/rutinas/agregar" element={<AddRoutine />} />
          <Route path="/editar/:itemId" element={<EditItem />} />
          <Route path="/avisos" element={<Reminders />} />
          <Route path="/avisos/nuevo" element={<EditReminder />} />
          <Route path="/avisos/historial" element={<ReminderHistory />} />
          <Route path="/avisos/:id" element={<EditReminder />} />
          <Route path="/avisos/:id/stock" element={<ReminderStock />} />
          <Route path="/correr" element={<Runs />} />
          <Route path="/correr/nueva" element={<EditRun />} />
          <Route path="/correr/:id" element={<EditRun />} />
          <Route path="/cuenta" element={<Account />} />
          <Route path="/perfil" element={<Profile />} />
          <Route path="/cuenta/link" element={<AccountLink />} />
          <Route path="/analisis" element={<OwnerOnly><Labs /></OwnerOnly>} />
          <Route path="/analisis/pdf" element={<OwnerOnly><LabPdf /></OwnerOnly>} />
          <Route path="/analisis/nuevo" element={<OwnerOnly><LabEdit /></OwnerOnly>} />
          <Route path="/analisis/:id/editar" element={<OwnerOnly><LabEdit /></OwnerOnly>} />
          <Route path="/analisis/:id" element={<OwnerOnly><LabDetail /></OwnerOnly>} />
          <Route path="/analisis/:id/evolucion/:resultId" element={<OwnerOnly><LabHistory /></OwnerOnly>} />
          <Route path="/analisis/:id/consulta" element={<OwnerOnly><LabQuestions /></OwnerOnly>} />
          <Route path="*" element={<Placeholder title="No encontrado" />} />
        </Routes>
      </RouteErrorBoundary>
      {account && <UpdateBanner />}
      {account && <BottomNav />}
    </>
  )
}
