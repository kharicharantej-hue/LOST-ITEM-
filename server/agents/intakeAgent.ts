import crypto from 'crypto';
import { Type } from '@google/genai';
import { AgentLogDoc, ExtractedAttributes, ItemCategory } from '../../shared/types.ts';
import { createDoc } from '../firestoreRest.ts';
import { GEMINI_MODEL, getGeminiClient } from '../geminiClient.ts';

const VALID_CATEGORIES: ItemCategory[] = [
  'phone',
  'wallet',
  'laptop',
  'keys',
  'bag',
  'bottle',
  'headphones',
  'glasses',
  'other',
];

function normalizeCategory(raw: string): ItemCategory {
  const lower = (raw || '').trim().toLowerCase();
  for (const c of VALID_CATEGORIES) {
    if (lower === c || lower.includes(c)) return c;
  }
  if (lower.includes('smartphone') || lower.includes('iphone') || lower.includes('android')) return 'phone';
  if (lower.includes('macbook') || lower.includes('notebook') || lower.includes('computer')) return 'laptop';
  if (lower.includes('flask') || lower.includes('hydro') || lower.includes('tumbler')) return 'bottle';
  if (lower.includes('backpack') || lower.includes('satchel') || lower.includes('tote')) return 'bag';
  if (lower.includes('earbud') || lower.includes('airpods')) return 'headphones';
  return 'other';
}

export async function extractAttributesFromPhoto(
  imageDataUrl: string
): Promise<{ attributes: ExtractedAttributes; usedFallback: boolean }> {
  const fallback: ExtractedAttributes = {
    category: 'other',
    color: 'unknown',
    brand: 'Unbranded',
    visibleText: '',
    distinguishingMarks: 'Photo uploaded for manual verification',
    suggestedTitle: 'Recovered Campus Item',
  };

  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    return { attributes: fallback, usedFallback: true };
  }

  const [, mimeType, base64Data] = match;
  const ai = getGeminiClient();
  if (!ai) {
    return { attributes: fallback, usedFallback: true };
  }

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text:
              'Analyze this lost/found item photo for a campus Lost & Found detective desk. ' +
              'Extract its category (one of: phone, wallet, laptop, keys, bag, bottle, headphones, glasses, other), ' +
              'primary color, brand name (or "Unbranded" if unclear), any visible text/labels/stickers, ' +
              'distinguishing marks (scratches, stickers, pins, cases, dents), and a concise 3-6 word title.',
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            color: { type: Type.STRING },
            brand: { type: Type.STRING },
            visibleText: { type: Type.STRING },
            distinguishingMarks: { type: Type.STRING },
            suggestedTitle: { type: Type.STRING },
          },
          required: ['category', 'color', 'brand', 'visibleText', 'distinguishingMarks', 'suggestedTitle'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return {
      attributes: {
        category: normalizeCategory(parsed.category),
        color: String(parsed.color || 'unknown').slice(0, 60),
        brand: String(parsed.brand || 'Unbranded').slice(0, 80),
        visibleText: String(parsed.visibleText || '').slice(0, 300),
        distinguishingMarks: String(parsed.distinguishingMarks || '').slice(0, 500),
        suggestedTitle: String(parsed.suggestedTitle || 'Campus Item').slice(0, 120),
      },
      usedFallback: false,
    };
  } catch (err) {
    console.error('Intake Agent vision extraction fallback:', err);
    return { attributes: fallback, usedFallback: true };
  }
}

export async function generateIntakeFollowUp(params: {
  title: string;
  category: ItemCategory;
  color: string;
  brand: string;
  description: string;
  distinguishingMarks: string;
}): Promise<string> {
  const needsDetail =
    params.description.trim().length < 28 ||
    !params.distinguishingMarks.trim() ||
    params.color.trim().toLowerCase() === 'unknown';

  if (!needsDetail) return '';

  const ai = getGeminiClient();
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents:
          `A user submitted a ${params.category} report titled "${params.title}" ` +
          `(color: ${params.color || 'unspecified'}, brand: ${params.brand || 'unspecified'}, ` +
          `description: "${params.description}", marks: "${params.distinguishingMarks || 'none'}"). ` +
          'The description is thin. Write ONE concise follow-up question (max 25 words) asking for a helpful distinguishing detail to improve matching.',
      });
      const text = (response.text || '').trim();
      if (text) return text.slice(0, 480);
    } catch {
      // Fallback below
    }
  }

  return `Could you add any stickers, scratches, case details, or contents inside this ${params.category} to sharpen matching?`;
}

export async function logIntakeAction(params: {
  itemId: string;
  title: string;
  type: 'lost' | 'found';
  category: ItemCategory;
  followUpPrompt: string;
  actorUid: string;
  idToken: string;
  isSeeded?: boolean;
}): Promise<void> {
  const logId = `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const log: Omit<AgentLogDoc, 'createdAt'> = {
    id: logId,
    agent: 'Intake',
    action: `Logged ${params.type} ${params.category} report`,
    summary: params.followUpPrompt
      ? `Recorded "${params.title}" and requested follow-up detail for stronger matching.`
      : `Extracted attributes and indexed "${params.title}" for automated matching.`,
    caseId: '',
    itemId: params.itemId,
    actorUid: params.actorUid,
    targetUid: '',
    participantUids: [params.actorUid],
    severity: params.followUpPrompt ? 'warning' : 'info',
    isSeeded: Boolean(params.isSeeded),
  };

  await createDoc('agentLogs', logId, log as Record<string, unknown>, params.idToken, false);
}
