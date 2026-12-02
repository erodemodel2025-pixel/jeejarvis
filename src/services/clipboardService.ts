/**
 * JEE JARVIS — Permission-Gated On-Demand Clipboard Assistant
 *
 * Security & Privacy Rules:
 * - Strictly ON-DEMAND on explicit user command ("read my clipboard", "summarize my clipboard", etc.)
 * - ZERO background clipboard polling or passive sniffing
 * - Client-side sensitive content scanner (OTP, passwords, API keys, JWTs, payment cards)
 *   so users are warned and asked for explicit confirmation before anything is sent to an AI model.
 */

export interface SensitiveScanResult {
  isSensitive: boolean;
  reasons: string[];
}

export function scanSensitiveClipboardContent(text: string): SensitiveScanResult {
  if (!text) return { isSensitive: false, reasons: [] };
  const reasons: string[] = [];

  if (/\bAIza[0-9A-Za-z\-_]{20,}\b|\b(?:sk|gsk|xai|ghp|glpat)-[A-Za-z0-9\-_]{16,}\b/i.test(text)) {
    reasons.push('API key or personal access token pattern');
  }
  if (/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/.test(text)) {
    reasons.push('JWT / OAuth bearer token');
  }
  if (/\b(?:password|passcode|pin|secret|private[_\s-]?key|cvv)\s*[:=]\s*\S+/i.test(text) || /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(text)) {
    reasons.push('password, private key, or credential');
  }
  if (/\b(?:otp|verification\s+code|one[-\s]?time\s+(?:password|code))\b.*\b\d{4,8}\b|\b\d{4,8}\b.*\b(?:otp|verification\s+code)\b/i.test(text)) {
    reasons.push('one-time verification code (OTP)');
  }
  if (/\b(?:\d[ -]*?){13,19}\b/.test(text.replace(/https?:\/\/\S+/g, ''))) {
    reasons.push('card-like 13-19 digit sequence');
  }

  return {
    isSensitive: reasons.length > 0,
    reasons,
  };
}

export async function readClipboardOnCommand(): Promise<{ ok: boolean; text?: string; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
    return {
      ok: false,
      error: 'Browser clipboard read access is unavailable in this environment or browser context.',
    };
  }
  try {
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      return { ok: false, error: 'Your clipboard appears to be empty.' };
    }
    return { ok: true, text };
  } catch (err: any) {
    const msg = err?.name === 'NotAllowedError'
      ? 'Clipboard permission was denied by your browser. Please allow clipboard access when prompted or paste the text directly into the input box.'
      : err?.message || 'Unable to read clipboard content.';
    return { ok: false, error: msg };
  }
}

export async function writeClipboardOnCommand(text: string): Promise<{ ok: boolean; error?: string }> {
  if (!text) return { ok: false, error: 'Nothing provided to copy to clipboard.' };
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    return { ok: false, error: 'Browser clipboard write access is unavailable.' };
  }
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'NotAllowedError'
        ? 'Clipboard write permission was denied by your browser.'
        : err?.message || 'Unable to copy text to clipboard.',
    };
  }
}
