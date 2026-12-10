import crypto from 'crypto';
import { getFirebaseConfig } from './firebaseAuth.ts';

function getSealKey(): Buffer {
  const configured = process.env.EVIDENCE_SEAL_KEY?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  const cfg = getFirebaseConfig();
  return crypto
    .createHash('sha256')
    .update(`lfd-evidence-seal:${cfg.projectId}:${cfg.firestoreDatabaseId}`)
    .digest();
}

export function sealSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = getSealKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `seal:v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function unsealSecret(sealed: string): string {
  if (!sealed) return '';
  if (!sealed.startsWith('seal:v1:')) return sealed;
  const parts = sealed.split(':');
  if (parts.length !== 5) return '';
  const [, , ivB64, tagB64, dataB64] = parts;
  try {
    const key = getSealKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function makeBlurredSvgFallback(label: string, colorHint: string): string {
  const safeLabel = label.replace(/[<>&"']/g, '').slice(0, 32) || 'Protected Evidence';
  const fill = colorHint || '#3B2F8F';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
    <defs>
      <filter id="b"><feGaussianBlur stdDeviation="24"/></filter>
      <radialGradient id="g" cx="50%" cy="45%" r="55%">
        <stop offset="0%" stop-color="#B7A6FF" stop-opacity="0.55"/>
        <stop offset="55%" stop-color="${fill}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#0E0B1F" stop-opacity="0.95"/>
      </radialGradient>
    </defs>
    <rect width="400" height="300" fill="#181433"/>
    <ellipse cx="200" cy="150" rx="145" ry="95" fill="url(#g)" filter="url(#b)"/>
    <text x="200" y="148" text-anchor="middle" fill="#F5EFE6" font-family="sans-serif" font-size="14" opacity="0.85">Blurred until ownership verified</text>
    <text x="200" y="172" text-anchor="middle" fill="#9A93C4" font-family="sans-serif" font-size="11" opacity="0.7">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
