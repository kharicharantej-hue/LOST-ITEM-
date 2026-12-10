import crypto from 'crypto';
import { Type } from '@google/genai';
import { AgentLogDoc, CaseDoc, ItemDoc, UserProfile } from '../../shared/types.ts';
import { unsealSecret } from '../cryptoSeal.ts';
import { commitWrites, getDoc } from '../firestoreRest.ts';
import { GEMINI_MODEL, getGeminiClient } from '../geminiClient.ts';
import { generateHandoverCredentials } from './handoverAgent.ts';
import { dispatchNotification } from './notificationAgent.ts';

function buildFallbackQuestions(foundItem: ItemDoc): string[] {
  return [
    `Describe any distinctive contents, wallpaper, or personal detail on or inside this ${foundItem.category} that isn't visible from the outside.`,
    `What specific sticker, engraving, keychain, or wear mark identifies your ${foundItem.brand || foundItem.category}?`,
    `Approximately where and when did you last have this ${foundItem.color || ''} ${foundItem.category} before realizing it was missing?`,
  ];
}

function semanticFallbackJudge(
  answers: string[],
  privateNote: string,
  foundItem: ItemDoc
): { passCount: number; overallPassed: boolean } {
  const referenceWords = new Set(
    `${privateNote} ${foundItem.distinguishingMarks} ${foundItem.visibleText} ${foundItem.brand} ${foundItem.color} ${foundItem.zone}`
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );

  let passCount = 0;
  for (const ans of answers) {
    const tokens = ans
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2);
    const hits = tokens.filter((t) => referenceWords.has(t));
    if (hits.length >= 2 || (hits.length >= 1 && tokens.length >= 3)) {
      passCount++;
    }
  }
  return {
    passCount: Math.min(3, passCount),
    overallPassed: passCount >= 2,
  };
}

