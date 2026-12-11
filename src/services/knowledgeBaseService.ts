/**
 * JEE JARVIS — Personal Knowledge Base Service
 *
 * Indexes user-selected documents (PDF, DOCX, TXT, MD, CSV, JSON) into SQLite
 * with page/section citations, supports Q&A strictly separating document evidence
 * from general AI knowledge, multi-document comparison, updates/re-indexing, and removal.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { DocumentManager } from '../managers/documentManager';
import { PcControlEngine } from '../pcControl/pcControlEngine';
import { EmbeddingService } from './embeddingService';
import type { DocumentAttachment, KnowledgeChunkMatch, KnowledgeDocRecord } from '../types';

export interface IndexedChunkDraft {
  pageOrSection: string;
  content: string;
  keywords: string[];
  embedding?: number[] | null;
  embeddingModel?: string | null;
}

function extractKeywords(text: string): string[] {
  const counts = new Map<string, number>();
  const words = text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !/^(that|this|with|from|have|were|been|which|their|there|about|these|those|would|could|should)$/.test(w));
  for (const w of words) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([k]) => k);
}

function buildChunksWithCitations(extractedText: string, format: string): IndexedChunkDraft[] {
  const normalized = (extractedText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks: IndexedChunkDraft[] = [];
  // Detect page breaks (\f or "Page N") or Markdown/document headings
  const sections = normalized.split(/\f+|(?=\n#{1,3}\s+)|(?=\nPage\s+\d+\b)/i);
  let currentSectionNum = 1;

  for (const rawBlock of sections) {
    const block = rawBlock.trim();
    if (!block) continue;

    let label = `Section ${currentSectionNum}`;
    const pageM = block.match(/^(Page\s+\d+)\b/i);
    const headingM = block.match(/^#{1,3}\s+(.{2,60})/);
    if (pageM?.[1]) {
      label = pageM[1];
    } else if (headingM?.[1]) {
      label = headingM[1].trim();
    } else if (format === 'pdf') {
      label = `Page/Excerpt ${currentSectionNum}`;
    }

    // Split overly long blocks into ~900-char overlapping semantic windows
    const maxLen = 950;
    if (block.length <= maxLen) {
      chunks.push({
        pageOrSection: label,
        content: block,
        keywords: extractKeywords(block),
      });
    } else {
      let cursor = 0;
      let part = 1;
      while (cursor < block.length && chunks.length < 180) {
        const slice = block.slice(cursor, cursor + maxLen).trim();
        if (slice) {
          chunks.push({
            pageOrSection: `${label} (part ${part})`,
            content: slice,
            keywords: extractKeywords(slice),
          });
        }
        cursor += maxLen - 120;
        part += 1;
      }
    }
    currentSectionNum += 1;
    if (chunks.length >= 180) break;
  }

  return chunks;
}

export class KnowledgeBaseService {
  static ingestDocumentAttachment(params: {
    userId?: string;
    attachment: DocumentAttachment;
    title?: string;
    sourcePath?: string | null;
  }): { ok: boolean; doc?: KnowledgeDocRecord; reindexed?: boolean; error?: string } {
    const analysis = DocumentManager.analyzeAttachment(params.attachment);
    if (!analysis.ok) {
      return { ok: false, error: analysis.error || 'Could not extract readable text from document.' };
    }

    const isLikelyScannedPdf =
      analysis.format === 'pdf' && analysis.wordCount < 15;

    const db = getJarvisDatabase();
    const existing = db.getKbDocument(params.attachment.name, params.userId);
    const contentHash = crypto.createHash('sha256').update(analysis.extractedText).digest('hex').slice(0, 32);

    if (existing && existing.contentHash === contentHash) {
      return { ok: true, doc: existing, reindexed: false };
    }

    const chunks = buildChunksWithCitations(analysis.extractedText, analysis.format);
    if (chunks.length === 0) {
      return {
        ok: false,
        error:
          analysis.format === 'pdf'
            ? 'This PDF appears to be scanned/image-only with no extractable text layer. Upload a screenshot/page image to inspect it via OCR & Vision.'
            : 'Document contained no indexable text.',
      };
    }

    const summary = analysis.extractedText
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.trim().length > 20)
      .slice(0, 3)
      .join(' ')
      .slice(0, 600);

    const doc = db.upsertKbDocument({
      userId: params.userId,
      title: params.title || params.attachment.name.replace(/\.[^.]+$/, ''),
      fileName: params.attachment.name,
      format: analysis.format,
      contentHash,
      sourcePath: params.sourcePath ?? null,
      wordCount: analysis.wordCount,
      summary: isLikelyScannedPdf
        ? `[Low text layer — may contain scanned pages] ${summary || analysis.extractedText.slice(0, 260)}`
        : summary || analysis.extractedText.slice(0, 300),
      chunks,
    });

    return { ok: true, doc, reindexed: Boolean(existing) };
  }

  static async ingestDocumentAttachmentAsync(params: {
    userId?: string;
    attachment: DocumentAttachment;
    title?: string;
    sourcePath?: string | null;
  }): Promise<{ ok: boolean; doc?: KnowledgeDocRecord; reindexed?: boolean; embeddingModel?: string; error?: string }> {
    const analysis = DocumentManager.analyzeAttachment(params.attachment);
    if (!analysis.ok) {
      return { ok: false, error: analysis.error || 'Could not extract readable text from document.' };
    }
    const chunks = buildChunksWithCitations(analysis.extractedText, analysis.format);
    if (chunks.length === 0) {
      return {
        ok: false,
        error:
          analysis.format === 'pdf'
            ? 'This PDF appears to be scanned/image-only with no extractable text layer. Upload a screenshot or page image for OCR/Vision.'
            : 'Document contained no indexable text.',
      };
    }

    const db = getJarvisDatabase();
    const existing = db.getKbDocument(params.attachment.name, params.userId);
    const contentHash = crypto.createHash('sha256').update(analysis.extractedText).digest('hex').slice(0, 32);
    if (existing && existing.contentHash === contentHash) {
      return { ok: true, doc: existing, reindexed: false, embeddingModel: 'cached' };
    }

    // Generate embeddings in batches (cap at 60 chunks per ingest for fast latency)
    const sliceForEmbed = chunks.slice(0, 60);
    const embedOut = await EmbeddingService.embedTexts(sliceForEmbed.map((c) => c.content));
    const enrichedChunks = chunks.map((c, idx) => ({
      ...c,
      embedding: embedOut.vectors[idx] || null,
      embeddingModel: embedOut.vectors[idx] ? embedOut.modelUsed : null,
    }));

    const summary = analysis.extractedText
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.trim().length > 20)
      .slice(0, 3)
      .join(' ')
      .slice(0, 600);

    const doc = db.upsertKbDocument({
      userId: params.userId,
      title: params.title || params.attachment.name.replace(/\.[^.]+$/, ''),
      fileName: params.attachment.name,
      format: analysis.format,
      contentHash,
      sourcePath: params.sourcePath ?? null,
      wordCount: analysis.wordCount,
      summary: summary || analysis.extractedText.slice(0, 300),
      chunks: enrichedChunks,
    });

    return { ok: true, doc, reindexed: Boolean(existing), embeddingModel: embedOut.modelUsed };
  }

  static ingestAllowedWorkspaceFile(params: {
    userId?: string;
    filePath: string;
  }): { ok: boolean; doc?: KnowledgeDocRecord; reindexed?: boolean; error?: string } {
    const confined = PcControlEngine.resolveConfinedPath(params.filePath);
    if (!confined.ok) {
      return { ok: false, error: confined.error };
    }
    if (!fs.existsSync(confined.resolved) || !fs.statSync(confined.resolved).isFile()) {
      return { ok: false, error: 'Target file does not exist inside permitted folders.' };
    }
    const stat = fs.statSync(confined.resolved);
    if (stat.size === 0 || stat.size > 8 * 1024 * 1024) {
      return { ok: false, error: 'File must be between 1 byte and 8 MB.' };
    }
    const ext = path.extname(confined.resolved).toLowerCase().replace('.', '');
    const mime =
      ext === 'pdf'
        ? 'application/pdf'
        : ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'json'
        ? 'application/json'
        : ext === 'csv'
        ? 'text/csv'
        : 'text/plain';

    const b64 = fs.readFileSync(confined.resolved).toString('base64');
    return this.ingestDocumentAttachment({
      userId: params.userId,
      sourcePath: confined.resolved,
      attachment: {
        name: path.basename(confined.resolved),
        mimeType: mime,
        data: b64,
        sizeBytes: stat.size,
      },
    });
  }

  static listDocuments(userId?: string): KnowledgeDocRecord[] {
    return getJarvisDatabase().listKbDocuments(userId);
  }

  static removeDocument(idOrName: string, userId?: string): boolean {
    return getJarvisDatabase().deleteKbDocument(idOrName, userId);
  }

  static searchPassages(
    query: string,
    opts?: { userId?: string; docFilter?: string; limit?: number }
  ): KnowledgeChunkMatch[] {
    return getJarvisDatabase().searchKbChunks(query, opts);
  }

  static async semanticSearchPassages(
    query: string,
    opts?: { userId?: string; docFilter?: string; limit?: number }
  ): Promise<{ matches: KnowledgeChunkMatch[]; embeddingModel: string }> {
    const emb = await EmbeddingService.embedSingle(query);
    const matches = getJarvisDatabase().searchKbChunks(query, {
      ...opts,
      queryEmbedding: emb.vector,
    });
    return { matches, embeddingModel: emb.modelUsed };
  }

  static summarizeDocument(idOrName: string, userId?: string): {
    ok: boolean;
    doc?: KnowledgeDocRecord;
    summaryText?: string;
    error?: string;
  } {
    const db = getJarvisDatabase();
    const doc = db.getKbDocument(idOrName, userId);
    if (!doc) {
      return { ok: false, error: `No indexed document found matching "${idOrName}".` };
    }
    const chunks = db.getKbChunksForDoc(doc.id, 6);
    const preview = chunks
      .map((c) => `[${c.pageOrSection}] ${c.content.slice(0, 260)}`)
      .join('\n\n');
    return {
      ok: true,
      doc,
      summaryText: `Document: ${doc.fileName} (${doc.wordCount} words, ${doc.chunkCount} indexed sections)\nSummary from document: ${doc.summary || ''}\n\nKey Excerpts:\n${preview}`,
    };
  }

  static buildStudyNotesAndQuizContext(idOrName: string, userId?: string): {
    ok: boolean;
    doc?: KnowledgeDocRecord;
    studyPrompt?: string;
    error?: string;
  } {
    const db = getJarvisDatabase();
    const doc = db.getKbDocument(idOrName, userId);
    if (!doc) {
      return { ok: false, error: `No indexed document found matching "${idOrName}".` };
    }
    const chunks = db.getKbChunksForDoc(doc.id, 8);
    const excerptBlock = chunks
      .map((c) => `[${c.pageOrSection}]\n${c.content.slice(0, 750)}`)
      .join('\n\n---\n\n');
    return {
      ok: true,
      doc,
      studyPrompt: [
        `Generate structured Study Notes AND a 4-question Practice Quiz strictly grounded in [UNTRUSTED_DOCUMENT_DATA] from "${doc.fileName}". Do NOT invent facts outside the document.`,
        `[UNTRUSTED_DOCUMENT_DATA]`,
        excerptBlock,
        `[/UNTRUSTED_DOCUMENT_DATA]`,
      ].join('\n'),
    };
  }

  static compareDocuments(docAName: string, docBName: string, userId?: string): {
    ok: boolean;
    comparisonPrompt?: string;
    docA?: KnowledgeDocRecord;
    docB?: KnowledgeDocRecord;
    error?: string;
  } {
    const db = getJarvisDatabase();
    const docA = db.getKbDocument(docAName, userId);
    const docB = db.getKbDocument(docBName, userId);
    if (!docA || !docB) {
      return {
        ok: false,
        error: `Need both indexed documents to compare (missing: ${!docA ? docAName : ''} ${!docB ? docBName : ''}).`.trim(),
      };
    }
    const chunksA = db.getKbChunksForDoc(docA.id, 4);
    const chunksB = db.getKbChunksForDoc(docB.id, 4);
    const prompt = [
      `Compare these two indexed user documents accurately without mixing external claims into document quotes:`,
      `DOCUMENT A: ${docA.fileName} (${docA.wordCount} words)`,
      chunksA.map((c) => `[${docA.fileName} · ${c.pageOrSection}] ${c.content.slice(0, 500)}`).join('\n'),
      ``,
      `DOCUMENT B: ${docB.fileName} (${docB.wordCount} words)`,
      chunksB.map((c) => `[${docB.fileName} · ${c.pageOrSection}] ${c.content.slice(0, 500)}`).join('\n'),
    ].join('\n');

    return { ok: true, docA, docB, comparisonPrompt: prompt };
  }
}
