import { Route, Routes } from 'react-router-dom'
import { BottomNav } from '../components/BottomNav'
import { RouteErrorBoundary } from '../components/ErrorBoundary'
import { Account } from './routes/Account'
import { AccountLink } from './routes/AccountLink'
import { AddRoutine } from './routes/AddRoutine'
import { Close } from './routes/Close'
import { Day } from './routes/Day'
import { EditItem } from './routes/EditItem'
import { History } from './routes/History'
import { Home } from './routes/Home'
import { Rest } from './routes/Rest'
import { Routine } from './routes/Routine'
import { Routines } from './routes/Routines'

function Placeholder({ title }: { title: string }) {
  return (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <h1 className="font-display text-3xl font-bold">{title}</h1>
    </main>
  )
}

export function App() {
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
          <Route path="/rutinas/agregar" element={<AddRoutine />} />
          <Route path="/editar/:itemId" element={<EditItem />} />
          <Route path="/cuenta" element={<Account />} />
          <Route path="/cuenta/link" element={<AccountLink />} />
          <Route path="*" element={<Placeholder title="No encontrado" />} />
        </Routes>
      </RouteErrorBoundary>
      <BottomNav />
    </>
  )
}
