/** The mark from docs/design. `scripts/generate-icons.ts` renders the same paths. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g transform="rotate(-14 16 16)">
        <path
          className="fill-background"
          fillRule="evenodd"
          d="M12.6 9.5H24a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H12.6a2 2 0 0 1-1.5-.7l-4-4.5a2 2 0 0 1 0-2.6l4-4.5a2 2 0 0 1 1.5-.7zM11.5 14.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z"
        />
        <path
          className="stroke-primary"
          fill="none"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15.3 19.6v-3.4a1.6 1.6 0 0 1 3.2 0v3.4m0-3.4a1.6 1.6 0 0 1 3.2 0v3.4"
        />
      </g>
    </svg>
  )
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className="size-7" />
      <span className="text-[17px] leading-none font-semibold tracking-[-0.035em]">metka</span>
    </span>
  )
}
