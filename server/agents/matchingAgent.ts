import crypto from 'crypto';
import { Type } from '@google/genai';
import {
  AgentLogDoc,
  CaseDoc,
  HIGH_VALUE_CATEGORIES,
  ItemDoc,
  ScoreBreakdown,
} from '../../shared/types.ts';
import { computeLocationProximity } from '../campusZones.ts';
import { unsealSecret } from '../cryptoSeal.ts';
import { commitWrites, runQuery } from '../firestoreRest.ts';
import { GEMINI_MODEL, getGeminiClient } from '../geminiClient.ts';
import { dispatchNotification } from './notificationAgent.ts';

function tokenSimilarity(a: string, b: string): number {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0.35;
  let intersect = 0;
  for (const w of setA) {
    if (setB.has(w)) intersect++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersect / union;
}

function computeTimeProximity(lostIso: string, foundIso: string): number {
  const lostMs = Date.parse(lostIso);
  const foundMs = Date.parse(foundIso);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 0.5;
  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found must be after Lost (with 30-min clock tolerance)
  if (diffHours < -0.5) return 0;
  const clamped = Math.max(0, diffHours);
  if (clamped >= 72) return 0;
  return Number((1 - clamped / 72).toFixed(3));
}

function deterministicAppearanceAndDesc(lost: ItemDoc, found: ItemDoc) {
  const colorA = lost.color.trim().toLowerCase();
  const colorB = found.color.trim().toLowerCase();
  const colorScore =
    !colorA || !colorB || colorA === 'unknown' || colorB === 'unknown'
      ? 0.5
      : colorA === colorB || colorA.includes(colorB) || colorB.includes(colorA)
      ? 1
      : 0.2;

  const brandA = lost.brand.trim().toLowerCase();
  const brandB = found.brand.trim().toLowerCase();
  const brandScore =
    !brandA || !brandB || brandA === 'generic' || brandB === 'generic' || brandA === 'unbranded' || brandB === 'unbranded'
      ? 0.65
      : brandA === brandB || brandA.includes(brandB) || brandB.includes(brandA)
      ? 1
      : 0.15;

  const marksSim = tokenSimilarity(
    `${lost.distinguishingMarks} ${lost.visibleText}`,
    `${found.distinguishingMarks} ${found.visibleText}`
  );

  const appearance = Number((0.4 * colorScore + 0.3 * brandScore + 0.3 * Math.min(1, marksSim * 1.8)).toFixed(3));
  const descSim = tokenSimilarity(
    `${lost.title} ${lost.description} ${lost.distinguishingMarks}`,
    `${found.title} ${found.description} ${found.distinguishingMarks}`
  );
  const description = Number(Math.min(1, 0.25 + descSim * 1.4).toFixed(3));

  return {
    appearance,
    description,
    reasoning: `Color (${lost.color}/${found.color}), brand (${lost.brand}/${found.brand}), and mark overlap evaluated.`,
  };
}

async function evaluateVisualAndTextMatch(
  lost: ItemDoc,
  found: ItemDoc
): Promise<{ appearance: number; description: number; reasoning: string }> {
  const fallback = deterministicAppearanceAndDesc(lost, found);
  const ai = getGeminiClient();
  if (!ai) return fallback;

  try {
    const parts: any[] = [];
    const lostPhoto = lost.sealedPhoto ? unsealSecret(lost.sealedPhoto) : lost.blurredPhoto;
    const foundPhoto = found.sealedPhoto ? unsealSecret(found.sealedPhoto) : found.blurredPhoto;

    for (const img of [lostPhoto, foundPhoto]) {
      const m = img?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
      }
    }

    parts.push({
      text:
        `Compare these two ${lost.category} reports for Lost & Found Detective matching.\n` +
        `LOST: title="${lost.title}", color="${lost.color}", brand="${lost.brand}", text="${lost.visibleText}", marks="${lost.distinguishingMarks}", desc="${lost.description}".\n` +
        `FOUND: title="${found.title}", color="${found.color}", brand="${found.brand}", text="${found.visibleText}", marks="${found.distinguishingMarks}", desc="${found.description}".\n` +
        `Return appearanceScore (0..1 for color/brand/visual match), descriptionScore (0..1 for semantic description & marks similarity), and a brief 1-sentence reasoning.`,
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            appearanceScore: { type: Type.NUMBER },
            descriptionScore: { type: Type.NUMBER },
            reasoning: { type: Type.STRING },
          },
          required: ['appearanceScore', 'descriptionScore', 'reasoning'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    const appearance = Math.max(0, Math.min(1, Number(parsed.appearanceScore ?? fallback.appearance)));
    const description = Math.max(0, Math.min(1, Number(parsed.descriptionScore ?? fallback.description)));
    return {
      appearance: Number(appearance.toFixed(3)),
      description: Number(description.toFixed(3)),
      reasoning: String(parsed.reasoning || fallback.reasoning).slice(0, 580),
    };
  } catch (err) {
    console.error('Matching Agent Gemini fallback:', err);
    return fallback;
  }
}

export async function runMatchingForNewItem(params: {
  newItem: ItemDoc;
  actorUid: string;
  idToken: string;
}): Promise<CaseDoc | null> {
  const { newItem, actorUid, idToken } = params;
  const oppositeType = newItem.type === 'lost' ? 'found' : 'lost';

  const openItems = await runQuery<ItemDoc>('items', idToken, [
    { field: 'status', op: 'EQUAL', value: 'open' },
  ]);

  const candidates = openItems.filter(
    (item) =>
      item.id !== newItem.id &&
      item.type === oppositeType &&
      item.category === newItem.category
  );

  if (candidates.length === 0) {
    const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const log: Omit<AgentLogDoc, 'createdAt'> = {
      id: logId,
      agent: 'Matching',
      action: 'Scanned open evidence pool',
      summary: `No open ${oppositeType} ${newItem.category} candidates met the 0.55 match threshold yet.`,
      caseId: '',
      itemId: newItem.id,
      actorUid,
      targetUid: '',
      participantUids: [actorUid],
      severity: 'info',
      isSeeded: false,
    };
    await commitWrites(
      [
        {
          type: 'create',
          collection: 'agentLogs',
          docId: logId,
          data: log as Record<string, unknown>,
          setCreatedAt: true,
          setUpdatedAt: false,
        },
      ],
      idToken
    );
    return null;
  }

  let bestCandidate: ItemDoc | null = null;
  let bestScore = 0;
  let bestBreakdown: ScoreBreakdown | null = null;

  for (const candidate of candidates) {
    const lost = newItem.type === 'lost' ? newItem : candidate;
    const found = newItem.type === 'found' ? newItem : candidate;

    const timeProximity = computeTimeProximity(lost.occurredAt, found.occurredAt);
    if (timeProximity === 0 && Date.parse(found.occurredAt) < Date.parse(lost.occurredAt) - 30 * 60 * 1000) {
      // Found happened before Lost -> impossible pair
      continue;
    }

    const locationProximity = computeLocationProximity(lost.zone, found.zone);
    const { appearance, description, reasoning } = await evaluateVisualAndTextMatch(lost, found);

    const total = Number(
      (0.35 * appearance + 0.25 * description + 0.2 * timeProximity + 0.2 * locationProximity).toFixed(3)
    );

    if (total > bestScore) {
      bestScore = total;
      bestCandidate = candidate;
      bestBreakdown = {
        appearance,
        description,
        timeProximity,
        locationProximity,
        reasoning,
      };
    }
  }

  if (!bestCandidate || !bestBreakdown || bestScore < 0.55) {
    const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const log: Omit<AgentLogDoc, 'createdAt'> = {
      id: logId,
      agent: 'Matching',
      action: 'Evaluated candidate pairs',
      summary: `Checked ${candidates.length} open ${oppositeType} ${newItem.category} report(s); top score ${(bestScore * 100).toFixed(0)}% was below 55% threshold.`,
      caseId: '',
      itemId: newItem.id,
      actorUid,
      targetUid: '',
      participantUids: [actorUid],
      severity: 'info',
      isSeeded: false,
    };
    await commitWrites(
      [
        {
          type: 'create',
          collection: 'agentLogs',
          docId: logId,
          data: log as Record<string, unknown>,
          setCreatedAt: true,
          setUpdatedAt: false,
        },
      ],
      idToken
    );
    return null;
  }

  const lostItem = newItem.type === 'lost' ? newItem : bestCandidate;
  const foundItem = newItem.type === 'found' ? newItem : bestCandidate;
  const participantUids = Array.from(new Set([lostItem.reporterUid, foundItem.reporterUid]));

  const caseId = `case_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const matchedAt = new Date().toISOString();

  const newCase: Omit<CaseDoc, 'createdAt' | 'updatedAt'> = {
    id: caseId,
    lostItemId: lostItem.id,
    foundItemId: foundItem.id,
    lostUserId: lostItem.reporterUid,
    foundUserId: foundItem.reporterUid,
    participantUids,
    category: lostItem.category,
    status: 'matched',
    matchScore: bestScore,
    scoreBreakdown: bestBreakdown,
    questions: [],
    answers: [],
    verificationScore: 0,
    verificationAttempts: 0,
    verificationSummary: '',
    requiresStaffApproval: HIGH_VALUE_CATEGORIES.has(lostItem.category),
    staffApproved: false,
    staffApprovedBy: '',
    flagReason: '',
    pickupPoint: '',
    pickupCode: '',
    qrCodeDataUrl: '',
    matchedAt,
    closedAt: '',
    isSeeded: false,
  };

  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Matching',
    action: `Linked match (${Math.round(bestScore * 100)}%)`,
    summary: `Paired "${lostItem.title}" with "${foundItem.title}" across ${lostItem.zone} / ${foundItem.zone}.`,
    caseId,
    itemId: newItem.id,
    actorUid,
    targetUid: bestCandidate.reporterUid,
    participantUids,
    severity: 'success',
    isSeeded: false,
  };

  await commitWrites(
    [
      {
        type: 'create',
        collection: 'cases',
        docId: caseId,
        data: newCase as Record<string, unknown>,
        setCreatedAt: true,
        setUpdatedAt: true,
      },
      {
        type: 'update',
        collection: 'items',
        docId: lostItem.id,
        data: { status: 'matched', participantUids },
        updateMask: ['status', 'participantUids'],
        setUpdatedAt: true,
      },
      {
        type: 'update',
        collection: 'items',
        docId: foundItem.id,
        data: { status: 'matched', participantUids },
        updateMask: ['status', 'participantUids'],
        setUpdatedAt: true,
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
    idToken
  );

  // Notify lost item owner & found item reporter
  await dispatchNotification({
    userId: lostItem.reporterUid,
    createdByUid: actorUid,
    caseId,
    type: 'match_found',
    title: `Potential match found (${Math.round(bestScore * 100)}% confidence)`,
    message: `A found ${foundItem.category} near ${foundItem.zone} matched your "${lostItem.title}". Complete 3 ownership questions to verify.`,
    participantUids,
    idToken,
  });

  if (foundItem.reporterUid !== lostItem.reporterUid) {
    await dispatchNotification({
      userId: foundItem.reporterUid,
      createdByUid: actorUid,
      caseId,
      type: 'match_found',
      title: `Owner lead matched for "${foundItem.title}"`,
      message: `A campus user reported a matching lost ${lostItem.category}. Ownership verification is pending.`,
      participantUids,
      idToken,
    });
  }

  return newCase;
}
