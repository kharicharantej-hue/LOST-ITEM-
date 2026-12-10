import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  LayoutGrid,
  List,
  QrCode,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { EnrichedCaseView, PublicItemView, StatsResponse } from '../../shared/types';
import { CampusZoneAtlas } from './CampusZoneAtlas';
import { ItemEvidenceVisual } from './ItemEvidenceVisual';
import { MatchThreadConnector } from './MatchThreadConnector';

interface CaseBoardViewProps {
  cases: EnrichedCaseView[];
  openItems: PublicItemView[];
  stats: StatsResponse | null;
  loading: boolean;
  onStartVerify: (c: EnrichedCaseView) => void;
  onOpenHandover: (c: EnrichedCaseView) => void;
  onGoReportLost: () => void;
  onGoReportFound: () => void;
}

type CaseFilter = 'all' | 'active' | 'handover' | 'flagged' | 'closed';
type ViewMode = 'spreads' | 'ledger';

function statusText(status: EnrichedCaseView['status']): { label: string; color: string } {
  switch (status) {
    case 'matched':
      return { label: 'Awaiting Verification', color: 'var(--accent-thread)' };
    case 'verifying':
      return { label: 'Verification Active', color: 'var(--accent-primary)' };
    case 'verified':
    case 'handover_ready':
      return { label: 'Verified · Pickup Ready', color: 'var(--accent-verified)' };
    case 'flagged':
      return { label: 'Flagged for Staff', color: 'var(--accent-warn)' };
    case 'closed':
      return { label: 'Returned & Closed', color: 'var(--accent-verified)' };
  }
}

