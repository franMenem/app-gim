/**
 * The figure from `public/icono.svg`, without the background. It is decorative: the app name always goes next to it.
 */
export function AppIcon() {
  return (
    <svg width="120" height="120" viewBox="0 0 512 512" aria-hidden="true" className="flex-none">
      <g className="fill-accent">
        <rect x="62" y="98" width="388" height="22" rx="11" />
        <rect x="88" y="48" width="40" height="122" rx="14" />
        <rect x="384" y="48" width="40" height="122" rx="14" />
      </g>
      <circle cx="256" cy="186" r="40" className="fill-fg" />
      <g fill="none" strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" className="stroke-fg">
        <path d="M182 112V212L256 258L330 212V112" />
        <path d="M256 258V346" />
        <path d="M200 456L212 400L256 346L300 400L312 456" />
      </g>
    </svg>
  )
}
