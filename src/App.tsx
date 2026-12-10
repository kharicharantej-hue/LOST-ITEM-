import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { LogOut, Moon, RefreshCw, Shield, Sun } from 'lucide-react';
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
import { MatchThreadConnector } from './components/MatchThreadConnector';
import { ReportItemView } from './components/ReportItemView';
import { StaffDashboardView } from './components/StaffDashboardView';
import { VerificationChatView } from './components/VerificationChatView';
import { apiFetch } from './lib/api';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';

type Screen =
  | 'board'
  | 'report-lost'
  | 'report-found'
  | 'verify'
  | 'handover'
  | 'staff';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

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
  const [loadingData, setLoadingData] = useState(false);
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
    if (!auth.currentUser) return;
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
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        refreshAll();
      } else {
        setUserProfile(null);
        setCases([]);
        setOpenItems([]);
        setLogs([]);
        setNotifications([]);
        setStats(null);
      }
    });
    return unsub;
  }, [refreshAll]);

  async function handleGoogleSignIn() {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setAuthError(err?.message || 'Google sign-in failed.');
    } finally {
      setSigningIn(false);
    }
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
  const isStaff = userProfile?.role === 'staff';

  return (
    <div className="min-h-screen flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setScreen('board')}
            className="font-display text-xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            Lost &amp; Found Detective
          </button>

          {/* Zone 2: Single-line Navigation Links */}
          {firebaseUser && (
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
          )}

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              >
                {signingIn ? 'Signing in...' : 'Sign in with Google'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <p className="text-sm text-[var(--text-secondary)]">Preparing evidence desk...</p>
        </main>
      ) : !firebaseUser ? (
        <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 py-12 md:py-20 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-medium text-[var(--accent-primary)]">
                Campus &amp; Event Recovery Platform
              </p>
              <h1 className="font-display text-4xl md:text-5xl font-semibold leading-[1.12] text-balance">
                Every lost item traced, verified, and returned with confidence.
              </h1>
              <p className="text-base text-[var(--text-secondary)] leading-relaxed max-w-xl">
                Five coordinated server agents inspect submitted photos, score visual and spatial proximity, challenge claimants with private ownership questions, and issue QR pickup passes.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="px-6 py-3 rounded-2xl text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                >
                  {signingIn ? 'Connecting Google Account...' : 'Sign in with Google'}
                </button>
                <button
                  type="button"
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl text-sm font-medium evidence-surface text-[var(--text-primary)]"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
                  {theme === 'dark' ? 'Light Theme' : 'Midnight Theme'}
                </button>
              </div>
              {authError && (
                <p role="alert" className="text-sm text-[var(--accent-thread)]">
                  {authError}
                </p>
              )}
            </div>

            {/* Visual Demonstration of Signature Coral Match Thread */}
            <div className="lg:col-span-6 evidence-surface rounded-[20px] p-6 space-y-5">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pb-3 border-b border-[var(--border-subtle)]">
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  Sample Case #PHONE-01
                </span>
                <span>Science Library · 93% Match</span>
              </div>
              <div className="flex flex-col md:flex-row items-center gap-3">
                <div className="flex-1 w-full rounded-xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--accent-primary)]">Lost Report</span>
                  <p className="font-display text-base font-semibold">Midnight Blue iPhone 15 Pro</p>
                  <p className="text-xs text-[var(--text-secondary)]">Clear MagSafe case · Crescent decal</p>
                </div>
                <MatchThreadConnector score={0.93} />
                <div className="flex-1 w-full rounded-xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--accent-thread)]">Found Submission</span>
                  <p className="font-display text-base font-semibold">Dark Blue Smartphone</p>
                  <p className="text-xs text-[var(--text-secondary)]">Blurred photo · Sealed lockscreen note</p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-4">
            {[
              ['01. Intake Vision', 'Extracts category, color, brand, and marks automatically from uploaded photos.'],
              ['02. Evidence Thread', 'Scores appearance, description, 72h time decay, and campus zone distance.'],
              ['03. Semantic Check', 'Generates 3 private ownership questions and judges meaning at 2-of-3 pass.'],
              ['04. QR Handover', 'Assigns pickup desk, generates verification QR, and enforces staff sign-off.'],
            ].map(([title, desc]) => (
              <div key={title} className="evidence-surface rounded-2xl p-5 space-y-1.5">
                <h2 className="font-display text-base font-semibold">{title}</h2>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </main>
      ) : (
        <div className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6 space-y-6">
          {/* Workspace Sub-Toolbar (Account context, mobile nav, theme switch) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">
                {userProfile?.displayName || firebaseUser.displayName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 capitalize">
                {isStaff && <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />}
                {userProfile?.role || 'user'} role
              </span>
              {stats && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {stats.matched} matched · {stats.returned} returned
                  </span>
                </>
              )}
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

              <button
                type="button"
                onClick={refreshAll}
                disabled={loadingData}
                aria-label="Refresh board"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium evidence-surface text-[var(--text-primary)]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Toggle color theme"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium evidence-surface text-[var(--text-primary)]"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5" aria-hidden="true" />}
                {theme === 'dark' ? 'Light' : 'Midnight'}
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
                  userRole={userProfile?.role || 'user'}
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
      )}
    </div>
  );
}
