import { useEffect } from 'react'
import { matchPath, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BottomNav } from '../components/BottomNav'
import { RouteErrorBoundary } from '../components/ErrorBoundary'
import { UpdateBanner } from '../components/UpdateBanner'
import { useAccount } from '../data/CloudProvider'
import { Account } from './routes/Account'
import { AccountLink } from './routes/AccountLink'
import { AddRoutine } from './routes/AddRoutine'
import { Close } from './routes/Close'
import { useReturnToDay, useWatchAway } from './foodDay'
import { Day } from './routes/Day'
import { EditItem } from './routes/EditItem'
import { Food } from './routes/Food'
import { FoodAdd } from './routes/FoodAdd'
import { FoodAmount } from './routes/FoodAmount'
import { FoodCalories } from './routes/FoodCalories'
import { FoodCustom } from './routes/FoodCustom'
import { FoodGoal } from './routes/FoodGoal'
import { FoodNoted } from './routes/FoodNoted'
import { History } from './routes/History'
import { Home } from './routes/Home'
import { Rest } from './routes/Rest'
import { Routine } from './routes/Routine'
import { Routines } from './routes/Routines'
import { SignIn } from './routes/SignIn'

function Placeholder({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <h1 className="font-display text-3xl font-bold">{title}</h1>
    </main>
  )
}

export function App() {
  // se leyó de `localStorage` al cargar: no hay un "cargando" en el que mostrar Entrar por error
  const { account } = useAccount()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const outside = !account && !matchPath('/cuenta/link', pathname)
  // acá y no en Comida: la app se puede ocultar en cualquier pantalla
  useWatchAway()
  useReturnToDay()

  // así al entrar se llega a Hoy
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
          <Route path="/rutinas" element={<Routines />} />
          <Route path="/comida" element={<Food />} />
          <Route path="/comida/agregar" element={<FoodAdd />} />
          <Route path="/comida/cantidad" element={<FoodAmount />} />
          <Route path="/comida/anotado/:id" element={<FoodNoted />} />
          <Route path="/comida/alimento" element={<FoodCustom />} />
          <Route path="/comida/alimento/:id" element={<FoodCustom />} />
          <Route path="/comida/objetivo" element={<FoodGoal />} />
          <Route path="/comida/calorias" element={<FoodCalories />} />
          <Route path="/rutinas/agregar" element={<AddRoutine />} />
          <Route path="/editar/:itemId" element={<EditItem />} />
          <Route path="/cuenta" element={<Account />} />
          <Route path="/cuenta/link" element={<AccountLink />} />
          <Route path="*" element={<Placeholder title="No encontrado" />} />
        </Routes>
      </RouteErrorBoundary>
      {account && <UpdateBanner />}
      {account && <BottomNav />}
    </>
  )
}
