import { Component, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

type Props = { children: ReactNode; resetKey?: string }
type State = { failed: boolean }

/** Si una pantalla falla al dibujarse, muestra un aviso con "Recargar" en lugar de dejar la pantalla negra. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
  }

  componentDidUpdate(prev: Props) {
    // Al ir a otra pantalla el aviso se limpia.
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert" className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-10">
        <p className="m-0 text-lg font-semibold">Algo falló al mostrar esta pantalla. Tus datos están guardados.</p>
        <button
          type="button"
          onClick={() => location.reload()}
          className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent"
        >
          Recargar
        </button>
      </main>
    )
  }
}

/** `ErrorBoundary` que se reinicia al cambiar la ruta. */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
}
