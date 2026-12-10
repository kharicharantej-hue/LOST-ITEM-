import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, LogOut, Moon, RefreshCw, Shield, Sun, UserCheck } from 'lucide-react';
import {
  AgentLogDoc,
  EnrichedCaseView,
  NotificationDoc,
  PublicItemView,
  StatsResponse,
  UserProfile,
  UserRole,
} from '../shared/types';
import { AgentTimelineRail } from './components/AgentTimelineRail';
import { CampusZoneAtlas } from './components/CampusZoneAtlas';
import { CaseBoardView } from './components/CaseBoardView';
import { HandoverView } from './components/HandoverView';
import { MatchThreadConnector } from './components/MatchThreadConnector';
import { ReportItemView } from './components/ReportItemView';
import { StaffDashboardView } from './components/StaffDashboardView';
import { VerificationChatView } from './components/VerificationChatView';
import { apiFetch, getSessionToken, loginDemo, logoutDemo } from './lib/api';

type Screen =
  | 'board'
  | 'report-lost'
  | 'report-found'
  | 'verify'
  | 'handover'
  | 'staff';

const PREVIEW_FACTORS = [
  { key: 'appearance', label: 'Appearance & Visuals', weight: '35%', score: '95%', note: 'Apple midnight blue smartphone in clear MagSafe ring case with crescent decal.' },
  { key: 'description', label: 'Description & Marks', weight: '25%', score: '91%', note: 'Matches study-table location details and transparent ring case description.' },
  { key: 'time', label: '72h Time Proximity', weight: '20%', score: '97%', note: 'Found 2 hours after last seen window on Science Library Level 2.' },
  { key: 'zone', label: 'Campus Zone Distance', weight: '20%', score: '100%', note: 'Both reports originate inside Science Library.' },
] as const;

