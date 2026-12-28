import { ScreenHeader } from '../../components/ScreenHeader'

export function Account() {
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-6 px-5 pb-10 pt-6">
      <ScreenHeader title="Cuenta" back="/rutinas" backLabel="Volver a Mis rutinas" />
    </main>
  )
}
