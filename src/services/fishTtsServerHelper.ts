import {
  DEFAULT_FISH_VOICE_ID,
  REMOVED_LEGACY_FISH_VOICE_IDS,
  normalizeFishVoiceId,
} from '../config/voiceConfig';

export const VALID_FISH_MODELS = new Set<string>([
  's3-pro',
  's3-pro-free',
  's2.1-pro',
  's2.1-pro-free',
  's2-pro',
  's2-standard',
  's1',
  'speech-1.6',
  'speech-1.5',
  'drama-3',
]);

export function normalizeFishModel(raw?: string | null): string {
  const cleaned = (raw || '').trim().toLowerCase();
  if (VALID_FISH_MODELS.has(cleaned)) {
    return cleaned === 's2-standard' ? 's2-pro' : cleaned;
  }
  return 's2-pro';
}

export function hasValidFishApiKey(rawKey?: string | null): boolean {
  const key = (rawKey || '').trim();
  return Boolean(key && key.length > 8 && !key.includes('MY_FISH_API_KEY'));
}

export type VoiceValidationResult =
  | { ok: true; voiceId: string; wasExplicit: boolean }
  | { ok: false; status: 400; error: 'INVALID_FISH_VOICE_ID'; message: string };

/**
 * Resolves the target Fish Audio `reference_id` strictly without silent substitution:
 * - If caller supplied a `voiceId` value, it MUST normalize cleanly and NOT be a legacy/removed ID;
 *   invalid inputs return 400 rather than falling back to default voice.
 * - Only when no `voiceId` is supplied does the server fall back to configured default.
 */
export function validateAndResolveFishVoiceId(
  requestedVoiceId: unknown,
  envFallbackVoiceId?: string | null
): VoiceValidationResult {
  const hasExplicitField =
    requestedVoiceId !== undefined &&
    requestedVoiceId !== null &&
    String(requestedVoiceId).trim() !== '';

  if (hasExplicitField) {
    const rawStr = String(requestedVoiceId).trim();
    const normalized = normalizeFishVoiceId(rawStr);
    if (!normalized || normalized.length < 8 || REMOVED_LEGACY_FISH_VOICE_IDS.has(normalized)) {
      return {
        ok: false,
        status: 400,
        error: 'INVALID_FISH_VOICE_ID',
        message: 'Requested Fish Audio voiceId is invalid or unsupported. Select a valid voice profile.',
      };
    }
    return { ok: true, voiceId: normalized, wasExplicit: true };
  }

  const normalizedEnv = normalizeFishVoiceId(envFallbackVoiceId);
  const safeEnv = normalizedEnv && !REMOVED_LEGACY_FISH_VOICE_IDS.has(normalizedEnv) ? normalizedEnv : '';
  return {
    ok: true,
    voiceId: safeEnv || DEFAULT_FISH_VOICE_ID,
    wasExplicit: false,
  };
}

export function buildFishTtsCacheKey(params: {
  voiceId: string;
  model: string;
  format: 'mp3' | 'wav';
  text: string;
}): string {
  return `${params.model}::${params.voiceId}::${params.format}::${params.text}`;
}

export function prepareFishTtsPayload(
  text: string,
  voiceId: string,
  format: 'mp3' | 'wav' = 'mp3'
): Record<string, unknown> {
  return {
    text,
    reference_id: voiceId,
    format,
    mp3_bitrate: 192,
    chunk_length: 250,
    latency: 'normal',
    normalize: true,
  };
}