export default function App() {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingInKey, setSigningInKey] = useState<string | null>(null);
  const [showCustomDemo, setShowCustomDemo] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customRole, setCustomRole] = useState<UserRole>('user');
  const [activePreviewFactor, setActivePreviewFactor] = useState<string>('appearance');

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
    if (!getSessionToken()) return;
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

  async function handleDemoEnter(preset: 'staff' | 'claimant' | 'finder') {
    setAuthError('');
    setSigningInKey(preset);
    try {
      const { user } = await loginDemo({ preset });
      setUserProfile(user);
      if (preset !== 'staff' && screen === 'staff') {
        setScreen('board');
      }
      await refreshAll();
    } catch (err: any) {
      setAuthError(err?.message || 'Could not start demo session.');
    } finally {
      setSigningInKey(null);
    }
  }

  async function handleCustomDemoSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setSigningInKey('custom');
    try {
      const { user } = await loginDemo({
        displayName: customName.trim(),
        role: customRole,
      });
      setUserProfile(user);
      setScreen('board');
      await refreshAll();
    } catch (err: any) {
      setAuthError(err?.message || 'Could not create custom demo session.');
    } finally {
      setSigningInKey(null);
    }
  }

  async function handleSignOut() {
    await logoutDemo();
    setUserProfile(null);
    setCases([]);
    setOpenItems([]);
    setLogs([]);
    setNotifications([]);
    setStats(null);
    setSelectedCaseId(null);
    setScreen('board');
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
  const currentPreview =
    PREVIEW_FACTORS.find((f) => f.key === activePreviewFactor) || PREVIEW_FACTORS[0];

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
          {userProfile && (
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
            {userProfile ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold evidence-surface text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                End Demo Session
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleDemoEnter('staff')}
                disabled={signingInKey !== null}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              >
                {signingInKey === 'staff' ? 'Opening Desk...' : 'Enter Staff Demo'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      {!userProfile ? (
        <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-10 md:py-16 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Left Column: Direct Demo Login Desk */}
            <div className="lg:col-span-6 flex flex-col justify-between space-y-7">
              <div className="space-y-4">
                <p className="text-xs font-medium text-[var(--accent-primary)]">
                  Campus &amp; Event Evidence Desk
                </p>
                <h1 className="font-display text-4xl md:text-5xl font-semibold leading-[1.1] text-balance">
                  Every lost belonging traced, challenged, and returned.
                </h1>
                <p className="text-base text-[var(--text-secondary)] leading-relaxed max-w-xl">
                  Launch directly into the live case board as a campus investigator, student claimant, or desk finder. No external sign-in required.
                </p>
              </div>

              {/* Direct 1-Click Demo Personas */}
              <div className="space-y-3">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  Choose a direct demo session:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => handleDemoEnter('staff')}
                    disabled={signingInKey !== null}
                    className="text-left p-4 rounded-2xl bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] space-y-1.5 transition-opacity disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Staff Detective</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </div>
                    <p className="font-display text-base font-semibold">Maya Lin</p>
                    <p className="text-[11px] opacity-80">Full board, approvals &amp; reset</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoEnter('claimant')}
                    disabled={signingInKey !== null}
                    className="text-left p-4 rounded-2xl evidence-surface text-[var(--text-primary)] space-y-1.5 hover:border-[var(--accent-primary)] transition-colors disabled:opacity-60"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--accent-primary)]">
                        Claimant
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    </div>
                    <p className="font-display text-base font-semibold">Alex Rivera</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Report lost &amp; verify ownership
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoEnter('finder')}
                    disabled={signingInKey !== null}
                    className="text-left p-4 rounded-2xl evidence-surface text-[var(--text-primary)] space-y-1.5 hover:border-[var(--accent-thread)] transition-colors disabled:opacity-60"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--accent-thread)]">
                        Finder Desk
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    </div>
                    <p className="font-display text-base font-semibold">Sam Chen</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Log found photos &amp; sealed notes
                    </p>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowCustomDemo((v) => !v)}
                    className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    {showCustomDemo ? 'Hide custom persona' : 'Or enter with a custom demo name'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {theme === 'dark' ? (
                      <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {theme === 'dark' ? 'Switch to Archival Cream' : 'Switch to Midnight'}
                  </button>
                </div>

                {showCustomDemo && (
                  <form
                    onSubmit={handleCustomDemoSubmit}
                    className="evidence-surface rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                  >
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Your name (e.g., Jordan Lee)"
                      aria-label="Custom demo name"
                      className="flex-1 px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    />
                    <select
                      value={customRole}
                      onChange={(e) => setCustomRole(e.target.value as UserRole)}
                      aria-label="Custom demo role"
                      className="px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      <option value="user">Campus Member</option>
                      <option value="staff">Staff Investigator</option>
                    </select>
                    <button
                      type="submit"
                      disabled={signingInKey !== null}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] whitespace-nowrap"
                    >
                      Enter Desk
                    </button>
                  </form>
                )}

                {authError && (
                  <p role="alert" className="text-sm text-[var(--accent-thread)]">
                    {authError}
                  </p>
                )}
              </div>
            </div>

            {/* Right Column: Interactive Forensic Evidence Dossier & Spatial Map */}
            <div className="lg:col-span-6 evidence-surface rounded-[20px] p-6 flex flex-col justify-between space-y-5">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pb-3 border-b border-[var(--border-subtle)]">
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  Live Dossier #PHONE-01
                </span>
                <span>Science Library · 93% Match</span>
              </div>

              <div className="flex flex-col md:flex-row items-center gap-3">
                <div className="flex-1 w-full rounded-xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--accent-primary)]">Lost Folio</span>
                  <p className="font-display text-base font-semibold">Midnight Blue iPhone 15 Pro</p>
                  <p className="text-xs text-[var(--text-secondary)]">Clear MagSafe ring · Crescent decal</p>
                </div>
                <MatchThreadConnector score={0.93} />
                <div className="flex-1 w-full rounded-xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--accent-thread)]">Found Folio</span>
                  <p className="font-display text-base font-semibold">Dark Blue Smartphone</p>
                  <p className="text-xs text-[var(--text-secondary)]">Blurred preview · Sealed lockscreen note</p>
                </div>
              </div>

              {/* Interactive Scoring Signal Inspector */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex flex-wrap gap-1.5">
                  {PREVIEW_FACTORS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setActivePreviewFactor(f.key)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        activePreviewFactor === f.key
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {f.label} · {f.score}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  <span className="font-mono-num text-[var(--text-primary)] font-semibold mr-2">
                    Weight {currentPreview.weight}
                  </span>
                  {currentPreview.note}
                </p>
              </div>

              <CampusZoneAtlas
                highlightedPair={{ lostZone: 'Science Library', foundZone: 'Engineering Hall' }}
                compact
              />
            </div>
          </div>

          {/* 4-Step Editorial Workflow Strip (No repetitive bordered card boxes) */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 pt-8 border-t border-[var(--border-subtle)]">
            {[
              ['01. Intake Vision', 'Extracts category, color, brand, and marks automatically from uploaded photos.'],
              ['02. Coral Signal Thread', 'Scores visual appearance, description similarity, 72h time decay, and campus zone proximity.'],
              ['03. Private Challenge', 'Composes 3 ownership questions from sealed finder notes and passes at 2 of 3 by meaning.'],
              ['04. QR Desk Handover', 'Assigns pickup desk, generates verification QR, and enforces staff sign-off for high-value items.'],
            ].map(([title, desc]) => (
              <div key={title} className="space-y-1.5">
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  {title}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </main>
      ) : (
        <div className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6 space-y-6">
          {/* Workspace Sub-Toolbar (Persona switcher, mobile nav, refresh, theme) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">
                {userProfile.displayName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 capitalize">
                {isStaff && <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />}
                {userProfile.role} role
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{userProfile.email}</span>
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

              {/* Quick Demo Persona Switcher */}
              <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl evidence-surface">
                <span className="px-2 text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1">
                  <UserCheck className="w-3 h-3" aria-hidden="true" />
                  Switch:
                </span>
                {(
                  [
                    ['staff', 'Staff'],
                    ['claimant', 'Claimant'],
                    ['finder', 'Finder'],
                  ] as const
                ).map(([presetKey, label]) => {
                  const isCurrent =
                    (presetKey === 'staff' && userProfile.uid === 'demo_staff_maya') ||
                    (presetKey === 'claimant' && userProfile.uid === 'demo_user_alex') ||
                    (presetKey === 'finder' && userProfile.uid === 'demo_user_sam');
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => handleDemoEnter(presetKey)}
                      disabled={signingInKey !== null}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        isCurrent
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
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
                  userRole={userProfile.role}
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
