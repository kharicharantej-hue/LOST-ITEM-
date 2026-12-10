import { getFirebaseConfig } from './firebaseAuth.ts';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

const INTEGER_KEYS = new Set([
  'failedClaimCount',
  'verificationScore',
  'verificationAttempts',
]);

function getBaseRoot() {
  const cfg = getFirebaseConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return {
    projectId: cfg.projectId,
    databaseId: dbId,
    docPrefix: `projects/${cfg.projectId}/databases/${dbId}/documents`,
    apiBase: `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${dbId}/documents`,
  };
}

export function toFirestoreValue(val: unknown, keyHint?: string): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val) && (keyHint ? INTEGER_KEYS.has(keyHint) : false)) {
      return { integerValue: String(val) };
    }
    if (Number.isInteger(val) && !keyHint) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v, k);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v, k);
    }
  }
  return fields;
}

export function fromFirestoreValue(fv: FirestoreValue | undefined): unknown {
  if (!fv) return undefined;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return fv.booleanValue;
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('timestampValue' in fv) return fv.timestampValue;
  if ('stringValue' in fv) return fv.stringValue;
  if ('arrayValue' in fv) {
    return (fv.arrayValue.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in fv) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fv.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function fromFirestoreDoc<T>(doc: { name: string; fields?: Record<string, FirestoreValue> }): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

async function firestoreFetch(url: string, idToken: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }
  if (!res.ok) {
    const errMsg = json?.error?.message || json?.message || `Firestore HTTP ${res.status}`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function getDoc<T>(collection: string, docId: string, idToken: string): Promise<T | null> {
  const { apiBase } = getBaseRoot();
  const url = `${apiBase}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  try {
    const doc = await firestoreFetch(url, idToken, { method: 'GET' });
    return fromFirestoreDoc<T>(doc);
  } catch (err: any) {
    if (err?.status === 404) return null;
    throw err;
  }
}

export interface QueryFilter {
  field: string;
  op: 'EQUAL' | 'ARRAY_CONTAINS' | 'IN';
  value: unknown;
}

export async function runQuery<T>(
  collectionId: string,
  idToken: string,
  filters: QueryFilter[] = [],
  limit = 150
): Promise<T[]> {
  const { apiBase } = getBaseRoot();
  const url = `${apiBase}:runQuery`;

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId }],
    limit,
  };

  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0].field },
        op: filters[0].op,
        value: toFirestoreValue(filters[0].value, filters[0].field),
      },
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: f.op,
            value: toFirestoreValue(f.value, f.field),
          },
        })),
      },
    };
  }

  const rows = (await firestoreFetch(url, idToken, {
    method: 'POST',
    body: JSON.stringify({ structuredQuery }),
  })) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;

  const results: T[] = [];
  for (const row of rows) {
    if (row.document) {
      results.push(fromFirestoreDoc<T>(row.document));
    }
  }
  return results;
}

export interface CommitWrite {
  type: 'create' | 'update' | 'delete';
  collection: string;
  docId: string;
  data?: Record<string, unknown>;
  updateMask?: string[];
  setCreatedAt?: boolean;
  setUpdatedAt?: boolean;
}

export async function commitWrites(writes: CommitWrite[], idToken: string): Promise<void> {
  if (writes.length === 0) return;
  const { apiBase, docPrefix } = getBaseRoot();
  const url = `${apiBase}:commit`;

  const formattedWrites = writes.map((w) => {
    const name = `${docPrefix}/${w.collection}/${w.docId}`;
    if (w.type === 'delete') {
      return { delete: name };
    }

    const cleanData: Record<string, unknown> = { ...(w.data || {}) };
    delete cleanData.createdAt;
    delete cleanData.updatedAt;

    const updateTransforms: Array<{ fieldPath: string; setToServerValue: string }> = [];
    if (w.setCreatedAt) {
      updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
    }
    if (w.setUpdatedAt) {
      updateTransforms.push({ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' });
    }

    const writeObj: Record<string, unknown> = {
      update: {
        name,
        fields: toFirestoreFields(cleanData),
      },
    };

    if (w.type === 'create') {
      writeObj.currentDocument = { exists: false };
    }
    if (w.type === 'update' && w.updateMask && w.updateMask.length > 0) {
      writeObj.updateMask = {
        fieldPaths: w.updateMask.filter((f) => f !== 'createdAt' && f !== 'updatedAt'),
      };
    }
    if (updateTransforms.length > 0) {
      writeObj.updateTransforms = updateTransforms;
    }

    return writeObj;
  });

  // Firestore commit supports max 500 writes per batch
  for (let i = 0; i < formattedWrites.length; i += 400) {
    const chunk = formattedWrites.slice(i, i + 400);
    await firestoreFetch(url, idToken, {
      method: 'POST',
      body: JSON.stringify({ writes: chunk }),
    });
  }
}

export async function createDoc(
  collection: string,
  docId: string,
  data: Record<string, unknown>,
  idToken: string,
  includeUpdatedAt = true
): Promise<void> {
  await commitWrites(
    [
      {
        type: 'create',
        collection,
        docId,
        data,
        setCreatedAt: true,
        setUpdatedAt: includeUpdatedAt,
      },
    ],
    idToken
  );
}

export async function updateDoc(
  collection: string,
  docId: string,
  data: Record<string, unknown>,
  idToken: string
): Promise<void> {
  await commitWrites(
    [
      {
        type: 'update',
        collection,
        docId,
        data,
        updateMask: Object.keys(data),
        setUpdatedAt: true,
      },
    ],
    idToken
  );
}

export async function deleteDoc(collection: string, docId: string, idToken: string): Promise<void> {
  await commitWrites([{ type: 'delete', collection, docId }], idToken);
}
