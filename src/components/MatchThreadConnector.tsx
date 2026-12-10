interface MatchThreadConnectorProps {
  score: number;
  verified?: boolean;
}

export function MatchThreadConnector({ score, verified = false }: MatchThreadConnectorProps) {
  const pct = Math.round(score * 100);
  const strokeColor = verified ? 'var(--accent-verified)' : 'var(--accent-thread)';

  return (
    <div className="flex flex-col items-center justify-center py-2 md:py-0 md:px-2 shrink-0 select-none">
      {/* Desktop horizontal curved thread */}
      <div className="hidden md:flex flex-col items-center w-28">
        <span
          className="font-mono-num text-xs font-semibold mb-1.5 tracking-tight"
          style={{ color: strokeColor }}
        >
          {pct}% match
        </span>
        <svg
          width="112"
          height="28"
          viewBox="0 0 112 28"
          fill="none"
          aria-hidden="true"
          className="coral-thread-glow overflow-visible"
        >
          <path
            d="M4 14 C 32 2, 80 26, 108 14"
            stroke={strokeColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            className="animate-draw-thread"
          />
          <circle cx="4" cy="14" r="3.5" fill={strokeColor} />
          <circle cx="108" cy="14" r="3.5" fill={strokeColor} />
        </svg>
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
        <span
          className="font-mono-num text-xs font-semibold"
          style={{ color: strokeColor }}
        >
          {pct}% match
        </span>
      </div>
    </div>
  );
}
