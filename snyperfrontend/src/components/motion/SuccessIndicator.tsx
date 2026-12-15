export function SuccessMark() {
  return <span className="motion-success-mark" aria-hidden="true">
    <svg viewBox="0 0 20 20" fill="none" focusable="false">
      <path d="m5 10 3.25 3.25L15 6.75" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
        strokeLinejoin="round" pathLength="1" strokeDasharray="1" />
    </svg>
  </span>;
}

export function SuccessIndicator({ visible, label }: { visible: boolean; label: string }) {
  return <div role="status" className="motion-success-feedback">
    <span className="sr-only">{visible ? label : ''}</span>
    {visible && <span className="motion-success" key={label} aria-hidden="true"><SuccessMark />{label}</span>}
  </div>;
}
