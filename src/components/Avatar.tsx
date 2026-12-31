const SIZES = { small: 'h-11 w-11 text-[17px]', large: 'h-14 w-14 text-[22px]' }

/** The user's initial. It is decorative: whoever uses it provides the accessible name. */
export function Avatar({ username, size }: { username: string; size: 'small' | 'large' }) {
  return (
    <span aria-hidden="true" className={`flex flex-none items-center justify-center rounded-full border border-line2 bg-surface2 font-bold text-fg ${SIZES[size]}`}>
      {username.charAt(0).toUpperCase()}
    </span>
  )
}
