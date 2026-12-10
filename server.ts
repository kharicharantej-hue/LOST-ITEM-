import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import {
  AgentLogDoc,
  CaseDoc,
  ItemCategory,
  ItemDoc,
  NotificationDoc,
  StatsResponse,
  UserProfile,
} from './shared/types.ts';
import { confirmHandoverCase, generateHandoverCredentials } from './server/agents/handoverAgent.ts';
import {
  extractAttributesFromPhoto,
  generateIntakeFollowUp,
  logIntakeAction,
} from './server/agents/intakeAgent.ts';
import { runMatchingForNewItem } from './server/agents/matchingAgent.ts';
import { dispatchNotification, sendStuckCaseReminders } from './server/agents/notificationAgent.ts';
import { judgeVerificationAnswers, startVerificationCase } from './server/agents/verificationAgent.ts';
import { makeBlurredSvgFallback, sealSecret } from './server/cryptoSeal.ts';
import { VerifiedCaller, verifyBearerToken } from './server/firebaseAuth.ts';
import { commitWrites, getDoc, runQuery, updateDoc } from './server/firestoreRest.ts';
import { sanitizeCaseForViewer, sanitizeItemForViewer } from './server/privacy.ts';
import { resetDemoSeed } from './server/seedData.ts';

const PORT = Number(process.env.PORT || 3000);
const VALID_CATEGORIES = new Set<ItemCategory>([
  'phone',
  'wallet',
  'laptop',
  'keys',
  'bag',
  'bottle',
  'headphones',
  'glasses',
  'other',
]);

const DEFAULT_STAFF_EMAILS = ['kharicharantej@gmail.com'];

function getConfiguredStaffEmails(): Set<string> {
  const extra = (process.env.STAFF_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_STAFF_EMAILS.map((e) => e.toLowerCase()), ...extra]);
}

function isValidDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

interface AuthedRequest extends Request {
  caller?: VerifiedCaller;
  userProfile?: UserProfile;
}

async function ensureUserProfile(caller: VerifiedCaller): Promise<{
  profile: UserProfile;
  justBootstrappedFirstStaff: boolean;
}> {
  const existing = await getDoc<UserProfile>('users', caller.uid, caller.idToken);
  if (existing) {
    // Sync role if email is in configured staff list
    const staffEmails = getConfiguredStaffEmails();
    if (caller.emailVerified && staffEmails.has(caller.email.toLowerCase()) && existing.role !== 'staff') {
      await updateDoc('users', caller.uid, { role: 'staff' }, caller.idToken);
      return { profile: { ...existing, role: 'staff' }, justBootstrappedFirstStaff: false };
    }
    return { profile: existing, justBootstrappedFirstStaff: false };
  }

  const bootstrapDoc = await getDoc<{ firstStaffUid: string }>('system', 'bootstrap', caller.idToken);
  const staffEmails = getConfiguredStaffEmails();
  const isStaffEmail = caller.emailVerified && staffEmails.has(caller.email.toLowerCase());
  const isFirstUser = !bootstrapDoc;
  const role: 'user' | 'staff' = isFirstUser || isStaffEmail ? 'staff' : 'user';

  const newProfile: Omit<UserProfile, 'createdAt' | 'updatedAt'> = {
    uid: caller.uid,
    email: caller.email.slice(0, 254),
    displayName: caller.name.slice(0, 120),
    photoURL: caller.picture.slice(0, 1024),
    role,
    failedClaimCount: 0,
    flaggedUser: false,
  };

  const writes: Parameters<typeof commitWrites>[0] = [
    {
      type: 'create',
      collection: 'users',
      docId: caller.uid,
      data: newProfile as Record<string, unknown>,
      setCreatedAt: true,
      setUpdatedAt: true,
    },
  ];

  if (isFirstUser) {
    writes.push({
      type: 'create',
      collection: 'system',
      docId: 'bootstrap',
      data: { firstStaffUid: caller.uid },
      setCreatedAt: true,
      setUpdatedAt: false,
    });
  }

  await commitWrites(writes, caller.idToken);

  return {
    profile: newProfile,
    justBootstrappedFirstStaff: isFirstUser,
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const caller = await verifyBearerToken(req.headers.authorization);
    if (!caller.emailVerified) {
      res.status(403).json({ error: 'Verified Google email required.' });
      return;
    }
    req.caller = caller;
    const { profile, justBootstrappedFirstStaff } = await ensureUserProfile(caller);
    req.userProfile = profile;

    // Seed initial demo dataset once when first staff user initializes an empty board
    if (justBootstrappedFirstStaff) {
      const existingItems = await runQuery<ItemDoc>('items', caller.idToken, [], 1);
      if (existingItems.length === 0) {
        await resetDemoSeed(profile.uid, profile.email, caller.idToken);
      }
    }

    next();
  } catch (err: any) {
    const status = err?.status || (String(err?.message).startsWith('UNAUTHENTICATED') ? 401 : 401);
    res.status(status).json({ error: err?.message || 'Unauthorized' });
  }
}

