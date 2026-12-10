import crypto from 'crypto';
import { NotificationDoc, NotificationType } from '../../shared/types.ts';
import { mutateStore, readStore } from '../localStore.ts';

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
  isSeeded?: boolean;
}): Promise<NotificationDoc> {
  const storeSnapshot = readStore();
  let email = params.recipientEmail || '';
  if (!email && params.userId) {
    email = storeSnapshot.users[params.userId]?.email || '';
  }

  const notifId = makeId('notif');
  const logId = makeId('log');
  const nowIso = new Date().toISOString();

  const notifDoc: NotificationDoc = {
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
    createdAt: nowIso,
  };

  await mutateStore((store) => {
    store.notifications[notifId] = notifDoc;
    store.agentLogs[logId] = {
      id: logId,
      agent: 'Notification',
      action: `Dispatched ${params.type.replace('_', ' ')} notice`,
      summary: `Simulated email & alert queued for ${email || params.userId}: "${params.title}"`,
      caseId: params.caseId,
      itemId: '',
      actorUid: params.createdByUid,
      targetUid: params.userId,
      participantUids: Array.from(
        new Set([params.createdByUid, params.userId, ...(params.participantUids || [])])
      ).slice(0, 5),
      severity:
        params.type === 'flagged'
          ? 'warning'
          : params.type === 'verified'
          ? 'success'
          : 'info',
      isSeeded: Boolean(params.isSeeded),
      createdAt: nowIso,
    };
  });

  return notifDoc;
}

export async function sendStuckCaseReminders(actorUid: string): Promise<number> {
  const store = readStore();
  const openCases = Object.values(store.cases).filter(
    (c) => c.status === 'matched' || c.status === 'verifying'
  );

  const now = Date.now();
  const cutoffMs = 24 * 60 * 60 * 1000;
  let sentCount = 0;

  for (const c of openCases) {
    const matchedTime = Date.parse(c.matchedAt || c.createdAt || '');
    if (!Number.isNaN(matchedTime) && now - matchedTime >= cutoffMs) {
      await dispatchNotification({
        userId: c.lostUserId,
        createdByUid: actorUid,
        caseId: c.id,
        type: 'reminder',
        title: `Reminder: Case ${c.id.slice(-6).toUpperCase()} awaits verification`,
        message: `Your matched ${c.category} case has been open for over 24 hours. Complete ownership verification to unlock pickup.`,
        participantUids: Array.isArray(c.participantUids) ? c.participantUids : [],
      });
      sentCount++;
    }
  }

  return sentCount;
}
