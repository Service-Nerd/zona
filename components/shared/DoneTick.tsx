/** TODAY-DONE-STATE-01: the one "done" mark on Today, solid so a finished session never reads as switched off. */
export function DoneTick({ size }: { size: number }) {
  return (
    <span aria-hidden="true" data-done-tick style={{
      width: `${size}px`, height: `${size}px`, borderRadius: '50%', background: 'var(--moss-strong)', color: 'var(--card)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    }}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 10 10" fill="none">
        <path d="M1.5 5L4 7.5L8.5 2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
