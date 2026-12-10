import { useState } from 'react';
import { Camera, CheckCircle2, Loader2, Lock, MapPin, Sparkles, Upload } from 'lucide-react';
import {
  EnrichedCaseView,
  ExtractedAttributes,
  ItemCategory,
  ItemType,
  PublicItemView,
} from '../../shared/types';
import { apiFetch } from '../lib/api';
import { compressImageForUpload } from '../lib/imageUtils';
import { CAMPUS_ZONE_NODES, CampusZoneAtlas } from './CampusZoneAtlas';

const CATEGORIES: ItemCategory[] = [
  'phone',
  'wallet',
  'laptop',
  'keys',
  'bag',
  'bottle',
  'headphones',
  'glasses',
  'other',
];

interface ReportItemViewProps {
  mode: ItemType;
  onSubmitted: (result: { item: PublicItemView; matchedCase: EnrichedCaseView | null }) => void;
  onInspectCase: (c: EnrichedCaseView) => void;
}

export function ReportItemView({ mode, onSubmitted, onInspectCase }: ReportItemViewProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory>('phone');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [visibleText, setVisibleText] = useState('');
  const [distinguishingMarks, setDistinguishingMarks] = useState('');
  const [description, setDescription] = useState('');
  const [privateNote, setPrivateNote] = useState('');
  const [zone, setZone] = useState(CAMPUS_ZONE_NODES[2].name);
  const [occurredAt, setOccurredAt] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });

  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [blurredPhotoDataUrl, setBlurredPhotoDataUrl] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractStatus, setExtractStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<{
    item: PublicItemView;
    matchedCase: EnrichedCaseView | null;
  } | null>(null);

  const selectedZoneMeta = CAMPUS_ZONE_NODES.find((z) => z.name === zone);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setExtractStatus('');

    try {
      const { photoDataUrl: compressed, blurredPhotoDataUrl: blurred } =
        await compressImageForUpload(file);
      setPhotoDataUrl(compressed);
      setBlurredPhotoDataUrl(blurred);

      setExtracting(true);
      const res = await apiFetch<{ attributes: ExtractedAttributes; usedFallback: boolean }>(
        '/api/extract',
        {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: compressed }),
        }
      );

      const attr = res.attributes;
      setCategory(attr.category);
      if (attr.color && attr.color !== 'unknown') setColor(attr.color);
      if (attr.brand && attr.brand !== 'Unbranded') setBrand(attr.brand);
      if (attr.visibleText) setVisibleText(attr.visibleText);
      if (attr.distinguishingMarks) setDistinguishingMarks(attr.distinguishingMarks);
      if (!title && attr.suggestedTitle) setTitle(attr.suggestedTitle);

      setExtractStatus(
        res.usedFallback
          ? 'Photo attached. Vision helper applied baseline defaults — refine fields below.'
          : 'Intake Agent extracted attributes directly from your photo.'
      );
    } catch (err: any) {
      setError(err?.message || 'Could not process image.');
    } finally {
      setExtracting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const isoTime = new Date(occurredAt).toISOString();
      const res = await apiFetch<{ item: PublicItemView; matchedCase: EnrichedCaseView | null }>(
        '/api/items',
        {
          method: 'POST',
          body: JSON.stringify({
            type: mode,
            title,
            category,
            color: color || 'unknown',
            brand: brand || 'Unbranded',
            visibleText,
            distinguishingMarks,
            description,
            privateNote: mode === 'found' ? privateNote : '',
            zone,
            occurredAt: isoTime,
            photoDataUrl,
            blurredPhotoDataUrl,
          }),
        }
      );

      setOutcome(res);
      onSubmitted(res);
    } catch (err: any) {
      setError(err?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (outcome) {
    return (
      <div className="evidence-surface rounded-[20px] p-8 space-y-6">
        <div className="flex items-start gap-4">
          <CheckCircle2 className="w-7 h-7 text-[var(--accent-verified)] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-semibold">
              {mode === 'lost' ? 'Lost Report Indexed' : 'Found Submission Sealed'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Intake Agent logged <strong className="text-[var(--text-primary)]">{outcome.item.title}</strong> and ran the Matching Agent across open campus records.
            </p>
          </div>
        </div>

        {outcome.item.followUpPrompt && (
          <div className="rounded-2xl p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
            <p className="text-xs font-semibold text-[var(--accent-warn)]">Intake Agent Follow-Up</p>
            <p className="text-sm text-[var(--text-primary)]">{outcome.item.followUpPrompt}</p>
          </div>
        )}

        {outcome.matchedCase ? (
          <div className="rounded-2xl p-5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--accent-thread)]">
                Match Found · {Math.round(outcome.matchedCase.matchScore * 100)}% Confidence
              </span>
              <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                Case #{outcome.matchedCase.id.slice(-6).toUpperCase()}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {outcome.matchedCase.scoreBreakdown.reasoning}
            </p>
            <button
              type="button"
              onClick={() => onInspectCase(outcome.matchedCase!)}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
            >
              Open Verification Case
            </button>
          </div>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">
            No open opposite-side match reached the 55% threshold yet. You will be alerted automatically when a matching item arrives.
          </p>
        )}

        <button
          type="button"
          onClick={() => {
            setOutcome(null);
            setTitle('');
            setDescription('');
            setPrivateNote('');
            setPhotoDataUrl('');
            setBlurredPhotoDataUrl('');
            setExtractStatus('');
          }}
          className="px-4 py-2 rounded-xl text-sm font-medium evidence-surface text-[var(--text-primary)]"
        >
          Submit Another Report
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="evidence-surface rounded-[20px] p-6 md:p-8 space-y-6">
      <div className="space-y-1 pb-4 border-b border-[var(--border-subtle)]">
        <h2 className="font-display text-2xl font-semibold">
          {mode === 'lost' ? 'Report a Lost Item' : 'Log a Found Item'}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {mode === 'lost'
            ? 'Pin the campus zone, timing, and appearance details so the Matching Agent can link your report.'
            : 'Upload a photo for live attribute extraction. Private notes and full photos stay sealed until ownership is verified.'}
        </p>
      </div>

      {/* Photo Upload + Live Gemini Vision Extraction */}
      <div className="rounded-2xl p-5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold flex items-center gap-2">
              <Camera className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
              Evidence Photo {mode === 'found' ? '(Live Vision Extraction)' : '(Optional Reference)'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {mode === 'found'
                ? 'Automatically extracts category, color, brand, visible text, and distinguishing marks.'
                : 'Attach an old photo of your item to boost visual appearance scoring.'}
            </p>
          </div>

          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] cursor-pointer whitespace-nowrap shrink-0">
            {extracting ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-4 h-4" aria-hidden="true" />
            )}
            {extracting ? 'Analyzing Photo...' : photoDataUrl ? 'Replace Photo' : 'Upload Photo'}
            <input
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              className="sr-only"
            />
          </label>
        </div>

        {photoDataUrl && (
          <div className="flex flex-col sm:flex-row items-start gap-4 pt-2">
            <img
              src={photoDataUrl}
              alt="Uploaded evidence preview"
              className="w-36 h-28 object-cover rounded-xl border border-[var(--border-subtle)]"
            />
            <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
              {extractStatus && (
                <p className="text-[var(--accent-verified)] font-medium flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {extractStatus}
                </p>
              )}
              {mode === 'found' && (
                <p className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Claimants only see a blurred thumbnail until passing 2 of 3 verification questions.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Campus Zone Atlas Picker */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            Campus Zone * — <strong className="text-[var(--text-primary)]">{zone}</strong>
          </span>
          {selectedZoneMeta && (
            <span className="text-xs text-[var(--text-secondary)]">
              Assigned Desk: {selectedZoneMeta.desk}
            </span>
          )}
        </div>
        <CampusZoneAtlas selectedZone={zone} onSelectZone={setZone} compact />
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Item Title *</span>
          <input
            type="text"
            required
            minLength={2}
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={mode === 'lost' ? 'e.g., Olive Canvas Messenger Bag' : 'e.g., Dark Blue Smartphone'}
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Category *</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ItemCategory)}
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] capitalize focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Primary Color</span>
          <input
            type="text"
            maxLength={60}
            value={color}
            onChange={(e) => setColor(e.target.value)}
            placeholder="e.g., green, midnight blue, brown"
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Brand / Maker</span>
          <input
            type="text"
            maxLength={80}
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="e.g., Apple, Fjallraven, Sony"
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {mode === 'lost' ? 'Time Last Seen *' : 'Time Found *'}
          </span>
          <input
            type="datetime-local"
            required
            value={occurredAt}
            onChange={(e) => setOccurredAt(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono-num bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Visible Text / Stickers</span>
          <input
            type="text"
            maxLength={300}
            value={visibleText}
            onChange={(e) => setVisibleText(e.target.value)}
            placeholder="e.g., initials, label text, sticker wording"
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[var(--text-secondary)]">Distinguishing Marks</span>
        <input
          type="text"
          maxLength={500}
          value={distinguishingMarks}
          onChange={(e) => setDistinguishingMarks(e.target.value)}
          placeholder="e.g., enamel fox pin, cracked corner, silver crescent decal"
          className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-[var(--text-secondary)]">Description *</span>
        <textarea
          required
          minLength={4}
          maxLength={2000}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe where it was lost/found and any useful visual context..."
          className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
        />
      </label>

      {mode === 'found' && (
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--accent-primary)] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            Private Verification Note (Never shown to claimants)
          </span>
          <textarea
            rows={2}
            maxLength={3000}
            value={privateNote}
            onChange={(e) => setPrivateNote(e.target.value)}
            placeholder="e.g., Inside pocket has a blue Moleskine notebook and green fountain pen; lock screen wallpaper is a puppy."
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
        </label>
      )}

      {error && (
        <p role="alert" className="text-sm text-[var(--accent-thread)] font-medium">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="submit"
          disabled={submitting || extracting}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {submitting
            ? 'Running Intake & Matching...'
            : mode === 'lost'
            ? 'Submit Lost Report'
            : 'Submit Found Evidence'}
        </button>
      </div>
    </form>
  );
}
