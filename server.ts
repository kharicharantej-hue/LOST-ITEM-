import 'dotenv/config';
import crypto from 'crypto';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import {
  CaseDoc,
  ItemCategory,
  ItemDoc,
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
import {
  createDemoSessionToken,
  DEMO_PERSONAS,
  revokeDemoToken,
  VerifiedSession,
  verifyDemoBearerToken,
} from './server/demoAuth.ts';
import {
  getCaseById,
  getItemById,
  getUserByUid,
  insertItem,
  listAllUsers,
  listCasesForViewer,
  listItemsForViewer,
  listLogsForViewer,
  listNotificationsForUser,
  markNotificationRead,
  mutateStore,
  readStore,
  unflagUser,
  upsertUserProfile,
} from './server/localStore.ts';
import { sanitizeCaseForViewer, sanitizeItemForViewer } from './server/privacy.ts';
import { ensureSeededSecretsReadable, resetDemoSeed } from './server/seedData.ts';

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

function isValidDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function getSafeErrorStatus(err: unknown): number {
  const status = (err as { status?: number })?.status;
  return typeof status === 'number' && status >= 400 && status < 600 ? status : 500;
}

function getSafeErrorMessage(err: unknown, fallback: string): string {
  const status = getSafeErrorStatus(err);
  const msg = err instanceof Error ? err.message : '';
  if (status >= 400 && status < 500 && msg) {
    return msg;
  }
  return fallback;
}

interface AuthedRequest extends Request {
  session?: VerifiedSession;
  userProfile?: UserProfile;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const session = verifyDemoBearerToken(req.headers.authorization);
    const profile = getUserByUid(session.uid);
    if (!profile) {
      res.status(401).json({ error: 'UNAUTHENTICATED: Demo profile not found. Please sign in.' });
      return;
    }
    await ensureSeededSecretsReadable();
    req.session = session;
    req.userProfile = profile;
    next();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unauthorized';
    const status = message.startsWith('UNAUTHENTICATED') ? 401 : getSafeErrorStatus(err);
    const finalStatus = status === 500 ? 401 : status;
    res.status(finalStatus).json({ error: finalStatus === 401 ? message : 'Authentication failed.' });
  }
}

