import { useState } from 'react';
import { Bell, Check, Clock, ShieldAlert } from 'lucide-react';
import { AgentLogDoc, NotificationDoc } from '../../shared/types';

interface AgentTimelineRailProps {
  logs: AgentLogDoc[];
  notifications: NotificationDoc[];
  onMarkNotificationRead: (id: string) => void;
  onOpenCase: (caseId: string) => void;
}

function formatRelTime(iso?: string): string {
  if (!iso) return 'Just now';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Recent';
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function agentAccentColor(agent: AgentLogDoc['agent'], severity: AgentLogDoc['severity']): string {
  if (severity === 'warning') return 'var(--accent-warn)';
  if (severity === 'success') return 'var(--accent-verified)';
  if (agent === 'Matching') return 'var(--accent-thread)';
  return 'var(--accent-primary)';
}

export function AgentTimelineRail({
  logs,
  notifications,
  onMarkNotificationRead,
  onOpenCase,
}: AgentTimelineRailProps) {
  const [tab, setTab] = useState<'timeline' | 'alerts'>('timeline');
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <aside
      aria-label="Agent Activity and Notifications"
      className="evidence-surface rounded-[20px] p-5 flex flex-col gap-4 h-fit lg:sticky lg:top-6"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setTab('timeline')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
              tab === 'timeline'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Agent Timeline
          </button>
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
              tab === 'alerts'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
          </button>
        </div>
        <span className="font-mono-num text-xs text-[var(--text-secondary)]">
          {tab === 'timeline' ? `${logs.length} events` : `${notifications.length} notices`}
        </span>
      </div>

      {tab === 'timeline' ? (
        <div className="space-y-4 max-h-[620px] overflow-y-auto pr-1">
          {logs.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
              Agent events appear here as items are reported, matched, verified, and handed over.
            </div>
          ) : (
            logs.slice(0, 30).map((log) => (
              <div
                key={log.id}
                className="pb-4 border-b border-[var(--border-subtle)] last:border-b-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] mb-1">
                  <span
                    className="font-semibold"
                    style={{ color: agentAccentColor(log.agent, log.severity) }}
                  >
                    {log.agent} Agent
                  </span>
                  <span className="font-mono-num flex items-center gap-1">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {formatRelTime(log.createdAt)}
                  </span>
                </div>
                <p className="text-sm font-medium text-[var(--text-primary)] leading-snug">
                  {log.action}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                  {log.summary}
                </p>
                {log.caseId && (
                  <button
                    type="button"
                    onClick={() => onOpenCase(log.caseId)}
                    className="mt-2 text-xs font-medium text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                  >
                    Inspect case file
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
          {notifications.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
              No notifications dispatched yet.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="pb-3.5 border-b border-[var(--border-subtle)] last:border-b-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] mb-1">
                  <span className="flex items-center gap-1.5 font-medium">
                    {n.type === 'flagged' ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-[var(--accent-warn)]" aria-hidden="true" />
                    ) : (
                      <Bell className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    )}
                    {n.read ? 'Read' : 'New notice'}
                  </span>
                  <span className="font-mono-num">{formatRelTime(n.createdAt)}</span>
                </div>
                <p className="text-sm font-medium text-[var(--text-primary)]">{n.title}</p>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                  {n.message}
                </p>
                {n.recipientEmail && (
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1 font-mono-num">
                    To: {n.recipientEmail}
                  </p>
                )}
                <div className="flex items-center gap-4 mt-2">
                  {n.caseId && (
                    <button
                      type="button"
                      onClick={() => onOpenCase(n.caseId)}
                      className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      Open case
                    </button>
                  )}
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => onMarkNotificationRead(n.id)}
                      className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
}
