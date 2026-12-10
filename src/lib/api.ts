import type { UserProfile, UserRole } from '../../shared/types';

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export async function loginDemo(payload: {
  preset?: 'staff' | 'claimant' | 'finder';
  displayName?: string;
  email?: string;
  role?: UserRole;
}): Promise<{ token: string; user: UserProfile }> {
  const res = await fetch('/api/auth/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `Demo login failed (${res.status})`);
  }
  setSessionToken(json.token);
  return json as { token: string; user: UserProfile };
}

export async function logoutDemo(): Promise<void> {
  const token = inMemorySessionToken;
  setSessionToken(null);
  if (!token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Ignore transient network errors on sign-out
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  if (!inMemorySessionToken) {
    throw new Error('Please start a demo session first.');
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemorySessionToken}`,
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text };
  }

  if (!res.ok) {
    if (res.status === 401) {
      setSessionToken(null);
    }
    throw new Error(json?.error || `Request failed (${res.status})`);
  }

  return json as T;
}
