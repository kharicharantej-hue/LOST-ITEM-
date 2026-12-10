import {
  CaseDoc,
  EnrichedCaseView,
  ItemDoc,
  PublicItemView,
  UserRole,
} from '../shared/types.ts';
import { unsealSecret } from './cryptoSeal.ts';

export function sanitizeItemForViewer(
  item: ItemDoc,
  viewerUid: string,
  viewerRole: UserRole,
  caseVerified = false
): PublicItemView {
  const isOwner = item.reporterUid === viewerUid;
  const isStaff = viewerRole === 'staff';
  const canSeeFullFoundPhoto =
    item.type === 'lost' || isOwner || isStaff || caseVerified;

  let photoUrl = item.blurredPhoto || '';
  let photoIsBlurred = item.type === 'found' && !canSeeFullFoundPhoto;

  if (canSeeFullFoundPhoto && item.sealedPhoto) {
    const unsealed = unsealSecret(item.sealedPhoto);
    if (unsealed) {
      photoUrl = unsealed;
      photoIsBlurred = false;
    }
  }

  return {
    id: item.id,
    type: item.type,
    title: item.title,
    category: item.category,
    color: item.color,
    brand: item.brand,
    visibleText: item.visibleText,
    distinguishingMarks: item.distinguishingMarks,
    description: item.description,
    zone: item.zone,
    occurredAt: item.occurredAt,
    status: item.status,
    reporterUid: item.reporterUid,
    reporterName: item.reporterName,
    photoUrl,
    photoIsBlurred,
    followUpPrompt: item.followUpPrompt || '',
    hasPrivateNote: Boolean(item.sealedNote),
    isSeeded: Boolean(item.isSeeded),
    createdAt: item.createdAt,
  };
}

export function sanitizeCaseForViewer(
  c: CaseDoc,
  lostItem: ItemDoc | null,
  foundItem: ItemDoc | null,
  viewerUid: string,
  viewerRole: UserRole
): EnrichedCaseView {
  const caseVerified =
    c.status === 'verified' ||
    c.status === 'handover_ready' ||
    c.status === 'closed';

  return {
    ...c,
    lostItem: lostItem
      ? sanitizeItemForViewer(lostItem, viewerUid, viewerRole, caseVerified)
      : null,
    foundItem: foundItem
      ? sanitizeItemForViewer(foundItem, viewerUid, viewerRole, caseVerified)
      : null,
  };
}
