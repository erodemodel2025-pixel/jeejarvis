/**
 * J.A.R.V.I.S. — Real Image Generation Engine
 *
 * Uses Google Gemini image generation models (`gemini-3.1-flash-lite-image` and `gemini-nano-banana-3`)
 * via `@google/genai` (Node.js) or direct REST (Cloudflare Worker edge), plus optional Cloudflare
 * Workers AI (`env.AI`) fallback when bound.
 *
 * Zero-Mock Guarantee:
 * Never returns placeholder, static, or synthetic SVG images if the image model fails or lacks paid-tier access.
 */

import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_IMAGE_GENERATION_MODEL,
  DEFAULT_WORKERS_AI_IMAGE_MODEL,
  HIGH_QUALITY_IMAGE_GENERATION_MODEL,
} from '../config/modelConfig';

export type ImageQualityPreset = 'standard' | 'high' | '4k';
export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3';

export interface GenerateImageParams {
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityPreset;
  model?: string;
  geminiApiKey?: string;
  workersAiBinding?: { run: (model: string, input: any) => Promise<any> };
}

export interface GenerateImageOutcome {
  ok: boolean;
  modelId: string;
  mimeType: string;
  imageDataUrl?: string;
  revisedPrompt?: string | null;
  requiresPaidKey?: boolean;
  error?: string;
}

const VALID_ASPECT_RATIOS = new Set<ImageAspectRatio>(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);

export function normalizeImageParams(params: GenerateImageParams): {
  prompt: string;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityPreset;
  modelId: string;
} {
  const prompt = String(params.prompt || '').trim().slice(0, 1200);
  const aspectRatio: ImageAspectRatio = VALID_ASPECT_RATIOS.has(params.aspectRatio as ImageAspectRatio)
    ? (params.aspectRatio as ImageAspectRatio)
    : '1:1';
  const quality: ImageQualityPreset =
    params.quality === '4k' || params.quality === 'high' ? params.quality : 'standard';

  let modelId = DEFAULT_IMAGE_GENERATION_MODEL;
  if (params.model === HIGH_QUALITY_IMAGE_GENERATION_MODEL || quality === 'high' || quality === '4k') {
    modelId = HIGH_QUALITY_IMAGE_GENERATION_MODEL;
  } else if (params.model === DEFAULT_IMAGE_GENERATION_MODEL) {
    modelId = DEFAULT_IMAGE_GENERATION_MODEL;
  }

  return { prompt, aspectRatio, quality, modelId };
}

function classifyImageError(errMsg: string): { message: string; requiresPaidKey: boolean } {
  const lower = errMsg.toLowerCase();
  if (
    lower.includes('paid') ||
    lower.includes('billing') ||
    lower.includes('quota') ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('resource_exhausted') ||
    lower.includes('429')
  ) {
    return {
      message:
        'Image generation models (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3`) require a paid Gemini API key or available billing quota. Please verify billing on your GEMINI_API_KEY.',
      requiresPaidKey: true,
    };
  }
  return {
    message: errMsg || 'Image generation failed.',
    requiresPaidKey: false,
  };
}

/**
 * Generates an image using the Node.js `@google/genai` SDK (with optional Workers AI fallback).
 */
export async function generateImageNode(params: GenerateImageParams): Promise<GenerateImageOutcome> {
  const norm = normalizeImageParams(params);
  if (!norm.prompt) {
    return { ok: false, modelId: norm.modelId, mimeType: 'image/png', error: 'Image prompt cannot be empty.' };
  }

  const apiKey = (params.geminiApiKey || process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (apiKey && apiKey.length >= 20 && !/my_gemini|placeholder/i.test(apiKey)) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const imageConfig: Record<string, string> = {
        aspectRatio: norm.aspectRatio,
      };
      if (norm.modelId === HIGH_QUALITY_IMAGE_GENERATION_MODEL && norm.quality === '4k') {
        imageConfig.imageSize = '4K';
      } else if (norm.modelId === HIGH_QUALITY_IMAGE_GENERATION_MODEL && norm.quality === 'high') {
        imageConfig.imageSize = '2K';
      }

      // Per Gemini image generation guide:
      // Do NOT pass maxOutputTokens, responseMimeType, responseSchema, or ThinkingLevel to nano-banana-3.
      const resp = await ai.models.generateContent({
        model: norm.modelId,
        contents: norm.prompt,
        config: {
          responseModalities: ['IMAGE', 'TEXT'],
          imageConfig,
        },
      });

      const parts = resp?.candidates?.[0]?.content?.parts || [];
      let b64: string | null = null;
      let mimeType = 'image/png';
      let revisedText = '';

      for (const part of parts as any[]) {
        if (part?.thought) continue;
        if (part?.inlineData?.data) {
          b64 = String(part.inlineData.data);
          mimeType = String(part.inlineData.mimeType || 'image/png');
          break;
        }
        if (typeof part?.text === 'string') {
          revisedText += part.text;
        }
      }

      if (b64) {
        return {
          ok: true,
          modelId: norm.modelId,
          mimeType,
          imageDataUrl: `data:${mimeType};base64,${b64}`,
          revisedPrompt: revisedText.trim() || null,
        };
      }

      return {
        ok: false,
        modelId: norm.modelId,
        mimeType: 'image/png',
        error: revisedText.trim() || 'The image model responded without returning image bytes.',
      };
    } catch (err: any) {
      const classified = classifyImageError(err?.message || 'Gemini image request failed');
      if (!params.workersAiBinding) {
        return {
          ok: false,
          modelId: norm.modelId,
          mimeType: 'image/png',
          requiresPaidKey: classified.requiresPaidKey,
          error: classified.message,
        };
      }
    }
  }

  if (params.workersAiBinding) {
    return generateImageViaWorkersAi(params.workersAiBinding, norm.prompt);
  }

  return {
    ok: false,
    modelId: norm.modelId,
    mimeType: 'image/png',
    requiresPaidKey: true,
    error: 'GEMINI_API_KEY is not configured on the server for real image generation.',
  };
}

