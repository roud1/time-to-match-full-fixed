/**
 * Kairo mark, flat and monochrome for use inside the interface: the top of the hourglass is a
 * heart, the sand runs into the lower bulb. Drawn with currentColor at one stroke weight, so it
 * takes the colour of the text around it in both themes. (The metallic artwork stays for the
 * start screen and store icons.)
 */
export function KairoMark({ size = 24, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* Heart: the upper bulb, meeting the waist at the centre. */}
      <path d="M12 12C8.7 9.7 4.6 7.7 4.6 5C4.6 3.3 5.9 2.1 7.5 2.1C9.3 2.1 10.8 3.3 12 4.8C13.2 3.3 14.7 2.1 16.5 2.1C18.1 2.1 19.4 3.3 19.4 5C19.4 7.7 15.3 9.7 12 12Z" />
      {/* Lower bulb of the hourglass. */}
      <path d="M12 12C15 14.1 17.8 16.7 17.8 20.4V21.9H6.2V20.4C6.2 16.7 9 14.1 12 12Z" />
      {/* Falling sand and the small heap below. */}
      <path d="M12 12.6V17.4" strokeWidth={1.2} />
      <path d="M8.6 21.1C9.3 19.6 10.6 18.6 12 18.2C13.4 18.6 14.7 19.6 15.4 21.1Z" fill="currentColor" stroke="none" />
    </svg>
  )
}
