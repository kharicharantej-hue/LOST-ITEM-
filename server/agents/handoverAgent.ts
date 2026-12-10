import crypto from 'crypto';
import QRCode from 'qrcode';
import { AgentLogDoc, CaseDoc, HIGH_VALUE_CATEGORIES, ItemDoc } from '../../shared/types.ts';
import { getPickupPointForZone } from '../campusZones.ts';
import { commitWrites } from '../firestoreRest.ts';

export async function generateHandoverCredentials(params: {
  caseId: string;
  foundZone: string;
}): Promise<{ pickupPoint: string; pickupCode: string; qrCodeDataUrl: string }> {
  const pickupPoint = getPickupPointForZone(params.foundZone);
  const codeSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const pickupCode = `LFD-${codeSuffix}`;
  const qrPayload = JSON.stringify({
    caseId: params.caseId,
    pickupCode,
    pickupPoint,
  });
  const qrCodeDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 220,
    margin: 2,
    color: {
      dark: '#0E0B1F',
      light: '#F7F3EE',
    },
  });

  return { pickupPoint, pickupCode, qrCodeDataUrl };
}

export async function confirmHandoverCase(params: {
  caseDoc: CaseDoc;
  lostItem: ItemDoc | null;
  foundItem: ItemDoc | null;
  actorUid: string;
  actorRole: 'user' | 'staff';
  approveHighValue?: boolean;
  idToken: string;
}): Promise<CaseDoc> {
  const { caseDoc, lostItem, foundItem, actorUid, actorRole, approveHighValue, idToken } = params;

  const isHighValue =
    caseDoc.requiresStaffApproval || HIGH_VALUE_CATEGORIES.has(caseDoc.category);

  let staffApproved = caseDoc.staffApproved;
  let staffApprovedBy = caseDoc.staffApprovedBy;

  if (actorRole === 'staff' && (approveHighValue || isHighValue)) {
    staffApproved = true;
    staffApprovedBy = actorUid;
  }

  if (isHighValue && !staffApproved) {
    const err = new Error(
      'STAFF_APPROVAL_REQUIRED: High-value items (phone, wallet, laptop) require staff approval before handover closure.'
    ) as Error & { status?: number };
    err.status = 403;
    throw err;
  }

  const closedAt = new Date().toISOString();
  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const casePatch: Record<string, unknown> = {
    status: 'closed',
    staffApproved,
    staffApprovedBy,
    closedAt,
  };

  const writes: Parameters<typeof commitWrites>[0] = [
    {
      type: 'update',
      collection: 'cases',
      docId: caseDoc.id,
      data: casePatch,
      updateMask: Object.keys(casePatch),
      setUpdatedAt: true,
    },
  ];

  if (lostItem) {
    writes.push({
      type: 'update',
      collection: 'items',
      docId: lostItem.id,
      data: { status: 'returned' },
      updateMask: ['status'],
      setUpdatedAt: true,
    });
  }

  if (foundItem) {
    writes.push({
      type: 'update',
      collection: 'items',
      docId: foundItem.id,
      data: { status: 'returned' },
      updateMask: ['status'],
      setUpdatedAt: true,
    });
  }

  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Handover',
    action: 'Confirmed item handover & closed case',
    summary: `Code ${caseDoc.pickupCode || 'N/A'} verified at ${caseDoc.pickupPoint || 'Campus Safety Desk'}.${
      isHighValue ? ' Staff approval recorded.' : ''
    }`,
    caseId: caseDoc.id,
    itemId: caseDoc.foundItemId,
    actorUid,
    targetUid: caseDoc.lostUserId,
    participantUids: caseDoc.participantUids,
    severity: 'success',
    isSeeded: false,
  };

  writes.push({
    type: 'create',
    collection: 'agentLogs',
    docId: logId,
    data: log as Record<string, unknown>,
    setCreatedAt: true,
    setUpdatedAt: false,
  });

  await commitWrites(writes, idToken);

  return {
    ...caseDoc,
    ...casePatch,
    status: 'closed',
    staffApproved,
    staffApprovedBy,
    closedAt,
  };
}