/**
 * Edge-safe image generation using direct Gemini REST API + optional Cloudflare Workers AI (`env.AI`) fallback.
 */
export async function generateImageEdge(params: GenerateImageParams): Promise<GenerateImageOutcome> {
  const norm = normalizeImageParams(params);
  if (!norm.prompt) {
    return { ok: false, modelId: norm.modelId, mimeType: 'image/png', error: 'Image prompt cannot be empty.' };
  }

  const apiKey = (params.geminiApiKey || '').trim().replace(/^["']|["']$/g, '');
  let geminiErr = '';
  let requiresPaidKey = false;

  if (apiKey && apiKey.length >= 20 && !/my_gemini|placeholder/i.test(apiKey)) {
    try {
      const imageConfig: Record<string, string> = { aspectRatio: norm.aspectRatio };
      if (norm.modelId === HIGH_QUALITY_IMAGE_GENERATION_MODEL && norm.quality === '4k') {
        imageConfig.imageSize = '4K';
      } else if (norm.modelId === HIGH_QUALITY_IMAGE_GENERATION_MODEL && norm.quality === 'high') {
        imageConfig.imageSize = '2K';
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(norm.modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'aistudio-build',
          },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: norm.prompt }] }],
            generationConfig: {
              responseModalities: ['IMAGE', 'TEXT'],
              imageConfig,
            },
          }),
        }
      );

      if (res.ok) {
        const data: any = await res.json();
        const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
        let b64: string | null = null;
        let mimeType = 'image/png';
        let revisedText = '';

        for (const part of parts) {
          if (part?.thought) continue;
          if (part?.inlineData?.data) {
            b64 = String(part.inlineData.data);
            mimeType = String(part.inlineData.mimeType || 'image/png');
            break;
          }
          if (typeof part?.text === 'string') {
            revisedText += part.text;
          }
        }

        if (b64) {
          return {
            ok: true,
            modelId: norm.modelId,
            mimeType,
            imageDataUrl: `data:${mimeType};base64,${b64}`,
            revisedPrompt: revisedText.trim() || null,
          };
        }
        geminiErr = revisedText.trim() || 'Model returned no image output.';
      } else {
        const bodyText = await res.text().catch(() => '');
        const c = classifyImageError(`HTTP ${res.status} ${bodyText}`);
        geminiErr = c.message;
        requiresPaidKey = c.requiresPaidKey;
      }
    } catch (err: any) {
      geminiErr = err?.message || 'Edge image request timed out.';
    }
  } else {
    geminiErr = 'GEMINI_API_KEY not configured on Cloudflare Worker.';
    requiresPaidKey = true;
  }

  if (params.workersAiBinding) {
    const wf = await generateImageViaWorkersAi(params.workersAiBinding, norm.prompt);
    if (wf.ok) return wf;
  }

  return {
    ok: false,
    modelId: norm.modelId,
    mimeType: 'image/png',
    requiresPaidKey,
    error: geminiErr || 'Image generation failed.',
  };
}

async function generateImageViaWorkersAi(
  aiBinding: { run: (model: string, input: any) => Promise<any> },
  prompt: string
): Promise<GenerateImageOutcome> {
  try {
    const out = await aiBinding.run(DEFAULT_WORKERS_AI_IMAGE_MODEL, { prompt });
    let bytes: Uint8Array | null = null;
    if (out instanceof Uint8Array) {
      bytes = out;
    } else if (out instanceof ArrayBuffer) {
      bytes = new Uint8Array(out);
    } else if (out && typeof out.getReader === 'function') {
      const resp = new Response(out);
      bytes = new Uint8Array(await resp.arrayBuffer());
    } else if (out && typeof out.image === 'string') {
      return {
        ok: true,
        modelId: DEFAULT_WORKERS_AI_IMAGE_MODEL,
        mimeType: 'image/png',
        imageDataUrl: out.image.startsWith('data:') ? out.image : `data:image/png;base64,${out.image}`,
      };
    }

    if (bytes && bytes.length > 0) {
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
      return {
        ok: true,
        modelId: DEFAULT_WORKERS_AI_IMAGE_MODEL,
        mimeType: 'image/png',
        imageDataUrl: `data:image/png;base64,${b64}`,
      };
    }
  } catch (err: any) {
    return {
      ok: false,
      modelId: DEFAULT_WORKERS_AI_IMAGE_MODEL,
      mimeType: 'image/png',
      error: err?.message || 'Cloudflare Workers AI image generation failed.',
    };
  }
  return {
    ok: false,
    modelId: DEFAULT_WORKERS_AI_IMAGE_MODEL,
    mimeType: 'image/png',
    error: 'Cloudflare Workers AI returned empty image output.',
  };
}
