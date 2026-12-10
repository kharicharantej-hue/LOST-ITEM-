import crypto from 'crypto';
import { AgentLogDoc, CaseDoc, NotificationDoc, NotificationType } from '../../shared/types.ts';
import { commitWrites, getDoc, runQuery } from '../firestoreRest.ts';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export async function dispatchNotification(params: {
  userId: string;
  createdByUid: string;
  caseId: string;
  type: NotificationType;
  title: string;
  message: string;
  recipientEmail?: string;
  participantUids?: string[];
  idToken: string;
  isSeeded?: boolean;
}): Promise<NotificationDoc> {
  let email = params.recipientEmail || '';
  if (!email && params.userId) {
    try {
      const userDoc = await getDoc<{ email?: string }>('users', params.userId, params.idToken);
      email = userDoc?.email || '';
    } catch {
      email = '';
    }
  }

  const notifId = makeId('notif');
  const logId = makeId('log');

  const notif: Omit<NotificationDoc, 'createdAt'> = {
    id: notifId,
    userId: params.userId,
    createdByUid: params.createdByUid,
    caseId: params.caseId,
    type: params.type,
    title: params.title.slice(0, 160),
    message: params.message.slice(0, 600),
    recipientEmail: email.slice(0, 254),
    read: false,
    isSeeded: Boolean(params.isSeeded),
  };

  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Notification',
    action: `Dispatched ${params.type.replace('_', ' ')} notice`,
    summary: `Simulated email & alert queued for ${email || params.userId}: "${params.title}"`,
    caseId: params.caseId,
    itemId: '',
    actorUid: params.createdByUid,
    targetUid: params.userId,
    participantUids: Array.from(new Set([params.createdByUid, params.userId, ...(params.participantUids || [])])).slice(0, 5),
    severity: params.type === 'flagged' ? 'warning' : params.type === 'verified' ? 'success' : 'info',
    isSeeded: Boolean(params.isSeeded),
  };

  await commitWrites(
    [
      {
        type: 'create',
        collection: 'notifications',
        docId: notifId,
        data: notif as Record<string, unknown>,
        setCreatedAt: true,
        setUpdatedAt: false,
      },
      {
        type: 'create',
        collection: 'agentLogs',
        docId: logId,
        data: log as Record<string, unknown>,
        setCreatedAt: true,
        setUpdatedAt: false,
      },
    ],
    params.idToken
  );

  return notif;
}

export async function sendStuckCaseReminders(
  actorUid: string,
  idToken: string
): Promise<number> {
  const matchedCases = await runQuery<CaseDoc>('cases', idToken, [
    { field: 'status', op: 'EQUAL', value: 'matched' },
  ]);
  const verifyingCases = await runQuery<CaseDoc>('cases', idToken, [
    { field: 'status', op: 'EQUAL', value: 'verifying' },
  ]);

  const now = Date.now();
  const cutoffMs = 24 * 60 * 60 * 1000;
  let sentCount = 0;

  for (const c of [...matchedCases, ...verifyingCases]) {
    const matchedTime = Date.parse(c.matchedAt || c.createdAt || '');
    if (!Number.isNaN(matchedTime) && now - matchedTime >= cutoffMs) {
      await dispatchNotification({
        userId: c.lostUserId,
        createdByUid: actorUid,
        caseId: c.id,
        type: 'reminder',
        title: `Reminder: Case ${c.id.slice(-6).toUpperCase()} awaits verification`,
        message: `Your matched ${c.category} case has been open for over 24 hours. Complete ownership verification to unlock pickup.`,
        participantUids: c.participantUids,
        idToken,
      });
      sentCount++;
    }
  }

  return sentCount;
}