export async function startVerificationCase(params: {
  caseDoc: CaseDoc;
  foundItem: ItemDoc;
  lostItem: ItemDoc | null;
  actorUid: string;
  idToken: string;
}): Promise<CaseDoc> {
  const { caseDoc, foundItem, lostItem, actorUid, idToken } = params;

  if (caseDoc.questions.length === 3 && caseDoc.status === 'verifying') {
    return caseDoc;
  }

  const privateNote = unsealSecret(foundItem.sealedNote);
  let questions = buildFallbackQuestions(foundItem);

  const ai = getGeminiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents:
          'You are the Verification Agent for Lost & Found Detective. Generate exactly 3 concise ownership verification questions for a claimant.\n' +
          'CRITICAL: Do NOT reveal or hint at the answers in your questions.\n' +
          `Found item category: ${foundItem.category}, title: ${foundItem.title}, brand: ${foundItem.brand}, color: ${foundItem.color}, marks: ${foundItem.distinguishingMarks}, visibleText: ${foundItem.visibleText}.\n` +
          `Found item private intake note (secret, never quote verbatim): "${privateNote || 'No extra private note; rely on subtle distinguishing details and context.'}"\n` +
          `Claimant lost summary: "${lostItem?.description || ''}"`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      if (Array.isArray(parsed.questions) && parsed.questions.length >= 3) {
        questions = parsed.questions.slice(0, 3).map((q: unknown) => String(q).slice(0, 480));
      }
    } catch (err) {
      console.error('Verification Agent question fallback:', err);
    }
  }

  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Verification',
    action: 'Generated 3 ownership questions',
    summary: `Prepared semantic challenge from sealed finder note for case ${caseDoc.id.slice(-6).toUpperCase()}.`,
    caseId: caseDoc.id,
    itemId: foundItem.id,
    actorUid,
    targetUid: caseDoc.lostUserId,
    participantUids: caseDoc.participantUids,
    severity: 'info',
    isSeeded: false,
  };

  await commitWrites(
    [
      {
        type: 'update',
        collection: 'cases',
        docId: caseDoc.id,
        data: { status: 'verifying', questions },
        updateMask: ['status', 'questions'],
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

  return {
    ...caseDoc,
    status: 'verifying',
    questions,
  };
}

export async function judgeVerificationAnswers(params: {
  caseDoc: CaseDoc;
  foundItem: ItemDoc;
  answers: string[];
  actorUid: string;
  idToken: string;
}): Promise<{ updatedCase: CaseDoc; passed: boolean; userFlagged: boolean }> {
  const { caseDoc, foundItem, answers, actorUid, idToken } = params;
  const cleanAnswers = answers.slice(0, 3).map((a) => String(a || '').trim().slice(0, 480));

  const privateNote = unsealSecret(foundItem.sealedNote);
  let { passCount, overallPassed } = semanticFallbackJudge(cleanAnswers, privateNote, foundItem);

  const ai = getGeminiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents:
          'You are the Verification Agent judging a claimant’s answers by semantic meaning (paraphrases, nicknames, close matches count).\n' +
          `Found item: ${foundItem.title} (${foundItem.category}, ${foundItem.color}, ${foundItem.brand}, marks: ${foundItem.distinguishingMarks}, visibleText: ${foundItem.visibleText}).\n` +
          `Secret finder note: "${privateNote}"\n` +
          `Questions:\n1. ${caseDoc.questions[0] || ''}\n2. ${caseDoc.questions[1] || ''}\n3. ${caseDoc.questions[2] || ''}\n` +
          `Claimant Answers:\n1. ${cleanAnswers[0] || ''}\n2. ${cleanAnswers[1] || ''}\n3. ${cleanAnswers[2] || ''}\n` +
          'Count how many of the 3 answers match the truth by meaning (0..3). Pass threshold is >= 2.',
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              passCount: { type: Type.INTEGER },
              overallPassed: { type: Type.BOOLEAN },
            },
            required: ['passCount', 'overallPassed'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      if (typeof parsed.passCount === 'number') {
        passCount = Math.max(0, Math.min(3, Math.round(parsed.passCount)));
        overallPassed = passCount >= 2;
      }
    } catch (err) {
      console.error('Verification Agent judge fallback:', err);
    }
  }

  const attempts = (caseDoc.verificationAttempts || 0) + 1;
  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  let userFlagged = false;

  if (overallPassed) {
    // Prepare handover credentials immediately via Handover Agent
    const handover = await generateHandoverCredentials({
      caseId: caseDoc.id,
      foundZone: foundItem.zone,
    });

    // Privacy: NEVER reveal per-answer correctness!
    const summary =
      'Ownership verified: responses met the semantic confidence threshold. Handover credentials issued.';

    const casePatch: Record<string, unknown> = {
      status: 'handover_ready',
      answers: cleanAnswers,
      verificationScore: passCount,
      verificationAttempts: attempts,
      verificationSummary: summary,
      flagReason: '',
      pickupPoint: handover.pickupPoint,
      pickupCode: handover.pickupCode,
      qrCodeDataUrl: handover.qrCodeDataUrl,
    };

    const log: Omit<AgentLogDoc, 'createdAt'> = {
      id: logId,
      agent: 'Verification',
      action: 'Ownership verified',
      summary: `Claimant passed semantic ownership check; Handover Agent issued code ${handover.pickupCode}.`,
      caseId: caseDoc.id,
      itemId: foundItem.id,
      actorUid,
      targetUid: caseDoc.lostUserId,
      participantUids: caseDoc.participantUids,
      severity: 'success',
      isSeeded: false,
    };

    await commitWrites(
      [
        {
          type: 'update',
          collection: 'cases',
          docId: caseDoc.id,
          data: casePatch,
          updateMask: Object.keys(casePatch),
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

    await dispatchNotification({
      userId: caseDoc.lostUserId,
      createdByUid: actorUid,
      caseId: caseDoc.id,
      type: 'verified',
      title: `Ownership verified — pickup code ${handover.pickupCode}`,
      message: `Your claim passed verification. Collect your ${foundItem.category} at ${handover.pickupPoint}.${
        caseDoc.requiresStaffApproval ? ' Staff approval is required at pickup.' : ''
      }`,
      participantUids: caseDoc.participantUids,
      idToken,
    });

    return {
      updatedCase: {
        ...caseDoc,
        ...casePatch,
        status: 'handover_ready',
        answers: cleanAnswers,
        verificationScore: passCount,
        verificationAttempts: attempts,
        verificationSummary: summary,
        flagReason: '',
        ...handover,
      },
      passed: true,
      userFlagged: false,
    };
  }

  // Failed verification -> flag case for staff & increment failedClaimCount on claimant
  const summary =
    'Verification did not meet the required confidence threshold. This case has been flagged for campus staff review.';
  const flagReason = `Failed ownership verification on attempt #${attempts} (staff review required).`;

  const claimant = await getDoc<UserProfile>('users', caseDoc.lostUserId, idToken);
  const nextFailedCount = (claimant?.failedClaimCount || 0) + 1;
  userFlagged = nextFailedCount >= 2;

  const casePatch: Record<string, unknown> = {
    status: 'flagged',
    answers: cleanAnswers,
    verificationScore: passCount,
    verificationAttempts: attempts,
    verificationSummary: summary,
    flagReason,
    pickupPoint: '',
    pickupCode: '',
    qrCodeDataUrl: '',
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

  if (claimant && claimant.uid === actorUid) {
    writes.push({
      type: 'update',
      collection: 'users',
      docId: claimant.uid,
      data: {
        failedClaimCount: nextFailedCount,
        flaggedUser: userFlagged || claimant.flaggedUser,
      },
      updateMask: ['failedClaimCount', 'flaggedUser'],
      setUpdatedAt: true,
    });
  }

  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Verification',
    action: 'Flagged case for staff review',
    summary: `Verification failed threshold on attempt #${attempts}.${
      userFlagged ? ' Claimant flagged for repeated failed claims.' : ''
    }`,
    caseId: caseDoc.id,
    itemId: foundItem.id,
    actorUid,
    targetUid: caseDoc.lostUserId,
    participantUids: caseDoc.participantUids,
    severity: 'warning',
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

  await dispatchNotification({
    userId: caseDoc.lostUserId,
    createdByUid: actorUid,
    caseId: caseDoc.id,
    type: 'flagged',
    title: 'Verification escalated to campus staff',
    message:
      'Your answers did not match enough private details on file. A staff investigator will review your case.',
    participantUids: caseDoc.participantUids,
    idToken,
  });

  return {
    updatedCase: {
      ...caseDoc,
      ...casePatch,
      status: 'flagged',
      answers: cleanAnswers,
      verificationScore: passCount,
      verificationAttempts: attempts,
      verificationSummary: summary,
      flagReason,
      pickupPoint: '',
      pickupCode: '',
      qrCodeDataUrl: '',
    },
    passed: false,
    userFlagged,
  };
}
