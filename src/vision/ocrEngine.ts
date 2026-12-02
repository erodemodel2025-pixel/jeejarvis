/**
 * JEE JARVIS 2.0 — Module 3: Multi-Engine OCR & Vision Task Classifier
 *
 * Determines automatically whether an image query needs:
 * - 'ocr' (extract readable text, errors, equations, tables, code)
 * - 'vision' (visual reasoning, scene/diagram/chart/UI interpretation)
 * - 'both' (screenshot error debugging, mixed handwritten math diagrams, etc.)
 *
 * Real execution hierarchy (zero fabricated OCR text):
 * 1. Local Python Companion Tesseract + OpenCV endpoint (/ocr) if online & configured
 * 2. Local host `tesseract` binary if installed
 * 3. Free-tier Gemini Vision OCR (`gemini-4-hydrogen` / `gemini-3.1-flash-lite`) via @google/genai
 * 4. Honest unconfigured/offline error reporting if none are available
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { PcControlEngine } from '../pcControl/pcControlEngine';
import { VisionManager, type PreparedImageAttachment } from '../managers/visionManager';
import { DEFAULT_FREE_FALLBACK_MODEL, DEFAULT_FREE_PRIMARY_MODEL } from '../config/modelConfig';
import type { VisionTaskMode } from '../types';

const execFileAsync = promisify(execFile);

export interface OcrExtractionOutput {
  ok: boolean;
  text: string | null;
  engine: 'companion_tesseract' | 'local_tesseract' | 'gemini_vision_ocr' | 'none';
  modelUsed?: string | null;
  error?: string;
}

export function classifyVisionTask(prompt: string): VisionTaskMode {
  const lower = (prompt || '').toLowerCase();
  const wantsOcr = /\b(ocr|extract\s+text|read\s+(?:this|the)\s+(?:text|page|document|screenshot|error)|transcribe|copy\s+text|what\s+(?:text|does\s+it)\s+say|error\s+message|stack\s*trace|read\s+code)\b/i.test(
    lower
  );
  const wantsVision = /\b(describe|explain|what(?:'s|\s+is)\s+(?:happening|in\s+(?:this|the)\s+(?:image|photo|picture|screen))|identify|object|diagram|graph|chart|ui|layout|button|solve|question|circuit|free\s+body)\b/i.test(
    lower
  );

  if (wantsOcr && wantsVision) return 'both';
  if (wantsOcr) return 'ocr';
  if (/\b(screenshot|screen|error|code|document|pdf|notes|handwritten|receipt|bill)\b/i.test(lower)) {
    return 'both';
  }
  return wantsVision ? 'vision' : 'both';
}

async function tryCompanionTesseractOcr(prepared: PreparedImageAttachment): Promise<OcrExtractionOutput | null> {
  const comp = PcControlEngine.getCompanionConfig();
  if (!comp.configured || !comp.token) return null;

  const res = await PcControlEngine.callCompanion<{ ok: boolean; text?: string; error?: string }>('/ocr', {
    imageBase64: prepared.data,
    mimeType: prepared.mimeType,
  });
  if (res.ok && typeof res.data?.text === 'string') {
    return {
      ok: true,
      text: res.data.text.trim(),
      engine: 'companion_tesseract',
      modelUsed: 'pytesseract-local',
    };
  }
  return null;
}

async function tryLocalTesseractCli(prepared: PreparedImageAttachment): Promise<OcrExtractionOutput | null> {
  const ext = prepared.mimeType.includes('png')
    ? 'png'
    : prepared.mimeType.includes('webp')
    ? 'webp'
    : 'jpg';
  const tmpFile = path.join(os.tmpdir(), `jarvis-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`);
  try {
    fs.writeFileSync(tmpFile, Buffer.from(prepared.data, 'base64'));
    const { stdout } = await execFileAsync('tesseract', [tmpFile, 'stdout', '--psm', '6'], {
      timeout: 5000,
    });
    const text = (stdout || '').trim();
    return {
      ok: true,
      text,
      engine: 'local_tesseract',
      modelUsed: 'tesseract-cli',
    };
  } catch {
    return null;
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }
}

async function tryGeminiVisionOcr(prepared: PreparedImageAttachment): Promise<OcrExtractionOutput | null> {
  const key = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!key || key.length < 20 || /my_gemini|placeholder/i.test(key)) {
    return null;
  }

  const client = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const models = [DEFAULT_FREE_PRIMARY_MODEL, DEFAULT_FREE_FALLBACK_MODEL];
  for (const model of models) {
    try {
      const resp = await Promise.race([
        client.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                VisionManager.toGeminiInlinePart(prepared),
                {
                  text: 'Perform strict verbatim OCR text extraction on this image. Return ONLY the visible text, numbers, equations, or UI labels formatted cleanly line-by-line. If there is no readable text, reply "[NO_READABLE_TEXT]".',
                },
              ],
            },
          ],
          config: {
            maxOutputTokens: 768,
            thinkingConfig: {
              thinkingLevel: model === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
            },
          },
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Vision OCR timeout')), 9000)),
      ]);

      const rawText = (resp?.text || '').trim();
      if (!rawText) continue;
      return {
        ok: true,
        text: rawText === '[NO_READABLE_TEXT]' ? '' : rawText,
        engine: 'gemini_vision_ocr',
        modelUsed: model,
      };
    } catch {
      // try next free vision model
    }
  }
  return null;
}

export async function runRealOcrExtraction(prepared: PreparedImageAttachment): Promise<OcrExtractionOutput> {
  const fromCompanion = await tryCompanionTesseractOcr(prepared);
  if (fromCompanion) return fromCompanion;

  const fromLocal = await tryLocalTesseractCli(prepared);
  if (fromLocal) return fromLocal;

  const fromGemini = await tryGeminiVisionOcr(prepared);
  if (fromGemini) return fromGemini;

  return {
    ok: false,
    text: null,
    engine: 'none',
    error:
      'No OCR engine is currently active (local Tesseract binary/companion is offline and GEMINI_API_KEY is missing or unavailable). Configure GEMINI_API_KEY or launch the Python Local Companion with Tesseract.',
  };
}
