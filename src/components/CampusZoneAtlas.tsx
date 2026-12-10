export interface ZoneCoordNode {
  name: string;
  short: string;
  x: number;
  y: number;
  desk: string;
}

export const CAMPUS_ZONE_NODES: ZoneCoordNode[] = [
  { name: 'North Bus Stop', short: 'North Transit', x: 330, y: 58, desk: 'North Transit Dispatch' },
  { name: 'Engineering Hall', short: 'Engineering', x: 360, y: 152, desk: 'Engineering Security Booth' },
  { name: 'Science Library', short: 'Science Lib.', x: 205, y: 175, desk: 'Library Front Desk L1' },
  { name: 'Arts Quad', short: 'Arts Quad', x: 92, y: 190, desk: 'Arts Quad Safety Kiosk' },
  { name: 'Humanities Auditorium', short: 'Humanities', x: 145, y: 268, desk: 'Humanities Box Office' },
  { name: 'Student Union', short: 'Student Union', x: 245, y: 305, desk: 'Union Lost & Found 104' },
  { name: 'Dining Commons', short: 'Dining Hall', x: 105, y: 345, desk: 'Dining Welcome Counter' },
  { name: 'Athletic Center', short: 'Athletics', x: 465, y: 358, desk: 'Athletics Check-In' },
];

interface CampusZoneAtlasProps {
  selectedZone?: string;
  onSelectZone?: (zone: string) => void;
  highlightedPair?: {
    lostZone?: string;
    foundZone?: string;
    score?: number;
  } | null;
  zoneCounts?: Record<string, number>;
  compact?: boolean;
}

function findNode(zone?: string): ZoneCoordNode | undefined {
  if (!zone) return undefined;
  const lower = zone.toLowerCase();
  return CAMPUS_ZONE_NODES.find(
    (z) => z.name.toLowerCase() === lower || lower.includes(z.short.toLowerCase())
  );
}

export function CampusZoneAtlas({
  selectedZone,
  onSelectZone,
  highlightedPair,
  zoneCounts = {},
  compact = false,
}: CampusZoneAtlasProps) {
  const lostNode = findNode(highlightedPair?.lostZone);
  const foundNode = findNode(highlightedPair?.foundZone);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 overflow-hidden">
        <svg
          viewBox="0 0 560 410"
          className={`w-full ${compact ? 'h-48' : 'h-60'} select-none`}
          role="img"
          aria-label="Campus spatial proximity map across 8 campus zones"
        >
          {/* Subtle Architectural Campus Walkways */}
          <g stroke="var(--border-subtle)" strokeWidth="1" strokeDasharray="3 4" fill="none">
            <line x1="92" y1="190" x2="205" y2="175" />
            <line x1="205" y1="175" x2="360" y2="152" />
            <line x1="360" y1="152" x2="330" y2="58" />
            <line x1="205" y1="175" x2="145" y2="268" />
            <line x1="145" y1="268" x2="245" y2="305" />
            <line x1="145" y1="268" x2="105" y2="345" />
            <line x1="245" y1="305" x2="465" y2="358" />
            <line x1="205" y1="175" x2="245" y2="305" />
          </g>

          {/* Scale Grid Rings */}
          <circle
            cx="245"
            cy="225"
            r="155"
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="0.75"
            opacity="0.55"
          />

          {/* Coral Spatial Link Between Matched Lost & Found Zones */}
          {lostNode && foundNode && (
            <g className="coral-thread-glow">
              {lostNode.name === foundNode.name ? (
                <circle
                  cx={lostNode.x}
                  cy={lostNode.y}
                  r="22"
                  fill="none"
                  stroke="var(--accent-thread)"
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
              ) : (
                <path
                  d={`M ${lostNode.x} ${lostNode.y} Q ${(lostNode.x + foundNode.x) / 2} ${
                    Math.min(lostNode.y, foundNode.y) - 36
                  } ${foundNode.x} ${foundNode.y}`}
                  fill="none"
                  stroke="var(--accent-thread)"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  className="animate-draw-thread"
                />
              )}
            </g>
          )}

          {/* Zone Nodes */}
          {CAMPUS_ZONE_NODES.map((node) => {
            const isSelected = selectedZone === node.name;
            const isLost = lostNode?.name === node.name;
            const isFound = foundNode?.name === node.name;
            const count = zoneCounts[node.name] || 0;

            const fill = isSelected
              ? 'var(--accent-primary)'
              : isFound
              ? 'var(--accent-thread)'
              : isLost
              ? 'var(--accent-primary)'
              : 'var(--bg-surface-elevated)';

            const stroke =
              isSelected || isLost
                ? 'var(--accent-primary)'
                : isFound
                ? 'var(--accent-thread)'
                : 'var(--border-subtle)';

            return (
              <g
                key={node.name}
                className={onSelectZone ? 'cursor-pointer' : ''}
                onClick={() => onSelectZone?.(node.name)}
              >
                {(isSelected || isLost || isFound) && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r="15"
                    fill="none"
                    stroke={stroke}
                    strokeWidth="1.25"
                    opacity="0.5"
                  />
                )}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={isSelected || isLost || isFound ? 8 : 6.5}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth="1.75"
                />
                <text
                  x={node.x}
                  y={node.y + 21}
                  textAnchor="middle"
                  fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
                  fontSize="11"
                  fontWeight={isSelected ? '700' : '500'}
                  fontFamily="Manrope, sans-serif"
                >
                  {node.short}
                  {count > 0 ? ` (${count})` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {onSelectZone && (
        <div className="flex flex-wrap gap-1.5">
          {CAMPUS_ZONE_NODES.map((node) => {
            const active = selectedZone === node.name;
            const count = zoneCounts[node.name] || 0;
            return (
              <button
                key={node.name}
                type="button"
                onClick={() => onSelectZone(node.name)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  active
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                    : 'bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {node.short}
                {count > 0 ? ` · ${count}` : ''}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
