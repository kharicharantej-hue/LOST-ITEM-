import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  return cachedConfig;
}

function getAdminAuthApp() {
  const cfg = getFirebaseConfig();
  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: cfg.projectId });
  return getAuth(app);
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string;
  idToken: string;
}

export async function verifyBearerToken(authHeader?: string): Promise<VerifiedCaller> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHENTICATED: Missing Bearer authorization token.');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new Error('UNAUTHENTICATED: Empty authorization token.');
  }
  const auth = getAdminAuthApp();
  const decoded = await auth.verifyIdToken(idToken);
  if (!decoded.uid || !decoded.email) {
    throw new Error('UNAUTHENTICATED: Token missing uid or email.');
  }
  return {
    uid: decoded.uid,
    email: decoded.email,
    emailVerified: Boolean(decoded.email_verified),
    name: typeof decoded.name === 'string' && decoded.name ? decoded.name : decoded.email.split('@')[0],
    picture: typeof decoded.picture === 'string' ? decoded.picture : '',
    idToken,
  };
}
