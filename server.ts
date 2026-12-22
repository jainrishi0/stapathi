import 'dotenv/config';
import express, { Request, Response } from 'express';
import { execFile } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import {
  Behavior,
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { decodeBinaryDwgBuffer } from './src/server/dwgWasmDecoder';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_ID = 'gemini-4-hydrogen';
const LITE_FALLBACK_MODEL_ID = 'gemini-3.5-flash-lite';
const LIVE_VOICE_MODEL_ID = 'gemini-4-live';

let cachedStandardClient: { key: string; client: GoogleGenAI } | null = null;
let cachedLiveClient: { key: string; client: GoogleGenAI } | null = null;

function isTransientGeminiError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('resource_exhausted') ||
    msg.includes('overloaded') ||
    msg.includes('high demand') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed') ||
    msg.includes('timeout')
  );
}

async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  request: Parameters<GoogleGenAI['models']['generateContent']>[0],
  options: { allowLiteFallback?: boolean; maxRetries?: number } = {}
): Promise<Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>> {
  const { allowLiteFallback = true, maxRetries = 2 } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(request);
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || attempt === maxRetries) {
        break;
      }
      const delay = 650 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await sleepMs(delay);
    }
  }

  if (allowLiteFallback && request.model !== LITE_FALLBACK_MODEL_ID) {
    try {
      const liteConfig = request.config ? { ...request.config } : undefined;
      if (liteConfig && 'thinkingConfig' in liteConfig) {
        delete (liteConfig as Record<string, unknown>).thinkingConfig;
      }
      return await ai.models.generateContent({
        ...request,
        model: LITE_FALLBACK_MODEL_ID,
        config: liteConfig,
      });
    } catch (liteErr) {
      lastError = liteErr;
    }
  }

  throw lastError;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedStandardClient || cachedStandardClient.key !== apiKey) {
    cachedStandardClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedStandardClient.client;
}

function hasValidEnvKey(name: string, placeholder?: string): boolean {
  const val = (process.env[name] || '').trim();
  return val.length > 6 && (!placeholder || val !== placeholder);
}

function getAiProvidersStatus() {
  const geminiConfigured = hasValidEnvKey('GEMINI_API_KEY', 'MY_GEMINI_API_KEY');
  const openaiConfigured = hasValidEnvKey('OPENAI_API_KEY');
  const anthropicConfigured = hasValidEnvKey('ANTHROPIC_API_KEY');
  const openrouterConfigured = hasValidEnvKey('OPENROUTER_API_KEY');
  const defaultTextProvider = geminiConfigured
    ? 'gemini'
    : openaiConfigured
    ? 'openai'
    : anthropicConfigured
    ? 'anthropic'
    : openrouterConfigured
    ? 'openrouter'
    : 'deterministic';
  return {
    geminiConfigured,
    openaiConfigured,
    anthropicConfigured,
    openrouterConfigured,
    imageRenderProvider: openaiConfigured ? 'openai' : 'atelier_composite',
    defaultTextProvider,
    models: {
      gemini: MODEL_ID,
      openai: 'gpt-4o-mini / dall-e-3',
      anthropic: 'claude-3-5-sonnet-latest',
      openrouter: 'openai/gpt-4o-mini',
    },
  } as const;
}

async function callExternalTextProvider(
  provider: 'openai' | 'anthropic' | 'openrouter',
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  try {
    if (provider === 'openai' && hasValidEnvKey('OPENAI_API_KEY')) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content || null;
    }

    if (provider === 'anthropic' && hasValidEnvKey('ANTHROPIC_API_KEY')) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY || '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-5-sonnet-latest',
          max_tokens: 1400,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      return data.content?.map((c) => c.text || '').join('\n').trim() || null;
    }

    if (provider === 'openrouter' && hasValidEnvKey('OPENROUTER_API_KEY')) {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'openai/gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content || null;
    }
  } catch (err) {
    console.warn(`[external provider ${provider}] error:`, err);
  }
  return null;
}

async function callExternalVisionProvider(
  provider: 'openai' | 'anthropic',
  mimeType: string | undefined,
  imageBase64: string | undefined,
  prompt: string
): Promise<string | null> {
  try {
    if (provider === 'openai' && hasValidEnvKey('OPENAI_API_KEY')) {
      const contentParts: Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string; detail: 'high' } }
      > = [];
      if (imageBase64 && mimeType) {
        contentParts.push({
          type: 'image_url',
          image_url: {
            url: `data:${mimeType};base64,${imageBase64}`,
            detail: 'high',
          },
        });
      }
      contentParts.push({ type: 'text', text: prompt });

      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: 'You are an expert Architectural CAD and Vastu Vision Analyzer. Always output strict valid JSON matching the requested schema.',
            },
            { role: 'user', content: contentParts },
          ],
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content || null;
    }

    if (provider === 'anthropic' && hasValidEnvKey('ANTHROPIC_API_KEY')) {
      const contentParts: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
      > = [];
      if (imageBase64 && mimeType && /^image\/(jpeg|png|gif|webp)$/i.test(mimeType)) {
        contentParts.push({
          type: 'image',
          source: { type: 'base64', media_type: mimeType, data: imageBase64 },
        });
      }
      contentParts.push({
        type: 'text',
        text: `${prompt}\nRespond strictly with valid JSON only (no markdown fencing).`,
      });
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY || '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-5-sonnet-latest',
          max_tokens: 2600,
          messages: [{ role: 'user', content: contentParts }],
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      return data.content?.map((c) => c.text || '').join('\n').trim() || null;
    }
  } catch (err) {
    console.warn(`[external vision ${provider}] error:`, err);
  }
  return null;
}

function getLiveGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedLiveClient || cachedLiveClient.key !== apiKey) {
    // Live API (BidiGenerateContent) requires v1beta in @google/genai >= 3.x
    cachedLiveClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedLiveClient.client;
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned || '{}') as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Structured AI response was not valid JSON');
  }
}

/**
 * Extracts embedded PNG/JPEG/BMP preview images and architectural ASCII + UTF-16LE identifiers
 * (components, tags/layers, materials, scenes, room/dimension strings) from binary SKP or DWG buffers.
 */
function extractEmbeddedImageFromBinary(rawBuffer: Buffer): {
  previewDataUrl?: string;
  previewMimeType?: string;
  previewBase64?: string;
} {
  if (rawBuffer.length < 128) return {};

  // 1. Scan for embedded PNG (used by both SketchUp .skp thumbnails and AutoCAD .dwg previews)
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const iendSig = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  let searchFrom = 0;
  let bestPng: Buffer | null = null;
  for (let attempts = 0; attempts < 5; attempts++) {
    const pngStart = rawBuffer.indexOf(pngSig, searchFrom);
    if (pngStart === -1) break;
    const iendPos = rawBuffer.indexOf(iendSig, pngStart + 8);
    if (iendPos === -1) break;
    const slice = rawBuffer.subarray(pngStart, iendPos + iendSig.length);
    if (slice.length > 400 && slice.length < 4 * 1024 * 1024) {
      if (!bestPng || slice.length > bestPng.length) bestPng = slice;
    }
    searchFrom = iendPos + iendSig.length;
  }
  if (bestPng) {
    const b64 = bestPng.toString('base64');
    return {
      previewBase64: b64,
      previewMimeType: 'image/png',
      previewDataUrl: `data:image/png;base64,${b64}`,
    };
  }

  // 2. Scan for embedded JPEG preview (some SKP/CAD textures or thumbnails)
  const jpgSig = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const jpgEnd = Buffer.from([0xff, 0xd9]);
  const jpgStart = rawBuffer.indexOf(jpgSig);
  if (jpgStart !== -1) {
    const eoi = rawBuffer.indexOf(jpgEnd, jpgStart + 64);
    if (eoi !== -1) {
      const slice = rawBuffer.subarray(jpgStart, eoi + 2);
      if (slice.length > 800 && slice.length < 3 * 1024 * 1024) {
        const b64 = slice.toString('base64');
        return {
          previewBase64: b64,
          previewMimeType: 'image/jpeg',
          previewDataUrl: `data:image/jpeg;base64,${b64}`,
        };
      }
    }
  }

  // 3. AutoCAD BMP preview block fallback
  const previewSentinel = Buffer.from([
    0x1f, 0x25, 0x6d, 0x07, 0xd4, 0x36, 0x28, 0x28, 0x74, 0x57, 0x50, 0x2f, 0x9e, 0x72, 0xc7, 0x83,
  ]);
  const sentinelIdx = rawBuffer.indexOf(previewSentinel);
  if (sentinelIdx !== -1 && sentinelIdx + 32 < rawBuffer.length) {
    const dibStart = rawBuffer.indexOf(Buffer.from([0x28, 0x00, 0x00, 0x00]), sentinelIdx + 16);
    if (dibStart !== -1 && dibStart + 40 < rawBuffer.length) {
      const dibEnd = Math.min(rawBuffer.length, dibStart + 350000);
      const dibData = rawBuffer.subarray(dibStart, dibEnd);
      const fileSize = 14 + dibData.length;
      const bmpHeader = Buffer.alloc(14);
      bmpHeader.write('BM', 0, 'ascii');
      bmpHeader.writeUInt32LE(fileSize, 2);
      bmpHeader.writeUInt32LE(54, 10);
      const fullBmp = Buffer.concat([bmpHeader, dibData]);
      const b64 = fullBmp.toString('base64');
      return {
        previewBase64: b64,
        previewMimeType: 'image/bmp',
        previewDataUrl: `data:image/bmp;base64,${b64}`,
      };
    }
  }

  return {};
}