export function CaseBoardView({
  cases,
  openItems,
  stats,
  loading,
  onStartVerify,
  onOpenHandover,
  onGoReportLost,
  onGoReportFound,
}: CaseBoardViewProps) {
  const [filter, setFilter] = useState<CaseFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('spreads');
  const [showAtlas, setShowAtlas] = useState(false);
  const [selectedZone, setSelectedZone] = useState<string>('');
  const [focusedCaseId, setFocusedCaseId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const zoneCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of cases) {
      if (c.lostItem?.zone) counts[c.lostItem.zone] = (counts[c.lostItem.zone] || 0) + 1;
      if (c.foundItem?.zone && c.foundItem.zone !== c.lostItem?.zone) {
        counts[c.foundItem.zone] = (counts[c.foundItem.zone] || 0) + 1;
      }
    }
    for (const it of openItems) {
      if (it.status === 'open' && it.zone) {
        counts[it.zone] = (counts[it.zone] || 0) + 1;
      }
    }
    return counts;
  }, [cases, openItems]);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filter === 'active' && c.status !== 'matched' && c.status !== 'verifying') return false;
      if (filter === 'handover' && c.status !== 'verified' && c.status !== 'handover_ready') return false;
      if (filter === 'flagged' && c.status !== 'flagged') return false;
      if (filter === 'closed' && c.status !== 'closed') return false;

      if (selectedZone) {
        const matchLost = c.lostItem?.zone === selectedZone;
        const matchFound = c.foundItem?.zone === selectedZone;
        if (!matchLost && !matchFound) return false;
      }

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = [
          c.id,
          c.category,
          c.lostItem?.title,
          c.lostItem?.zone,
          c.foundItem?.title,
          c.foundItem?.zone,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [cases, filter, selectedZone, search]);

  const unmatchedOpenItems = useMemo(
    () =>
      openItems.filter((it) => {
        if (it.status !== 'open') return false;
        if (selectedZone && it.zone !== selectedZone) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return `${it.title} ${it.category} ${it.zone} ${it.brand}`.toLowerCase().includes(q);
        }
        return true;
      }),
    [openItems, selectedZone, search]
  );

  const focusedCase =
    filteredCases.find((c) => c.id === focusedCaseId) || filteredCases[0] || null;

  return (
    <div className="space-y-7">
      {/* Hairline Recovery Ledger Strip */}
      <div className="evidence-surface rounded-[20px] grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
        {[
          {
            label: 'Items on Board',
            value: stats?.reported ?? openItems.length,
            detail: `${stats?.reportedLost ?? 0} lost · ${stats?.reportedFound ?? 0} found`,
          },
          {
            label: 'Linked Cases',
            value: stats?.matched ?? cases.length,
            detail: `${stats?.flagged ?? 0} flagged for review`,
          },
          {
            label: 'Returned Items',
            value: stats?.returned ?? 0,
            detail: 'QR handovers closed',
          },
          {
            label: 'Avg. Time to Match',
            value: `${stats?.averageHoursToMatch ?? 2.4}h`,
            detail: '72h decay window',
          },
        ].map((metric) => (
          <div key={metric.label} className="px-5 py-4 space-y-1">
            <p className="text-xs text-[var(--text-secondary)]">{metric.label}</p>
            <p className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
              {metric.value}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">{metric.detail}</p>
          </div>
        ))}
      </div>

      {/* Workspace Filter, View Mode & Spatial Atlas Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl evidence-surface">
            {(
              [
                ['all', 'All Cases'],
                ['active', 'Needs Verification'],
                ['handover', 'Handover Ready'],
                ['flagged', 'Flagged'],
                ['closed', 'Closed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  filter === key
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAtlas((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              showAtlas || selectedZone
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'evidence-surface text-[var(--text-primary)]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            {selectedZone ? `Zone: ${selectedZone}` : 'Campus Atlas'}
          </button>

          {selectedZone && (
            <button
              type="button"
              onClick={() => setSelectedZone('')}
              aria-label="Clear zone filter"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium evidence-surface text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl evidence-surface shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('spreads')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                viewMode === 'spreads'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              Spreads
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ledger')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                viewMode === 'ledger'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              Ledger
            </button>
          </div>

          <div className="relative flex-1 sm:w-64">
            <Search
              className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, zone, or case..."
              aria-label="Search cases"
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm evidence-surface text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            />
          </div>
        </div>
      </div>

      {/* Expandable Campus Spatial Proximity Atlas */}
      {showAtlas && (
        <section className="evidence-surface rounded-[20px] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold">Campus Spatial Proximity Atlas</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Select any campus building to filter cases and open items, or inspect the spatial distance thread for the highlighted match.
              </p>
            </div>
            {focusedCase && (
              <span className="font-mono-num text-xs text-[var(--accent-thread)]">
                Case #{focusedCase.id.slice(-6).toUpperCase()} · {focusedCase.lostItem?.zone} → {focusedCase.foundItem?.zone}
              </span>
            )}
          </div>
          <CampusZoneAtlas
            selectedZone={selectedZone}
            onSelectZone={(z) => setSelectedZone((prev) => (prev === z ? '' : z))}
            highlightedPair={
              focusedCase
                ? {
                    lostZone: focusedCase.lostItem?.zone,
                    foundZone: focusedCase.foundItem?.zone,
                    score: focusedCase.matchScore,
                  }
                : null
            }
            zoneCounts={zoneCounts}
            compact
          />
        </section>
      )}

      {/* Main Cases Area */}
      {loading ? (
        <div className="space-y-5">
          {[1, 2].map((n) => (
            <div key={n} className="evidence-surface rounded-[20px] p-6 h-64 animate-pulse opacity-60" />
          ))}
        </div>
      ) : filteredCases.length === 0 ? (
        <div className="evidence-surface rounded-[20px] p-10 text-center space-y-4">
          <h2 className="font-display text-2xl font-semibold">No matching case files</h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
            {selectedZone
              ? `No linked cases involve ${selectedZone} under the current filter.`
              : 'Submit a lost or found report and the Matching Agent will automatically score candidate pairs and link evidence here.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onGoReportLost}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap"
            >
              Report Lost Item
            </button>
            <button
              type="button"
              onClick={onGoReportFound}
              className="px-4 py-2 rounded-xl text-sm font-medium evidence-surface text-[var(--text-primary)] whitespace-nowrap"
            >
              Report Found Item
            </button>
          </div>
        </div>
      ) : viewMode === 'ledger' ? (
        /* High-Density Investigation Ledger Table */
        <div className="evidence-surface rounded-[20px] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                <th className="py-3 px-4 font-medium">Case</th>
                <th className="py-3 px-4 font-medium">Lost Report</th>
                <th className="py-3 px-4 font-medium">Found Submission</th>
                <th className="py-3 px-4 font-medium text-right">Match</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
              {filteredCases.map((c) => {
                const st = statusText(c.status);
                const isVerifiedState =
                  c.status === 'verified' || c.status === 'handover_ready' || c.status === 'closed';
                return (
                  <tr
                    key={c.id}
                    onMouseEnter={() => setFocusedCaseId(c.id)}
                    className="hover:bg-[var(--bg-canvas)]/60 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono-num text-xs">
                      #{c.id.slice(-6).toUpperCase()}
                      <div className="text-[11px] text-[var(--text-secondary)] capitalize font-sans">
                        {c.category}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[var(--text-primary)]">
                        {c.lostItem?.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {c.lostItem?.zone} · {c.lostItem?.reporterName}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[var(--text-primary)]">
                        {c.foundItem?.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {c.foundItem?.zone} · {c.foundItem?.photoIsBlurred ? 'Blurred photo' : 'Unsealed'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-[var(--accent-thread)]">
                      {Math.round(c.matchScore * 100)}%
                    </td>
                    <td className="py-3 px-4 text-xs font-medium" style={{ color: st.color }}>
                      {st.label}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isVerifiedState ? (
                        <button
                          type="button"
                          onClick={() => onOpenHandover(c)}
                          className="text-xs font-semibold text-[var(--accent-verified)] hover:underline whitespace-nowrap"
                        >
                          {c.status === 'closed' ? 'Receipt' : 'Handover QR'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onStartVerify(c)}
                          className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap"
                        >
                          Verify
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Signature Evidence Spreads with Coral Match Thread */
        <div className="space-y-6">
          {filteredCases.map((c) => {
            const st = statusText(c.status);
            const isVerifiedState =
              c.status === 'verified' || c.status === 'handover_ready' || c.status === 'closed';

            return (
              <article
                key={c.id}
                onMouseEnter={() => setFocusedCaseId(c.id)}
                className="evidence-surface rounded-[20px] p-5 md:p-6 space-y-5 transition-colors"
              >
                {/* Case Dossier Header (Zero-Pill typographic separators) */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                      Case #{c.id.slice(-6).toUpperCase()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{c.category}</span>
                    {c.requiresStaffApproval && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Staff release gate</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-medium" style={{ color: st.color }}>
                      {st.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    {c.status === 'closed' ? (
                      <button
                        type="button"
                        onClick={() => onOpenHandover(c)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-verified)] hover:underline whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Handover Receipt
                      </button>
                    ) : c.status === 'verified' || c.status === 'handover_ready' ? (
                      <button
                        type="button"
                        onClick={() => onOpenHandover(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-verified)] text-[#0E0B1F] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-verified)]"
                      >
                        <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                        Open Handover QR
                      </button>
                    ) : c.status === 'flagged' ? (
                      <button
                        type="button"
                        onClick={() => onStartVerify(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--accent-warn)] whitespace-nowrap shrink-0"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        Review Verification
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartVerify(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                      >
                        Verify Ownership
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Joined Lost & Found Evidence Folios */}
                <div className="flex flex-col md:flex-row items-stretch justify-between gap-4">
                  <div className="flex-1 space-y-3 min-w-0">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--accent-primary)]">Lost Folio</span>
                      <button
                        type="button"
                        onClick={() => setSelectedZone(c.lostItem?.zone || '')}
                        className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
                      >
                        {c.lostItem?.zone || 'Campus'}
                      </button>
                    </div>
                    <ItemEvidenceVisual
                      photoUrl={c.lostItem?.photoUrl || ''}
                      alt={c.lostItem?.title || 'Lost item'}
                      category={c.category}
                      blurred={false}
                    />
                    <div>
                      <h3 className="font-display text-lg font-semibold leading-snug text-[var(--text-primary)]">
                        {c.lostItem?.title || 'Lost Item'}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {c.lostItem?.brand} · {c.lostItem?.color} · {c.lostItem?.reporterName}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
                        {c.lostItem?.description}
                      </p>
                    </div>
                  </div>

                  <MatchThreadConnector score={c.matchScore} verified={isVerifiedState} />

                  <div className="flex-1 space-y-3 min-w-0">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--accent-thread)]">Found Folio</span>
                      <button
                        type="button"
                        onClick={() => setSelectedZone(c.foundItem?.zone || '')}
                        className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
                      >
                        {c.foundItem?.zone || 'Campus'}
                      </button>
                    </div>
                    <ItemEvidenceVisual
                      photoUrl={c.foundItem?.photoUrl || ''}
                      alt={c.foundItem?.title || 'Found item'}
                      category={c.category}
                      blurred={Boolean(c.foundItem?.photoIsBlurred)}
                    />
                    <div>
                      <h3 className="font-display text-lg font-semibold leading-snug text-[var(--text-primary)]">
                        {c.foundItem?.title || 'Found Item'}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {c.foundItem?.brand} · {c.foundItem?.color} · {c.foundItem?.reporterName}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
                        {c.foundItem?.description}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4-Factor Scoring Signal Bar */}
                <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {c.scoreBreakdown?.reasoning}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ['Appearance', c.scoreBreakdown?.appearance || 0],
                      ['Description', c.scoreBreakdown?.description || 0],
                      ['Time Decay', c.scoreBreakdown?.timeProximity || 0],
                      ['Zone Dist.', c.scoreBreakdown?.locationProximity || 0],
                    ].map(([label, val]) => {
                      const pct = Math.round(Number(val) * 100);
                      return (
                        <div key={String(label)} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono-num text-[var(--text-secondary)]">
                            <span>{label}</span>
                            <span className="text-[var(--text-primary)] font-semibold">{pct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: isVerifiedState
                                  ? 'var(--accent-verified)'
                                  : 'var(--accent-thread)',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Unmatched Open Evidence Pool */}
      <section className="space-y-4 pt-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold">Open Evidence Pool</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Unmatched campus reports waiting for an opposite-side submission
            </p>
          </div>
          <span className="font-mono-num text-xs text-[var(--text-secondary)]">
            {unmatchedOpenItems.length} open
          </span>
        </div>

        {unmatchedOpenItems.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)] evidence-surface rounded-2xl p-6">
            No unmatched open reports match your current filter.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {unmatchedOpenItems.map((item) => (
              <div key={item.id} className="evidence-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span
                    className="font-semibold capitalize"
                    style={{
                      color: item.type === 'lost' ? 'var(--accent-primary)' : 'var(--accent-thread)',
                    }}
                  >
                    {item.type} · {item.category}
                  </span>
                  <span>{item.zone}</span>
                </div>
                <ItemEvidenceVisual
                  photoUrl={item.photoUrl}
                  alt={item.title}
                  category={item.category}
                  blurred={item.photoIsBlurred}
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {item.brand} · {item.color}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
