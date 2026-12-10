import { useEffect, useState } from 'react';
import { BellRing, Check, Loader2, RotateCcw, ShieldAlert, UserCheck } from 'lucide-react';
import { EnrichedCaseView, StatsResponse, UserProfile } from '../../shared/types';
import { apiFetch } from '../lib/api';

interface StaffDashboardViewProps {
  cases: EnrichedCaseView[];
  stats: StatsResponse | null;
  onRefreshAll: () => Promise<void>;
  onOpenHandover: (c: EnrichedCaseView) => void;
}

export function StaffDashboardView({
  cases,
  stats,
  onRefreshAll,
  onOpenHandover,
}: StaffDashboardViewProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState('');
  const [error, setError] = useState('');

  async function loadUsers() {
    try {
      const res = await apiFetch<{ users: UserProfile[] }>('/api/staff/users');
      setUsers(res.users);
    } catch {
      // Non-critical if offline
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  const flaggedCases = cases.filter((c) => c.status === 'flagged');
  const pendingApprovals = cases.filter(
    (c) =>
      c.requiresStaffApproval &&
      !c.staffApproved &&
      (c.status === 'verified' || c.status === 'handover_ready')
  );
  const flaggedUsers = users.filter((u) => u.flaggedUser || u.failedClaimCount >= 2);

  async function handleApproveCase(caseId: string) {
    setError('');
    setActionMsg('');
    setBusyId(caseId);
    try {
      await apiFetch(`/api/cases/${caseId}/staff/approve`, { method: 'POST' });
      setActionMsg(`Approved case ${caseId.slice(-6).toUpperCase()} for handover.`);
      await onRefreshAll();
    } catch (err: any) {
      setError(err?.message || 'Approval failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnflagUser(uid: string) {
    setError('');
    setActionMsg('');
    setBusyId(uid);
    try {
      await apiFetch(`/api/staff/users/${uid}/unflag`, { method: 'POST' });
      setActionMsg('Cleared user verification flag.');
      await loadUsers();
    } catch (err: any) {
      setError(err?.message || 'Could not clear flag.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleReminders() {
    setError('');
    setActionMsg('');
    setBusyId('reminders');
    try {
      const res = await apiFetch<{ remindersSent: number }>('/api/notifications/reminders', {
        method: 'POST',
      });
      setActionMsg(
        res.remindersSent > 0
          ? `Notification Agent sent ${res.remindersSent} stuck-case reminder(s).`
          : 'No cases older than 24h currently need reminders.'
      );
      await onRefreshAll();
    } catch (err: any) {
      setError(err?.message || 'Reminder sweep failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetDemo() {
    setError('');
    setActionMsg('');
    setBusyId('reset');
    try {
      await apiFetch('/api/seed/reset', { method: 'POST' });
      setActionMsg('Reset demo dataset to 6 lost items, 6 found items, and 4 matched case files.');
      await onRefreshAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to reset demo data.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Staff Operations Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold">Staff Investigation Desk</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Review flagged claims, approve high-value handovers, and monitor recovery metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleReminders}
            disabled={busyId !== null}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--text-primary)] whitespace-nowrap disabled:opacity-60"
          >
            {busyId === 'reminders' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Send Stuck-Case Reminders
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            disabled={busyId !== null}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap disabled:opacity-60"
          >
            {busyId === 'reset' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Reset Demo
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="evidence-surface rounded-2xl p-4 text-sm text-[var(--accent-verified)] font-medium">
          {actionMsg}
        </div>
      )}
      {error && (
        <div role="alert" className="evidence-surface rounded-2xl p-4 text-sm text-[var(--accent-thread)] font-medium">
          {error}
        </div>
      )}

      {/* 4-Column Tabular KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Reported Items', value: stats?.reported ?? 0, sub: `${stats?.reportedLost ?? 0} lost · ${stats?.reportedFound ?? 0} found` },
          { label: 'Matched Cases', value: stats?.matched ?? 0, sub: `${stats?.flagged ?? 0} flagged` },
          { label: 'Returned & Closed', value: stats?.returned ?? 0, sub: 'Confirmed handovers' },
          { label: 'Avg. Time to Match', value: `${stats?.averageHoursToMatch ?? 0}h`, sub: 'Lost-to-match delta' },
        ].map((kpi) => (
          <div key={kpi.label} className="evidence-surface rounded-2xl p-5 space-y-1">
            <p className="text-xs text-[var(--text-secondary)]">{kpi.label}</p>
            <p className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
              {kpi.value}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* High-Value Handover Approvals */}
      <section className="evidence-surface rounded-[20px] p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <h3 className="font-display text-lg font-semibold">
            High-Value Release Approvals ({pendingApprovals.length})
          </h3>
          <span className="text-xs text-[var(--text-secondary)]">
            Phone · Wallet · Laptop
          </span>
        </div>

        {pendingApprovals.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            No verified high-value items awaiting staff sign-off.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {pendingApprovals.map((c) => (
              <div key={c.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold">
                    {c.lostItem?.title || c.category} ·{' '}
                    <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                      {c.pickupCode}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Claimant: {c.lostItem?.reporterName} · Pickup: {c.pickupPoint}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenHandover(c)}
                    className="text-xs font-medium text-[var(--accent-primary)] hover:underline whitespace-nowrap"
                  >
                    Inspect Pass
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApproveCase(c.id)}
                    disabled={busyId === c.id}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-verified)] text-[#0E0B1F] whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Approve Release
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Flagged Cases Queue */}
      <section className="evidence-surface rounded-[20px] p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <h3 className="font-display text-lg font-semibold flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[var(--accent-warn)]" aria-hidden="true" />
            Flagged Claims ({flaggedCases.length})
          </h3>
        </div>

        {flaggedCases.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">No flagged cases in queue.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {flaggedCases.map((c) => (
              <div key={c.id} className="py-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">
                      Case #{c.id.slice(-6).toUpperCase()} · {c.lostItem?.title}
                    </p>
                    <p className="text-xs text-[var(--accent-warn)] mt-0.5">{c.flagReason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApproveCase(c.id)}
                    disabled={busyId === c.id}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--text-primary)] whitespace-nowrap"
                  >
                    Override & Issue Handover
                  </button>
                </div>

                {c.questions.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    {c.questions.map((q, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                        <p className="text-[var(--text-secondary)]">{q}</p>
                        <p className="font-medium text-[var(--text-primary)]">
                          Answer: {c.answers[idx] || '—'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Flagged Users */}
      <section className="evidence-surface rounded-[20px] p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <h3 className="font-display text-lg font-semibold">
            Flagged Accounts ({flaggedUsers.length})
          </h3>
        </div>

        {flaggedUsers.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            No accounts flagged for repeated failed verification attempts.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {flaggedUsers.map((u) => (
              <div key={u.uid} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{u.displayName}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {u.email} · {u.failedClaimCount} failed claim(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleUnflagUser(u.uid)}
                  disabled={busyId === u.uid}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium evidence-surface text-[var(--text-primary)]"
                >
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear Flag
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
