export type ItemType = 'lost' | 'found';

export type ItemCategory =
  | 'phone'
  | 'wallet'
  | 'laptop'
  | 'keys'
  | 'bag'
  | 'bottle'
  | 'headphones'
  | 'glasses'
  | 'other';

export const HIGH_VALUE_CATEGORIES: ReadonlySet<ItemCategory> = new Set([
  'phone',
  'wallet',
  'laptop',
]);

export type ItemStatus = 'open' | 'matched' | 'returned' | 'archived';

export type CaseStatus =
  | 'matched'
  | 'verifying'
  | 'verified'
  | 'flagged'
  | 'handover_ready'
  | 'closed';

export type AgentName =
  | 'Intake'
  | 'Matching'
  | 'Verification'
  | 'Notification'
  | 'Handover';

export type UserRole = 'user' | 'staff';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  failedClaimCount: number;
  flaggedUser: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExtractedAttributes {
  category: ItemCategory;
  color: string;
  brand: string;
  visibleText: string;
  distinguishingMarks: string;
  suggestedTitle?: string;
}

export interface ItemDoc {
  id: string;
  type: ItemType;
  title: string;
  category: ItemCategory;
  color: string;
  brand: string;
  visibleText: string;
  distinguishingMarks: string;
  description: string;
  zone: string;
  occurredAt: string;
  status: ItemStatus;
  reporterUid: string;
  reporterName: string;
  participantUids: string[];
  blurredPhoto: string;
  sealedPhoto: string;
  sealedNote: string;
  followUpPrompt: string;
  isSeeded: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicItemView {
  id: string;
  type: ItemType;
  title: string;
  category: ItemCategory;
  color: string;
  brand: string;
  visibleText: string;
  distinguishingMarks: string;
  description: string;
  zone: string;
  occurredAt: string;
  status: ItemStatus;
  reporterUid: string;
  reporterName: string;
  photoUrl: string;
  photoIsBlurred: boolean;
  followUpPrompt: string;
  hasPrivateNote: boolean;
  isSeeded: boolean;
  createdAt?: string;
}

export interface ScoreBreakdown {
  appearance: number;
  description: number;
  timeProximity: number;
  locationProximity: number;
  reasoning: string;
}

export interface CaseDoc {
  id: string;
  lostItemId: string;
  foundItemId: string;
  lostUserId: string;
  foundUserId: string;
  participantUids: string[];
  category: ItemCategory;
  status: CaseStatus;
  matchScore: number;
  scoreBreakdown: ScoreBreakdown;
  questions: string[];
  answers: string[];
  verificationScore: number;
  verificationAttempts: number;
  verificationSummary: string;
  requiresStaffApproval: boolean;
  staffApproved: boolean;
  staffApprovedBy: string;
  flagReason: string;
  pickupPoint: string;
  pickupCode: string;
  qrCodeDataUrl: string;
  matchedAt: string;
  closedAt: string;
  isSeeded: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface EnrichedCaseView extends CaseDoc {
  lostItem: PublicItemView | null;
  foundItem: PublicItemView | null;
}

export interface AgentLogDoc {
  id: string;
  agent: AgentName;
  action: string;
  summary: string;
  caseId: string;
  itemId: string;
  actorUid: string;
  targetUid: string;
  participantUids: string[];
  severity: 'info' | 'success' | 'warning';
  isSeeded: boolean;
  createdAt?: string;
}

export type NotificationType =
  | 'match_found'
  | 'verified'
  | 'reminder'
  | 'flagged'
  | 'handover_ready';

export interface NotificationDoc {
  id: string;
  userId: string;
  createdByUid: string;
  caseId: string;
  type: NotificationType;
  title: string;
  message: string;
  recipientEmail: string;
  read: boolean;
  isSeeded: boolean;
  createdAt?: string;
}

export interface StatsResponse {
  reported: number;
  reportedLost: number;
  reportedFound: number;
  matched: number;
  returned: number;
  flagged: number;
  averageHoursToMatch: number;
}
