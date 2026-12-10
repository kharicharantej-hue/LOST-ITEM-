export type WorkspacePersona = 'staff' | 'claimant' | 'finder';

let activePersona: WorkspacePersona = 'staff';

export function setActivePersona(persona: WorkspacePersona): void {
  activePersona = persona;
}

export function getActivePersona(): WorkspacePersona {
  return activePersona;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-workspace-persona': activePersona,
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
    throw new Error(json?.error || `Request failed (${res.status})`);
  }

  return json as T;
}
