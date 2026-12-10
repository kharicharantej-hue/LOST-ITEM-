import { useCallback, useEffect, useState } from 'react';
import { Moon, RefreshCw, Shield, Sun, UserCheck } from 'lucide-react';
import {
  AgentLogDoc,
  EnrichedCaseView,
  NotificationDoc,
  PublicItemView,
  StatsResponse,
  UserProfile,
} from '../shared/types';
import { AgentTimelineRail } from './components/AgentTimelineRail';
import { CaseBoardView } from './components/CaseBoardView';
import { HandoverView } from './components/HandoverView';
import { ReportItemView } from './components/ReportItemView';
import { StaffDashboardView } from './components/StaffDashboardView';
import { VerificationChatView } from './components/VerificationChatView';
import { apiFetch, setActivePersona, WorkspacePersona } from './lib/api';

type Screen =
  | 'board'
  | 'report-lost'
  | 'report-found'
  | 'verify'
  | 'handover'
  | 'staff';

export default function App() {
  const [persona, setPersona] = useState<WorkspacePersona>('staff');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('lfd-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [screen, setScreen] = useState<Screen>('board');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const [cases, setCases] = useState<EnrichedCaseView[]>([]);
  const [openItems, setOpenItems] = useState<PublicItemView[]>([]);
  const [logs, setLogs] = useState<AgentLogDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('lfd-theme', theme);
  }, [theme]);

  const refreshAll = useCallback(async () => {
    setLoadingData(true);
    setDataError('');
    try {
      const [meRes, casesRes, itemsRes, logsRes, notifsRes, statsRes] = await Promise.all([
        apiFetch<{ user: UserProfile }>('/api/me'),
        apiFetch<{ cases: EnrichedCaseView[] }>('/api/cases'),
        apiFetch<{ items: PublicItemView[] }>('/api/items'),
        apiFetch<{ logs: AgentLogDoc[] }>('/api/logs'),
        apiFetch<{ notifications: NotificationDoc[] }>('/api/notifications'),
        apiFetch<{ stats: StatsResponse }>('/api/stats'),
      ]);
      setUserProfile(meRes.user);
      setCases(casesRes.cases);
      setOpenItems(itemsRes.items);
      setLogs(logsRes.logs);
      setNotifications(notifsRes.notifications);
      setStats(statsRes.stats);
    } catch (err: any) {
      setDataError(err?.message || 'Unable to synchronize evidence board.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function handleSwitchPersona(next: WorkspacePersona) {
    setActivePersona(next);
    setPersona(next);
    if (next !== 'staff' && screen === 'staff') {
      setScreen('board');
    }
    await refreshAll();
  }

  async function handleMarkNotificationRead(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n))
      );
    } catch {
      // ignore transient error
    }
  }

  function handleCaseUpdated(updated: EnrichedCaseView) {
    setCases((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
    });
    refreshAll();
  }

  function openCaseFromRail(caseId: string) {
    const target = cases.find((c) => c.id === caseId);
    if (!target) {
      setScreen('board');
      return;
    }
    setSelectedCaseId(target.id);
    if (
      target.status === 'verified' ||
      target.status === 'handover_ready' ||
      target.status === 'closed'
    ) {
      setScreen('handover');
    } else {
      setScreen('verify');
    }
  }

  const selectedCase = cases.find((c) => c.id === selectedCaseId) || null;
  const isStaff = (userProfile?.role || (persona === 'staff' ? 'staff' : 'user')) === 'staff';

  return (
    <div className="min-h-screen flex flex-col evidence-canvas">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setScreen('board')}
            className="font-display text-xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            Lost &amp; Found Detective
          </button>

          {/* Zone 2: Single-line Navigation Links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--text-secondary)]">
            <button
              type="button"
              onClick={() => setScreen('board')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[var(--text-primary)] ${
                screen === 'board' ? 'text-[var(--accent-primary)] underline underline-offset-8' : ''
              }`}
            >
              Case Board
            </button>
            <button
              type="button"
              onClick={() => setScreen('report-lost')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[var(--text-primary)] ${
                screen === 'report-lost' ? 'text-[var(--accent-primary)] underline underline-offset-8' : ''
              }`}
            >
              Report Lost
            </button>
            <button
              type="button"
              onClick={() => setScreen('report-found')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[var(--text-primary)] ${
                screen === 'report-found' ? 'text-[var(--accent-primary)] underline underline-offset-8' : ''
              }`}
            >
              Report Found
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => setScreen('staff')}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[var(--text-primary)] ${
                  screen === 'staff' ? 'text-[var(--accent-primary)] underline underline-offset-8' : ''
                }`}
              >
                Staff Desk
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setScreen('report-found')}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              Log Found Item
            </button>
          </div>
        </div>
      </header>

      {/* Direct Workspace Content */}
      <div className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6 space-y-6">
        {/* Workspace Sub-Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">
              {userProfile?.displayName || 'Maya Lin'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 capitalize">
              {isStaff && <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />}
              {userProfile?.role || 'staff'} perspective
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile Nav Switcher */}
            <div className="flex md:hidden items-center gap-1 p-1 rounded-xl evidence-surface">
              {(
                [
                  ['board', 'Board'],
                  ['report-lost', 'Lost'],
                  ['report-found', 'Found'],
                  ...(isStaff ? ([['staff', 'Staff']] as const) : []),
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setScreen(key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                    screen === key
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Perspective Switcher */}
            <div className="flex items-center gap-1 p-1 rounded-xl evidence-surface">
              <span className="px-2 text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1">
                <UserCheck className="w-3 h-3" aria-hidden="true" />
                View:
              </span>
              {(
                [
                  ['staff', 'Staff'],
                  ['claimant', 'Claimant'],
                  ['finder', 'Finder'],
                ] as const
              ).map(([presetKey, label]) => (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => handleSwitchPersona(presetKey)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    persona === presetKey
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
              onClick={refreshAll}
              disabled={loadingData}
              aria-label="Refresh board"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium evidence-surface text-[var(--text-primary)] whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium evidence-surface text-[var(--text-primary)] whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
              {theme === 'dark' ? 'Cream' : 'Midnight'}
            </button>
          </div>
        </div>

        {dataError && (
          <div role="alert" className="evidence-surface rounded-2xl p-4 text-sm text-[var(--accent-thread)]">
            {dataError}
          </div>
        )}

        {/* Main Viewport + Persistent Agent Activity Timeline */}
        <div className="flex flex-col lg:flex-row gap-8 items-start">
          <main className="flex-1 min-w-0 w-full">
            {screen === 'board' && (
              <CaseBoardView
                cases={cases}
                openItems={openItems}
                stats={stats}
                loading={loadingData && cases.length === 0}
                onStartVerify={(c) => {
                  setSelectedCaseId(c.id);
                  setScreen('verify');
                }}
                onOpenHandover={(c) => {
                  setSelectedCaseId(c.id);
                  setScreen('handover');
                }}
                onGoReportLost={() => setScreen('report-lost')}
                onGoReportFound={() => setScreen('report-found')}
              />
            )}

            {screen === 'report-lost' && (
              <ReportItemView
                mode="lost"
                onSubmitted={() => {
                  refreshAll();
                }}
                onInspectCase={(c) => {
                  handleCaseUpdated(c);
                  setSelectedCaseId(c.id);
                  setScreen('verify');
                }}
              />
            )}

            {screen === 'report-found' && (
              <ReportItemView
                mode="found"
                onSubmitted={() => {
                  refreshAll();
                }}
                onInspectCase={(c) => {
                  handleCaseUpdated(c);
                  setSelectedCaseId(c.id);
                  setScreen('verify');
                }}
              />
            )}

            {screen === 'verify' && selectedCase && (
              <VerificationChatView
                caseData={selectedCase}
                onUpdated={handleCaseUpdated}
                onOpenHandover={(c) => {
                  setSelectedCaseId(c.id);
                  setScreen('handover');
                }}
                onBack={() => setScreen('board')}
              />
            )}

            {screen === 'handover' && selectedCase && (
              <HandoverView
                caseData={selectedCase}
                userRole={userProfile?.role || 'staff'}
                onUpdated={handleCaseUpdated}
                onBack={() => setScreen('board')}
              />
            )}

            {screen === 'staff' && isStaff && (
              <StaffDashboardView
                cases={cases}
                stats={stats}
                onRefreshAll={refreshAll}
                onOpenHandover={(c) => {
                  setSelectedCaseId(c.id);
                  setScreen('handover');
                }}
              />
            )}
          </main>

          <div className="w-full lg:w-[350px] shrink-0">
            <AgentTimelineRail
              logs={logs}
              notifications={notifications}
              onMarkNotificationRead={handleMarkNotificationRead}
              onOpenCase={openCaseFromRail}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
