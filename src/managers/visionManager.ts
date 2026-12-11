/**
 * JEE JARVIS 3.0 + 2.0 — Phase 2 & Module 3: Vision Manager
 *
 * Strictly validates image & screenshot attachments (PNG/JPEG/WEBP/GIF <= 8MB),
 * strips data URL prefixes safely, enforces vision-capable free model selection,
 * and coordinates OCR + Vision reasoning cleanly without inventing unverified image content.
 */

import { FREE_TIER_GEMINI_MODELS, DEFAULT_FREE_PRIMARY_MODEL } from '../config/modelConfig';
import type { VisionCaptureSource } from '../types';

export interface RawImageAttachment {
  data: string;
  mimeType: string;
  name?: string;
  captureSource?: VisionCaptureSource;
}

export interface PreparedImageAttachment {
  data: string;
  mimeType: string;
  name?: string;
  captureSource: VisionCaptureSource;
  approxBytes: number;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit

function validateMagicBytes(
  cleanBase64: string,
  mimeType: string
): { valid: boolean; error?: string } {
  try {
    const headLen = Math.min(cleanBase64.length, 32);
    const aligned = cleanBase64.slice(0, headLen - (headLen % 4));
    if (aligned.length < 4) return { valid: false, error: 'Image file is truncated or empty.' };

    let bytes: number[];
    if (typeof atob === 'function') {
      const bin = atob(aligned);
      bytes = Array.from({ length: bin.length }, (_, i) => bin.charCodeAt(i));
    } else if (typeof Buffer !== 'undefined') {
      bytes = Array.from(Buffer.from(aligned, 'base64'));
    } else {
      return { valid: true };
    }

    const [b0, b1, b2, b3] = bytes;
    const isPng = b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47;
    const isJpeg = b0 === 0xff && b1 === 0xd8 && b2 === 0xff;
    const isGif = b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38;
    const isWebp =
      bytes.length >= 12 &&
      b0 === 0x52 &&
      b1 === 0x49 &&
      b2 === 0x46 &&
      b3 === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;

    if (
      (mimeType === 'image/png' && !isPng) ||
      (mimeType === 'image/jpeg' && !isJpeg) ||
      (mimeType === 'image/gif' && !isGif) ||
      (mimeType === 'image/webp' && !isWebp)
    ) {
      return {
        valid: false,
        error: `Image binary header does not match declared type (${mimeType}).`,
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Could not verify image binary signature.' };
  }
}

export class VisionManager {
  static validateAndPrepareAttachment(
    attachment?: RawImageAttachment | null
  ): { ok: true; prepared: PreparedImageAttachment } | { ok: false; error: string } {
    if (!attachment || typeof attachment.data !== 'string' || !attachment.data.trim()) {
      return { ok: false, error: 'Image attachment data is missing.' };
    }

    let rawData = attachment.data.trim();
    let mimeType = (attachment.mimeType || '').trim().toLowerCase();

    const dataUrlMatch = rawData.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      mimeType = mimeType || dataUrlMatch[1].trim().toLowerCase();
      rawData = dataUrlMatch[2].trim();
    }

    if (mimeType === 'image/jpg') {
      mimeType = 'image/jpeg';
    }

    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      return {
        ok: false,
        error: `Unsupported image MIME type (${mimeType || 'unknown'}). Allowed: PNG, JPEG, WEBP, GIF.`,
      };
    }

    const cleanBase64 = rawData.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
      return { ok: false, error: 'Image payload is not valid base64 data.' };
    }

    const padding = cleanBase64.endsWith('==') ? 2 : cleanBase64.endsWith('=') ? 1 : 0;
    const approxBytes = Math.floor((cleanBase64.length * 3) / 4) - padding;
    if (approxBytes <= 0 || approxBytes > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        error: `Image size (${(approxBytes / (1024 * 1024)).toFixed(2)} MB) exceeds the 8 MB safety limit.`,
      };
    }

    const magicCheck = validateMagicBytes(cleanBase64, mimeType);
    if (!magicCheck.valid) {
      return { ok: false, error: magicCheck.error || 'Corrupted or invalid image header.' };
    }

    const captureSource: VisionCaptureSource =
      attachment.captureSource === 'screen_capture' || attachment.captureSource === 'paste'
        ? attachment.captureSource
        : 'upload';

    return {
      ok: true,
      prepared: {
        data: cleanBase64,
        mimeType,
        name: attachment.name ? String(attachment.name).slice(0, 120) : undefined,
        captureSource,
        approxBytes,
      },
    };
  }

  static validateMultipleAttachments(
    attachments?: RawImageAttachment[] | null,
    maxCount = 4
  ): { ok: true; prepared: PreparedImageAttachment[] } | { ok: false; error: string } {
    if (!Array.isArray(attachments) || attachments.length === 0) {
      return { ok: true, prepared: [] };
    }
    const prepared: PreparedImageAttachment[] = [];
    for (const raw of attachments.slice(0, maxCount)) {
      const check = this.validateAndPrepareAttachment(raw);
      if (check.ok === false) return check;
      prepared.push(check.prepared);
    }
    return { ok: true, prepared };
  }

  static toGeminiInlinePart(prepared: PreparedImageAttachment) {
    return {
      inlineData: {
        mimeType: prepared.mimeType,
        data: prepared.data,
      },
    };
  }

  static selectVisionCapableFreeModel(preferredModel?: string): string {
    const clean = (preferredModel || '').trim();
    const match = FREE_TIER_GEMINI_MODELS.find((m) => m.id === clean && m.supportsVision);
    if (match) return match.id;
    const fallback = FREE_TIER_GEMINI_MODELS.find((m) => m.supportsVision);
    return fallback?.id || DEFAULT_FREE_PRIMARY_MODEL;
  }

  static requiresScreenCaptureAuthorization(prompt: string, hasAttachedFrame: boolean): boolean {
    if (hasAttachedFrame) return false;
    return /\b(what(?:'s|\s+is)\s+on\s+my\s+screen|explain\s+what(?:'s|\s+is)\s+happening\s+on\s+my\s+screen|analyze\s+my\s+screen|read\s+my\s+screen|see\s+my\s+screen|look\s+at\s+my\s+screen|screen\s*shot\s+my\s+screen|capture\s+my\s+screen|fix\s+this\s+error\s+on\s+my\s+screen)\b/i.test(
      prompt
    );
  }
}
