// Shared mobile chevron. The offset belongs to the glyph, not the touch target.
export function BackChevron() {
  return (
    <svg
      aria-hidden="true"
      className="size-6"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14.5 4 6.5 12 14.5 20" />
    </svg>
  )
}
