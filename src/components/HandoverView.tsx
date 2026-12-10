import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, MapPin, ShieldCheck } from 'lucide-react';
import { EnrichedCaseView, UserRole } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { ItemEvidenceVisual } from './ItemEvidenceVisual';

interface HandoverViewProps {
  caseData: EnrichedCaseView;
  userRole: UserRole;
  onUpdated: (updated: EnrichedCaseView) => void;
  onBack: () => void;
}

export function HandoverView({ caseData, userRole, onUpdated, onBack }: HandoverViewProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isClosed = caseData.status === 'closed';
  const needsApproval = caseData.requiresStaffApproval && !caseData.staffApproved;

  async function handleStaffApprove() {
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ case: EnrichedCaseView }>(
        `/api/cases/${caseData.id}/staff/approve`,
        { method: 'POST' }
      );
      onUpdated(res.case);
    } catch (err: any) {
      setError(err?.message || 'Approval failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmHandover() {
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ case: EnrichedCaseView }>(
        `/api/cases/${caseData.id}/handover/confirm`,
        {
          method: 'POST',
          body: JSON.stringify({ approveHighValue: userRole === 'staff' }),
        }
      );
      onUpdated(res.case);
    } catch (err: any) {
      setError(err?.message || 'Could not confirm handover.');
    } finally {
      setBusy(false);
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

      {/* Tactile Claim Ticket Pass */}
      <div className="evidence-surface rounded-[20px] p-6 md:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <p className="text-xs font-mono-num text-[var(--text-secondary)]">
              Release Pass · Case #{caseData.id.slice(-6).toUpperCase()} · {caseData.category}
            </p>
            <h2 className="font-display text-2xl font-semibold mt-0.5">
              {isClosed ? 'Handover Completed' : 'Verified Pickup Pass'}
            </h2>
          </div>

          <span
            className="text-xs font-semibold"
            style={{ color: isClosed ? 'var(--accent-verified)' : 'var(--accent-primary)' }}
          >
            {isClosed ? 'Case Closed · Item Returned' : 'Ownership Verified'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          {/* QR Code & Release Code */}
          <div className="md:col-span-5 flex flex-col items-center text-center space-y-4">
            {caseData.qrCodeDataUrl ? (
              <img
                src={caseData.qrCodeDataUrl}
                alt={`Pickup QR code ${caseData.pickupCode}`}
                className="w-48 h-48 rounded-2xl border border-[var(--border-subtle)] bg-[#F7F3EE] p-2.5"
              />
            ) : (
              <div className="w-48 h-48 rounded-2xl border border-[var(--border-subtle)] flex items-center justify-center text-xs text-[var(--text-secondary)]">
                QR pending generation
              </div>
            )}
            <div className="space-y-1">
              <p className="text-xs text-[var(--text-secondary)]">Desk Verification Code</p>
              <p className="font-mono-num text-3xl font-bold tracking-wider text-[var(--accent-verified)]">
                {caseData.pickupCode || 'PENDING'}
              </p>
            </div>
          </div>

          {/* Pickup Location & Unsealed Evidence Preview */}
          <div className="md:col-span-7 space-y-5">
            <div className="space-y-1">
              <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                Assigned Campus Pickup Point
              </p>
              <p className="font-display text-xl font-semibold text-[var(--text-primary)]">
                {caseData.pickupPoint || 'Student Union Lost & Found Desk'}
              </p>
            </div>

            {caseData.foundItem && (
              <div className="space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Unsealed Evidence Photo (Unlocked after verification)
                </p>
                <ItemEvidenceVisual
                  photoUrl={caseData.foundItem.photoUrl}
                  alt={caseData.foundItem.title}
                  category={caseData.category}
                  blurred={false}
                />
              </div>
            )}

            {caseData.requiresStaffApproval && (
              <div className="flex items-start gap-2.5 text-xs pt-2 border-t border-[var(--border-subtle)]">
                <ShieldCheck
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{
                    color: caseData.staffApproved
                      ? 'var(--accent-verified)'
                      : 'var(--accent-warn)',
                  }}
                  aria-hidden="true"
                />
                <span>
                  {caseData.staffApproved
                    ? 'High-value item release approved by campus staff.'
                    : `High-value category (${caseData.category}): requires campus staff approval before final closure.`}
                </span>
              </div>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-[var(--accent-thread)] font-medium">
            {error}
          </p>
        )}

        <div className="ticket-perforation flex flex-wrap items-center justify-end gap-3 pt-5">
          {isClosed ? (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-[var(--accent-verified)]">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Returned on {caseData.closedAt ? new Date(caseData.closedAt).toLocaleString() : 'file'}
            </span>
          ) : (
            <>
              {needsApproval && userRole === 'staff' && (
                <button
                  type="button"
                  onClick={handleStaffApprove}
                  disabled={busy}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold evidence-surface text-[var(--accent-primary)] disabled:opacity-60"
                >
                  Approve High-Value Release
                </button>
              )}

              <button
                type="button"
                onClick={handleConfirmHandover}
                disabled={busy || (needsApproval && userRole !== 'staff')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent-verified)] text-[#0E0B1F] disabled:opacity-50"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {needsApproval && userRole !== 'staff'
                  ? 'Awaiting Staff Approval'
                  : 'Confirm Handover & Close Case'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