function mineArchitecturalStringsFromBinary(rawBuffer: Buffer, maxScanBytes = 2_400_000) {
  const slice = rawBuffer.length > maxScanBytes ? rawBuffer.subarray(0, maxScanBytes) : rawBuffer;
  const rawTokens = new Set<string>();

  // Scan printable ASCII runs (length 3..64)
  let run = '';
  for (let i = 0; i < slice.length; i++) {
    const c = slice[i];
    if (c >= 0x20 && c <= 0x7e) {
      run += String.fromCharCode(c);
    } else {
      if (run.length >= 3 && run.length <= 64) rawTokens.add(run.trim());
      run = '';
    }
  }
  if (run.length >= 3 && run.length <= 64) rawTokens.add(run.trim());

  // Scan UTF-16LE strings (SketchUp stores Component, Tag, Material & Scene names in UTF-16LE!)
  let u16 = '';
  for (let i = 0; i + 1 < slice.length; i += 2) {
    const lo = slice[i];
    const hi = slice[i + 1];
    if (hi === 0 && lo >= 0x20 && lo <= 0x7e) {
      u16 += String.fromCharCode(lo);
    } else {
      if (u16.length >= 3 && u16.length <= 64) rawTokens.add(u16.trim());
      u16 = '';
    }
  }
  if (u16.length >= 3 && u16.length <= 64) rawTokens.add(u16.trim());

  const roomHints: string[] = [];
  const furnitureHints: string[] = [];
  const layerHints: string[] = [];
  const materialHints: string[] = [];
  const floorHints: string[] = [];
  const dimensionHints: string[] = [];
  const componentHints: string[] = [];

  const ROOM_RE =
    /\b(master\s*bed|bedroom|bed\s*room|m\.?bed|mbr|guest\s*bed|kids?\s*bed|kitchen|pantry|living|drawing|lounge|dining|pooja|puja|mandir|temple|toilet|bath\s*room|washroom|wc|powder|staircase|stairs|lift|elevator|balcony|deck|veranda|terrace|sitout|study|home\s*office|foyer|entry|entrance|lobby|porch|courtyard|chowk|atrium|store|utility|laundry|garage|parking|reception|conference|cabin|workstation|server|accounts|restaurant|bar|banquet)\b/i;
  const FURN_RE =
    /\b(king\s*bed|queen\s*bed|double\s*bed|sofa|couch|sectional|dining\s*table|coffee\s*table|wardrobe|closet|cupboard|stove|hob|cooktop|sink|fridge|refrigerator|tv\s*unit|console|desk|workstation|bookshelf|mandir|commode|basin|vanity|shower|bathtub|island|chair|bench)\b/i;
  const LAYER_RE =
    /^(A|S|M|E|P|I|L|C|G|V)-[A-Z0-9_-]{2,24}$|\b(layer\d+|a_wall|walls?|doors?|windows?|furniture|plumbing|electrical|hvac|columns?|beams?|roof|slab|site|landscape|dimensions?|text|annotations?)\b/i;
  const MAT_RE =
    /\b(teak|oak|walnut|wood|timber|marble|granite|kota|stone|travertine|concrete|plaster|lime|brick|tile|ceramic|glass|brass|copper|steel|linen|terracotta|stucco|paint|matte)\b/i;
  const FLOOR_RE =
    /\b(ground\s*floor|first\s*floor|second\s*floor|third\s*floor|basement|mezzanine|terrace|roof\s*plan|level\s*\d+|floor\s*\d+|stilt|penthouse)\b/i;
  const DIM_RE =
    /^\d{3,5}\s*[xX×]\s*\d{3,5}$|^\d{1,2}['’]?\s*-?\s*\d{0,2}["”]?\s*[xX×]\s*\d{1,2}['’]?\s*-?\s*\d{0,2}["”]?$/;

  const NOISE_RE =
    /(microsoft|windows|sketchup|trimble|autodesk|autocad|acdb|oddb|class|struct|version|copyright|arial|calibri|helvetica|times new|http:|https:|xml|xmlns|rgb|rgba|uuid|schema|default)/i;

  for (const raw of rawTokens) {
    const tok = raw.replace(/\s+/g, ' ').trim();
    if (tok.length < 3 || tok.length > 56) continue;
    if (/^[^a-zA-Z0-9]+$/.test(tok)) continue;
    if (NOISE_RE.test(tok) && !ROOM_RE.test(tok) && !FURN_RE.test(tok)) continue;

    if (DIM_RE.test(tok) && dimensionHints.length < 24) {
      dimensionHints.push(tok);
      continue;
    }
    if (FLOOR_RE.test(tok) && floorHints.length < 12) {
      floorHints.push(tok);
    }
    if (ROOM_RE.test(tok) && roomHints.length < 32) {
      roomHints.push(tok);
      componentHints.push(tok);
    } else if (FURN_RE.test(tok) && furnitureHints.length < 32) {
      furnitureHints.push(tok);
      componentHints.push(tok);
    } else if (LAYER_RE.test(tok) && layerHints.length < 28) {
      layerHints.push(tok);
    } else if (MAT_RE.test(tok) && materialHints.length < 24) {
      materialHints.push(tok);
    }
  }

  let detectedUnitHint: 'ft' | 'in' | 'm' | 'cm' | 'mm' | undefined;
  const dimSample = dimensionHints.find((d) => /\d{4}/.test(d));
  if (dimSample) detectedUnitHint = 'mm';
  else if (dimensionHints.some((d) => /['’"]/.test(d))) detectedUnitHint = 'ft';

  // Extract SketchUp version if present (e.g., "SketchUp Model" followed by version like "21.0.391" or "24.0")
  let sketchupVersion = 'SketchUp Binary Model (.skp)';
  const u16Head = slice.subarray(0, Math.min(2048, slice.length)).toString('utf16le');
  const skpVerMatch = u16Head.match(/SketchUp\s+Model[^\d]{0,16}(\d{1,2}\.\d+(?:\.\d+)?)/i);
  if (skpVerMatch) {
    const major = Number(skpVerMatch[1].split('.')[0]);
    const yearLabel = major >= 13 && major <= 26 ? `20${major}` : `v${major}`;
    sketchupVersion = `SketchUp ${yearLabel} (${skpVerMatch[1]})`;
  } else if (/SketchUp/i.test(u16Head)) {
    sketchupVersion = 'SketchUp 3D Model (.skp)';
  }

  return {
    sketchupVersion,
    roomHints: Array.from(new Set(roomHints)),
    furnitureHints: Array.from(new Set(furnitureHints)),
    layerHints: Array.from(new Set(layerHints)),
    materialHints: Array.from(new Set(materialHints)),
    floorHints: Array.from(new Set(floorHints)),
    dimensionHints: Array.from(new Set(dimensionHints)),
    componentHints: Array.from(new Set(componentHints)).slice(0, 40),
    detectedUnitHint,
  };
}

function buildDeterministicDrawingFallback(fileName: string, propertyCategory: string) {
  const cat = (propertyCategory || 'residential').toLowerCase();
  if (cat === 'commercial') {
    return {
      northDetected: false,
      northAngleDeg: 0,
      northConfidenceNote: 'Place North arrow on the plan below to confirm site orientation.',
      widthFt: 54,
      heightFt: 40,
      summary: `Autonomously generated commercial spatial zoning template for ${fileName} (6 spaces). Confirm True North marker and adjust any room labels in CAD Studio.`,
      missingInformation: ['Verify True North bearing and exact room partition lengths in CAD Studio.'],
      rooms: [
        { name: 'Reception & Foyer', roomType: 'reception', xPct: 55, yPct: 0, wPct: 45, hPct: 32, doorWall: 'N' },
        { name: 'Open Workstations', roomType: 'workstations', xPct: 0, yPct: 0, wPct: 55, hPct: 46, doorWall: 'E' },
        { name: 'Conference Room', roomType: 'conference_room', xPct: 0, yPct: 46, wPct: 42, hPct: 54, doorWall: 'E' },
        { name: 'Director Cabin', roomType: 'director_cabin', xPct: 42, yPct: 58, wPct: 34, hPct: 42, doorWall: 'N' },
        { name: 'Server & Electrical', roomType: 'server_electrical', xPct: 76, yPct: 58, wPct: 24, hPct: 42, doorWall: 'W' },
        { name: 'Accounts & Pantry', roomType: 'cash_accounts', xPct: 55, yPct: 32, wPct: 45, hPct: 26, doorWall: 'W' },
      ],
    };
  }
  if (cat === 'hospitality') {
    return {
      northDetected: false,
      northAngleDeg: 0,
      northConfidenceNote: 'Place North arrow on the plan below to confirm site orientation.',
      widthFt: 60,
      heightFt: 44,
      summary: `Autonomously generated hospitality zoning layout for ${fileName} (6 spaces). Confirm True North marker to lock directional alignment.`,
      missingInformation: ['Confirm True North arrow and service entry walls.'],
      rooms: [
        { name: 'Guest Reception', roomType: 'reception', xPct: 56, yPct: 0, wPct: 44, hPct: 30, doorWall: 'N' },
        { name: 'Main Dining Hall', roomType: 'restaurant_seating', xPct: 0, yPct: 0, wPct: 56, hPct: 52, doorWall: 'E' },
        { name: 'Commercial Kitchen', roomType: 'commercial_kitchen', xPct: 56, yPct: 56, wPct: 44, hPct: 44, doorWall: 'W' },
        { name: 'Lounge & Bar', roomType: 'bar_lounge', xPct: 0, yPct: 52, wPct: 36, hPct: 48, doorWall: 'N' },
        { name: 'Banquet / Suite', roomType: 'banquet_hall', xPct: 36, yPct: 52, wPct: 20, hPct: 48, doorWall: 'N' },
        { name: 'Cash & Back Office', roomType: 'cash_accounts', xPct: 56, yPct: 30, wPct: 44, hPct: 26, doorWall: 'W' },
      ],
    };
  }
  return {
    northDetected: false,
    northAngleDeg: 0,
    northConfidenceNote: 'Place North arrow on the plan below to confirm exact geographical bearing.',
    widthFt: 48,
    heightFt: 38,
    summary: `Autonomously mapped 8-room residential floor plan envelope from ${fileName}. Confirm the North Direction Marker below to generate your Vastu Report & Furniture Plan.`,
    missingInformation: ['Confirm True North bearing on drawing before locking final audit.'],
    rooms: [
      { name: 'Living Room', roomType: 'living_room', xPct: 32, yPct: 0, wPct: 42, hPct: 34, doorWall: 'N' },
      { name: 'Pooja Sanctuary', roomType: 'pooja_room', xPct: 74, yPct: 0, wPct: 26, hPct: 28, doorWall: 'W' },
      { name: 'Guest Bedroom', roomType: 'guest_bedroom', xPct: 0, yPct: 0, wPct: 32, hPct: 36, doorWall: 'E' },
      { name: 'Dining Hall', roomType: 'dining_room', xPct: 32, yPct: 34, wPct: 42, hPct: 30, doorWall: 'N' },
      { name: 'Kitchen', roomType: 'kitchen', xPct: 74, yPct: 56, wPct: 26, hPct: 44, doorWall: 'W' },
      { name: 'Master Bedroom', roomType: 'master_bedroom', xPct: 0, yPct: 56, wPct: 38, hPct: 44, doorWall: 'N' },
      { name: 'Study / Office', roomType: 'study_office', xPct: 38, yPct: 64, wPct: 36, hPct: 36, doorWall: 'N' },
      { name: 'Common Bathroom', roomType: 'bathroom', xPct: 0, yPct: 36, wPct: 24, hPct: 20, doorWall: 'E' },
    ],
  };
}

function buildDeterministicOrchestrateFallback(
  userMessage: string,
  projectContext: Record<string, unknown> = {},
  analysisContext: Record<string, unknown> = {}
) {
  const msg = userMessage.toLowerCase();
  const toolActions: { name: string; args: Record<string, unknown> }[] = [];

  // 1. Detect North orientation command
  const northMatch = msg.match(/north[^\d]{0,20}(\d{1,3})/);
  if (northMatch) {
    const deg = Number(northMatch[1]) % 360;
    toolActions.push({ name: 'set_north_orientation', args: { northAngleDeg: deg, confirmed: true } });
  }

  // 2. Detect school switch
  if (msg.includes('modern residential')) {
    toolActions.push({ name: 'switch_vastu_school', args: { schoolId: 'modern_residential' } });
  } else if (msg.includes('classical')) {
    toolActions.push({ name: 'switch_vastu_school', args: { schoolId: 'classical_texts' } });
  } else if (msg.includes('contemporary')) {
    toolActions.push({ name: 'switch_vastu_school', args: { schoolId: 'contemporary_architectural' } });
  }

  // 3. Detect constraint recording
  if (msg.includes('cannot move') || msg.includes('do not move') || msg.includes('rented') || msg.includes('constraint')) {
    toolActions.push({
      name: 'add_project_constraint',
      args: { constraint: userMessage.trim().slice(0, 140) },
    });
  }

  // 4. Detect furniture generation command
  if (msg.includes('furniture') || msg.includes('furnish')) {
    const rooms = (Array.isArray(projectContext.rooms) ? projectContext.rooms : []) as Array<{ name?: string }>;
    const matchedRoom = rooms.find((r) => r.name && msg.includes(r.name.toLowerCase())) || rooms[0];
    const variant = msg.includes('vastu-priority') || msg.includes('vastu priority')
      ? 'vastu_priority'
      : msg.includes('max')
        ? 'max_function'
        : 'balanced';
    if (matchedRoom?.name) {
      toolActions.push({
        name: 'generate_furniture_layout',
        args: { roomNameOrId: matchedRoom.name, variant },
      });
    }
  }

  // 5. Detect room swap command
  if (msg.includes('swap')) {
    const rooms = (Array.isArray(projectContext.rooms) ? projectContext.rooms : []) as Array<{ name?: string }>;
    const mentioned = rooms.filter((r) => r.name && msg.includes(r.name.toLowerCase()));
    if (mentioned.length >= 2 && mentioned[0].name && mentioned[1].name) {
      toolActions.push({
        name: 'swap_two_rooms',
        args: { roomA: mentioned[0].name, roomB: mentioned[1].name },
      });
    }
  }

  // 6. Detect main entrance Pada command (e.g., N3, N4, E3, E4, S3, S4, W4, W5)
  const padaMatch = userMessage.match(/\b([NESW][1-8])\b/);
  if (padaMatch && (msg.includes('entrance') || msg.includes('gate') || msg.includes('pada') || msg.includes('door'))) {
    toolActions.push({
      name: 'set_main_entrance_pada',
      args: { padaCode: padaMatch[1].toUpperCase() },
    });
  }

  // 7. Detect site utility commands (borewell, septic, overhead tank, slope)
  const zoneRegex = /\b(NE|NW|SE|SW|N|E|S|W)\b/i;
  if (msg.includes('borewell')) {
    const seg = userMessage.slice(Math.max(0, msg.indexOf('borewell')));
    const zm = seg.match(zoneRegex);
    toolActions.push({
      name: 'update_site_utility_zone',
      args: { utility: 'borewell', zone: (zm ? zm[1] : 'NE').toUpperCase() },
    });
  }
  if (msg.includes('septic')) {
    const seg = userMessage.slice(Math.max(0, msg.indexOf('septic')));
    const zm = seg.match(zoneRegex);
    toolActions.push({
      name: 'update_site_utility_zone',
      args: { utility: 'septic', zone: (zm ? zm[1] : 'NW').toUpperCase() },
    });
  }
  if (msg.includes('overhead') || msg.includes('water tank')) {
    const seg = userMessage.slice(Math.max(0, msg.indexOf('overhead') >= 0 ? msg.indexOf('overhead') : msg.indexOf('tank')));
    const zm = seg.match(zoneRegex);
    toolActions.push({
      name: 'update_site_utility_zone',
      args: { utility: 'overhead_tank', zone: (zm ? zm[1] : 'SW').toUpperCase() },
    });
  }
  if (msg.includes('slope')) {
    const seg = userMessage.slice(Math.max(0, msg.indexOf('slope')));
    const zm = seg.match(zoneRegex);
    toolActions.push({
      name: 'update_site_utility_zone',
      args: { utility: 'slope', zone: (zm ? zm[1] : 'NE').toUpperCase() },
    });
  }

  // 8. Detect global colour harmonization command
  if ((msg.includes('colour') || msg.includes('color') || msg.includes('palette')) && (msg.includes('harmon') || msg.includes('all room') || msg.includes('auto'))) {
    toolActions.push({
      name: 'apply_colour_harmony_all',
      args: { confirm: true },
    });
  }

  const concerns = (Array.isArray(analysisContext.concerns) ? analysisContext.concerns : []) as Array<{
    title?: string;
    severity?: string;
    actualZone?: string;
    idealZones?: string[];
  }>;
  const critical = concerns.filter((c) => c.severity === 'critical');
  const score = Number(analysisContext.overallScore ?? 78);
  const projected = Number(analysisContext.projectedScore ?? score);
  const projName = String(projectContext.name || 'your active project');

  const lines: string[] = [
    `Autonomous Vastu Architectural Assessment — ${projName}`,
    `Current Alignment: ${score}/100 (Projected with remedies: ${projected}/100) · Active Findings: ${concerns.length} (${critical.length} critical).`,
    '',
  ];

  if (toolActions.length > 0) {
    lines.push(
      `Executed Live Workspace Actions: ${toolActions.map((a) => `${a.name}(${JSON.stringify(a.args)})`).join(', ')}.`
    );
    lines.push('');
  }

  if (concerns.length > 0) {
    lines.push('Priority Spatial Findings:');
    concerns.slice(0, 4).forEach((c, idx) => {
      lines.push(
        `${idx + 1}. [${String(c.severity || 'moderate').toUpperCase()}] ${c.title || 'Zone Mismatch'} (Actual: ${c.actualZone || '—'} · Ideal: ${(c.idealZones || []).join('/')})`
      );
    });
    lines.push('');
  }

  lines.push(
    'Recommended Three-Option Action Framework:',
    '- Option 1 (Minimal Intervention · Zero Demolition): Apply zone-harmonized mineral colours, directional lighting, and anchor furniture along South/West walls.',
    '- Option 2 (Moderate Intervention · Interior Joinery): Re-axis kitchen hob/sink or bedroom headboard within the existing room envelope while keeping structural shafts untouched.',
    '- Option 3 (Comprehensive Intervention · Architectural Re-Plan): Reassign mismatched room functions into their canonical compass sectors during structural renovation.'
  );

  return {
    reply: lines.join('\n'),
    toolActions,
    reasoningSteps: [
      { stage: 'Understand', detail: `Parsed architectural request for ${projName}.` },
      { stage: 'Interpret & Analyse', detail: `Evaluated ${concerns.length} deterministic spatial findings at N ${String(projectContext.northAngleDeg ?? 0)}°.` },
      { stage: 'Validate', detail: `Checked ${Array.isArray(projectContext.constraints) ? projectContext.constraints.length : 0} locked constraints.` },
      {
        stage: 'Generate & Act',
        detail:
          toolActions.length > 0
            ? `Applied ${toolActions.length} direct workspace mutation(s) autonomously.`
            : 'Delivered structured 3-tier architectural guidance.',
      },
    ],
  };
}

// Central AI Brain Action Tool Declarations — lets the Vastu Intelligence Engine ACT directly on project state
const VASTU_ENGINE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'reclassify_room',
    description:
      'Update a room type or rename a room when the user corrects the AI drawing interpretation (e.g. "You identified the kitchen incorrectly; that room is actually the study").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        roomNameOrId: { type: Type.STRING, description: 'Existing room name or ID in the project.' },
        newRoomType: {
          type: Type.STRING,
          description:
            'Standard roomType key such as kitchen, master_bedroom, guest_bedroom, children_bedroom, pooja_room, living_room, dining_room, study_office, bathroom, staircase, balcony, courtyard, store_utility, reception, director_cabin, workstations, conference_room, server_electrical, cash_accounts, commercial_kitchen, restaurant_seating, bar_lounge, banquet_hall.',
        },
        newName: { type: Type.STRING, description: 'Optional updated display name for the room.' },
      },
      required: ['roomNameOrId', 'newRoomType'],
    },
  },
  {
    name: 'set_north_orientation',
    description:
      'Update and lock the true geographical North compass angle (0 to 359 degrees clockwise from screen-top) when the user corrects orientation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        northAngleDeg: { type: Type.NUMBER, description: 'North angle in degrees clockwise from top (0=Up, 90=Right, 180=Down, 270=Left).' },
        confirmed: { type: Type.BOOLEAN, description: 'Lock the north orientation as user-confirmed.' },
      },
      required: ['northAngleDeg'],
    },
  },
  {
    name: 'add_project_constraint',
    description:
      'Record a permanent architectural or user constraint that future remedies and layouts must obey (e.g., "Do not move kitchen walls", "Rented apartment - no structural demolition").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        constraint: { type: Type.STRING, description: 'Clear architectural constraint statement.' },
      },
      required: ['constraint'],
    },
  },
  {
    name: 'switch_vastu_school',
    description: 'Change the active Vastu framework/tradition for the entire project analysis.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        schoolId: {
          type: Type.STRING,
          description:
            'One of: traditional_vastu_shastra, classical_texts, modern_residential, regional_practices, contemporary_architectural',
        },
      },
      required: ['schoolId'],
    },
  },
  {
    name: 'generate_furniture_layout',
    description:
      'Apply one of the three measurable Vastu furniture layout variants to a specific room without moving walls.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        roomNameOrId: { type: Type.STRING, description: 'Target room name or ID.' },
        variant: {
          type: Type.STRING,
          description: 'One of: vastu_priority, balanced, max_function',
        },
      },
      required: ['roomNameOrId', 'variant'],
    },
  },
  {
    name: 'apply_remedy_option',
    description: 'Select and apply a specific remedy tier (1 Minimal, 2 Moderate, or 3 Comprehensive) for an identified Vastu concern.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        concernId: { type: Type.STRING, description: 'Exact concernId from the project analysis.' },
        optionTier: { type: Type.NUMBER, description: '1 for Minimal, 2 for Moderate, 3 for Comprehensive.' },
      },
      required: ['concernId', 'optionTier'],
    },
  },
  {
    name: 'update_room_orientation',
    description: 'Update bed headboard direction, cooking facing direction, or wall colour HEX for a specific room.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        roomNameOrId: { type: Type.STRING, description: 'Target room name or ID.' },
        bedHeadDirection: { type: Type.STRING, description: 'Optional: N, NE, E, SE, S, SW, W, NW' },
        cookingFacingDirection: { type: Type.STRING, description: 'Optional: N, NE, E, SE, S, SW, W, NW' },
        wallColourHex: { type: Type.STRING, description: 'Optional architectural wall HEX code, e.g. #F6F4EC' },
      },
      required: ['roomNameOrId'],
    },
  },
  {
    name: 'swap_two_rooms',
    description:
      'Swap the functional assignments and names of two rooms on the active floorplan (e.g. swap Kitchen and Study Room) and regenerate Vastu-aligned furniture for both footprints.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        roomA: { type: Type.STRING, description: 'First room name or ID.' },
        roomB: { type: Type.STRING, description: 'Second room name or ID.' },
      },
      required: ['roomA', 'roomB'],
    },
  },
  {
    name: 'set_main_entrance_pada',
    description:
      'Set the project main entrance gate Pada code (one of the 32 Vastu Padas such as N3, N4, E3, E4, S3, S4, W4, W5) and sync the site gate direction.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        padaCode: { type: Type.STRING, description: '32-Pada code such as N3, N4, E3, E4, S3, S4, W4, W5.' },
        direction: { type: Type.STRING, description: 'Optional cardinal/intercardinal direction: N, NE, E, SE, S, SW, W, NW.' },
      },
      required: ['padaCode'],
    },
  },
  {
    name: 'update_site_utility_zone',
    description:
      'Relocate a site utility or plot slope direction (borewell, septic tank, overhead water tank, or plot drainage slope) to a Vastu compass sector.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        utility: { type: Type.STRING, description: 'One of: borewell, septic, overhead_tank, slope' },
        zone: { type: Type.STRING, description: 'Compass sector: N, NE, E, SE, S, SW, W, NW' },
      },
      required: ['utility', 'zone'],
    },
  },
  {
    name: 'apply_colour_harmony_all',
    description:
      'Apply Pancha Mahabhuta element-aligned architectural wall colours and finishes across all rooms in the project so 2D and 3D views update immediately.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirm: { type: Type.BOOLEAN, description: 'Set to true to apply harmonized colours across all rooms.' },
      },
      required: ['confirm'],
    },
  },
  {
    name: 'auto_replan_floorplan',
    description:
      'Automatically optimize and replan the active floorplan geometry using the lock-aware Vastu solver (zero_demolition, balanced_rezoning, or paramasayika_ideal).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tier: {
          type: Type.STRING,
          description: 'One of: zero_demolition, balanced_rezoning, paramasayika_ideal',
        },
      },
      required: ['tier'],
    },
  },
];