function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.userProfile?.role !== 'staff') {
    res.status(403).json({ error: 'Staff privileges required for this action.' });
    return;
  }
  next();
}

async function loadCasesForViewer(
  caller: VerifiedCaller,
  profile: UserProfile
): Promise<CaseDoc[]> {
  if (profile.role === 'staff') {
    return runQuery<CaseDoc>('cases', caller.idToken, [], 150);
  }
  return runQuery<CaseDoc>(
    'cases',
    caller.idToken,
    [{ field: 'participantUids', op: 'ARRAY_CONTAINS', value: caller.uid }],
    100
  );
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Current authenticated user profile
  app.get('/api/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    res.json({ user: req.userProfile });
  });

  // POST /api/extract — Gemini Vision attribute extraction
  app.post('/api/extract', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const imageDataUrl = String(req.body?.imageDataUrl || '');
      if (!imageDataUrl.startsWith('data:image/')) {
        res.status(400).json({ error: 'Please upload a valid image file (JPEG, PNG, or WebP).' });
        return;
      }
      if (imageDataUrl.length > 5_000_000) {
        res.status(400).json({ error: 'Image is too large. Please keep uploads under 4 MB.' });
        return;
      }
      const result = await extractAttributesFromPhoto(imageDataUrl);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to analyze image.' });
    }
  });

  // GET /api/items — public sanitized open items + user's own items (or all for staff)
  app.get('/api/items', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const profile = req.userProfile!;
      let items: ItemDoc[] = [];

      if (profile.role === 'staff') {
        items = await runQuery<ItemDoc>('items', caller.idToken, [], 200);
      } else {
        const [openItems, myItems] = await Promise.all([
          runQuery<ItemDoc>('items', caller.idToken, [{ field: 'status', op: 'EQUAL', value: 'open' }], 120),
          runQuery<ItemDoc>('items', caller.idToken, [{ field: 'reporterUid', op: 'EQUAL', value: caller.uid }], 100),
        ]);
        const map = new Map<string, ItemDoc>();
        for (const it of [...openItems, ...myItems]) {
          map.set(it.id, it);
        }
        items = Array.from(map.values());
      }

      const sanitized = items
        .map((it) => sanitizeItemForViewer(it, caller.uid, profile.role, false))
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

      res.json({ items: sanitized });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to load items.' });
    }
  });

  // POST /api/items — create lost or found item (runs Intake + Matching agents)
  app.post('/api/items', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const profile = req.userProfile!;
      const body = req.body || {};

      const type = body.type === 'lost' || body.type === 'found' ? body.type : null;
      const category = VALID_CATEGORIES.has(body.category) ? (body.category as ItemCategory) : null;
      const title = String(body.title || '').trim().slice(0, 140);
      const description = String(body.description || '').trim().slice(0, 2000);
      const zone = String(body.zone || '').trim().slice(0, 80);
      const occurredAt = String(body.occurredAt || new Date().toISOString()).trim().slice(0, 64);
      const color = String(body.color || 'unknown').trim().slice(0, 60);
      const brand = String(body.brand || 'Unbranded').trim().slice(0, 80);
      const visibleText = String(body.visibleText || '').trim().slice(0, 300);
      const distinguishingMarks = String(body.distinguishingMarks || '').trim().slice(0, 500);
      const privateNote = String(body.privateNote || '').trim().slice(0, 3000);
      const photoDataUrl = String(body.photoDataUrl || '');
      const blurredPhotoDataUrl = String(body.blurredPhotoDataUrl || '');

      if (!type || !category || title.length < 2 || description.length < 4 || zone.length < 2) {
        res.status(400).json({
          error: 'Required fields: type (lost/found), category, title (2+ chars), description (4+ chars), and zone.',
        });
        return;
      }

      if (photoDataUrl && !photoDataUrl.startsWith('data:image/') && !photoDataUrl.startsWith('/src/assets/')) {
        res.status(400).json({ error: 'Invalid photo format.' });
        return;
      }

      if (photoDataUrl.length > 480_000) {
        res.status(400).json({ error: 'Compressed photo exceeds 480KB storage limit.' });
        return;
      }

      const itemId = `item_${type}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const followUpPrompt = await generateIntakeFollowUp({
        title,
        category,
        color,
        brand,
        description,
        distinguishingMarks,
      });

      const blurredPhoto =
        type === 'found'
          ? blurredPhotoDataUrl.startsWith('data:image/') && blurredPhotoDataUrl.length <= 180_000
            ? blurredPhotoDataUrl
            : makeBlurredSvgFallback(`${title} · ${zone}`, '#3B2F8F')
          : photoDataUrl.slice(0, 190_000);

      const newItem: Omit<ItemDoc, 'createdAt' | 'updatedAt'> = {
        id: itemId,
        type,
        title,
        category,
        color,
        brand,
        visibleText,
        distinguishingMarks,
        description,
        zone,
        occurredAt,
        status: 'open',
        reporterUid: caller.uid,
        reporterName: profile.displayName || caller.name,
        participantUids: [caller.uid],
        blurredPhoto,
        sealedPhoto: photoDataUrl ? sealSecret(photoDataUrl) : '',
        sealedNote: privateNote ? sealSecret(privateNote) : '',
        followUpPrompt,
        isSeeded: false,
      };

      await commitWrites(
        [
          {
            type: 'create',
            collection: 'items',
            docId: itemId,
            data: newItem as Record<string, unknown>,
            setCreatedAt: true,
            setUpdatedAt: true,
          },
        ],
        caller.idToken
      );

      await logIntakeAction({
        itemId,
        title,
        type,
        category,
        followUpPrompt,
        actorUid: caller.uid,
        idToken: caller.idToken,
      });

      const matchedCaseDoc = await runMatchingForNewItem({
        newItem: newItem as ItemDoc,
        actorUid: caller.uid,
        idToken: caller.idToken,
      });

      let enrichedMatch = null;
      if (matchedCaseDoc) {
        const [lostIt, foundIt] = await Promise.all([
          getDoc<ItemDoc>('items', matchedCaseDoc.lostItemId, caller.idToken),
          getDoc<ItemDoc>('items', matchedCaseDoc.foundItemId, caller.idToken),
        ]);
        enrichedMatch = sanitizeCaseForViewer(matchedCaseDoc, lostIt, foundIt, caller.uid, profile.role);
      }

      res.status(201).json({
        item: sanitizeItemForViewer(newItem as ItemDoc, caller.uid, profile.role, false),
        matchedCase: enrichedMatch,
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to submit item.' });
    }
  });

  // GET /api/cases — list cases for current user (staff: all)
  app.get('/api/cases', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const profile = req.userProfile!;
      const rawCases = await loadCasesForViewer(caller, profile);

      // Load referenced items safely
      const itemIds = new Set<string>();
      for (const c of rawCases) {
        itemIds.add(c.lostItemId);
        itemIds.add(c.foundItemId);
      }

      const itemEntries = await Promise.all(
        Array.from(itemIds).map(async (id) => {
          try {
            const doc = await getDoc<ItemDoc>('items', id, caller.idToken);
            return [id, doc] as const;
          } catch {
            return [id, null] as const;
          }
        })
      );
      const itemMap = new Map<string, ItemDoc | null>(itemEntries);

      const cases = rawCases
        .map((c) =>
          sanitizeCaseForViewer(
            c,
            itemMap.get(c.lostItemId) || null,
            itemMap.get(c.foundItemId) || null,
            caller.uid,
            profile.role
          )
        )
        .sort((a, b) => Date.parse(b.matchedAt || b.createdAt || '') - Date.parse(a.matchedAt || a.createdAt || ''));

      res.json({ cases });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to fetch cases.' });
    }
  });

  // POST /api/cases/:id/verify/start — Verification Agent generates 3 ownership questions
  app.post('/api/cases/:id/verify/start', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caseId = String(req.params.id || '');
      if (!isValidDocId(caseId)) {
        res.status(400).json({ error: 'Invalid case ID.' });
        return;
      }

      const caller = req.caller!;
      const profile = req.userProfile!;
      const caseDoc = await getDoc<CaseDoc>('cases', caseId, caller.idToken);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant = caseDoc.participantUids.includes(caller.uid);
      if (!isParticipant && profile.role !== 'staff') {
        res.status(403).json({ error: 'You are not authorized to verify this case.' });
        return;
      }

      if (caseDoc.status === 'closed') {
        res.status(400).json({ error: 'This case is already closed.' });
        return;
      }

      const [lostItem, foundItem] = await Promise.all([
        getDoc<ItemDoc>('items', caseDoc.lostItemId, caller.idToken),
        getDoc<ItemDoc>('items', caseDoc.foundItemId, caller.idToken),
      ]);

      if (!foundItem) {
        res.status(404).json({ error: 'Found item record missing.' });
        return;
      }

      const updated = await startVerificationCase({
        caseDoc,
        foundItem,
        lostItem,
        actorUid: caller.uid,
        idToken: caller.idToken,
      });

      res.json({
        case: sanitizeCaseForViewer(updated, lostItem, foundItem, caller.uid, profile.role),
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Could not start verification.' });
    }
  });

  // POST /api/cases/:id/verify/answer — judge answers semantically; never reveal per-answer correctness
  app.post('/api/cases/:id/verify/answer', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caseId = String(req.params.id || '');
      if (!isValidDocId(caseId)) {
        res.status(400).json({ error: 'Invalid case ID.' });
        return;
      }

      const answers = req.body?.answers;
      if (!Array.isArray(answers) || answers.length < 3 || answers.some((a) => !String(a || '').trim())) {
        res.status(400).json({ error: 'Please provide all 3 ownership answers.' });
        return;
      }

      const caller = req.caller!;
      const profile = req.userProfile!;
      const caseDoc = await getDoc<CaseDoc>('cases', caseId, caller.idToken);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant = caseDoc.participantUids.includes(caller.uid);
      if (!isParticipant && profile.role !== 'staff') {
        res.status(403).json({ error: 'You are not authorized to answer for this case.' });
        return;
      }

      if (caseDoc.status === 'closed' || caseDoc.status === 'handover_ready' || caseDoc.status === 'verified') {
        res.status(400).json({ error: 'Verification is already complete for this case.' });
        return;
      }

      const [lostItem, foundItem] = await Promise.all([
        getDoc<ItemDoc>('items', caseDoc.lostItemId, caller.idToken),
        getDoc<ItemDoc>('items', caseDoc.foundItemId, caller.idToken),
      ]);

      if (!foundItem) {
        res.status(404).json({ error: 'Found item record missing.' });
        return;
      }

      const { updatedCase, passed, userFlagged } = await judgeVerificationAnswers({
        caseDoc,
        foundItem,
        answers,
        actorUid: caller.uid,
        idToken: caller.idToken,
      });

      const sanitized = sanitizeCaseForViewer(updatedCase, lostItem, foundItem, caller.uid, profile.role);
      // Strip exact verificationScore from non-staff response so per-answer/exact count isn't leaked
      if (profile.role !== 'staff') {
        sanitized.verificationScore = passed ? 2 : 0;
      }

      res.json({
        case: sanitized,
        passed,
        userFlagged,
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Verification evaluation failed.' });
    }
  });

  // POST /api/cases/:id/staff/approve — staff approves high-value or flagged case for handover
  app.post(
    '/api/cases/:id/staff/approve',
    requireAuth,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const caseId = String(req.params.id || '');
        if (!isValidDocId(caseId)) {
          res.status(400).json({ error: 'Invalid case ID.' });
          return;
        }
        const caller = req.caller!;
        const profile = req.userProfile!;
        const caseDoc = await getDoc<CaseDoc>('cases', caseId, caller.idToken);
        if (!caseDoc) {
          res.status(404).json({ error: 'Case not found.' });
          return;
        }

        const [lostItem, foundItem] = await Promise.all([
          getDoc<ItemDoc>('items', caseDoc.lostItemId, caller.idToken),
          getDoc<ItemDoc>('items', caseDoc.foundItemId, caller.idToken),
        ]);

        let pickupPoint = caseDoc.pickupPoint;
        let pickupCode = caseDoc.pickupCode;
        let qrCodeDataUrl = caseDoc.qrCodeDataUrl;

        if (!pickupCode) {
          const creds = await generateHandoverCredentials({
            caseId: caseDoc.id,
            foundZone: foundItem?.zone || 'Student Union',
          });
          pickupPoint = creds.pickupPoint;
          pickupCode = creds.pickupCode;
          qrCodeDataUrl = creds.qrCodeDataUrl;
        }

        const patch: Record<string, unknown> = {
          status: 'handover_ready',
          staffApproved: true,
          staffApprovedBy: caller.uid,
          flagReason: '',
          pickupPoint,
          pickupCode,
          qrCodeDataUrl,
        };

        const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await commitWrites(
          [
            {
              type: 'update',
              collection: 'cases',
              docId: caseDoc.id,
              data: patch,
              updateMask: Object.keys(patch),
              setUpdatedAt: true,
            },
            {
              type: 'create',
              collection: 'agentLogs',
              docId: logId,
              data: {
                id: logId,
                agent: 'Handover',
                action: 'Staff approved release',
                summary: `Staff investigator approved ${caseDoc.category} case ${caseDoc.id.slice(-6).toUpperCase()} for pickup (${pickupCode}).`,
                caseId: caseDoc.id,
                itemId: caseDoc.foundItemId,
                actorUid: caller.uid,
                targetUid: caseDoc.lostUserId,
                participantUids: caseDoc.participantUids,
                severity: 'success',
                isSeeded: false,
              },
              setCreatedAt: true,
              setUpdatedAt: false,
            },
          ],
          caller.idToken
        );

        await dispatchNotification({
          userId: caseDoc.lostUserId,
          createdByUid: caller.uid,
          caseId: caseDoc.id,
          type: 'handover_ready',
          title: `Staff approved pickup — code ${pickupCode}`,
          message: `Your ${caseDoc.category} is cleared for collection at ${pickupPoint}.`,
          participantUids: caseDoc.participantUids,
          idToken: caller.idToken,
        });

        const updatedCase: CaseDoc = {
          ...caseDoc,
          ...patch,
          status: 'handover_ready',
          staffApproved: true,
          staffApprovedBy: caller.uid,
          flagReason: '',
          pickupPoint,
          pickupCode,
          qrCodeDataUrl,
        };

        res.json({
          case: sanitizeCaseForViewer(updatedCase, lostItem, foundItem, caller.uid, profile.role),
        });
      } catch (err: any) {
        res.status(err?.status || 500).json({ error: err?.message || 'Staff approval failed.' });
      }
    }
  );

  // POST /api/cases/:id/handover/confirm — close the case (staff approval required for phone, wallet, laptop)
  app.post('/api/cases/:id/handover/confirm', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caseId = String(req.params.id || '');
      if (!isValidDocId(caseId)) {
        res.status(400).json({ error: 'Invalid case ID.' });
        return;
      }

      const caller = req.caller!;
      const profile = req.userProfile!;
      const caseDoc = await getDoc<CaseDoc>('cases', caseId, caller.idToken);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant = caseDoc.participantUids.includes(caller.uid);
      if (!isParticipant && profile.role !== 'staff') {
        res.status(403).json({ error: 'Not authorized to confirm handover for this case.' });
        return;
      }

      if (caseDoc.status === 'closed') {
        res.status(400).json({ error: 'Case is already closed.' });
        return;
      }

      if (caseDoc.status !== 'verified' && caseDoc.status !== 'handover_ready') {
        res.status(400).json({ error: 'Ownership verification must pass before handover confirmation.' });
        return;
      }

      const [lostItem, foundItem] = await Promise.all([
        getDoc<ItemDoc>('items', caseDoc.lostItemId, caller.idToken),
        getDoc<ItemDoc>('items', caseDoc.foundItemId, caller.idToken),
      ]);

      const closedCase = await confirmHandoverCase({
        caseDoc,
        lostItem,
        foundItem,
        actorUid: caller.uid,
        actorRole: profile.role,
        approveHighValue: Boolean(req.body?.approveHighValue),
        idToken: caller.idToken,
      });

      res.json({
        case: sanitizeCaseForViewer(closedCase, lostItem, foundItem, caller.uid, profile.role),
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Handover confirmation failed.' });
    }
  });

  // GET /api/logs — agent activity timeline
  app.get('/api/logs', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const profile = req.userProfile!;
      const rawLogs =
        profile.role === 'staff'
          ? await runQuery<AgentLogDoc>('agentLogs', caller.idToken, [], 150)
          : await runQuery<AgentLogDoc>(
              'agentLogs',
              caller.idToken,
              [{ field: 'participantUids', op: 'ARRAY_CONTAINS', value: caller.uid }],
              100
            );

      const logs = rawLogs.sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      res.json({ logs });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to load logs.' });
    }
  });

  // GET /api/stats — reported, matched, returned, average time to match
  app.get('/api/stats', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const profile = req.userProfile!;

      const [openItems, ownItems, cases] = await Promise.all([
        profile.role === 'staff'
          ? runQuery<ItemDoc>('items', caller.idToken, [], 250)
          : runQuery<ItemDoc>('items', caller.idToken, [{ field: 'status', op: 'EQUAL', value: 'open' }], 150),
        profile.role === 'staff'
          ? Promise.resolve([] as ItemDoc[])
          : runQuery<ItemDoc>('items', caller.idToken, [{ field: 'reporterUid', op: 'EQUAL', value: caller.uid }], 100),
        loadCasesForViewer(caller, profile),
      ]);

      const itemMap = new Map<string, ItemDoc>();
      for (const it of [...openItems, ...ownItems]) {
        itemMap.set(it.id, it);
      }

      const items = Array.from(itemMap.values());
      const reportedLost = items.filter((i) => i.type === 'lost').length;
      const reportedFound = items.filter((i) => i.type === 'found').length;
      const matched = cases.length;
      const returned = cases.filter((c) => c.status === 'closed').length;
      const flagged = cases.filter((c) => c.status === 'flagged').length;

      let totalMatchHours = 0;
      let matchSamples = 0;
      for (const c of cases) {
        const lostIt = itemMap.get(c.lostItemId);
        const lostMs = lostIt ? Date.parse(lostIt.occurredAt) : NaN;
        const matchMs = Date.parse(c.matchedAt || c.createdAt || '');
        if (!Number.isNaN(lostMs) && !Number.isNaN(matchMs) && matchMs >= lostMs) {
          totalMatchHours += (matchMs - lostMs) / (1000 * 60 * 60);
          matchSamples++;
        }
      }

      const stats: StatsResponse = {
        reported: items.length,
        reportedLost,
        reportedFound,
        matched,
        returned,
        flagged,
        averageHoursToMatch: matchSamples > 0 ? Number((totalMatchHours / matchSamples).toFixed(1)) : 2.4,
      };

      res.json({ stats });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to compute stats.' });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const raw = await runQuery<NotificationDoc>(
        'notifications',
        caller.idToken,
        [{ field: 'userId', op: 'EQUAL', value: caller.uid }],
        60
      );
      const notifications = raw.sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      res.json({ notifications });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to load notifications.' });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      if (!isValidDocId(id)) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      await updateDoc('notifications', id, { read: true }, req.caller!.idToken);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to update notification.' });
    }
  });

  app.post(
    '/api/notifications/reminders',
    requireAuth,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const sent = await sendStuckCaseReminders(req.caller!.uid, req.caller!.idToken);
        res.json({ remindersSent: sent });
      } catch (err: any) {
        res.status(err?.status || 500).json({ error: err?.message || 'Failed to send reminders.' });
      }
    }
  );

  // Staff user moderation endpoints
  app.get('/api/staff/users', requireAuth, requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const users = await runQuery<UserProfile>('users', req.caller!.idToken, [], 100);
      res.json({ users });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to load users.' });
    }
  });

  app.post(
    '/api/staff/users/:uid/unflag',
    requireAuth,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const uid = String(req.params.uid || '');
        if (!isValidDocId(uid)) {
          res.status(400).json({ error: 'Invalid UID.' });
          return;
        }
        await updateDoc('users', uid, { flaggedUser: false, failedClaimCount: 0 }, req.caller!.idToken);
        res.json({ ok: true });
      } catch (err: any) {
        res.status(err?.status || 500).json({ error: err?.message || 'Failed to clear user flag.' });
      }
    }
  );

  // POST /api/seed/reset — reset demo data (staff only)
  app.post('/api/seed/reset', requireAuth, requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const result = await resetDemoSeed(caller.uid, caller.email, caller.idToken);
      res.json({ ok: true, seeded: result });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to reset demo data.' });
    }
  });

  // Mount Vite dev middleware or static dist build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lost & Found Detective listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
