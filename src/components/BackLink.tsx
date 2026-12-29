import { Link, useNavigate, type LinkProps } from 'react-router-dom'

type Props = Omit<LinkProps, 'replace' | 'onClick'> & {
  /** `to` es la entrada anterior del historial: se vuelve a ella en vez de sumar otra. Con `false`, se reemplaza. */
  pop?: boolean
}

/** Un enlace que vuelve: no deja en el historial la pantalla de la que se sale. */
export function BackLink({ pop, ...props }: Props) {
  const navigate = useNavigate()
  return (
    <Link
      {...props}
      replace={pop !== undefined}
      onClick={(e) => {
        if (!pop) return
        e.preventDefault()
        navigate(-1)
      }}
    />
  )
}
