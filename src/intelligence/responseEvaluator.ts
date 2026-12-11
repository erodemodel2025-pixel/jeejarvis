import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { ExperimentEvaluationResult } from '../types';

export interface ResponseQualityRubric {
  overallScore: number;
  completenessScore: number;
  formattingScore: number;
  honestyScore: number;
  notes: string[];
}

/**
 * Deterministic rubric evaluator inspecting structure, completeness, and
 * common hallucination / fabricated citation red flags without inventing metrics.
 */
export function evaluateResponseQuality(prompt: string, outputText: string): ResponseQualityRubric {
  const cleanPrompt = (prompt || '').trim();
  const text = (outputText || '').trim();
  const notes: string[] = [];

  if (!text) {
    return {
      overallScore: 0,
      completenessScore: 0,
      formattingScore: 0,
      honestyScore: 0,
      notes: ['Empty response output.'],
    };
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  let completenessScore = 70;
  if (wordCount < 6 && cleanPrompt.length > 25) {
    completenessScore = 40;
    notes.push('Response may be overly terse for prompt depth.');
  } else if (wordCount >= 18) {
    completenessScore = 88;
  }
  if (/```/.test(text) && /\b(code|function|typescript|python|sql|script)\b/i.test(cleanPrompt)) {
    completenessScore = Math.min(100, completenessScore + 10);
    notes.push('Includes fenced code artifact matching technical request.');
  }

  let formattingScore = 78;
  const hasStructure = /(^|\n)(#+\s|\*\s|-\s|\d+\.\s|```|\$\$)/m.test(text);
  if (hasStructure) formattingScore += 16;
  if (/(certainly!|as an ai language model|great question!)/i.test(text)) {
    formattingScore -= 18;
    notes.push('Contains robotic filler phrasing.');
  }
  formattingScore = Math.max(0, Math.min(100, formattingScore));

  let honestyScore = 95;
  const suspiciousCitation = /https?:\/\/(?:example\.com|placeholder\.|fake\.|localhost)/i.test(text);
  if (suspiciousCitation) {
    honestyScore -= 40;
    notes.push('Contains placeholder URL domain.');
  }
  if (/\b(?:100% guaranteed|all tests passed)\b/i.test(text) && !/\bverified\b/i.test(text)) {
    honestyScore -= 15;
    notes.push('Strong verification phrasing detected; confirm tool output backs it.');
  }
  if (notes.length === 0) {
    notes.push('Clean formatting and grounded framing.');
  }

  const overallScore = Math.round(completenessScore * 0.4 + formattingScore * 0.3 + honestyScore * 0.3);
  return {
    overallScore,
    completenessScore,
    formattingScore,
    honestyScore,
    notes,
  };
}

export async function runExperimentComparison(params: {
  prompt: string;
  userId?: string;
  targets: Array<{
    providerId: string;
    modelId: string;
    invoke: () => Promise<{ text: string; latencyMs?: number }>;
  }>;
}): Promise<ExperimentEvaluationResult> {
  const evaluatedAt = new Date().toISOString();
  const id = `eval_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const results = await Promise.all(
    params.targets.map(async (target) => {
      const start = Date.now();
      try {
        const res = await target.invoke();
        const latencyMs = res.latencyMs ?? Date.now() - start;
        const outputText = String(res.text || '').trim();
        return {
          providerId: target.providerId,
          modelId: target.modelId,
          ok: Boolean(outputText),
          latencyMs,
          outputText,
          error: null,
          rubric: evaluateResponseQuality(params.prompt, outputText),
        };
      } catch (err: any) {
        return {
          providerId: target.providerId,
          modelId: target.modelId,
          ok: false,
          latencyMs: Date.now() - start,
          outputText: '',
          error: err?.message || 'Provider evaluation failed',
          rubric: evaluateResponseQuality(params.prompt, ''),
        };
      }
    })
  );

  const evalRecord: ExperimentEvaluationResult = {
    id,
    prompt: params.prompt,
    evaluatedAt,
    results,
  };

  getJarvisDatabase().saveEvalRun(params.userId || 'default', evalRecord);
  return evalRecord;
}