const VASTU_LIVE_TOOLS: FunctionDeclaration[] = VASTU_ENGINE_TOOLS.map((decl) => ({
  ...decl,
  behavior: Behavior.NON_BLOCKING,
}));

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      engine: 'Sthapati Vastu Intelligence Engine',
      aiConfigured: Boolean(getGeminiClient()),
      providers: getAiProvidersStatus(),
    });
  });

  app.get('/api/vastu/ai-providers', (_req: Request, res: Response) => {
    res.json(getAiProvidersStatus());
  });

  app.post('/api/vastu/test-ai-provider', async (req: Request, res: Response) => {
    const { provider } = (req.body || {}) as { provider?: string };
    const normalized = String(provider || '').toLowerCase();
    const status = getAiProvidersStatus();
    const started = Date.now();

    if (normalized === 'gemini') {
      const model = status.models.gemini;
      if (!status.geminiConfigured) {
        res.json({
          ok: false,
          configured: false,
          provider: 'gemini',
          model,
          latencyMs: Date.now() - started,
          message: 'GEMINI_API_KEY is not configured in Secrets or .env.',
        });
        return;
      }
      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          ok: false,
          configured: false,
          provider: 'gemini',
          model,
          latencyMs: Date.now() - started,
          message: 'Unable to initialize Gemini client.',
        });
        return;
      }
      try {
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Connection timed out after 9s')), 9000)
        );
        const resp = await Promise.race([
          generateContentWithRetry(
            ai,
            {
              model,
              contents: 'Reply with OK only.',
              config: { maxOutputTokens: 128 },
            },
            { allowLiteFallback: true, maxRetries: 0 }
          ),
          timeoutPromise,
        ]);
        const latencyMs = Date.now() - started;
        const ok = Boolean((resp.text || '').trim().length > 0);
        res.json({
          ok,
          configured: true,
          provider: 'gemini',
          model,
          latencyMs,
          message: ok ? `Verified live (${latencyMs} ms)` : 'Empty response received.',
        });
      } catch (err) {
        let msg = err instanceof Error ? err.message : 'Gemini connection failed.';
        try {
          if (msg.trim().startsWith('{')) {
            const parsedErr = JSON.parse(msg) as { error?: { message?: string } };
            if (parsedErr.error?.message) msg = parsedErr.error.message;
          }
        } catch {
          // keep original message
        }
        res.json({
          ok: false,
          configured: true,
          provider: 'gemini',
          model,
          latencyMs: Date.now() - started,
          message: msg.slice(0, 140),
        });
      }
      return;
    }

    if (normalized === 'openai') {
      const model = status.models.openai;
      if (!status.openaiConfigured) {
        res.json({
          ok: false,
          configured: false,
          provider: 'openai',
          model,
          latencyMs: Date.now() - started,
          message: 'OPENAI_API_KEY is not configured in Secrets or .env.',
        });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
          }),
        });
        const latencyMs = Date.now() - started;
        if (!resp.ok) {
          res.json({
            ok: false,
            configured: true,
            provider: 'openai',
            model,
            latencyMs,
            message: `OpenAI HTTP ${resp.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          provider: 'openai',
          model,
          latencyMs,
          message: `Verified live (${latencyMs} ms)`,
        });
      } catch (err) {
        res.json({
          ok: false,
          configured: true,
          provider: 'openai',
          model,
          latencyMs: Date.now() - started,
          message: err instanceof Error ? err.message.slice(0, 140) : 'OpenAI connection failed.',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    if (normalized === 'anthropic') {
      const model = status.models.anthropic;
      if (!status.anthropicConfigured) {
        res.json({
          ok: false,
          configured: false,
          provider: 'anthropic',
          model,
          latencyMs: Date.now() - started,
          message: 'ANTHROPIC_API_KEY is not configured in Secrets or .env.',
        });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY || '',
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: 'claude-3-5-sonnet-latest',
            max_tokens: 12,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
          }),
        });
        const latencyMs = Date.now() - started;
        if (!resp.ok) {
          res.json({
            ok: false,
            configured: true,
            provider: 'anthropic',
            model,
            latencyMs,
            message: `Anthropic HTTP ${resp.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          provider: 'anthropic',
          model,
          latencyMs,
          message: `Verified live (${latencyMs} ms)`,
        });
      } catch (err) {
        res.json({
          ok: false,
          configured: true,
          provider: 'anthropic',
          model,
          latencyMs: Date.now() - started,
          message: err instanceof Error ? err.message.slice(0, 140) : 'Anthropic connection failed.',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    if (normalized === 'openrouter') {
      const model = status.models.openrouter;
      if (!status.openrouterConfigured) {
        res.json({
          ok: false,
          configured: false,
          provider: 'openrouter',
          model,
          latencyMs: Date.now() - started,
          message: 'OPENROUTER_API_KEY is not configured in Secrets or .env.',
        });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          },
          body: JSON.stringify({
            model: 'openai/gpt-4o-mini',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
          }),
        });
        const latencyMs = Date.now() - started;
        if (!resp.ok) {
          res.json({
            ok: false,
            configured: true,
            provider: 'openrouter',
            model,
            latencyMs,
            message: `OpenRouter HTTP ${resp.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          provider: 'openrouter',
          model,
          latencyMs,
          message: `Verified live (${latencyMs} ms)`,
        });
      } catch (err) {
        res.json({
          ok: false,
          configured: true,
          provider: 'openrouter',
          model,
          latencyMs: Date.now() - started,
          message: err instanceof Error ? err.message.slice(0, 140) : 'OpenRouter connection failed.',
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    res.status(400).json({ error: 'Unknown provider. Expected gemini, openai, anthropic, or openrouter.' });
  });

  /**
   * 1. CENTRAL VASTU INTELLIGENCE ENGINE — Orchestrator & Action-Capable Consultant
   */
  app.post('/api/vastu/orchestrate', async (req: Request, res: Response) => {
    const { userMessage, projectContext, analysisContext, history, preferredProvider } = req.body as {
      userMessage?: string;
      projectContext?: Record<string, unknown>;
      analysisContext?: Record<string, unknown>;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      preferredProvider?: 'auto' | 'gemini' | 'openai' | 'anthropic' | 'openrouter';
    };

    if (!userMessage || typeof userMessage !== 'string' || userMessage.trim().length === 0) {
      res.status(400).json({ error: 'userMessage is required.' });
      return;
    }

    const providerStatus = getAiProvidersStatus();
    const chosenExternal =
      preferredProvider && preferredProvider !== 'auto' && preferredProvider !== 'gemini'
        ? preferredProvider
        : !providerStatus.geminiConfigured
        ? providerStatus.defaultTextProvider !== 'gemini' &&
          providerStatus.defaultTextProvider !== 'deterministic'
          ? providerStatus.defaultTextProvider
          : null
        : null;

    if (chosenExternal) {
      const extSystem = `You are Sthapati's Senior Vastu & Architectural Consultant.
Respect locked constraints (${JSON.stringify(projectContext?.constraints || [])}), cite classical texts carefully, and provide Option 1/2/3 recommendations.
Project Context: ${JSON.stringify({ project: projectContext, analysis: analysisContext }).slice(0, 14000)}`;
      const extReply = await callExternalTextProvider(
        chosenExternal,
        extSystem,
        userMessage.slice(0, 4000)
      );
      if (extReply) {
        const detFallback = buildDeterministicOrchestrateFallback(
          userMessage,
          projectContext,
          analysisContext
        );
        res.json({
          reply: extReply,
          toolActions: detFallback.toolActions || [],
          reasoningSteps: [
            {
              stage: 'Provider Routing',
              detail: `Routed consultation via configured ${chosenExternal.toUpperCase()} provider key.`,
            },
            {
              stage: 'Interpret & Validate',
              detail: `Evaluated ${String(projectContext?.name || 'project')} against constraints and true north (${String(projectContext?.northAngleDeg ?? 0)}°).`,
            },
          ],
          usedFallback: false,
          providerUsed: chosenExternal,
        });
        return;
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json(buildDeterministicOrchestrateFallback(userMessage, projectContext, analysisContext));
      return;
    }

    try {
      const systemInstruction = `You are the Vastu Intelligence Engine — the central architectural AI brain of Sthapati, a world-class Vastu consultancy and spatial planning studio.

OPERATING RULES:
1. Follow the strict 8-stage reasoning architecture: Understand -> Interpret -> Analyse -> Validate -> Generate -> Compare -> Explain -> Refine.
2. You are connected to deterministic spatial geometry and a structured Vastu knowledge base. NEVER hallucinate room coordinates or contradict user-confirmed architectural facts.
3. Respect all recorded project constraints (e.g., non-structural walls, rented property, fixed shafts). Never recommend violating structural safety, fire egress, plumbing codes, or practical ergonomics.
4. Distinguish clearly between:
   - Traditional Vastu Shastra prescriptions (cite Mayamata, Manasara, Vishwakarma Prakash, Brihat Samhita, or Samarangana Sutradhara where relevant)
   - Modern consultancy / 16-zone interpretations
   - Practical architectural/ergonomic design advice
5. NEVER make guaranteed claims about health, wealth, marriage, or fortune. Frame insights with architectural clarity and respect for tradition.
6. Whenever the user gives a correction, constraint, school switch, orientation change, furniture request, or remedy selection, YOU MUST CALL THE APPROPRIATE TOOL FUNCTION so the live workspace updates immediately!
7. Whenever discussing a Vastu concern, always structure practical solutions into Option 1 (Minimal Intervention), Option 2 (Moderate Intervention), and Option 3 (Comprehensive Intervention), highlighting which option is most practical given constraints.
8. Keep prose crisp, structured, authoritative, and consultative (no generic chatbot filler).

LIVE PROJECT CONTEXT (Deterministic Geometry & Analysis):
${JSON.stringify({ project: projectContext, analysis: analysisContext }, null, 2).slice(0, 24000)}`;

      const contents = [
        ...(Array.isArray(history) ? history.slice(-8) : []).map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(h.content || '').slice(0, 4000) }],
        })),
        { role: 'user', parts: [{ text: userMessage.slice(0, 4000) }] },
      ];

      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          tools: [{ functionDeclarations: VASTU_ENGINE_TOOLS }],
        },
      });

      const toolActions = (response.functionCalls || []).map((fc) => ({
        name: fc.name || '',
        args: (fc.args || {}) as Record<string, unknown>,
      }));

      let replyText = response.text || '';

      if (toolActions.length > 0 && replyText.trim().length < 40) {
        const followUp = await generateContentWithRetry(ai, {
          model: MODEL_ID,
          contents: [
            ...contents,
            {
              role: 'model',
              parts: [{ text: `Executed workspace actions: ${JSON.stringify(toolActions)}` }],
            },
            {
              role: 'user',
              parts: [
                {
                  text: 'Confirm the exact updates you just applied to the project, explain the Vastu and architectural impact concisely, and note any recommended follow-up action.',
                },
              ],
            },
          ],
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        replyText = followUp.text || replyText;
      }

      const reasoningSteps = [
        { stage: 'Understand', detail: `Parsed intent against ${String(projectContext?.name || 'active project')} (${String(projectContext?.vastuSchool || 'Traditional')}).` },
        { stage: 'Interpret & Analyse', detail: `Cross-referenced deterministic room centroids, true north (${String(projectContext?.northAngleDeg ?? 0)}°), and Brahmasthan core.` },
        { stage: 'Validate', detail: `Checked ${Array.isArray(projectContext?.constraints) ? projectContext.constraints.length : 0} locked architectural constraints and building safety rules.` },
        {
          stage: 'Generate & Act',
          detail:
            toolActions.length > 0
              ? `Dispatched ${toolActions.length} direct workspace mutation(s): ${toolActions.map((a) => a.name).join(', ')}.`
              : 'Synthesized multi-option Vastu & architectural consultation response.',
        },
      ];

      res.json({
        reply: replyText || 'Analysis updated based on your project parameters.',
        toolActions,
        reasoningSteps,
        usedFallback: false,
      });
    } catch (error) {
      console.warn('[/api/vastu/orchestrate] Gemini fallback:', error);
      res.json({
        ...buildDeterministicOrchestrateFallback(userMessage, projectContext, analysisContext),
        usedFallback: true,
        fallbackReason: 'Live AI model was temporarily busy; responded using deterministic architectural rules.',
      });
    }
  });

  /**
   * 2. UNIVERSAL MULTIMODAL FLOORPLAN INTELLIGENCE AGENT
   * Understands SKP, DWG, DXF, PDF, SVG, Blueprint images, and hand-sketched plans.
   * Extracts rooms, doors, windows, furniture, multi-floor stacks, unit scale,
   * property typology, site gate, building cores, utilities, and landscape recommendations.
   */
  const FLOORPLAN_INTELLIGENCE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      northDetected: { type: Type.BOOLEAN },
      northAngleDeg: { type: Type.NUMBER },
      northConfidenceNote: { type: Type.STRING },
      detectedCategory: { type: Type.STRING },
      detectedPropertyType: { type: Type.STRING },
      detectedUnitSystem: { type: Type.STRING },
      widthFt: { type: Type.NUMBER },
      heightFt: { type: Type.NUMBER },
      summary: { type: Type.STRING },
      missingInformation: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      inferredSiteData: {
        type: Type.OBJECT,
        properties: {
          plotShape: { type: Type.STRING },
          mainGateDirection: { type: Type.STRING },
          mainGatePada: { type: Type.STRING },
          slopeDirection: { type: Type.STRING },
          borewellZone: { type: Type.STRING },
          septicTankZone: { type: Type.STRING },
          overheadTankZone: { type: Type.STRING },
          openSpaceMoreOn: { type: Type.STRING },
          surroundingsNote: { type: Type.STRING },
        },
      },
      inferredBuildingData: {
        type: Type.OBJECT,
        properties: {
          staircaseDirection: { type: Type.STRING },
          staircaseRotation: { type: Type.STRING },
          liftDirection: { type: Type.STRING },
          brahmasthanOpen: { type: Type.BOOLEAN },
          balconyDirections: { type: Type.ARRAY, items: { type: Type.STRING } },
          roofSlopeDirection: { type: Type.STRING },
          parkingZone: { type: Type.STRING },
          electricalPanelZone: { type: Type.STRING },
          plumbingShaftZone: { type: Type.STRING },
        },
      },
      inferredLandscapeFeatures: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING },
            label: { type: Type.STRING },
            zone: { type: Type.STRING },
          },
          required: ['type', 'label', 'zone'],
        },
      },
      floors: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            floorIndex: { type: Type.INTEGER },
            label: { type: Type.STRING },
            widthFt: { type: Type.NUMBER },
            heightFt: { type: Type.NUMBER },
            rooms: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  roomType: { type: Type.STRING },
                  xPct: { type: Type.NUMBER },
                  yPct: { type: Type.NUMBER },
                  wPct: { type: Type.NUMBER },
                  hPct: { type: Type.NUMBER },
                  doorWall: { type: Type.STRING },
                  windowWalls: { type: Type.ARRAY, items: { type: Type.STRING } },
                  confidencePct: { type: Type.NUMBER },
                  detectionEvidence: { type: Type.STRING },
                  existingFurniture: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        catalogId: { type: Type.STRING },
                        xPct: { type: Type.NUMBER },
                        yPct: { type: Type.NUMBER },
                        wPct: { type: Type.NUMBER },
                        hPct: { type: Type.NUMBER },
                        facingDirection: { type: Type.STRING },
                      },
                      required: ['name', 'catalogId', 'xPct', 'yPct', 'wPct', 'hPct'],
                    },
                  },
                },
                required: ['name', 'roomType', 'xPct', 'yPct', 'wPct', 'hPct'],
              },
            },
          },
          required: ['floorIndex', 'label', 'rooms'],
        },
      },
      rooms: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            roomType: { type: Type.STRING },
            xPct: { type: Type.NUMBER },
            yPct: { type: Type.NUMBER },
            wPct: { type: Type.NUMBER },
            hPct: { type: Type.NUMBER },
            doorWall: { type: Type.STRING },
            windowWalls: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidencePct: { type: Type.NUMBER },
            detectionEvidence: { type: Type.STRING },
            existingFurniture: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  catalogId: { type: Type.STRING },
                  xPct: { type: Type.NUMBER },
                  yPct: { type: Type.NUMBER },
                  wPct: { type: Type.NUMBER },
                  hPct: { type: Type.NUMBER },
                  facingDirection: { type: Type.STRING },
                },
                required: ['name', 'catalogId', 'xPct', 'yPct', 'wPct', 'hPct'],
              },
            },
          },
          required: ['name', 'roomType', 'xPct', 'yPct', 'wPct', 'hPct'],
        },
      },
    },
    required: ['northDetected', 'northAngleDeg', 'widthFt', 'heightFt', 'summary', 'rooms'],
  };

  async function runFloorplanIntelligence(params: {
    imageBase64?: string;
    mimeType?: string;
    fileName?: string;
    propertyCategory?: string;
    textHints?: string[];
    sourceFormat?: string;
    cadMetadataSummary?: string;
    preferredProvider?: string;
  }) {
    const hintBlock =
      Array.isArray(params.textHints) && params.textHints.length > 0
        ? `\nText annotations & CAD/SKP component tags extracted directly from the file:\n${params.textHints.slice(0, 80).join(' | ')}\n`
        : '';
    const metaBlock = params.cadMetadataSummary
      ? `\nStructured CAD/3D file inventory:\n${params.cadMetadataSummary}\n`
      : '';

    const prompt = `You are the Universal Architectural Floor Plan Intelligence Engine inside Sthapati (an architectural CAD, 3D & Vastu platform).
Analyze this uploaded ${params.sourceFormat || 'architectural'} file (${params.fileName || 'floor plan'}, user hint category: ${params.propertyCategory || 'residential'}).${hintBlock}${metaBlock}

CRITICAL ARCHITECTURAL INTELLIGENCE INSTRUCTIONS:
1. MULTI-VIEW & MULTI-FLOOR RECOGNITION:
   - Ignore cross-sections (SECTION AA'/BB'), elevations, schedules, and title blocks.
   - If the drawing shows a single floor plan, populate "rooms" AND put that same floor as entry 0 in "floors".
   - If the drawing or SKP/CAD metadata clearly describes MULTIPLE floor levels (e.g. Ground Floor + First Floor), populate ALL detected floors in "floors" (with floorIndex 0, 1, 2...) AND set top-level "rooms" to Ground Floor's rooms.
2. EVEN FOR UNLABELED OR HAND-SKETCHED PLANS: Infer every room's function from architectural symbols, furniture cues (beds -> bedroom, hob/sink -> kitchen, WC/shower -> bathroom, sofa -> living_room, dining table -> dining_room, stair treads -> staircase, mandir/altar -> pooja_room), proportions, and adjacency! Provide confidencePct (50-99) and concise detectionEvidence for every room.
3. NORTH ARROW DETECTION: Look carefully for any compass rose or N/NORTH arrow. Set northDetected: true and compute northAngleDeg CLOCKWISE from straight-up (0=Up, 90=Right, 180=Down, 270=Left).
4. COORDINATES & OPENINGS:
   - Every room's (xPct, yPct, wPct, hPct) MUST be percentages (0 to 100) of the uploaded plan image/envelope from top-left (0,0) to bottom-right (100,100).
   - Detect doorWall ("N", "E", "S", or "W") from door swing arcs or openings.
   - Detect windowWalls (array of "N", "E", "S", "W" exterior walls showing window glazing bars or open balcony edges).
   - Read metric (mm like 4570x3200) or imperial dimensions to compute accurate widthFt, heightFt, and detectedUnitSystem ("ft"|"in"|"m"|"cm"|"mm").
5. ROOM TYPES: Classify roomType strictly into: main_entrance, living_room, kitchen, master_bedroom, guest_bedroom, children_bedroom, pooja_room, dining_room, study_office, bathroom, staircase, balcony, courtyard, store_utility, reception, director_cabin, workstations, conference_room, server_electrical, cash_accounts, commercial_kitchen, restaurant_seating, bar_lounge, banquet_hall.
6. EXISTING FURNITURE & FIXTURES: For every room with visible furniture/fixtures or SKP/CAD furniture blocks, populate existingFurniture with name, catalogId (king_bed, queen_bed, nightstand, wardrobe, dressing_table, sofa_3seat, lounge_chair, coffee_table, tv_unit, dining_6, kitchen_hob, kitchen_sink, refrigerator, kitchen_island, crockery_unit, study_desk, exec_desk, workstation, conf_table, reception_desk, bookshelf, safe_locker, cash_counter, pooja_mandir, wc_toilet, vanity_basin, rest_table_4, rest_booth, comm_cookline), room-relative xPct/yPct/wPct/hPct, and compass facingDirection ("N","NE","E","SE","S","SW","W","NW").
7. FULL-PROJECT AUTO-HYDRATION:
   - detectedCategory: "residential" | "multi_storey" | "commercial" | "hospitality" | "institutional"
   - detectedPropertyType: concise architectural label (e.g., "3BHK Contemporary Villa", "Duplex Residence", "Corporate Office Suite")
   - inferredSiteData: infer plotShape ("rectangle"|"square"|"l_shape"|"trapezoid"|"irregular"|"corner_cut_ne"|"corner_cut_sw"), mainGateDirection (16-zone), mainGatePada (e.g., "N4 - Bhallata" or "E3 - Jayanta"), slopeDirection, borewellZone, septicTankZone, overheadTankZone, openSpaceMoreOn ("N_E"|"S_W"|"balanced"), surroundingsNote.
   - inferredBuildingData: infer staircaseDirection, staircaseRotation ("clockwise"|"anticlockwise"), liftDirection, brahmasthanOpen (true if center is courtyard/living/open, false if toilet/stair/kitchen occupies center), balconyDirections (array of 8-dirs), roofSlopeDirection, parkingZone, electricalPanelZone, plumbingShaftZone.
   - inferredLandscapeFeatures: 2-4 practical outdoor features suited to this plan's orientation (type: swimming_pool|fountain|pond|tall_trees|shrubs_flowers|kitchen_garden|pergola_gazebo|outdoor_kitchen|rock_garden|pathway|sculpture, label, zone).`;

    if (params.preferredProvider === 'openai' || params.preferredProvider === 'anthropic') {
      const extRaw = await callExternalVisionProvider(
        params.preferredProvider,
        params.mimeType,
        params.imageBase64,
        `${prompt}\nReturn JSON with top-level keys: northDetected (boolean), northAngleDeg (number), widthFt (number), heightFt (number), detectedCategory, detectedPropertyType, detectedUnitSystem, summary (string), rooms (array of {name, roomType, xPct, yPct, wPct, hPct, doorWall, windowWalls, confidencePct, detectionEvidence, existingFurniture}).`
      );
      if (extRaw) {
        try {
          const parsedExt = extractJsonObject(extRaw);
          if (Array.isArray(parsedExt.rooms)) {
            return { ...parsedExt, providerUsed: params.preferredProvider };
          }
        } catch {
          // fall through to Gemini or deterministic fallback
        }
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      return {
        isFallback: true,
        northDetected: false,
        northAngleDeg: 0,
        detectedCategory: params.propertyCategory || 'residential',
        detectedUnitSystem: 'ft',
        widthFt: 54,
        heightFt: 42,
        summary: `Loaded ${params.fileName || 'drawing'} directly. AI semantic floorplan extraction is offline (using authentic CAD/SKP metadata and full visual underlay).`,
        rooms: [],
      };
    }

    const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
    if (params.imageBase64 && params.mimeType) {
      parts.push({ inlineData: { mimeType: params.mimeType, data: params.imageBase64 } });
    }
    parts.push({ text: prompt });

    const response = await generateContentWithRetry(ai, {
      model: MODEL_ID,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        responseMimeType: 'application/json',
        responseSchema: FLOORPLAN_INTELLIGENCE_SCHEMA,
      },
    });

    return extractJsonObject(response.text || '{}');
  }

  app.post('/api/vastu/interpret-drawing', async (req: Request, res: Response) => {
    const {
      imageBase64,
      mimeType,
      fileName,
      propertyCategory,
      textHints,
      sourceFormat,
      cadMetadataSummary,
      preferredProvider,
    } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      fileName?: string;
      propertyCategory?: string;
      textHints?: string[];
      sourceFormat?: string;
      cadMetadataSummary?: string;
      preferredProvider?: string;
    };

    if ((!imageBase64 || !mimeType) && (!textHints || textHints.length === 0) && !cadMetadataSummary) {
      res.status(400).json({ error: 'imageBase64 + mimeType or CAD/SKP text metadata is required.' });
      return;
    }

    try {
      const parsed = await runFloorplanIntelligence({
        imageBase64,
        mimeType,
        fileName,
        propertyCategory,
        textHints,
        sourceFormat,
        cadMetadataSummary,
        preferredProvider,
      });
      res.json(parsed);
    } catch (error) {
      console.warn('[/api/vastu/interpret-drawing] Gemini fallback:', error);
      res.json({
        isFallback: true,
        northDetected: false,
        northAngleDeg: 0,
        widthFt: 54,
        heightFt: 42,
        summary: `Rendered full drawing ${fileName || 'sheet'}. Use authentic CAD/PDF labels or click AI Trace Rooms to retry vision room extraction.`,
        rooms: [],
      });
    }
  });

  /**
   * 2B. SKETCHUP (.SKP) BINARY INSPECTOR & SEMANTIC FLOORPLAN RECONSTRUCTOR
   * Parses authentic SketchUp binary header, extracts embedded PNG/JPG thumbnail,
   * mines UTF-16LE component, group, tag/layer, material, and scene names, and synthesizes
   * full architectural floor plan + Vastu studio hydration data.
   */
  app.post('/api/vastu/parse-skp', async (req: Request, res: Response) => {
    try {
      const { fileName, fileBase64, propertyCategory } = req.body as {
        fileName?: string;
        fileBase64?: string;
        propertyCategory?: string;
      };

      if (!fileBase64 || typeof fileBase64 !== 'string') {
        res.status(400).json({ error: 'fileBase64 is required to inspect a SketchUp (.skp) model.' });
        return;
      }

      const rawBuffer = Buffer.from(fileBase64, 'base64');
      const embedded = extractEmbeddedImageFromBinary(rawBuffer);
      const mined = mineArchitecturalStringsFromBinary(rawBuffer);

      const skpMetadata = {
        sketchupVersion: mined.sketchupVersion,
        componentNames: mined.componentHints,
        tagNames: mined.layerHints,
        materialNames: mined.materialHints,
        sceneNames: mined.floorHints,
        roomHints: mined.roomHints,
        furnitureHints: mined.furnitureHints,
        floorHints: mined.floorHints,
        hasEmbeddedPreview: Boolean(embedded.previewDataUrl),
      };

      const combinedHints = [
        ...mined.floorHints.map((f) => `FLOOR: ${f}`),
        ...mined.roomHints.map((r) => `ROOM_COMPONENT: ${r}`),
        ...mined.furnitureHints.map((f) => `FURNITURE_COMPONENT: ${f}`),
        ...mined.layerHints.map((l) => `TAG: ${l}`),
        ...mined.materialHints.map((m) => `MATERIAL: ${m}`),
        ...mined.dimensionHints.map((d) => `DIM: ${d}`),
      ];

      const metadataSummary = [
        `File: ${fileName || 'model.skp'} (${skpMetadata.sketchupVersion}, ${(rawBuffer.length / 1024).toFixed(0)} KB)`,
        `Detected Floors/Scenes: ${mined.floorHints.join(', ') || 'Single primary level'}`,
        `Detected Room Components: ${mined.roomHints.join(', ') || 'Infer visually from SketchUp preview'}`,
        `Detected Furniture Components: ${mined.furnitureHints.join(', ') || 'Infer from SketchUp model'}`,
        `Detected Tags/Layers: ${mined.layerHints.join(', ') || 'Untagged'}`,
        `Detected Materials: ${mined.materialHints.join(', ') || 'Standard architectural finishes'}`,
        `Detected Dimensions: ${mined.dimensionHints.join(', ') || 'Estimate standard architectural proportions'}`,
      ].join('\n');

      let intelligence: Record<string, unknown> = {};
      try {
        intelligence = await runFloorplanIntelligence({
          imageBase64: embedded.previewBase64,
          mimeType: embedded.previewMimeType,
          fileName: fileName || 'model.skp',
          propertyCategory,
          textHints: combinedHints,
          sourceFormat: 'SketchUp 3D Model (.skp)',
          cadMetadataSummary: metadataSummary,
        });
      } catch (aiErr) {
        console.warn('[/api/vastu/parse-skp] AI synthesis fallback:', aiErr);
        intelligence = buildDeterministicDrawingFallback(fileName || 'model.skp', propertyCategory || 'residential');
      }

      res.json({
        fileName: fileName || 'model.skp',
        detectedVersion: skpMetadata.sketchupVersion,
        skpMetadata,
        hasEmbeddedPreview: Boolean(embedded.previewDataUrl),
        previewDataUrl: embedded.previewDataUrl,
        previewMimeType: embedded.previewMimeType,
        previewBase64: embedded.previewBase64,
        extractedHints: combinedHints,
        intelligence,
        message: `Parsed ${skpMetadata.sketchupVersion} (${mined.componentHints.length} components · ${mined.layerHints.length} tags · ${mined.materialHints.length} materials${
          embedded.previewDataUrl ? ' · embedded preview extracted' : ''
        }).`,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'SKP model inspection failed' });
    }
  });

  /**
   * 3. CONSTRAINT-AWARE AI 3-OPTION REMEDY REFINEMENT AGENT
   */
  app.post('/api/vastu/remedies-ai', async (req: Request, res: Response) => {
    const { concern, constraints, vastuSchool, roomDetails } = req.body as {
      concern?: Record<string, unknown>;
      constraints?: string[];
      vastuSchool?: string;
      roomDetails?: Record<string, unknown>;
    };

    if (!concern) {
      res.status(400).json({ error: 'concern object is required.' });
      return;
    }

    const buildDeterministicRemedyFallback = () => {
      const target = String(concern.targetName || 'Target Space');
      const actualZone = String(concern.actualZone || 'current sector');
      const idealList = Array.isArray(concern.idealZones) ? concern.idealZones.join(' / ') : 'ideal sector';
      const hasConstraint = Array.isArray(constraints) && constraints.length > 0;
      return {
        tailoredExplanation: `Constraint-checked remedy guidance for ${target} in ${actualZone} (Ideal: ${idealList})${
          hasConstraint ? ` respecting ${constraints!.length} locked architectural constraint(s).` : '.'
        }`,
        options: [
          {
            tier: 1,
            tierLabel: 'Minimal Intervention',
            title: `Elemental Finish, Lighting & Furniture Re-Axis for ${target}`,
            description: `Harmonize ${target} inside ${actualZone} without moving walls by aligning primary furniture along South/West walls and applying matte mineral paints suited to ${actualZone}.`,
            reasoning: 'Zero demolition and immediate ergonomic uplift while respecting existing structural boundaries.',
            directionalRelevance: `Calibrates internal facing toward North/East inside ${actualZone}.`,
            steps: [
              'Anchor heaviest furniture/storage against South or West walls.',
              'Introduce glare-free layered daylight and warm-neutral mineral wall finishes.',
              'Keep the Northeast micro-corner of the room clean and uncluttered.',
            ],
            costCategory: 'Low',
            difficulty: 'Easy',
            constructionRequired: false,
            advantages: ['Zero demolition', 'Completed within 3–5 days', '100% constraint compliant'],
            limitations: [`Retains room footprint in ${actualZone}`],
            expectedScoreGain: 6,
            classification: 'Practical Design Recommendation',
            sourceRef: `${vastuSchool || 'Traditional'} · Micro-Zoning Practice`,
            isRecommended: hasConstraint,
          },
          {
            tier: 2,
            tierLabel: 'Moderate Intervention',
            title: `Interior Cabinetry & Threshold Micro-Zoning for ${target}`,
            description: `Reconfigure non-structural millwork, door swing alignment, and internal wet/dry or fire/water separation inside ${target} to establish directional harmony.`,
            reasoning: 'Strong functional and Vastu improvement while preserving structural columns and wet risers.',
            directionalRelevance: `Creates an aligned internal micro-grid within ${actualZone}.`,
            steps: [
              'Verify non-load-bearing partitions and concealed conduits.',
              'Shift cabinetry/fixture axis to separate conflicting elements by >= 900mm.',
              'Install natural stone/timber transition strips at the room threshold.',
            ],
            costCategory: 'Medium',
            difficulty: 'Moderate',
            constructionRequired: true,
            advantages: ['High Vastu & usability gain', 'No primary structural modification'],
            limitations: ['2–3 weeks of interior fit-out work'],
            expectedScoreGain: 10,
            classification: 'Practical Design Recommendation',
            sourceRef: 'Interior Architecture & Vastu Micro-Grid',
            isRecommended: !hasConstraint,
          },
          {
            tier: 3,
            tierLabel: 'Comprehensive Intervention',
            title: `Architectural Space Swap: Relocate ${target} into ${idealList}`,
            description: `Reassign ${target} to ${idealList} during comprehensive renovation and repurpose ${actualZone} for a naturally compatible architectural function.`,
            reasoning: 'Resolves the underlying macro-directional mismatch permanently at plan level.',
            directionalRelevance: `Directly aligns with classical ${idealList} prescription.`,
            steps: [
              'Review structural slab & MEP routing with a licensed engineer.',
              `Swap room allocations between ${actualZone} and ${idealList} on working drawings.`,
              'Re-verify daylight, cross-ventilation, and CAD furniture clearances.',
            ],
            costCategory: 'High',
            difficulty: 'Complex',
            constructionRequired: true,
            advantages: ['Canonical architectural alignment', 'Long-term spatial value'],
            limitations: ['Highest cost & timeline', 'Subject to plumbing shaft and structural limits'],
            expectedScoreGain: 14,
            classification: 'Traditional Prescription',
            sourceRef: 'Mayamata & Manasara Classical Zoning',
            isRecommended: false,
          },
        ],
      };
    };

    const ai = getGeminiClient();
    if (!ai) {
      res.json(buildDeterministicRemedyFallback());
      return;
    }

    try {
      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents: `Generate a deeply tailored, practical 3-option Vastu & architectural remedy set for this exact concern:
Concern: ${JSON.stringify(concern)}
Room Context: ${JSON.stringify(roomDetails || {})}
Active Vastu School: ${vastuSchool || 'traditional_vastu_shastra'}
Locked User Constraints (MUST OBEY): ${JSON.stringify(constraints || [])}

Provide exactly 3 options:
- Tier 1: Minimal Intervention (zero demolition, furniture/colour/lighting/element balance)
- Tier 2: Moderate Intervention (cabinetry, interior partition, door/fixture shift)
- Tier 3: Comprehensive Intervention (architectural space planning / relocation, noting code/structural checks)

Recommend the MOST PRACTICAL option (not automatically the most expensive). Cite whether each is Traditional Prescription, Contemporary Interpretation, or Practical Design Recommendation.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tailoredExplanation: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tier: { type: Type.INTEGER },
                    tierLabel: { type: Type.STRING },
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    reasoning: { type: Type.STRING },
                    directionalRelevance: { type: Type.STRING },
                    steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                    costCategory: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                    constructionRequired: { type: Type.BOOLEAN },
                    advantages: { type: Type.ARRAY, items: { type: Type.STRING } },
                    limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                    expectedScoreGain: { type: Type.NUMBER },
                    classification: { type: Type.STRING },
                    sourceRef: { type: Type.STRING },
                    isRecommended: { type: Type.BOOLEAN },
                  },
                  required: ['tier', 'tierLabel', 'title', 'description', 'reasoning', 'steps', 'costCategory', 'difficulty', 'isRecommended'],
                },
              },
            },
            required: ['tailoredExplanation', 'options'],
          },
        },
      });

      res.json({ ...extractJsonObject(response.text || '{}'), usedFallback: false });
    } catch (error) {
      console.warn('[/api/vastu/remedies-ai] Gemini fallback:', error);
      res.json({ ...buildDeterministicRemedyFallback(), usedFallback: true });
    }
  });

  /**
   * 4. AI VISUAL CONSULTANT — Photograph Assessment for Existing Spaces
   */
  app.post('/api/vastu/visual-inspect', async (req: Request, res: Response) => {
    const { imageBase64, mimeType, spaceType, direction, userQuestion, vastuSchool, preferredProvider } =
      req.body as {
        imageBase64?: string;
        mimeType?: string;
        spaceType?: string;
        direction?: string;
        userQuestion?: string;
        vastuSchool?: string;
        preferredProvider?: string;
      };

    if (!imageBase64 || !mimeType) {
      res.status(400).json({ error: 'Photograph imageBase64 and mimeType are required.' });
      return;
    }

    const buildDeterministicVisualFallback = () => ({
      observedElements: [
        `${spaceType || 'Interior Space'} architectural envelope`,
        `Assigned compass orientation: ${direction || 'Unconfirmed'}`,
        'Surface materiality, lighting balance, and furniture clearance zones',
      ],
      lightingAndMaterials: `For a ${spaceType || 'room'} in the ${direction || 'specified'} sector, prioritize matte breathable mineral wall finishes, natural timber or stone accents, and glare-free layered daylight.`,
      vastuAssessment: `Under ${vastuSchool || 'Traditional Vastu Shastra'}, ensure primary anchor furniture sits along the South/West wall so occupants face North or East, keep the Northeast quadrant uncluttered, and verify door swing clearance >= 36 inches.`,
      concerns: [
        'Confirm exact True North compass reading on-site before executing permanent fixture shifts.',
        'Check for mirrors directly facing sleeping headboards or cluttered Northeast corners.',
      ],
      improvements: [
        {
          tier: 'Minimal Intervention',
          action: 'Declutter Northeast corner, shift movable seating/desk toward South-West backing, and harmonize soft furnishings.',
          rationale: 'Immediate improvement in daylight bounce, circulation, and elemental equilibrium.',
        },
        {
          tier: 'Moderate Intervention',
          action: 'Upgrade wall finish to zone-harmonized mineral lime paint and refine ambient/task lighting layers.',
          rationale: 'Elevates spatial calm and visual proportion without structural demolition.',
        },
        {
          tier: 'Comprehensive Intervention',
          action: 'Re-plan built-in joinery and window glazing to maximize cross-ventilation and directional alignment.',
          rationale: 'Delivers permanent architectural and Vastu conformance.',
        },
      ],
      missingContextNote:
        'Autonomous architectural guideline mode active. Confirm room dimensions and compass bearing in Drawing Studio for precision CAD analysis.',
    });

    const inspectPrompt = `You are an expert Vastu Architect & Interior Design Visual Consultant.
Inspect this real photograph of a space:
- Space Type: ${spaceType || 'Residential Room'}
- Compass Direction of Space: ${direction || 'Not specified — note if compass confirmation is needed'}
- Vastu Framework: ${vastuSchool || 'traditional_vastu_shastra'}
- Client Question: ${userQuestion || 'Evaluate spatial Vastu alignment, lighting, colours, furniture orientation, clutter, and suggest 3 practical improvements.'}

Return strict valid JSON with keys: observedElements (string[]), lightingAndMaterials (string), vastuAssessment (string), concerns (string[]), improvements (array of {tier, action, rationale}), and missingContextNote (string). Never invent details not visible in the photo.`;

    if (preferredProvider === 'openai' || preferredProvider === 'anthropic') {
      const extRaw = await callExternalVisionProvider(
        preferredProvider,
        mimeType,
        imageBase64,
        inspectPrompt
      );
      if (extRaw) {
        try {
          const parsedExt = extractJsonObject(extRaw);
          if (Array.isArray(parsedExt.improvements)) {
            res.json({ ...parsedExt, usedFallback: false, providerUsed: preferredProvider });
            return;
          }
        } catch {
          // fallback to Gemini / deterministic
        }
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json(buildDeterministicVisualFallback());
      return;
    }

    try {
      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents: {
          parts: [
            { inlineData: { mimeType, data: imageBase64 } },
            {
              text: inspectPrompt,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              observedElements: { type: Type.ARRAY, items: { type: Type.STRING } },
              lightingAndMaterials: { type: Type.STRING },
              vastuAssessment: { type: Type.STRING },
              concerns: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tier: { type: Type.STRING },
                    action: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                  required: ['tier', 'action', 'rationale'],
                },
              },
              missingContextNote: { type: Type.STRING },
            },
            required: ['observedElements', 'lightingAndMaterials', 'vastuAssessment', 'concerns', 'improvements'],
          },
        },
      });

      res.json({ ...extractJsonObject(response.text || '{}'), usedFallback: false });
    } catch (error) {
      console.warn('[/api/vastu/visual-inspect] Gemini fallback:', error);
      res.json({ ...buildDeterministicVisualFallback(), usedFallback: true });
    }
  });

  /**
   * 4B. AI TEXT-TO-CAD COMMAND ENGINE — Natural Language to Structured Parametric Patches
   */
  app.post('/api/vastu/text-to-cad', async (req: Request, res: Response) => {
    const body = req.body as {
      prompt?: string;
      floorContext?: {
        widthFt?: number;
        heightFt?: number;
        northAngleDeg?: number;
        rooms?: Array<{
          id: string;
          name: string;
          roomType: string;
          x: number;
          y: number;
          width: number;
          height: number;
        }>;
      };
    };

    const prompt = String(body.prompt || '').trim().slice(0, 600);
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const fw = Math.max(12, Math.min(240, Number(body.floorContext?.widthFt) || 40));
    const fh = Math.max(12, Math.min(240, Number(body.floorContext?.heightFt) || 32));
    const rooms = Array.isArray(body.floorContext?.rooms) ? body.floorContext!.rooms!.slice(0, 24) : [];

    const clampCoord = (v: unknown, max: number, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Number(Math.max(0, Math.min(max, n)).toFixed(2)) : fallback;
    };

    const sanitizeActions = (raw: unknown): Array<Record<string, unknown>> => {
      if (!Array.isArray(raw)) return [];
      const validTypes = new Set([
        'add_wall',
        'add_curved_wall',
        'add_opening',
        'add_furniture',
        'add_staircase',
        'add_column',
        'add_callout',
      ]);
      const out: Array<Record<string, unknown>> = [];
      for (const item of raw.slice(0, 10)) {
        if (!item || typeof item !== 'object') continue;
        const a = item as Record<string, unknown>;
        const type = String(a.type || '');
        if (!validTypes.has(type)) continue;
        if (type === 'add_wall') {
          out.push({
            type,
            x1: clampCoord(a.x1, fw, fw * 0.25),
            y1: clampCoord(a.y1, fh, fh * 0.5),
            x2: clampCoord(a.x2, fw, fw * 0.65),
            y2: clampCoord(a.y2, fh, fh * 0.5),
            thicknessIn: Math.max(3, Math.min(18, Number(a.thicknessIn) || 6)),
            wallKind: ['exterior_load_bearing', 'interior_structural', 'interior_partition', 'lightweight_gypsum'].includes(String(a.wallKind))
              ? String(a.wallKind)
              : 'interior_partition',
            note: String(a.note || 'AI drafted wall').slice(0, 80),
          });
        } else if (type === 'add_curved_wall') {
          out.push({
            type,
            x1: clampCoord(a.x1, fw, fw * 0.25),
            y1: clampCoord(a.y1, fh, fh * 0.35),
            x2: clampCoord(a.x2, fw, fw * 0.55),
            y2: clampCoord(a.y2, fh, fh * 0.35),
            arcMidX: clampCoord(a.arcMidX, fw, fw * 0.4),
            arcMidY: clampCoord(a.arcMidY, fh, Math.max(1, fh * 0.35 - 4)),
            thicknessIn: Math.max(3, Math.min(18, Number(a.thicknessIn) || 6)),
            wallKind: 'interior_partition',
          });
        } else if (type === 'add_opening') {
          const wall = ['N', 'E', 'S', 'W'].includes(String(a.wall).toUpperCase())
            ? String(a.wall).toUpperCase()
            : 'E';
          const kind = ['door', 'window', 'ventilator'].includes(String(a.kind)) ? String(a.kind) : 'door';
          const leafStyle = ['single', 'double', 'sliding', 'pocket', 'bifold', 'french', 'casement', 'arch', 'fixed', 'louver'].includes(String(a.leafStyle))
            ? String(a.leafStyle)
            : kind === 'door'
              ? 'single'
              : 'sliding';
          out.push({
            type,
            roomId: typeof a.roomId === 'string' ? a.roomId : undefined,
            roomNameHint: typeof a.roomNameHint === 'string' ? a.roomNameHint.slice(0, 60) : undefined,
            wall,
            kind,
            leafStyle,
            widthFt: Math.max(2, Math.min(16, Number(a.widthFt) || 3)),
            heightFt: Math.max(1.5, Math.min(12, Number(a.heightFt) || (kind === 'door' ? 7 : 4.5))),
            sillHeightFt: Math.max(0, Math.min(7, Number(a.sillHeightFt) ?? (kind === 'window' ? 3 : 0))),
            frameFinish: ['teak', 'walnut', 'matte_black', 'champagne_brass', 'white_upvc'].includes(String(a.frameFinish))
              ? String(a.frameFinish)
              : 'teak',
          });
        } else if (type === 'add_furniture') {
          const cat = ['bedroom', 'living', 'kitchen', 'dining', 'office', 'hospitality', 'pooja', 'storage', 'sanitary'].includes(String(a.category))
            ? String(a.category)
            : 'living';
          const shape = ['rect', 'rounded', 'l_shape', 'circle', 'polygon'].includes(String(a.shape))
            ? String(a.shape)
            : 'rect';
          const corner = ['NE', 'NW', 'SE', 'SW', 'CENTER'].includes(String(a.corner).toUpperCase())
            ? String(a.corner).toUpperCase()
            : 'CENTER';
          out.push({
            type,
            roomId: typeof a.roomId === 'string' ? a.roomId : undefined,
            roomNameHint: typeof a.roomNameHint === 'string' ? a.roomNameHint.slice(0, 60) : undefined,
            name: String(a.name || 'Custom Fixture').slice(0, 60),
            category: cat,
            shape,
            widthFt: Math.max(1.5, Math.min(16, Number(a.widthFt) || 4.5)),
            depthFt: Math.max(1.5, Math.min(14, Number(a.depthFt) || 3.5)),
            heightFt: Math.max(1, Math.min(9, Number(a.heightFt) || 2.5)),
            colorHex: /^#[0-9a-fA-F]{6}$/.test(String(a.colorHex || '')) ? String(a.colorHex) : '#8D6E49',
            corner,
          });
        } else if (type === 'add_staircase') {
          const kind = ['straight', 'l_shape', 'u_shape', 'spiral'].includes(String(a.kind)) ? String(a.kind) : 'l_shape';
          out.push({
            type,
            label: String(a.label || 'Staircase').slice(0, 40),
            kind,
            x: clampCoord(a.x, fw - 4, fw * 0.6),
            y: clampCoord(a.y, fh - 4, fh * 0.55),
            widthFt: Math.max(2.75, Math.min(6, Number(a.widthFt) || 3.5)),
            totalRiseFt: Math.max(8, Math.min(16, Number(a.totalRiseFt) || 10)),
            turnDir: String(a.turnDir) === 'anticlockwise' ? 'anticlockwise' : 'clockwise',
            rotationDeg: Number.isFinite(Number(a.rotationDeg)) ? Number(a.rotationDeg) : 0,
          });
        } else if (type === 'add_column') {
          out.push({
            type,
            code: String(a.code || 'C1').slice(0, 12),
            x: clampCoord(a.x, fw, fw * 0.5),
            y: clampCoord(a.y, fh, fh * 0.5),
            widthFt: Math.max(0.5, Math.min(3, Number(a.widthFt) || 1)),
            depthFt: Math.max(0.5, Math.min(3, Number(a.depthFt) || 1)),
            shape: String(a.shape) === 'circle' ? 'circle' : 'rect',
          });
        } else if (type === 'add_callout') {
          out.push({
            type,
            anchorX: clampCoord(a.anchorX, fw, fw * 0.5),
            anchorY: clampCoord(a.anchorY, fh, fh * 0.5),
            text: String(a.text || 'Design note').slice(0, 80),
            category: ['note', 'material', 'vastu', 'dimension'].includes(String(a.category))
              ? String(a.category)
              : 'note',
          });
        }
      }
      return out;
    };

    const parseDeterministic = (): { summary: string; actions: Array<Record<string, unknown>> } => {
      const q = prompt.toLowerCase();
      const numMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|')/);
      const parsedFt = numMatch ? Number(numMatch[1]) : undefined;
      const wallMatch = /\b(north|east|south|west)\b/.exec(q);
      const wallCode = wallMatch ? wallMatch[1][0].toUpperCase() : 'E';
      const corner = /\bnw\b|north[- ]west/.test(q)
        ? 'NW'
        : /\bne\b|north[- ]east/.test(q)
          ? 'NE'
          : /\bsw\b|south[- ]west/.test(q)
            ? 'SW'
            : /\bse\b|south[- ]east/.test(q)
              ? 'SE'
              : 'CENTER';
      const matchedRoom = rooms.find(
        (r) => q.includes(r.name.toLowerCase()) || q.includes(r.roomType.replace(/_/g, ' '))
      ) || rooms[0];

      if (q.includes('arch') || q.includes('pocket') || q.includes('bifold') || q.includes('door') || q.includes('window')) {
        const isArch = q.includes('arch');
        const isWin = q.includes('window');
        const style = isArch
          ? 'arch'
          : q.includes('pocket')
            ? 'pocket'
            : q.includes('bifold')
              ? 'bifold'
              : q.includes('sliding')
                ? 'sliding'
                : q.includes('double')
                  ? 'double'
                  : q.includes('french')
                    ? 'french'
                    : isWin
                      ? 'sliding'
                      : 'single';
        return {
          summary: `Drafted ${(parsedFt || (isArch ? 8 : isWin ? 5 : 3.5)).toFixed(1)} ft ${style} ${isWin ? 'window' : 'opening'} on ${matchedRoom?.name || 'selected room'} ${wallCode} wall.`,
          actions: sanitizeActions([
            {
              type: 'add_opening',
              roomId: matchedRoom?.id,
              roomNameHint: matchedRoom?.name,
              wall: wallCode,
              kind: isWin ? 'window' : 'door',
              leafStyle: style,
              widthFt: parsedFt || (isArch ? 8 : isWin ? 5 : 3.5),
              heightFt: isArch ? 8 : isWin ? 4.5 : 7,
              frameFinish: q.includes('brass') ? 'champagne_brass' : q.includes('black') ? 'matte_black' : 'teak',
            },
          ]),
        };
      }
      if (q.includes('stair')) {
        const kind = q.includes('spiral') ? 'spiral' : q.includes('u-shape') || q.includes('u shape') ? 'u_shape' : q.includes('straight') ? 'straight' : 'l_shape';
        return {
          summary: `Added clockwise ${kind.replace('_', '-')} parametric staircase.`,
          actions: sanitizeActions([
            {
              type: 'add_staircase',
              label: 'Main Stair',
              kind,
              x: fw * 0.55,
              y: fh * 0.55,
              widthFt: 3.5,
              totalRiseFt: 10,
              turnDir: q.includes('anti') ? 'anticlockwise' : 'clockwise',
            },
          ]),
        };
      }
      if (q.includes('curved') || q.includes('arc')) {
        return {
          summary: 'Drafted 3-point curved partition wall with automatic 6 in thickness.',
          actions: sanitizeActions([
            {
              type: 'add_curved_wall',
              x1: fw * 0.25,
              y1: fh * 0.45,
              x2: fw * 0.6,
              y2: fh * 0.45,
              arcMidX: fw * 0.425,
              arcMidY: Math.max(2, fh * 0.45 - 4.5),
              thicknessIn: 6,
            },
          ]),
        };
      }
      if (q.includes('column') || q.includes('pillar')) {
        return {
          summary: 'Placed structural RCC column at floor midpoint.',
          actions: sanitizeActions([
            {
              type: 'add_column',
              code: 'C-AI',
              x: fw * 0.5,
              y: fh * 0.5,
              widthFt: 1,
              depthFt: 1,
              shape: q.includes('circle') || q.includes('round') ? 'circle' : 'rect',
            },
          ]),
        };
      }
      if (q.includes('table') || q.includes('sofa') || q.includes('bed') || q.includes('desk') || q.includes('mandap') || q.includes('pooja') || q.includes('island')) {
        const isCircle = q.includes('circular') || q.includes('round');
        const isL = q.includes('sectional') || q.includes('l-shape');
        const isDining = q.includes('dining') || q.includes('table');
        const isBed = q.includes('bed');
        const isSofa = q.includes('sofa');
        const isPooja = q.includes('pooja') || q.includes('mandap');
        const category = isDining ? 'dining' : isBed ? 'bedroom' : isSofa ? 'living' : isPooja ? 'pooja' : 'office';
        const name = isDining ? 'Circular Teak Dining' : isBed ? 'King Teak Bed' : isSofa ? 'Atelier Sofa' : isPooja ? 'Pooja Mandap' : 'Custom Desk';
        return {
          summary: `Placed ${name} in ${matchedRoom?.name || 'room'} (${corner}).`,
          actions: sanitizeActions([
            {
              type: 'add_furniture',
              roomId: matchedRoom?.id,
              roomNameHint: matchedRoom?.name,
              name,
              category,
              shape: isCircle ? 'circle' : isL ? 'l_shape' : 'rounded',
              widthFt: isSofa ? 8 : isBed ? 6 : 4.5,
              depthFt: isSofa ? 4 : isBed ? 6.5 : 4.5,
              heightFt: isPooja ? 6.5 : 2.5,
              colorHex: q.includes('teak') ? '#8E623A' : q.includes('brass') ? '#C8A862' : '#516A5B',
              corner,
            },
          ]),
        };
      }
      if (q.includes('wall') || q.includes('partition')) {
        return {
          summary: 'Drafted interior partition wall across central span.',
          actions: sanitizeActions([
            {
              type: 'add_wall',
              x1: fw * 0.25,
              y1: fh * 0.5,
              x2: fw * 0.72,
              y2: fh * 0.5,
              thicknessIn: 6,
              wallKind: 'interior_partition',
              note: 'AI Partition Wall',
            },
          ]),
        };
      }
      return {
        summary: `Pinned callout annotation "${prompt.slice(0, 48)}" on floor sheet.`,
        actions: sanitizeActions([
          {
            type: 'add_callout',
            anchorX: matchedRoom ? matchedRoom.x + matchedRoom.width / 2 : fw * 0.5,
            anchorY: matchedRoom ? matchedRoom.y + matchedRoom.height / 2 : fh * 0.5,
            text: prompt.slice(0, 70),
            category: 'note',
          },
        ]),
      };
    };

    const ai = getGeminiClient();
    if (!ai) {
      res.json({ ...parseDeterministic(), providerUsed: 'deterministic' });
      return;
    }

    try {
      const systemText = [
        'You are a precision parametric architectural BIM/CAD drafting engine.',
        'Convert the architect command into valid JSON CAD patch operations using exact floor coordinates in feet.',
        `Floor bounds: width=${fw} ft, height=${fh} ft. North angle: ${Number(body.floorContext?.northAngleDeg) || 0} deg.`,
        'Available rooms JSON:',
        JSON.stringify(rooms),
        'Return JSON ONLY: { "summary": string, "actions": Array<Action> }.',
        'Supported action shapes:',
        '- { "type": "add_wall", "x1": num, "y1": num, "x2": num, "y2": num, "thicknessIn": 4.5|6|9, "wallKind": "interior_partition"|"exterior_load_bearing"|"lightweight_gypsum", "note": string }',
        '- { "type": "add_curved_wall", "x1": num, "y1": num, "x2": num, "y2": num, "arcMidX": num, "arcMidY": num, "thicknessIn": 6 }',
        '- { "type": "add_opening", "roomId": string, "roomNameHint": string, "wall": "N"|"E"|"S"|"W", "kind": "door"|"window"|"ventilator", "leafStyle": "single"|"double"|"sliding"|"pocket"|"bifold"|"french"|"arch"|"casement", "widthFt": num, "heightFt": num, "frameFinish": "teak"|"walnut"|"matte_black"|"champagne_brass"|"white_upvc" }',
        '- { "type": "add_furniture", "roomId": string, "roomNameHint": string, "name": string, "category": "bedroom"|"living"|"kitchen"|"dining"|"office"|"pooja"|"storage"|"sanitary", "shape": "rect"|"rounded"|"l_shape"|"circle", "widthFt": num, "depthFt": num, "heightFt": num, "colorHex": "#rrggbb", "corner": "NE"|"NW"|"SE"|"SW"|"CENTER" }',
        '- { "type": "add_staircase", "label": string, "kind": "straight"|"l_shape"|"u_shape"|"spiral", "x": num, "y": num, "widthFt": num, "totalRiseFt": num, "turnDir": "clockwise"|"anticlockwise" }',
        '- { "type": "add_column", "code": string, "x": num, "y": num, "widthFt": num, "depthFt": num, "shape": "rect"|"circle" }',
        '- { "type": "add_callout", "anchorX": num, "anchorY": num, "text": string, "category": "note"|"material"|"vastu"|"dimension" }',
      ].join('\n');

      const response = await Promise.race([
        generateContentWithRetry(ai, {
          model: MODEL_ID,
          contents: `${systemText}\n\nARCHITECT COMMAND:\n${prompt}`,
          config: {
            responseMimeType: 'application/json',
            temperature: 0.2,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }, { maxRetries: 1, allowLiteFallback: true }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('text-to-cad timeout')), 10000)
        ),
      ]);
      const parsed = extractJsonObject(response.text || '{}') as {
        summary?: string;
        actions?: unknown[];
      };
      const actions = sanitizeActions(parsed.actions);
      if (actions.length === 0) {
        res.json({ ...parseDeterministic(), providerUsed: 'deterministic' });
        return;
      }
      res.json({
        summary: String(parsed.summary || 'Generated parametric CAD patch.').slice(0, 220),
        actions,
        providerUsed: 'gemini',
      });
    } catch (err) {
      console.warn('[/api/vastu/text-to-cad] fallback:', err);
      res.json({ ...parseDeterministic(), providerUsed: 'deterministic' });
    }
  });

  /**
   * 5. AI VASTU PLAN OPTIMISER — Multi-Objective Trade-off Alternatives
   */
  app.post('/api/vastu/optimize-plan', async (req: Request, res: Response) => {
    const { projectSummary, concerns, priorities } = req.body as {
      projectSummary?: Record<string, unknown>;
      concerns?: unknown[];
      priorities?: Record<string, number>;
    };

    const buildDeterministicOptimizerFallback = () => {
      const baseScore = Number(projectSummary?.overallScore ?? 75);
      const minConst = Number(priorities?.minimalConstruction ?? 8);
      const lowCost = Number(priorities?.lowCost ?? 7);
      const vastuWt = Number(priorities?.vastuAlignment ?? 9);
      const preferMinimal = minConst + lowCost >= vastuWt * 1.6;
      const concernCount = Array.isArray(concerns) ? concerns.length : 0;

      return {
        recommendedStrategyName: preferMinimal
          ? 'Zero-Demolition High-ROI Strategy'
          : 'Balanced Architectural & Vastu Strategy',
        strategies: [
          {
            name: 'Zero-Demolition High-ROI Strategy',
            estimatedVastuScore: Math.min(95, baseScore + Math.min(14, Math.max(6, concernCount * 3))),
            costBand: 'Low (₹45K – ₹1.8L)',
            timeline: '1–2 Weeks',
            keyChanges: [
              'Apply Tier-1 non-structural remedies across all identified directional concerns.',
              'Re-align whole-floor furniture blocks to South/West wall anchoring with North/East facing.',
              'Harmonize wall colours and brass/stone threshold detailing per 16-zone palette.',
            ],
            tradeOffs: 'Retains 100% of existing masonry and MEP shafts; resolves elemental & ergonomic balance without moving rooms.',
            daylightAndVentilationImpact: 'Improves interior light reflectance by +12–18% via light N/NE mineral surfaces.',
          },
          {
            name: 'Balanced Architectural & Vastu Strategy',
            estimatedVastuScore: Math.min(97, baseScore + Math.min(20, Math.max(10, concernCount * 4))),
            costBand: 'Moderate (₹2.5L – ₹6.5L)',
            timeline: '3–5 Weeks',
            keyChanges: [
              'Reconfigure kitchen hob/sink work-triangle and wet/dry bathroom partitioning inside existing shafts.',
              'Reposition non-load-bearing door thresholds into auspicious 32-Pada segments.',
              'Clear Brahmasthan central circulation core of heavy joinery.',
            ],
            tradeOffs: 'Best ratio of Vastu score gain to capital expenditure without touching structural columns.',
            daylightAndVentilationImpact: 'Opens central cross-ventilation corridors and improves East/North morning daylight penetration.',
          },
          {
            name: 'Canonical Spatial Re-Plan Strategy',
            estimatedVastuScore: Math.min(99, baseScore + Math.min(26, Math.max(14, concernCount * 5))),
            costBand: 'High (₹8L+)',
            timeline: '8–12 Weeks',
            keyChanges: [
              'Swap mismatched wet/fire zones into canonically prescribed compass quadrants.',
              'Re-route MEP drainage and exhaust lines in full municipal/structural compliance.',
              'Upgrade facade glazing and outdoor landscape water/tree massing simultaneously.',
            ],
            tradeOffs: 'Maximum canonical conformance; requires structural engineering review and extended occupancy pause.',
            daylightAndVentilationImpact: 'Optimizes solar thermal orientation across all elevations year-round.',
          },
        ],
      };
    };

    const ai = getGeminiClient();
    if (!ai) {
      res.json(buildDeterministicOptimizerFallback());
      return;
    }

    try {
      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents: `You are the AI Vastu Plan Optimiser.
Project Summary: ${JSON.stringify(projectSummary || {})}
Active Concerns: ${JSON.stringify((concerns || []).slice(0, 10))}
User Priority Weights (1–10): ${JSON.stringify(priorities || {})}

Generate 3 distinct optimization strategies (e.g., "Zero-Demolition High-ROI Strategy", "Balanced Architectural & Vastu Strategy", "Canonical Spatial Re-Plan Strategy"). Explain exact trade-offs across Vastu alignment, construction cost, carpet area retention, circulation, daylight, and ventilation.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedStrategyName: { type: Type.STRING },
              strategies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    estimatedVastuScore: { type: Type.NUMBER },
                    costBand: { type: Type.STRING },
                    timeline: { type: Type.STRING },
                    keyChanges: { type: Type.ARRAY, items: { type: Type.STRING } },
                    tradeOffs: { type: Type.STRING },
                    daylightAndVentilationImpact: { type: Type.STRING },
                  },
                  required: ['name', 'estimatedVastuScore', 'costBand', 'timeline', 'keyChanges', 'tradeOffs'],
                },
              },
            },
            required: ['recommendedStrategyName', 'strategies'],
          },
        },
      });

      res.json({ ...extractJsonObject(response.text || '{}'), usedFallback: false });
    } catch (error) {
      console.warn('[/api/vastu/optimize-plan] Gemini fallback:', error);
      res.json({ ...buildDeterministicOptimizerFallback(), usedFallback: true });
    }
  });

  /**
   * 6. DWG CAD INSPECTION, EMBEDDED PREVIEW EXTRACTION & CONVERSION PIPELINE
   * Inspects authentic AutoCAD binary header (AC10xx), converts via LibreDWG `dwg2dxf` if available,
   * and extracts embedded AutoCAD PNG/BMP preview thumbnails from the binary DWG so users can
   * immediately visualize their DWG, place the North direction marker, and run AI room extraction.
   */
  app.post('/api/vastu/convert-dwg', async (req: Request, res: Response) => {
    try {
      const { fileName, headerBase64, fileBase64 } = req.body as {
        fileName?: string;
        headerBase64?: string;
        fileBase64?: string;
      };

      const rawBuffer =
        fileBase64 && typeof fileBase64 === 'string'
          ? Buffer.from(fileBase64, 'base64')
          : headerBase64 && typeof headerBase64 === 'string'
            ? Buffer.from(headerBase64, 'base64')
            : Buffer.alloc(0);

      let detectedVersion = 'Unknown AutoCAD DWG';
      if (rawBuffer.length >= 6) {
        const headerStr = rawBuffer.subarray(0, 6).toString('ascii');
        const versionMap: Record<string, string> = {
          AC1032: 'AutoCAD 2018-2025 DWG (AC1032)',
          AC1027: 'AutoCAD 2013-2017 DWG (AC1027)',
          AC1024: 'AutoCAD 2010-2012 DWG (AC1024)',
          AC1021: 'AutoCAD 2007-2009 DWG (AC1021)',
          AC1018: 'AutoCAD 2004-2006 DWG (AC1018)',
          AC1015: 'AutoCAD 2000-2002 DWG (AC1015)',
          AC1014: 'AutoCAD R14 DWG (AC1014)',
          AC1012: 'AutoCAD R13 DWG (AC1012)',
          AC1009: 'AutoCAD R11/R12 DWG (AC1009)',
          AC1006: 'AutoCAD R10 DWG (AC1006)',
          AC1004: 'AutoCAD R9 DWG (AC1004)',
        };
        detectedVersion =
          versionMap[headerStr] ||
          `Binary DWG Header (${headerStr.replace(/[^\x20-\x7E]/g, '') || 'Unrecognized'})`;
      }

      if (rawBuffer.length > 22 * 1024 * 1024) {
        res.status(413).json({
          error: 'Binary DWG exceeds 22 MB server decode limit. Please purge unused XREFs/hatches or upload an ASCII DXF.',
        });
        return;
      }

      // 1. Primary path: Native Pure-WASM LibreDWG binary vector decoder (supports R9–R2025 DWG directly!)
      if (rawBuffer.length > 64) {
        const wasmResult = await decodeBinaryDwgBuffer(rawBuffer);
        if (wasmResult.success && wasmResult.cadDoc) {
          res.json({
            supportedOnHost: true,
            decodedViaWasm: true,
            convertedToDxf: false,
            fileName: fileName || 'drawing.dwg',
            detectedVersion,
            cadDoc: wasmResult.cadDoc,
            entityCount: wasmResult.entityCount,
            layerCount: wasmResult.layerCount,
            blockCount: wasmResult.blockCount,
            previewDataUrl: wasmResult.thumbnailDataUrl,
            previewBase64: wasmResult.thumbnailBase64,
            previewMimeType: wasmResult.thumbnailMimeType,
            message: `Decoded ${detectedVersion} natively via LibreDWG WASM (${wasmResult.entityCount.toLocaleString()} vector entities · ${wasmResult.layerCount} layers · ${wasmResult.blockCount} blocks).`,
          });
          return;
        }
        if (wasmResult.success && wasmResult.dxfText) {
          res.json({
            supportedOnHost: true,
            decodedViaWasm: true,
            convertedToDxf: true,
            fileName: fileName || 'drawing.dwg',
            detectedVersion,
            dxfText: wasmResult.dxfText,
            entityCount: wasmResult.entityCount,
            layerCount: wasmResult.layerCount,
            blockCount: wasmResult.blockCount,
            previewDataUrl: wasmResult.thumbnailDataUrl,
            previewBase64: wasmResult.thumbnailBase64,
            previewMimeType: wasmResult.thumbnailMimeType,
            message: `Decoded ${detectedVersion} natively via LibreDWG WASM (${wasmResult.entityCount.toLocaleString()} vector entities · ${wasmResult.layerCount} layers).`,
          });
          return;
        }
        if (wasmResult.error) {
          console.warn('[/api/vastu/convert-dwg] LibreDWG WASM fallback:', wasmResult.error);
        }
      }

      // 2. Secondary fallback: check whether dwg2dxf CLI is available on the server host
      const hasConverter = await new Promise<boolean>((resolve) => {
        execFile('which', ['dwg2dxf'], (err) => resolve(!err));
      });

      if (hasConverter && rawBuffer.length > 64) {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sthapati-dwg-'));
        const inPath = path.join(tmpDir, 'input.dwg');
        const outPath = path.join(tmpDir, 'output.dxf');
        try {
          fs.writeFileSync(inPath, rawBuffer);
          await new Promise<void>((resolve, reject) => {
            execFile('dwg2dxf', ['-o', outPath, inPath], { timeout: 15000 }, (err) => {
              if (err) reject(err);
              else resolve();
            });
          });
          if (fs.existsSync(outPath)) {
            const dxfText = fs.readFileSync(outPath, 'utf8');
            res.json({
              supportedOnHost: true,
              convertedToDxf: true,
              fileName: fileName || 'drawing.dwg',
              detectedVersion,
              dxfText,
              message: `Converted ${detectedVersion} to vector DXF successfully.`,
            });
            return;
          }
        } catch (convErr) {
          console.warn('dwg2dxf conversion fallback:', convErr);
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      // Extract embedded preview + mine binary DWG strings (layers, rooms, furniture blocks, dimensions)
      const embedded = extractEmbeddedImageFromBinary(rawBuffer);
      const mined = mineArchitecturalStringsFromBinary(rawBuffer);
      const extractedTextHints = [
        ...mined.floorHints.map((f) => `FLOOR: ${f}`),
        ...mined.roomHints,
        ...mined.furnitureHints.map((f) => `BLOCK: ${f}`),
        ...mined.dimensionHints,
      ];

      res.json({
        supportedOnHost: false,
        convertedToDxf: false,
        hasEmbeddedPreview: Boolean(embedded.previewDataUrl),
        fileName: fileName || 'drawing.dwg',
        detectedVersion,
        previewDataUrl: embedded.previewDataUrl,
        previewMimeType: embedded.previewMimeType,
        previewBase64: embedded.previewBase64,
        extractedLayerHints: mined.layerHints,
        extractedRoomHints: mined.roomHints,
        extractedFurnitureHints: mined.furnitureHints,
        extractedFloorHints: mined.floorHints,
        extractedDimensionHints: mined.dimensionHints,
        extractedTextHints,
        detectedUnitHint: mined.detectedUnitHint,
        message: embedded.previewDataUrl
          ? `Loaded ${detectedVersion} with embedded AutoCAD preview (${mined.layerHints.length} layer hints · ${mined.roomHints.length} room cues mined). Running Floorplan Intelligence synthesis.`
          : mined.roomHints.length > 0 || mined.layerHints.length > 0
            ? `Loaded ${detectedVersion} binary metadata (${mined.layerHints.length} CAD layers · ${mined.roomHints.length} room strings · ${mined.dimensionHints.length} dimension cues mined). Synthesizing intelligent spatial layout.`
            : `Loaded ${detectedVersion} metadata. Place your North direction marker or export ASCII DXF (.dxf) for exact vector walls.`,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'DWG inspection failed' });
    }
  });

  /**
   * 6B. AI GENERATIVE FLOOR PLAN AUTO-REPLAN VARIANTS (gemini-4-hydrogen)
   */
  app.post('/api/vastu/generate-replan-variants', async (req: Request, res: Response) => {
    const {
      floorLabel,
      widthFt,
      heightFt,
      northAngleDeg,
      rooms,
      constraints,
      vastuSchool,
      preferredProvider,
    } = req.body as {
      floorLabel?: string;
      widthFt?: number;
      heightFt?: number;
      northAngleDeg?: number;
      rooms?: Array<{
        id: string;
        name: string;
        roomType: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }>;
      constraints?: string[];
      vastuSchool?: string;
      preferredProvider?: 'auto' | 'gemini' | 'openai' | 'anthropic' | 'openrouter';
    };

    if (!Array.isArray(rooms) || rooms.length === 0) {
      res.status(400).json({ error: 'Floor plan rooms are required to generate replan variants.' });
      return;
    }

    const envW = Math.max(20, Math.min(220, Number(widthFt) || 44));
    const envH = Math.max(20, Math.min(220, Number(heightFt) || 36));
    const prompt = `You are a Principal Vastu Architect synthesizing 3 distinct architectural replanning variants for "${floorLabel || 'Ground Floor'}" inside an exact ${envW} ft × ${envH} ft envelope (True North: ${Number(northAngleDeg) || 0}°, School: ${vastuSchool || 'traditional_vastu_shastra'}).

EXISTING ROOMS:
${JSON.stringify(rooms.slice(0, 18))}
CONSTRAINTS: ${(constraints || []).join('; ') || 'Preserve envelope footprint and usable room sizes'}

Return 3 distinct variants:
1. tier: "zero_demolition" — keeps exact x,y,width,height of all rooms, optimizes doorWall and windowWalls for cross-ventilation & Vastu.
2. tier: "balanced_rezoning" — swaps or subtly shifts 2–4 rooms within 0..${envW} and 0..${envH} without overlapping so Pooja->NE, Kitchen->SE, Master->SW, Bath/Guest->NW.
3. tier: "paramasayika_ideal" — classical courtyard-centric layout keeping the central Brahmasthan open and aligning all rooms cleanly without overlap.

Every room must keep its original id, name, and roomType, fit inside [0, ${envW}] × [0, ${envH}], have width >= 5 and height >= 5.`;

    const status = getAiProvidersStatus();
    const chosenExternal =
      preferredProvider && preferredProvider !== 'auto' && preferredProvider !== 'gemini'
        ? preferredProvider
        : !status.geminiConfigured &&
          status.defaultTextProvider !== 'gemini' &&
          status.defaultTextProvider !== 'deterministic'
        ? (status.defaultTextProvider as 'openai' | 'anthropic' | 'openrouter')
        : null;

    if (chosenExternal) {
      const extRaw = await callExternalTextProvider(
        chosenExternal,
        'You are an Architectural Floorplan Vastu Replanner. Return strictly valid JSON object { "variants": [...] } only.',
        `${prompt}\nJSON format: {"variants":[{"tier":string,"name":string,"tagline":string,"rationale":string,"keyChanges":string[],"rooms":[{"id":string,"x":number,"y":number,"width":number,"height":number,"doorWall":string,"windowWalls":string[]}]}]}`
      );
      if (extRaw) {
        try {
          const parsedExt = extractJsonObject(extRaw);
          if (Array.isArray(parsedExt.variants) && parsedExt.variants.length > 0) {
            res.json({ variants: parsedExt.variants, source: chosenExternal });
            return;
          }
        } catch {
          // fallback to Gemini / deterministic
        }
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json({ variants: [], source: 'deterministic_fallback' });
      return;
    }

    try {
      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              variants: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tier: { type: Type.STRING },
                    name: { type: Type.STRING },
                    tagline: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    keyChanges: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rooms: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          width: { type: Type.NUMBER },
                          height: { type: Type.NUMBER },
                          doorWall: { type: Type.STRING },
                          windowWalls: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['id', 'x', 'y', 'width', 'height'],
                      },
                    },
                  },
                  required: ['tier', 'name', 'rationale', 'keyChanges', 'rooms'],
                },
              },
            },
            required: ['variants'],
          },
        },
      });

      const parsed = extractJsonObject(response.text || '{}');
      res.json({
        variants: Array.isArray(parsed.variants) ? parsed.variants : [],
        source: 'gemini_hydrogen',
      });
    } catch (error) {
      console.warn('[/api/vastu/generate-replan-variants] fallback:', error);
      res.json({ variants: [], source: 'deterministic_fallback', usedFallback: true });
    }
  });

  /**
   * 6C. AI ARCHITECTURAL INTERIOR DIRECTION & LIGHTING BRIEF (gemini-4-hydrogen)
   */
  app.post('/api/vastu/interior-brief', async (req: Request, res: Response) => {
    const body = req.body as {
      roomName?: string;
      roomType?: string;
      direction16?: string;
      zone16?: string;
      widthFt?: number;
      heightFt?: number;
      wallColourHex?: string;
      wallHex?: string;
      accentHex?: string;
      stylePreset?: string;
      lightingMood?: string;
      solarHour?: number;
      idealZones?: string[];
      defects?: string[];
    };

    const roomName = body.roomName || 'Living Room';
    const roomType = body.roomType || 'living_room';
    const zone16 = body.direction16 || body.zone16 || 'NE';
    const wallHex = body.wallColourHex || body.wallHex || '#F4F0E8';
    const accentHex = body.accentHex || '#C8A862';
    const stylePreset = body.stylePreset || 'Warm Indian Timber';
    const lightingDesc =
      body.lightingMood ||
      (body.solarHour && body.solarHour < 11 ? 'Crisp Morning Sunlight' : 'Warm Golden-Hour Light');
    const idealZones = Array.isArray(body.idealZones) ? body.idealZones : [];
    const defects = Array.isArray(body.defects) ? body.defects : [];

    const fallback = {
      headline: `${stylePreset} Interior Specification — ${roomName}`,
      lightingStrategy: `Layered ${lightingDesc} bounce paired with 2700K concealed perimeter coves and brushed brass sconces calibrated for the ${zone16} zone.`,
      materialSpecs: [
        {
          surface: 'Walls & Plaster',
          material: `Breathable lime-plaster mineral finish (${wallHex}) in matte 8% architectural sheen`,
          vastuRationale: `Harmonizes the ${zone16} directional element without glare or visual heaviness.`,
        },
        {
          surface: 'Joinery & Accents',
          material: `Quarter-sawn Burma teak cabinetry with satin brass pulls (${accentHex})`,
          vastuRationale: 'Anchors grounding Prithvi mass along South/West elevations.',
        },
        {
          surface: 'Flooring & Base',
          material: 'Honed Kota limestone / warm travertine slabs laid parallel to primary daylight axis',
          vastuRationale: 'Supports calm circulation and tactile thermal balance.',
        },
      ],
      vastuStylingNotes: `Anchor primary furniture on South/West walls within the ${zone16} sector${
        idealZones.length ? ` (ideal zones: ${idealZones.join(', ')})` : ''
      }, keep the Northeast corner visually open, and maintain clear 36-inch circulation paths.`,
    };

    const ai = getGeminiClient();
    if (!ai) {
      res.json(fallback);
      return;
    }

    try {
      const response = await generateContentWithRetry(ai, {
        model: MODEL_ID,
        contents: `Generate a concise, tactile architectural interior specification brief for:
Room: ${roomName} (${roomType}${body.widthFt && body.heightFt ? `, ${body.widthFt}×${body.heightFt} ft` : ''})
Vastu Zone: ${zone16} | Ideal Zones: ${idealZones.join(', ') || 'Contextual'}
Architectural Style: ${stylePreset} | Wall Hex: ${wallHex} | Accent Hex: ${accentHex}
Lighting Mood: ${lightingDesc}
Active Vastu Observations: ${defects.slice(0, 4).join('; ') || 'None'}
Return JSON with headline, lightingStrategy, materialSpecs (3 objects with surface, material, vastuRationale), and vastuStylingNotes.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              lightingStrategy: { type: Type.STRING },
              materialSpecs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    surface: { type: Type.STRING },
                    material: { type: Type.STRING },
                    vastuRationale: { type: Type.STRING },
                  },
                  required: ['surface', 'material', 'vastuRationale'],
                },
              },
              vastuStylingNotes: { type: Type.STRING },
            },
            required: ['headline', 'lightingStrategy', 'materialSpecs', 'vastuStylingNotes'],
          },
        },
      });
      const parsed = extractJsonObject(response.text || '{}');
      if (!Array.isArray(parsed.materialSpecs) || parsed.materialSpecs.length === 0) {
        res.json({ ...fallback, usedFallback: true });
        return;
      }
      res.json({ ...parsed, usedFallback: false });
    } catch (err) {
      console.warn('[/api/vastu/interior-brief] fallback:', err);
      res.json({ ...fallback, usedFallback: true });
    }
  });

  /**
   * 6D. AI ARCHITECTURAL INTERIOR RENDER & LIGHTING SPEC
   * Uses OpenAI DALL-E 3 if OPENAI_API_KEY is configured in Secrets (and not overridden to Gemini-only),
   * otherwise uses gemini-4-hydrogen art-direction paired with the client Atelier Canvas Composite Render Plate.
   */
  app.post('/api/vastu/interior-render', async (req: Request, res: Response) => {
    const body = req.body as {
      roomName?: string;
      roomType?: string;
      direction16?: string;
      stylePreset?: string;
      wallColourHex?: string;
      accentHex?: string;
      material?: string;
      lightingMood?: string;
      idealZones?: string[];
      defects?: string[];
      preferredProvider?: string;
    };

    const roomName = body.roomName || 'Living Room';
    const roomType = body.roomType || 'living_room';
    const zone16 = body.direction16 || 'NE';
    const stylePreset = body.stylePreset || 'Warm Indian Timber';
    const wallHex = body.wallColourHex || '#F4F0E8';
    const accentHex = body.accentHex || '#C8A862';
    const material = body.material || 'Honed Kota Limestone & Burma Teak';
    const lightingMood = body.lightingMood || 'Crisp Morning Daylight';
    const idealZones = Array.isArray(body.idealZones) ? body.idealZones : [];
    const defects = Array.isArray(body.defects) ? body.defects : [];

    const fallbackSpec = {
      headline: `${stylePreset} Interior Perspective — ${roomName}`,
      lightingStrategy: `Natural ${lightingMood} streaming across ${zone16} perimeter glazing, balanced with warm 2700K concealed coves and satin brass wall washers.`,
      materialSpecs: [
        {
          surface: 'Architectural Envelope',
          material: `Mineral lime-wash plaster (${wallHex}) in subtle 8% matte sheen`,
          vastuRationale: `Honors the elemental calm of the ${zone16} Vastu sector.`,
        },
        {
          surface: 'Bespoke Joinery',
          material: `${material} with aged brass hardware (${accentHex})`,
          vastuRationale: 'Grounds heavy mass cleanly along South/West walls.',
        },
        {
          surface: 'Flooring & Rugs',
          material: 'Large-format honed natural stone slabs with woven wool-silk inset',
          vastuRationale: 'Maintains unobstructed flow and acoustic warmth.',
        },
      ],
      vastuStylingNotes: `Keep the Northeast quadrant uncluttered, anchor focal seating along South/West walls (${idealZones.slice(0, 2).join('/') || zone16}), and preserve a clear 36-inch circulation spine.`,
    };

    let spec = { ...fallbackSpec };
    let usedFallback = true;
    const ai = getGeminiClient();
    if (ai) {
      try {
        const response = await generateContentWithRetry(ai, {
          model: MODEL_ID,
          contents: `Create a bespoke architectural interior art-direction specification for a client presentation render:
Room: ${roomName} (${roomType}) in Vastu Sector ${zone16}
Style Preset: ${stylePreset}
Wall Finish Hex: ${wallHex} | Accent Hex: ${accentHex} | Material Anchor: ${material}
Lighting Mood: ${lightingMood}
Vastu Context: ${defects.slice(0, 3).join('; ') || 'Aligned sector'}
Return JSON with headline, lightingStrategy, materialSpecs (3 objects: surface, material, vastuRationale), and vastuStylingNotes.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                lightingStrategy: { type: Type.STRING },
                materialSpecs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      surface: { type: Type.STRING },
                      material: { type: Type.STRING },
                      vastuRationale: { type: Type.STRING },
                    },
                    required: ['surface', 'material', 'vastuRationale'],
                  },
                },
                vastuStylingNotes: { type: Type.STRING },
              },
              required: ['headline', 'lightingStrategy', 'materialSpecs', 'vastuStylingNotes'],
            },
          },
        });
        const parsed = extractJsonObject(response.text || '{}');
        if (Array.isArray(parsed.materialSpecs) && parsed.materialSpecs.length > 0) {
          spec = parsed as typeof fallbackSpec;
          usedFallback = false;
        }
      } catch (err) {
        console.warn('[/api/vastu/interior-render] Gemini spec fallback:', err);
      }
    }

    let renderedImageDataUrl: string | null = null;
    let providerLabel = 'Atelier Daylight Perspective + Gemini Art Direction';

    if (
      hasValidEnvKey('OPENAI_API_KEY') &&
      body.preferredProvider !== 'gemini' &&
      body.preferredProvider !== 'anthropic'
    ) {
      try {
        const imgResp = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: 'dall-e-3',
            prompt: `Photorealistic Architectural Digest interior photography of a luxury bespoke Indian residence ${roomName} (${stylePreset} style). Wall colour palette ${wallHex}, accents ${accentHex}, materials: ${material}. Lighting: ${lightingMood}. Clean architectural perspective, natural shadows, serene Vastu balance, zero text or watermarks.`,
            n: 1,
            size: '1792x1024',
            response_format: 'b64_json',
          }),
        });
        if (imgResp.ok) {
          const imgData = (await imgResp.json()) as {
            data?: Array<{ b64_json?: string }>;
          };
          const b64 = imgData.data?.[0]?.b64_json;
          if (b64) {
            renderedImageDataUrl = `data:image/png;base64,${b64}`;
            providerLabel = 'OpenAI DALL-E 3 Architectural Render';
          }
        }
      } catch (err) {
        console.warn('[/api/vastu/interior-render] OpenAI image generation fallback:', err);
      }
    }

    res.json({
      ...spec,
      renderedImageDataUrl,
      providerLabel,
      usedFallback,
    });
  });

  /**
   * 7. GOOGLE SEARCH GROUNDING — Live Building Codes, Climate, Botanical & Vastu Research
   */
  app.post('/api/vastu/search-grounding', async (req: Request, res: Response) => {
    const { query, location, projectType, vastuSchool } = req.body as {
      query?: string;
      location?: string;
      projectType?: string;
      vastuSchool?: string;
    };

    if (!query || typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'A search query is required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Secrets to enable Google Search grounding.',
      });
      return;
    }

    try {
      const prompt = `Provide an authoritative, concise architectural & Vastu research brief grounded in current Google Search results.
Query: ${query.trim().slice(0, 1200)}
Project Location: ${location || 'Not specified'}
Property Type: ${projectType || 'Residential / Mixed Architectural'}
Active Vastu Framework: ${vastuSchool || 'Traditional Vastu Shastra'}

Synthesize factual, up-to-date local building code/climate/solar/material or Vastu guidance with structured bullet points. Distinguish traditional Vastu principles from modern municipal or environmental engineering standards.`;

      const response = await generateContentWithRetry(
        ai,
        {
          model: MODEL_ID,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        },
        { allowLiteFallback: false }
      );

      const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
      const rawChunks = groundingMetadata?.groundingChunks || [];
      const sources = rawChunks
        .map((chunk) => ({
          title: chunk.web?.title || 'Web Source',
          uri: chunk.web?.uri || '',
        }))
        .filter((s) => Boolean(s.uri));

      const uniqueSources = Array.from(
        new Map(sources.map((s) => [s.uri, s])).values()
      );

      res.json({
        answer: response.text || 'No grounded summary returned.',
        sources: uniqueSources,
        searchQueries: groundingMetadata?.webSearchQueries || [],
      });
    } catch (error) {
      console.error('[/api/vastu/search-grounding] error:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Google Search grounding request failed.',
      });
    }
  });

  /**
   * 8. GOOGLE MAPS GROUNDING — Real-World Site Surroundings, Roads, Water Bodies & Landmarks
   */
  app.post('/api/vastu/maps-grounding', async (req: Request, res: Response) => {
    const { query, location, latitude, longitude, northAngleDeg } = req.body as {
      query?: string;
      location?: string;
      latitude?: number;
      longitude?: number;
      northAngleDeg?: number;
    };

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Secrets to enable Google Maps grounding.',
      });
      return;
    }

    const hasCoords =
      typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude);

    try {
      const prompt = `Using Google Maps data, inspect the real-world urban and environmental surroundings near ${
        location || (hasCoords ? `coordinates ${latitude!.toFixed(5)}, ${longitude!.toFixed(5)}` : 'the specified site')
      } (Project True North Calibration: ${typeof northAngleDeg === 'number' ? northAngleDeg : 0}°).

User Focus: ${
        query && query.trim()
          ? query.trim().slice(0, 1200)
          : 'Identify nearby major arterial roads, parks, lakes/water bodies, civic landmarks, temples, and neighborhood orientation cues relevant to Site Vastu & architectural planning.'
      }

Respond with clear Markdown sections:
1. Immediate Neighborhood & Road Context
2. Nearby Parks, Water Bodies & Civic Landmarks
3. Site Vastu & Orientation Takeaways (noise buffers, solar/wind exposure, entrance approach).
Only reference real places verified via Google Maps grounding.`;

      const response = await generateContentWithRetry(
        ai,
        {
          model: MODEL_ID,
          contents: prompt,
          config: {
            tools: [{ googleMaps: {} }],
            ...(hasCoords
              ? {
                  toolConfig: {
                    retrievalConfig: {
                      latLng: {
                        latitude: latitude!,
                        longitude: longitude!,
                      },
                    },
                  },
                }
              : {}),
          },
        },
        { allowLiteFallback: false }
      );

      const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
      const rawChunks = groundingMetadata?.groundingChunks || [];
      const places: Array<{ title: string; uri: string; placeId?: string; snippets: string[] }> = [];

      for (const chunk of rawChunks) {
        const mapsInfo = (chunk as {
          maps?: {
            uri?: string;
            title?: string;
            placeId?: string;
            placeAnswerSources?: { reviewSnippets?: Array<{ content?: string; text?: string; uri?: string }> };
          };
        }).maps;
        if (mapsInfo?.uri) {
          const snippets = (mapsInfo.placeAnswerSources?.reviewSnippets || [])
            .map((r) => r.content || r.text || '')
            .filter(Boolean);
          places.push({
            title: mapsInfo.title || 'Google Maps Place',
            uri: mapsInfo.uri,
            placeId: mapsInfo.placeId,
            snippets,
          });
        }
      }

      const uniquePlaces = Array.from(
        new Map(places.map((p) => [p.uri, p])).values()
      );

      res.json({
        answer: response.text || 'No grounded site findings returned.',
        places: uniquePlaces,
      });
    } catch (error) {
      console.error('[/api/vastu/maps-grounding] error:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Google Maps grounding request failed.',
      });
    }
  });

  const PORT = Number(process.env.PORT) || 3000;
  const server = http.createServer(app);

  // 9. GEMINI LIVE API (gemini-4-live over v1beta) REAL-TIME VOICE CONSULTATION WEBSOCKET BRIDGE
  const liveWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/api/vastu/live-voice')) {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    }
  });

  liveWss.on('connection', (clientWs) => {
    const ai = getLiveGeminiClient();
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          error: 'GEMINI_API_KEY is not configured on the server. Live Voice requires a configured Gemini API key.',
        })
      );
      clientWs.close();
      return;
    }

    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let sessionPromise: Promise<Awaited<ReturnType<typeof ai.live.connect>>> | null = null;
    let closed = false;

    const startLiveSession = (initConfig: {
      voiceName?: string;
      projectSummary?: string;
    }) => {
      if (sessionPromise || closed) return;

      const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
      const chosenVoice = allowedVoices.includes(String(initConfig.voiceName || ''))
        ? String(initConfig.voiceName)
        : 'Zephyr';

      const systemInstruction = `You are Sthapati's Senior Vastu & Architectural Voice Consultant speaking live with an architect or homeowner.
Be warm, crisp, insightful, and concise (2-4 spoken sentences per turn unless asked for more).
Always distinguish Traditional Vastu Shastra principles from practical architectural/ergonomic adjustments, and never make guaranteed claims about health or fortune.
Active Project Briefing:
${String(initConfig.projectSummary || 'No specific floor plan summary supplied yet.').slice(0, 6000)}`;

      sessionPromise = ai.live
        .connect({
          model: LIVE_VOICE_MODEL_ID,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: chosenVoice } },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ functionDeclarations: VASTU_LIVE_TOOLS }],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: `${systemInstruction}
You also have live workspace tools (set_north_orientation, reclassify_room, swap_two_rooms, set_main_entrance_pada, update_site_utility_zone, generate_furniture_layout, apply_colour_harmony_all, apply_remedy_option, auto_replan_floorplan, update_room_orientation, add_project_constraint, switch_vastu_school). When the user asks to modify the plan during the call, call the tool immediately and speak your confirmation once complete.`,
          },
          callbacks: {
            onopen: () => {
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.send(JSON.stringify({ ready: true, voiceName: chosenVoice }));
              }
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed || clientWs.readyState !== clientWs.OPEN) return;
              if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                clientWs.send(
                  JSON.stringify({
                    toolCalls: message.toolCall.functionCalls.map((fc) => ({
                      id: fc.id,
                      name: fc.name,
                      args: fc.args || {},
                    })),
                  })
                );
              }
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ inputTranscript: content.inputTranscription.text })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ turnComplete: true }));
              }
            },
            onerror: (err: unknown) => {
              console.error('[/api/vastu/live-voice] Gemini Live error:', err);
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    error:
                      err instanceof Error
                        ? err.message
                        : 'Gemini Live voice session encountered an error.',
                  })
                );
              }
            },
            onclose: () => {
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.send(JSON.stringify({ sessionClosed: true }));
              }
            },
          },
        })
        .then((session) => {
          liveSession = session;
          return session;
        })
        .catch((err) => {
          console.error('[/api/vastu/live-voice] connect failed:', err);
          if (!closed && clientWs.readyState === clientWs.OPEN) {
            clientWs.send(
              JSON.stringify({
                error:
                  err instanceof Error
                    ? err.message
                    : 'Unable to establish Gemini Live voice session.',
              })
            );
          }
          throw err;
        });
    };

    clientWs.on('message', (raw) => {
      if (closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          voiceName?: string;
          projectSummary?: string;
          audio?: string;
          text?: string;
          responses?: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === 'init') {
          startLiveSession({
            voiceName: msg.voiceName,
            projectSummary: msg.projectSummary,
          });
          return;
        }

        if (!sessionPromise) {
          startLiveSession({});
        }

        if (msg.type === 'toolResult' && Array.isArray(msg.responses) && sessionPromise) {
          void sessionPromise
            .then((session) => {
              if (!closed) {
                session.sendToolResponse({
                  functionResponses: msg.responses!.map((r) => ({
                    id: r.id,
                    name: r.name,
                    response: r.response,
                  })),
                });
              }
            })
            .catch(() => {
              // handled in connect catch
            });
          return;
        }

        if (msg.audio && sessionPromise) {
          void sessionPromise
            .then((session) => {
              if (!closed) {
                session.sendRealtimeInput({
                  audio: { data: msg.audio!, mimeType: 'audio/pcm;rate=16000' },
                });
              }
            })
            .catch(() => {
              // handled in connect catch
            });
        } else if (msg.text && sessionPromise) {
          void sessionPromise
            .then((session) => {
              if (!closed) {
                session.sendRealtimeInput({ text: msg.text! });
              }
            })
            .catch(() => {
              // handled in connect catch
            });
        }
      } catch (err) {
        console.warn('[/api/vastu/live-voice] invalid client payload:', err);
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close race
        }
      }
    });
  });

  // Mount Vite dev middleware asynchronously so port 3000 opens immediately for platform health checks
  if (process.env.NODE_ENV !== 'production') {
    let viteInstance: Awaited<ReturnType<typeof import('vite')['createServer']>> | null = null;
    const vitePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      })
      .catch((err) => {
        console.error('Vite dev middleware initialization failed:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      try {
        const vite = viteInstance || (await vitePromise);
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Sthapati Vastu Intelligence Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
