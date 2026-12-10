import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { EnrichedCaseView } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { ItemEvidenceVisual } from './ItemEvidenceVisual';
import { MatchThreadConnector } from './MatchThreadConnector';

interface VerificationChatViewProps {
  caseData: EnrichedCaseView;
  onUpdated: (updated: EnrichedCaseView) => void;
  onOpenHandover: (c: EnrichedCaseView) => void;
  onBack: () => void;
}

export function VerificationChatView({
  caseData,
  onUpdated,
  onOpenHandover,
  onBack,
}: VerificationChatViewProps) {
  const [answers, setAnswers] = useState<string[]>(() =>
    caseData.answers.length === 3 ? caseData.answers : ['', '', '']
  );
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastResult, setLastResult] = useState<{
    passed: boolean;
    userFlagged: boolean;
  } | null>(null);

  const isVerified =
    caseData.status === 'verified' ||
    caseData.status === 'handover_ready' ||
    caseData.status === 'closed';

  async function handleStartChallenge() {
    setError('');
    setStarting(true);
    try {
      const res = await apiFetch<{ case: EnrichedCaseView }>(
        `/api/cases/${caseData.id}/verify/start`,
        { method: 'POST' }
      );
      onUpdated(res.case);
    } catch (err: any) {
      setError(err?.message || 'Could not start verification.');
    } finally {
      setStarting(false);
    }
  }

  async function handleSubmitAnswers(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        case: EnrichedCaseView;
        passed: boolean;
        userFlagged: boolean;
      }>(`/api/cases/${caseData.id}/verify/answer`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setLastResult({ passed: res.passed, userFlagged: res.userFlagged });
      onUpdated(res.case);
    } catch (err: any) {
      setError(err?.message || 'Could not evaluate answers.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to Case Board
      </button>

      {/* Case Evidence Header */}
      <div className="evidence-surface rounded-[20px] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <p className="text-xs text-[var(--text-secondary)] font-mono-num">
              Case #{caseData.id.slice(-6).toUpperCase()} · {caseData.category}
            </p>
            <h2 className="font-display text-2xl font-semibold mt-0.5">
              Ownership Verification Transcript
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            Private finder notes remain sealed
          </span>
        </div>

        <div className="flex flex-col md:flex-row items-stretch justify-between gap-4">
          <div className="flex-1 space-y-2">
            <p className="text-xs font-semibold text-[var(--accent-primary)]">Lost Report</p>
            <ItemEvidenceVisual
              photoUrl={caseData.lostItem?.photoUrl || ''}
              alt={caseData.lostItem?.title || 'Lost item'}
              category={caseData.category}
            />
            <p className="text-sm font-medium">{caseData.lostItem?.title}</p>
          </div>

          <MatchThreadConnector score={caseData.matchScore} verified={isVerified} />

          <div className="flex-1 space-y-2">
            <p className="text-xs font-semibold text-[var(--accent-thread)]">Found Submission</p>
            <ItemEvidenceVisual
              photoUrl={caseData.foundItem?.photoUrl || ''}
              alt={caseData.foundItem?.title || 'Found item'}
              category={caseData.category}
              blurred={Boolean(caseData.foundItem?.photoIsBlurred)}
            />
            <p className="text-sm font-medium">{caseData.foundItem?.title}</p>
          </div>
        </div>
      </div>

      {/* Verification Interrogation Transcript */}
      <div className="evidence-surface rounded-[20px] p-6 space-y-6">
        {caseData.questions.length === 0 && !isVerified ? (
          <div className="py-6 text-center space-y-4">
            <ShieldCheck className="w-9 h-9 mx-auto text-[var(--accent-primary)]" aria-hidden="true" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-display text-xl font-semibold">
                Ready for 3-Question Verification
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                The Verification Agent will compose 3 questions from sealed details on the found item. Answer at least 2 of 3 by meaning to unlock pickup.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartChallenge}
              disabled={starting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] disabled:opacity-60"
            >
              {starting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {starting ? 'Preparing Questions...' : 'Generate Ownership Questions'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitAnswers} className="space-y-6">
            <div className="divide-y divide-[var(--border-subtle)]">
              {caseData.questions.map((q, idx) => (
                <div key={idx} className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="font-mono-num text-xs font-semibold text-[var(--accent-primary)] pt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--text-secondary)]">Verification Agent Prompt</p>
                      <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                        {q}
                      </p>
                    </div>
                  </div>
                  <div className="pl-7">
                    <input
                      type="text"
                      required
                      disabled={isVerified}
                      value={answers[idx] || ''}
                      onChange={(e) => {
                        const next = [...answers];
                        next[idx] = e.target.value;
                        setAnswers(next);
                      }}
                      placeholder="Your answer by memory or detail..."
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                    />
                  </div>
                </div>
              ))}
            </div>

            {caseData.verificationSummary && (
              <div className="rounded-2xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start gap-3">
                {isVerified ? (
                  <CheckCircle2 className="w-5 h-5 text-[var(--accent-verified)] shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-[var(--accent-warn)] shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {caseData.verificationSummary}
                  </p>
                  {lastResult?.userFlagged && (
                    <p className="text-xs text-[var(--accent-warn)]">
                      Multiple failed claims detected — your account has been queued for campus staff review.
                    </p>
                  )}
                </div>
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-[var(--accent-thread)] font-medium">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <p className="text-xs text-[var(--text-secondary)]">
                Per-answer correctness is never disclosed to protect item security.
              </p>
              {isVerified ? (
                <button
                  type="button"
                  onClick={() => onOpenHandover(caseData)}
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent-verified)] text-[#0E0B1F]"
                >
                  Continue to Pickup & QR
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {submitting ? 'Evaluating Meaning...' : 'Submit Answers'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
