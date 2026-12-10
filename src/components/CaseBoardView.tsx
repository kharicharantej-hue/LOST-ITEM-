import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, QrCode, Search, ShieldAlert, Sparkles } from 'lucide-react';
import { EnrichedCaseView, PublicItemView } from '../../shared/types';
import { ItemEvidenceVisual } from './ItemEvidenceVisual';
import { MatchThreadConnector } from './MatchThreadConnector';

interface CaseBoardViewProps {
  cases: EnrichedCaseView[];
  openItems: PublicItemView[];
  loading: boolean;
  onStartVerify: (c: EnrichedCaseView) => void;
  onOpenHandover: (c: EnrichedCaseView) => void;
  onGoReportLost: () => void;
  onGoReportFound: () => void;
}

type CaseFilter = 'all' | 'active' | 'handover' | 'flagged' | 'closed';

function statusText(status: EnrichedCaseView['status']): { label: string; color: string } {
  switch (status) {
    case 'matched':
      return { label: 'Awaiting Verification', color: 'var(--accent-thread)' };
    case 'verifying':
      return { label: 'Verification In Progress', color: 'var(--accent-primary)' };
    case 'verified':
    case 'handover_ready':
      return { label: 'Verified · Ready for Pickup', color: 'var(--accent-verified)' };
    case 'flagged':
      return { label: 'Flagged for Staff Review', color: 'var(--accent-warn)' };
    case 'closed':
      return { label: 'Returned & Closed', color: 'var(--accent-verified)' };
  }
}

export function CaseBoardView({
  cases,
  openItems,
  loading,
  onStartVerify,
  onOpenHandover,
  onGoReportLost,
  onGoReportFound,
}: CaseBoardViewProps) {
  const [filter, setFilter] = useState<CaseFilter>('all');
  const [search, setSearch] = useState('');

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filter === 'active' && c.status !== 'matched' && c.status !== 'verifying') return false;
      if (filter === 'handover' && c.status !== 'verified' && c.status !== 'handover_ready') return false;
      if (filter === 'flagged' && c.status !== 'flagged') return false;
      if (filter === 'closed' && c.status !== 'closed') return false;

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
  }, [cases, filter, search]);

  const unmatchedOpenItems = useMemo(
    () => openItems.filter((it) => it.status === 'open'),
    [openItems]
  );

  return (
    <div className="space-y-8">
      {/* Workspace Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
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
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                filter === key
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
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

      {/* Case Files with Coral Thread */}
      {loading ? (
        <div className="space-y-5">
          {[1, 2].map((n) => (
            <div key={n} className="evidence-surface rounded-[20px] p-6 h-64 animate-pulse opacity-60" />
          ))}
        </div>
      ) : filteredCases.length === 0 ? (
        <div className="evidence-surface rounded-[20px] p-10 text-center space-y-4">
          <h2 className="font-display text-2xl font-semibold">No matching case files yet</h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
            Submit a lost or found report and the Matching Agent will automatically score candidate pairs and link evidence here.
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
      ) : (
        <div className="space-y-6">
          {filteredCases.map((c) => {
            const st = statusText(c.status);
            const isVerifiedState =
              c.status === 'verified' || c.status === 'handover_ready' || c.status === 'closed';

            return (
              <article
                key={c.id}
                className="evidence-surface rounded-[20px] p-5 md:p-6 space-y-5 transition-colors"
              >
                {/* Case Metadata Header (Zero-Pill typographic separators) */}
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
                        <span>High-Value Staff Sign-Off</span>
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
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-verified)] hover:underline whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Handover Receipt
                      </button>
                    ) : c.status === 'verified' || c.status === 'handover_ready' ? (
                      <button
                        type="button"
                        onClick={() => onOpenHandover(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-verified)] text-[#0E0B1F] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-verified)]"
                      >
                        <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                        Open Handover QR
                      </button>
                    ) : c.status === 'flagged' ? (
                      <button
                        type="button"
                        onClick={() => onStartVerify(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--accent-warn)] whitespace-nowrap"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        Review Verification
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartVerify(c)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                      >
                        Verify Ownership
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Joined Lost & Found Evidence Pair */}
                <div className="flex flex-col md:flex-row items-stretch justify-between gap-4">
                  {/* Lost Card */}
                  <div className="flex-1 space-y-3 min-w-0">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--accent-primary)]">Lost Report</span>
                      <span>{c.lostItem?.zone || 'Campus'}</span>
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
                        {c.lostItem?.brand} · {c.lostItem?.color} · Reported by {c.lostItem?.reporterName}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
                        {c.lostItem?.description}
                      </p>
                    </div>
                  </div>

                  {/* Signature Coral Match Thread */}
                  <MatchThreadConnector score={c.matchScore} verified={isVerifiedState} />

                  {/* Found Card */}
                  <div className="flex-1 space-y-3 min-w-0">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--accent-thread)]">Found Submission</span>
                      <span>{c.foundItem?.zone || 'Campus'}</span>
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
                        {c.foundItem?.brand} · {c.foundItem?.color} · Logged by {c.foundItem?.reporterName}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
                        {c.foundItem?.description}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4-Factor Score Breakdown Footer */}
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-secondary)] flex items-start gap-2 max-w-xl">
                    <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>{c.scoreBreakdown?.reasoning}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono-num text-[var(--text-secondary)] shrink-0">
                    <span>Appearance {Math.round((c.scoreBreakdown?.appearance || 0) * 100)}%</span>
                    <span>Description {Math.round((c.scoreBreakdown?.description || 0) * 100)}%</span>
                    <span>Time {Math.round((c.scoreBreakdown?.timeProximity || 0) * 100)}%</span>
                    <span>Zone {Math.round((c.scoreBreakdown?.locationProximity || 0) * 100)}%</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Unmatched Open Evidence Pool */}
      <section className="space-y-4 pt-4">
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
            All current reports have been linked to active case files.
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