function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.userProfile?.role !== 'staff') {
    res.status(403).json({ error: 'Staff privileges required for this action.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  // Ensure demo dataset is initialized on first startup
  const initialStore = readStore();
  if (Object.keys(initialStore.items).length === 0) {
    await resetDemoSeed();
  } else {
    await ensureSeededSecretsReadable();
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Direct Demo Login — no external OAuth or external database required
  app.post('/api/auth/demo', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const presetKey: unknown = body.preset;

      let uid: string;
      let email: string;
      let displayName: string;
      let role: 'user' | 'staff';

      if (presetKey === 'staff' || presetKey === 'claimant' || presetKey === 'finder') {
        const preset = DEMO_PERSONAS[presetKey];
        uid = preset.uid;
        email = preset.email;
        displayName = preset.displayName;
        role = preset.role;
      } else {
        const rawName = String(body.displayName || '').trim().slice(0, 60);
        if (rawName.length < 2) {
          res.status(400).json({ error: 'Please select a demo role or enter a name (2+ characters).' });
          return;
        }
        role = body.role === 'staff' ? 'staff' : 'user';
        const rawEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
        const slug = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'member';
        email = rawEmail.includes('@') ? rawEmail : `${slug}@campus.edu`;
        const hash = crypto.createHash('sha256').update(`${email}:${role}`).digest('hex').slice(0, 10);
        uid = `demo_${role}_${hash}`;
        displayName = rawName;
      }

      const { profile, isEmptyBoard } = await upsertUserProfile({
        uid,
        email,
        displayName,
        role,
        preserveExistingRole: false,
      });

      if (isEmptyBoard) {
        await resetDemoSeed(DEMO_PERSONAS.staff.uid, DEMO_PERSONAS.staff.email);
      } else {
        await ensureSeededSecretsReadable();
      }

      const token = createDemoSessionToken(profile);
      res.json({ token, user: profile });
    } catch (err: unknown) {
      console.error('POST /api/auth/demo error:', err);
      res.status(500).json({ error: 'Failed to start demo session.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    try {
      const session = verifyDemoBearerToken(req.headers.authorization);
      revokeDemoToken(session.tokenHash);
    } catch {
      // Ignore missing or already-expired tokens on sign-out
    }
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
    } catch (err: unknown) {
      console.error('POST /api/extract error:', err);
      res.status(500).json({ error: 'Failed to analyze image.' });
    }
  });

  // GET /api/items — public sanitized open items + user's own items (or all for staff)
  app.get('/api/items', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const allItems = listItemsForViewer(profile.uid, profile.role);

      const sanitized = allItems
        .map((it) => sanitizeItemForViewer(it, profile.uid, profile.role, false))
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

      res.json({ items: sanitized });
    } catch (err: unknown) {
      console.error('GET /api/items error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to load items.'),
      });
    }
  });

  // POST /api/items — create lost or found item (runs Intake + Matching agents)
  app.post('/api/items', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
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

      const createdItem = await insertItem({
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
        reporterUid: profile.uid,
        reporterName: profile.displayName,
        participantUids: [profile.uid],
        blurredPhoto,
        sealedPhoto: photoDataUrl ? sealSecret(photoDataUrl) : '',
        sealedNote: privateNote ? sealSecret(privateNote) : '',
        followUpPrompt,
        isSeeded: false,
      });

      await logIntakeAction({
        itemId,
        title,
        type,
        category,
        followUpPrompt,
        actorUid: profile.uid,
      });

      const matchedCaseDoc = await runMatchingForNewItem({
        newItem: createdItem,
        actorUid: profile.uid,
      });

      let enrichedMatch = null;
      if (matchedCaseDoc) {
        const lostIt = getItemById(matchedCaseDoc.lostItemId);
        const foundIt = getItemById(matchedCaseDoc.foundItemId);
        enrichedMatch = sanitizeCaseForViewer(matchedCaseDoc, lostIt, foundIt, profile.uid, profile.role);
      }

      res.status(201).json({
        item: sanitizeItemForViewer(createdItem, profile.uid, profile.role, false),
        matchedCase: enrichedMatch,
      });
    } catch (err: unknown) {
      console.error('POST /api/items error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to submit item.'),
      });
    }
  });

  // GET /api/cases — list cases for current user (staff: all)
  app.get('/api/cases', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const rawCases = listCasesForViewer(profile.uid, profile.role);
      const store = readStore();

      const sanitizedCases = rawCases
        .map((c) =>
          sanitizeCaseForViewer(
            c,
            store.items[c.lostItemId] || null,
            store.items[c.foundItemId] || null,
            profile.uid,
            profile.role
          )
        )
        .sort((a, b) => Date.parse(b.matchedAt || b.createdAt || '') - Date.parse(a.matchedAt || a.createdAt || ''));

      res.json({ cases: sanitizedCases });
    } catch (err: unknown) {
      console.error('GET /api/cases error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to fetch cases.'),
      });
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

      const profile = req.userProfile!;
      const caseDoc = getCaseById(caseId);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant =
        caseDoc.lostUserId === profile.uid ||
        caseDoc.foundUserId === profile.uid ||
        caseDoc.participantUids.includes(profile.uid);
      if (!isParticipant && profile.role !== 'staff') {
        res.status(403).json({ error: 'You are not authorized to verify this case.' });
        return;
      }

      if (caseDoc.status === 'closed') {
        res.status(400).json({ error: 'This case is already closed.' });
        return;
      }

      const lostItem = getItemById(caseDoc.lostItemId);
      const foundItem = getItemById(caseDoc.foundItemId);

      if (!foundItem) {
        res.status(404).json({ error: 'Found item record missing.' });
        return;
      }

      const updated = await startVerificationCase({
        caseDoc,
        foundItem,
        lostItem,
        actorUid: profile.uid,
      });

      res.json({
        case: sanitizeCaseForViewer(updated, lostItem, foundItem, profile.uid, profile.role),
      });
    } catch (err: unknown) {
      console.error('POST /api/cases/:id/verify/start error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Could not start verification.'),
      });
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

      const profile = req.userProfile!;
      const caseDoc = getCaseById(caseId);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant =
        caseDoc.lostUserId === profile.uid ||
        caseDoc.foundUserId === profile.uid ||
        caseDoc.participantUids.includes(profile.uid);
      if (!isParticipant && profile.role !== 'staff') {
        res.status(403).json({ error: 'You are not authorized to answer for this case.' });
        return;
      }

      if (caseDoc.status === 'closed' || caseDoc.status === 'handover_ready' || caseDoc.status === 'verified') {
        res.status(400).json({ error: 'Verification is already complete for this case.' });
        return;
      }

      const lostItem = getItemById(caseDoc.lostItemId);
      const foundItem = getItemById(caseDoc.foundItemId);

      if (!foundItem) {
        res.status(404).json({ error: 'Found item record missing.' });
        return;
      }

      const { updatedCase, passed, userFlagged } = await judgeVerificationAnswers({
        caseDoc,
        foundItem,
        answers,
        actorUid: profile.uid,
      });

      const sanitized = sanitizeCaseForViewer(updatedCase, lostItem, foundItem, profile.uid, profile.role);
      if (profile.role !== 'staff') {
        sanitized.verificationScore = passed ? 2 : 0;
      }

      res.json({
        case: sanitized,
        passed,
        userFlagged,
      });
    } catch (err: unknown) {
      console.error('POST /api/cases/:id/verify/answer error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Verification evaluation failed.'),
      });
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
        const profile = req.userProfile!;
        const caseDoc = getCaseById(caseId);
        if (!caseDoc) {
          res.status(404).json({ error: 'Case not found.' });
          return;
        }

        const lostItem = getItemById(caseDoc.lostItemId);
        const foundItem = getItemById(caseDoc.foundItemId);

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

        const nowIso = new Date().toISOString();
        const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

        const updatedCase: CaseDoc = await mutateStore((store) => {
          const current = store.cases[caseDoc.id] || caseDoc;
          const next: CaseDoc = {
            ...current,
            status: 'handover_ready',
            staffApproved: true,
            staffApprovedBy: profile.uid,
            flagReason: '',
            pickupPoint,
            pickupCode,
            qrCodeDataUrl,
            updatedAt: nowIso,
          };
          store.cases[caseDoc.id] = next;

          store.agentLogs[logId] = {
            id: logId,
            agent: 'Handover',
            action: 'Staff approved release',
            summary: `Staff investigator approved ${caseDoc.category} case ${caseDoc.id.slice(-6).toUpperCase()} for pickup (${pickupCode}).`,
            caseId: caseDoc.id,
            itemId: caseDoc.foundItemId,
            actorUid: profile.uid,
            targetUid: caseDoc.lostUserId,
            participantUids: caseDoc.participantUids,
            severity: 'success',
            isSeeded: false,
            createdAt: nowIso,
          };

          return next;
        });

        await dispatchNotification({
          userId: caseDoc.lostUserId,
          createdByUid: profile.uid,
          caseId: caseDoc.id,
          type: 'handover_ready',
          title: `Staff approved pickup — code ${pickupCode}`,
          message: `Your ${caseDoc.category} is cleared for collection at ${pickupPoint}.`,
          participantUids: caseDoc.participantUids,
        });

        res.json({
          case: sanitizeCaseForViewer(updatedCase, lostItem, foundItem, profile.uid, profile.role),
        });
      } catch (err: unknown) {
        console.error('POST /api/cases/:id/staff/approve error:', err);
        res.status(getSafeErrorStatus(err)).json({
          error: getSafeErrorMessage(err, 'Staff approval failed.'),
        });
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

      const profile = req.userProfile!;
      const caseDoc = getCaseById(caseId);
      if (!caseDoc) {
        res.status(404).json({ error: 'Case not found.' });
        return;
      }

      const isParticipant =
        caseDoc.lostUserId === profile.uid ||
        caseDoc.foundUserId === profile.uid ||
        caseDoc.participantUids.includes(profile.uid);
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

      const lostItem = getItemById(caseDoc.lostItemId);
      const foundItem = getItemById(caseDoc.foundItemId);

      const closedCase = await confirmHandoverCase({
        caseDoc,
        lostItem,
        foundItem,
        actorUid: profile.uid,
        actorRole: profile.role,
        approveHighValue: Boolean(req.body?.approveHighValue),
      });

      res.json({
        case: sanitizeCaseForViewer(closedCase, lostItem, foundItem, profile.uid, profile.role),
      });
    } catch (err: unknown) {
      console.error('POST /api/cases/:id/handover/confirm error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Handover confirmation failed.'),
      });
    }
  });

  // GET /api/logs — agent activity timeline
  app.get('/api/logs', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const rawLogs = listLogsForViewer(profile.uid, profile.role);
      const logs = rawLogs.sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      res.json({ logs });
    } catch (err: unknown) {
      console.error('GET /api/logs error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to load logs.'),
      });
    }
  });

  // GET /api/stats — reported, matched, returned, average time to match
  app.get('/api/stats', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const allVisibleItems = listItemsForViewer(profile.uid, profile.role);
      const visibleCases = listCasesForViewer(profile.uid, profile.role);

      const itemMap = new Map<string, ItemDoc>();
      for (const it of allVisibleItems) {
        itemMap.set(it.id, it);
      }

      const reportedLost = allVisibleItems.filter((i) => i.type === 'lost').length;
      const reportedFound = allVisibleItems.filter((i) => i.type === 'found').length;
      const matched = visibleCases.length;
      const returned = visibleCases.filter((c) => c.status === 'closed').length;
      const flagged = visibleCases.filter((c) => c.status === 'flagged').length;

      let totalMatchHours = 0;
      let matchSamples = 0;
      for (const c of visibleCases) {
        const lostIt = itemMap.get(c.lostItemId);
        const lostMs = lostIt ? Date.parse(lostIt.occurredAt) : NaN;
        const matchMs = Date.parse(c.matchedAt || c.createdAt || '');
        if (!Number.isNaN(lostMs) && !Number.isNaN(matchMs) && matchMs >= lostMs) {
          totalMatchHours += (matchMs - lostMs) / (1000 * 60 * 60);
          matchSamples++;
        }
      }

      const stats: StatsResponse = {
        reported: allVisibleItems.length,
        reportedLost,
        reportedFound,
        matched,
        returned,
        flagged,
        averageHoursToMatch: matchSamples > 0 ? Number((totalMatchHours / matchSamples).toFixed(1)) : 2.4,
      };

      res.json({ stats });
    } catch (err: unknown) {
      console.error('GET /api/stats error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to compute stats.'),
      });
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const raw = listNotificationsForUser(profile.uid);
      const notificationsList = raw.sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      res.json({ notifications: notificationsList });
    } catch (err: unknown) {
      console.error('GET /api/notifications error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to load notifications.'),
      });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      if (!isValidDocId(id)) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      await markNotificationRead(id, req.userProfile!.uid);
      res.json({ ok: true });
    } catch (err: unknown) {
      console.error('POST /api/notifications/:id/read error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to update notification.'),
      });
    }
  });

  app.post(
    '/api/notifications/reminders',
    requireAuth,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const sent = await sendStuckCaseReminders(req.userProfile!.uid);
        res.json({ remindersSent: sent });
      } catch (err: unknown) {
        console.error('POST /api/notifications/reminders error:', err);
        res.status(getSafeErrorStatus(err)).json({
          error: getSafeErrorMessage(err, 'Failed to send reminders.'),
        });
      }
    }
  );

  // Staff user moderation endpoints
  app.get('/api/staff/users', requireAuth, requireStaff, async (_req: AuthedRequest, res: Response) => {
    try {
      const usersList = listAllUsers();
      res.json({ users: usersList });
    } catch (err: unknown) {
      console.error('GET /api/staff/users error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to load users.'),
      });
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
        await unflagUser(uid);
        res.json({ ok: true });
      } catch (err: unknown) {
        console.error('POST /api/staff/users/:uid/unflag error:', err);
        res.status(getSafeErrorStatus(err)).json({
          error: getSafeErrorMessage(err, 'Failed to clear user flag.'),
        });
      }
    }
  );

  // POST /api/seed/reset — reset demo data (staff only)
  app.post('/api/seed/reset', requireAuth, requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const profile = req.userProfile!;
      const result = await resetDemoSeed(profile.uid, profile.email);
      res.json({ ok: true, seeded: result });
    } catch (err: unknown) {
      console.error('POST /api/seed/reset error:', err);
      res.status(getSafeErrorStatus(err)).json({
        error: getSafeErrorMessage(err, 'Failed to reset demo data.'),
      });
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
