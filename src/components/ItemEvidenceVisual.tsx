import { useState } from 'react';
import { Lock } from 'lucide-react';
import { ItemCategory } from '../../shared/types';

interface ItemEvidenceVisualProps {
  photoUrl: string;
  alt: string;
  category: ItemCategory;
  blurred?: boolean;
}

function CategoryGlyph({ category }: { category: ItemCategory }) {
  switch (category) {
    case 'phone':
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <rect x="19" y="8" width="26" height="48" rx="5" />
          <line x1="28" y1="13" x2="36" y2="13" strokeLinecap="round" />
          <circle cx="32" cy="49" r="2" fill="currentColor" />
        </svg>
      );
    case 'wallet':
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <rect x="10" y="16" width="44" height="32" rx="5" />
          <path d="M38 28h16v8H38a4 4 0 0 1 0-8z" />
          <circle cx="42" cy="32" r="1.5" fill="currentColor" />
        </svg>
      );
    case 'laptop':
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <rect x="12" y="14" width="40" height="26" rx="3" />
          <path d="M7 44h50l-3 6H10l-3-6z" />
        </svg>
      );
    case 'headphones':
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <path d="M14 36v-4a18 18 0 0 1 36 0v4" />
          <rect x="11" y="34" width="9" height="16" rx="4" />
          <rect x="44" y="34" width="9" height="16" rx="4" />
        </svg>
      );
    case 'glasses':
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <circle cx="20" cy="34" r="9" />
          <circle cx="44" cy="34" r="9" />
          <path d="M29 33c2-2 4-2 6 0M11 33l4-10M53 33l-4-10" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" className="w-12 h-12 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.75">
          <rect x="14" y="18" width="36" height="30" rx="5" />
          <path d="M24 18v-4a8 8 0 0 1 16 0v4" />
        </svg>
      );
  }
}

export function ItemEvidenceVisual({
  photoUrl,
  alt,
  category,
  blurred = false,
}: ItemEvidenceVisualProps) {
  const [failed, setFailed] = useState(false);

  if (!photoUrl || failed) {
    return (
      <div className="relative h-36 w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-gradient-to-br from-[var(--bg-surface-elevated)] to-[var(--bg-canvas)] flex flex-col items-center justify-center gap-2 text-[var(--text-secondary)]">
        <CategoryGlyph category={category} />
        <span className="text-xs tracking-wide capitalize">{category} evidence file</span>
      </div>
    );
  }

  return (
    <div className="relative h-36 w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
      <img
        src={photoUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover transition-transform duration-300 ${
          blurred ? 'blur-lg scale-110 opacity-80' : ''
        }`}
      />
      {blurred && (
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/20 flex flex-col items-center justify-center p-3 text-center">
          <Lock className="w-4 h-4 text-[#F5EFE6] mb-1.5" aria-hidden="true" />
          <span className="text-xs font-medium text-[#F5EFE6]">
            Preview blurred until verified
          </span>
        </div>
      )}
    </div>
  );
}
