import { Link, useNavigate, type LinkProps } from 'react-router-dom'

type Props = Omit<LinkProps, 'replace' | 'onClick'> & {
  /** `to` is the previous history entry: we go back to it instead of adding another. With `false`, it is replaced. */
  pop?: boolean
}

/** A link that goes back: it does not leave the screen being left in the history. */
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
