interface MatchThreadConnectorProps {
  score: number;
  verified?: boolean;
}

export function MatchThreadConnector({ score, verified = false }: MatchThreadConnectorProps) {
  const pct = Math.round(score * 100);
  const strokeColor = verified ? 'var(--accent-verified)' : 'var(--accent-thread)';

  return (
    <div className="flex flex-col items-center justify-center py-2 md:py-0 md:px-2 shrink-0 select-none">
      {/* Desktop horizontal dual-strand evidence thread */}
      <div className="hidden md:flex flex-col items-center w-32 gap-1">
        <div className="font-mono-num text-xs font-bold tracking-tight" style={{ color: strokeColor }}>
          {pct}% match
        </div>
        <svg
          width="124"
          height="36"
          viewBox="0 0 124 36"
          fill="none"
          aria-hidden="true"
          className="coral-thread-glow overflow-visible"
        >
          <path
            d="M6 18 C 36 4, 88 32, 118 18"
            stroke={strokeColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            className="animate-draw-thread"
          />
          <path
            d="M6 18 C 36 28, 88 8, 118 18"
            stroke={strokeColor}
            strokeWidth="1"
            strokeDasharray="3 4"
            opacity="0.55"
          />
          <circle cx="6" cy="18" r="4" fill={strokeColor} />
          <circle cx="62" cy="18" r="3" fill="var(--bg-canvas)" stroke={strokeColor} strokeWidth="2" />
          <circle cx="118" cy="18" r="4" fill={strokeColor} />
        </svg>
        <span className="text-[11px] text-[var(--text-secondary)]">
          {verified ? 'Verified link' : 'Signal thread'}
        </span>
      </div>

      {/* Mobile vertical curved thread */}
      <div className="flex md:hidden items-center gap-3">
        <svg
          width="24"
          height="36"
          viewBox="0 0 24 36"
          fill="none"
          aria-hidden="true"
          className="coral-thread-glow"
        >
          <path
            d="M12 3 C 20 12, 4 24, 12 33"
            stroke={strokeColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            className="animate-draw-thread"
          />
          <circle cx="12" cy="3" r="3" fill={strokeColor} />
          <circle cx="12" cy="33" r="3" fill={strokeColor} />
        </svg>
        <span className="font-mono-num text-xs font-semibold" style={{ color: strokeColor }}>
          {pct}% match
        </span>
      </div>
    </div>
  );
}
