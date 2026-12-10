import fs from 'fs';
import path from 'path';
import type {
  AgentLogDoc,
  CaseDoc,
  ItemDoc,
  NotificationDoc,
  UserProfile,
} from '../shared/types.ts';

export interface LocalStoreData {
  users: Record<string, UserProfile>;
  items: Record<string, ItemDoc>;
  cases: Record<string, CaseDoc>;
  agentLogs: Record<string, AgentLogDoc>;
  notifications: Record<string, NotificationDoc>;
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION
);
const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'lfd-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'evidence-store.json');

function emptyStore(): LocalStoreData {
  return {
    users: {},
    items: {},
    cases: {},
    agentLogs: {},
    notifications: {},
  };
}

let memoryStore: LocalStoreData | null = null;
let writeChain: Promise<void> = Promise.resolve();

function loadStoreFromDisk(): LocalStoreData {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
      memoryStore = {
        users: parsed.users || {},
        items: parsed.items || {},
        cases: parsed.cases || {},
        agentLogs: parsed.agentLogs || {},
        notifications: parsed.notifications || {},
      };
      return memoryStore;
    }
  } catch (err) {
    console.error('Failed to read local store, initializing clean store:', err);
  }
  memoryStore = emptyStore();
  return memoryStore;
}

function persistStore(store: LocalStoreData): Promise<void> {
  writeChain = writeChain.then(async () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch (err) {
      console.warn('Local store persistence warning (continuing in memory):', err);
    }
  });
  return writeChain;
}

export async function mutateStore<T>(fn: (store: LocalStoreData) => T | Promise<T>): Promise<T> {
  const store = loadStoreFromDisk();
  const result = await fn(store);
  await persistStore(store);
  return result;
}

export function readStore(): LocalStoreData {
  return loadStoreFromDisk();
}

export async function upsertUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'staff';
  preserveExistingRole?: boolean;
}): Promise<{ profile: UserProfile; isEmptyBoard: boolean }> {
  return mutateStore((store) => {
    const now = new Date().toISOString();
    const existing = store.users[params.uid];
    const profile: UserProfile = existing
      ? {
          ...existing,
          email: params.email,
          displayName: params.displayName,
          photoURL: params.photoURL ?? existing.photoURL,
          role: params.preserveExistingRole ? existing.role : params.role,
          updatedAt: now,
        }
      : {
          uid: params.uid,
          email: params.email,
          displayName: params.displayName,
          photoURL: params.photoURL || '',
          role: params.role,
          failedClaimCount: 0,
          flaggedUser: false,
          createdAt: now,
          updatedAt: now,
        };
    store.users[params.uid] = profile;
    const isEmptyBoard = Object.keys(store.items).length === 0;
    return { profile, isEmptyBoard };
  });
}

export function getUserByUid(uid: string): UserProfile | null {
  const store = readStore();
  return store.users[uid] ? { ...store.users[uid] } : null;
}

export function listAllUsers(): UserProfile[] {
  const store = readStore();
  return Object.values(store.users).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );
}

export async function unflagUser(uid: string): Promise<void> {
  await mutateStore((store) => {
    const user = store.users[uid];
    if (user) {
      store.users[uid] = {
        ...user,
        flaggedUser: false,
        failedClaimCount: 0,
        updatedAt: new Date().toISOString(),
      };
    }
  });
}

export function getItemById(id: string): ItemDoc | null {
  const store = readStore();
  return store.items[id] ? { ...store.items[id] } : null;
}

export function listItemsForViewer(uid: string, role: 'user' | 'staff'): ItemDoc[] {
  const store = readStore();
  const all = Object.values(store.items).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );
  if (role === 'staff') return all;
  return all.filter(
    (it) =>
      it.status === 'open' ||
      it.reporterUid === uid ||
      it.participantUids.includes(uid)
  );
}

export async function insertItem(item: Omit<ItemDoc, 'createdAt' | 'updatedAt'>): Promise<ItemDoc> {
  return mutateStore((store) => {
    const now = new Date().toISOString();
    const full: ItemDoc = {
      ...item,
      createdAt: now,
      updatedAt: now,
    };
    store.items[full.id] = full;
    return { ...full };
  });
}

export function getCaseById(id: string): CaseDoc | null {
  const store = readStore();
  return store.cases[id] ? { ...store.cases[id] } : null;
}

export function listCasesForViewer(uid: string, role: 'user' | 'staff'): CaseDoc[] {
  const store = readStore();
  const all = Object.values(store.cases).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );
  if (role === 'staff') return all;
  return all.filter(
    (c) =>
      c.lostUserId === uid ||
      c.foundUserId === uid ||
      c.participantUids.includes(uid)
  );
}

export function listLogsForViewer(uid: string, role: 'user' | 'staff'): AgentLogDoc[] {
  const store = readStore();
  const all = Object.values(store.agentLogs).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );
  if (role === 'staff') return all;
  return all.filter(
    (l) =>
      l.actorUid === uid ||
      l.targetUid === uid ||
      l.participantUids.includes(uid)
  );
}

export function listNotificationsForUser(uid: string): NotificationDoc[] {
  const store = readStore();
  return Object.values(store.notifications)
    .filter((n) => n.userId === uid)
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
}

export async function markNotificationRead(id: string, uid: string): Promise<void> {
  await mutateStore((store) => {
    const n = store.notifications[id];
    if (n && n.userId === uid) {
      store.notifications[id] = { ...n, read: true };
    }
  });
}
