/**
 * J.A.R.V.I.S. — Vector Embedding Service
 *
 * Uses Gemini `gemini-embedding-2` via `@google/genai` when `GEMINI_API_KEY` is configured,
 * with a deterministic 64-dimensional hashed semantic-token vector fallback when offline or unkeyed.
 */

import { GoogleGenAI } from '@google/genai';
import { DEFAULT_EMBEDDING_MODEL } from '../config/modelConfig';

const FALLBACK_DIM = 64;

function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const mag = Math.sqrt(sumSq);
  if (!mag || !Number.isFinite(mag)) return vec;
  return vec.map((v) => Number((v / mag).toFixed(6)));
}

function fnv1aHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic local 64-d hashed bag-of-words + character-trigram vector.
 * Allows hybrid cosine similarity search even offline or without API keys.
 */
export function computeLocalSemanticVector(text: string): number[] {
  const vec = new Array<number>(FALLBACK_DIM).fill(0);
  const clean = (text || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f\u0b80-\u0bff\s]/g, ' ').trim();
  if (!clean) return vec;

  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);
  for (const tok of tokens) {
    const idx = fnv1aHash(`w:${tok}`) % FALLBACK_DIM;
    const sign = (fnv1aHash(`s:${tok}`) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * (1 + Math.min(2, tok.length / 8));

    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i++) {
        const tri = tok.slice(i, i + 3);
        const tidx = fnv1aHash(`t:${tri}`) % FALLBACK_DIM;
        vec[tidx] += 0.35;
      }
    }
  }
  return normalizeVector(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (!magA || !magB) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export class EmbeddingService {
  private static getApiKey(): string | null {
    const raw = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    if (!raw || raw.length < 20 || /my_gemini|placeholder|your_/i.test(raw)) return null;
    return raw;
  }

  static async embedTexts(texts: string[]): Promise<{
    vectors: number[][];
    modelUsed: string;
    usedRemoteGemini: boolean;
  }> {
    const cleaned = texts.map((t) => String(t || '').trim().slice(0, 3500));
    if (cleaned.length === 0) {
      return { vectors: [], modelUsed: 'none', usedRemoteGemini: false };
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      return {
        vectors: cleaned.map((t) => computeLocalSemanticVector(t)),
        modelUsed: 'local-tfidf-hash-64',
        usedRemoteGemini: false,
      };
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const resp = await Promise.race([
        ai.models.embedContent({
          model: DEFAULT_EMBEDDING_MODEL,
          contents: cleaned,
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Embedding timeout')), 8000)),
      ]);
      const embeddings = (resp as any)?.embeddings;
      if (Array.isArray(embeddings) && embeddings.length === cleaned.length) {
        const vectors = embeddings.map((e: any, idx: number) =>
          Array.isArray(e?.values) && e.values.length > 0
            ? e.values.map(Number)
            : computeLocalSemanticVector(cleaned[idx])
        );
        return {
          vectors,
          modelUsed: DEFAULT_EMBEDDING_MODEL,
          usedRemoteGemini: true,
        };
      }
    } catch {
      // Fallback transparently to deterministic local semantic vector
    }

    return {
      vectors: cleaned.map((t) => computeLocalSemanticVector(t)),
      modelUsed: 'local-tfidf-hash-64',
      usedRemoteGemini: false,
    };
  }

  static async embedSingle(text: string): Promise<{ vector: number[]; modelUsed: string; usedRemoteGemini: boolean }> {
    const res = await this.embedTexts([text]);
    return {
      vector: res.vectors[0] || computeLocalSemanticVector(text),
      modelUsed: res.modelUsed,
      usedRemoteGemini: res.usedRemoteGemini,
    };
  }
}
