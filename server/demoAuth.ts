import crypto from 'crypto';
import type { UserProfile, UserRole } from '../shared/types.ts';

const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const revokedTokenHashes = new Set<string>();

function getSigningKey(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return IN_MEMORY_SESSION_SECRET;
}

export interface DemoPresetConfig {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  title: string;
}

export const DEMO_PERSONAS: Record<'staff' | 'claimant' | 'finder', DemoPresetConfig> = {
  staff: {
    uid: 'demo_staff_maya',
    email: 'maya.lin@campus.edu',
    displayName: 'Maya Lin',
    role: 'staff',
    title: 'Campus Safety Investigator',
  },
  claimant: {
    uid: 'demo_user_alex',
    email: 'alex.rivera@campus.edu',
    displayName: 'Alex Rivera',
    role: 'user',
    title: 'Student Claimant',
  },
  finder: {
    uid: 'demo_user_sam',
    email: 'sam.chen@campus.edu',
    displayName: 'Sam Chen',
    role: 'user',
    title: 'Library Desk Finder',
  },
};

export interface VerifiedSession {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  tokenHash: string;
}

export function createDemoSessionToken(
  user: Pick<UserProfile, 'uid' | 'email' | 'displayName' | 'role'>
): string {
  const now = Date.now();
  const payload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `lfd.${encodedPayload}.${sig}`;
}

export function verifyDemoBearerToken(authHeader?: string): VerifiedSession {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHENTICATED: Missing Bearer authorization token.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'lfd') {
    throw new Error('UNAUTHENTICATED: Invalid session token format.');
  }

  const [, encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('UNAUTHENTICATED: Session signature mismatch.');
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  if (revokedTokenHashes.has(tokenHash)) {
    throw new Error('UNAUTHENTICATED: Session has been signed out.');
  }

  let parsed: { uid?: string; email?: string; displayName?: string; role?: UserRole; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('UNAUTHENTICATED: Malformed session payload.');
  }

  if (!parsed.uid || !parsed.email || !parsed.exp || Date.now() > parsed.exp) {
    throw new Error('UNAUTHENTICATED: Session expired. Please sign in again.');
  }

  return {
    uid: parsed.uid,
    email: parsed.email,
    displayName: parsed.displayName || parsed.email.split('@')[0],
    role: parsed.role === 'staff' ? 'staff' : 'user',
    tokenHash,
  };
}

export function revokeDemoToken(tokenHash: string): void {
  if (revokedTokenHashes.size > 5000) {
    revokedTokenHashes.clear();
  }
  revokedTokenHashes.add(tokenHash);
}
