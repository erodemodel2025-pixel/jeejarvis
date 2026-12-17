/**
 * JEE JARVIS — SYSTEM 3: SEE WHAT I SEE (Explicit Visual & Screen Intelligence)
 *
 * Strictly consent-first:
 * - Processes ONLY images/screenshots/documents explicitly captured or uploaded by the user
 * - Combines VisionManager binary validation + real OCR extraction (Tesseract/Gemini Vision)
 * - Explicitly separates observedFacts vs uncertainInterpretations vs detectedErrors vs recommendedNextSteps
 * - Cross-references linked Project Continuity workspace if provided
 * - Never fabricates unshared screen contents or UI controls outside the shared frame
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { DEFAULT_FREE_FALLBACK_MODEL, DEFAULT_FREE_PRIMARY_MODEL } from '../config/modelConfig';
import { VisionManager } from '../managers/visionManager';
import { runRealOcrExtraction } from '../vision/ocrEngine';
import type { VisionCaptureSource, VisualInspectionReport } from '../types';
import { ProjectContinuityEngine } from './projectContinuityEngine';

const ERROR_LINE_REGEX = /(error|exception|failed|undefined|typeerror|syntaxerror|referenceerror|404|500|traceback|enoent|econnrefused|warning)/i;

function extractErrorLines(ocrText: string): string[] {
  if (!ocrText.trim()) return [];
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 3 && ERROR_LINE_REGEX.test(l));
  return Array.from(new Set(lines)).slice(0, 8);
}

async function runGeminiStructuredVision(params: {
  data: string;
  mimeType: string;
  prompt: string;
  ocrText: string;
  projectSummary?: string;
}): Promise<{
  observedFacts: string[];
  uncertainInterpretations: string[];
  recommendedNextSteps: string[];
  summary: string;
} | null> {
  const key = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!key || key.length < 20 || /my_gemini|placeholder/i.test(key)) {
    return null;
  }

  const client = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const instruction = [
    'You are inspecting ONLY the single image explicitly shared by the user.',
    'Do NOT claim visibility into any window, tab, or screen area outside this image.',
    'Respond strictly as compact JSON with keys:',
    '{"observedFacts": string[], "uncertainInterpretations": string[], "recommendedNextSteps": string[], "summary": string}',
    params.ocrText ? `Verbatim OCR extracted from image:\n${params.ocrText.slice(0, 2000)}` : 'OCR text: none extracted.',
    params.projectSummary ? `Active project context:\n${params.projectSummary.slice(0, 800)}` : '',
    `User question: ${params.prompt || 'Explain what is visible and diagnose any errors or next steps.'}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  for (const model of [DEFAULT_FREE_PRIMARY_MODEL, DEFAULT_FREE_FALLBACK_MODEL]) {
    try {
      const resp = await Promise.race([
        client.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: params.mimeType, data: params.data } },
                { text: instruction },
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
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Vision analysis timeout')), 10000)),
      ]);

      const raw = (resp?.text || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        observedFacts: Array.isArray(parsed.observedFacts) ? parsed.observedFacts.map(String).slice(0, 8) : [],
        uncertainInterpretations: Array.isArray(parsed.uncertainInterpretations)
          ? parsed.uncertainInterpretations.map(String).slice(0, 6)
          : [],
        recommendedNextSteps: Array.isArray(parsed.recommendedNextSteps)
          ? parsed.recommendedNextSteps.map(String).slice(0, 6)
          : [],
        summary: String(parsed.summary || '').trim(),
      };
    } catch {
      // try fallback
    }
  }

  return null;
}

export class UniversalVisualEngine {
  static async analyzeSharedVisual(input: {
    imageBase64: string;
    mimeType: string;
    captureSource?: VisionCaptureSource;
    prompt?: string;
    userId?: string;
    projectId?: string | null;
    saveToProject?: boolean;
    fileName?: string;
  }): Promise<VisualInspectionReport> {
    const uid = String(input.userId || 'default');
    const source: VisionCaptureSource =
      input.captureSource === 'screen_capture' || input.captureSource === 'paste' || input.captureSource === 'camera'
        ? input.captureSource
        : 'upload';

    const validation = VisionManager.validateAndPrepareAttachment({
      data: input.imageBase64,
      mimeType: input.mimeType || 'image/png',
      captureSource: source,
      name: input.fileName,
    });

    if (validation.ok === false) {
      return {
        ok: false,
        captureSource: source,
        observedFacts: [],
        uncertainInterpretations: [],
        detectedErrors: [validation.error],
        extractedText: null,
        ocrEngineUsed: 'none',
        recommendedNextSteps: ['Attach or capture a valid PNG, JPEG, WEBP, or GIF image under 8 MB.'],
        matchedProjectId: input.projectId || null,
        matchedProjectName: null,
        analysisSummary: validation.error,
        limitations: 'Validation failed before inspecting image.',
      };
    }

    const prepared = validation.prepared;
    const project = input.projectId ? ProjectContinuityEngine.getProject(input.projectId, uid) : null;

    // 1. Run real OCR extraction (companion Tesseract -> host Tesseract CLI -> Gemini Vision OCR)
    const ocrResult = await runRealOcrExtraction(prepared);
    const extractedText = ocrResult.ok && ocrResult.text ? ocrResult.text : null;
    const detectedErrors = extractedText ? extractErrorLines(extractedText) : [];

    // 2. Attempt structured multimodal Vision inspection if Gemini key is configured
    const visionStructured = await runGeminiStructuredVision({
      data: prepared.data,
      mimeType: prepared.mimeType,
      prompt: input.prompt || 'Inspect this shared visual and highlight observable details or errors.',
      ocrText: extractedText || '',
      projectSummary: project ? ProjectContinuityEngine.buildProjectContextPrompt(project) : '',
    });

    const observedFacts: string[] = [];
    if (visionStructured?.observedFacts?.length) {
      observedFacts.push(...visionStructured.observedFacts);
    } else {
      observedFacts.push(
        `Shared visual validated (${prepared.mimeType}, ${(prepared.approxBytes / 1024).toFixed(1)} KB, source: ${source}).`
      );
      if (extractedText) {
        observedFacts.push(`OCR (${ocrResult.engine}) extracted ${extractedText.length} characters of readable text.`);
      } else {
        observedFacts.push('No readable text extracted by local OCR engines from the supplied frame.');
      }
    }

    // Cross-reference known problems in linked project
    const uncertainInterpretations: string[] = [...(visionStructured?.uncertainInterpretations || [])];
    if (project) {
      const matchingBugs = project.knownProblems.filter((prob) => {
        const token = prob.toLowerCase().split(/\s+/)[0] || '';
        return token.length >= 3 && (extractedText || '').toLowerCase().includes(token);
      });
      if (matchingBugs.length > 0) {
        observedFacts.push(`Cross-referenced active bug(s) in project "${project.name}": ${matchingBugs.join(', ')}`);
      }
      if (!visionStructured) {
        uncertainInterpretations.push(
          `Visual correlation with project "${project.name}" relies on OCR text matching because multimodal vision API is currently offline/unconfigured.`
        );
      }
    } else if (!visionStructured) {
      uncertainInterpretations.push(
        'Layout and non-text UI elements were not interpreted semantically because multimodal vision API (GEMINI_API_KEY) is not active.'
      );
    }

    const recommendedNextSteps: string[] = [...(visionStructured?.recommendedNextSteps || [])];
    if (detectedErrors.length > 0 && recommendedNextSteps.length === 0) {
      recommendedNextSteps.push(`Inspect highlighted error line: "${detectedErrors[0].slice(0, 120)}"`);
      recommendedNextSteps.push('Share surrounding source snippet or open Mission Control Debugging Agent if a multi-file fix is needed.');
    } else if (recommendedNextSteps.length === 0) {
      recommendedNextSteps.push('Confirm whether this visual should be attached to an active Project Continuity workspace.');
    }

    const analysisSummary =
      visionStructured?.summary ||
      (extractedText
        ? `Inspected explicit ${source} capture (${prepared.mimeType}). Extracted ${detectedErrors.length} error indicator(s) and ${extractedText.split(/\s+/).length} word(s) via ${ocrResult.engine}.`
        : `Validated explicit ${source} capture (${prepared.mimeType}, ${(prepared.approxBytes / 1024).toFixed(1)} KB). ${ocrResult.error || 'No readable text found.'}`);

    // Explicitly save only if requested by the user AND project exists
    if (input.saveToProject && project) {
      ProjectContinuityEngine.attachFileOrVisual({
        projectId: project.id,
        userId: uid,
        name: prepared.name || `visual-${source}-${Date.now()}.png`,
        fileType: 'visual_capture',
        summary: analysisSummary.slice(0, 400),
        sourceRef: source,
      });
      ProjectContinuityEngine.addMemory({
        projectId: project.id,
        userId: uid,
        category: 'visual_ref',
        title: `Visual Inspection (${source})`,
        content: detectedErrors.length
          ? `${analysisSummary} | Errors: ${detectedErrors.slice(0, 3).join('; ')}`
          : analysisSummary,
        origin: 'see_what_i_see',
        confirmedByUser: true,
      });
    }

    return {
      ok: true,
      captureSource: source,
      observedFacts,
      uncertainInterpretations,
      detectedErrors,
      extractedText,
      ocrEngineUsed: ocrResult.engine,
      recommendedNextSteps,
      matchedProjectId: project?.id || null,
      matchedProjectName: project?.name || null,
      analysisSummary,
      limitations:
        'Only inspects the single frame explicitly shared by the user. Unshared windows, tabs, and background desktop state remain completely invisible.',
    };
  }
}
