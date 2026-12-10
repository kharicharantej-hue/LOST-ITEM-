import crypto from 'crypto';
import QRCode from 'qrcode';
import { CaseDoc, HIGH_VALUE_CATEGORIES, ItemDoc } from '../../shared/types.ts';
import { getPickupPointForZone } from '../campusZones.ts';
import { mutateStore } from '../localStore.ts';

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
}): Promise<CaseDoc> {
  const { caseDoc, lostItem, foundItem, actorUid, actorRole, approveHighValue } = params;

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

  const nowIso = new Date().toISOString();
  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  return mutateStore((store) => {
    const current = store.cases[caseDoc.id] || caseDoc;
    const updatedCase: CaseDoc = {
      ...current,
      status: 'closed',
      staffApproved,
      staffApprovedBy,
      closedAt: nowIso,
      updatedAt: nowIso,
    };
    store.cases[caseDoc.id] = updatedCase;

    if (lostItem && store.items[lostItem.id]) {
      store.items[lostItem.id] = {
        ...store.items[lostItem.id],
        status: 'returned',
        updatedAt: nowIso,
      };
    }

    if (foundItem && store.items[foundItem.id]) {
      store.items[foundItem.id] = {
        ...store.items[foundItem.id],
        status: 'returned',
        updatedAt: nowIso,
      };
    }

    store.agentLogs[logId] = {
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
      createdAt: nowIso,
    };

    return updatedCase;
  });
}
