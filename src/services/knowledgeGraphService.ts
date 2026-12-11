import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { KnowledgeGraphEdge, KnowledgeGraphNode, KnowledgeNodeType } from '../types';

function slugifyId(prefix: string, raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `${prefix}_${clean || 'item'}`;
}

function extractKeywords(text: string): string[] {
  const stop = new Set([
    'about', 'after', 'again', 'being', 'between', 'could', 'every', 'first', 'found', 'great',
    'their', 'there', 'these', 'those', 'through', 'under', 'using', 'where', 'which', 'while',
    'would', 'summary', 'notes', 'study', 'guide',
  ]);
  const counts = new Map<string, number>();
  const words = (text || '').toLowerCase().match(/[a-z][a-z0-9_-]{3,24}/g) || [];
  for (const w of words) {
    if (stop.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([w]) => w);
}

export class KnowledgeGraphService {
  /**
   * Rebuilds the user's semantic knowledge graph from real persisted SQLite records:
   * indexed KB documents, research sessions, JEE chapters, and autonomous tasks.
   */
  static rebuildGraphFromSystem(userId: string = 'default'): {
    nodes: KnowledgeGraphNode[];
    edges: KnowledgeGraphEdge[];
  } {
    const db = getJarvisDatabase();
    const nodesMap = new Map<string, Omit<KnowledgeGraphNode, 'userId' | 'updatedAt'>>();
    const edgesMap = new Map<string, Omit<KnowledgeGraphEdge, 'userId' | 'updatedAt'>>();

    const addNode = (node: Omit<KnowledgeGraphNode, 'userId' | 'updatedAt'>) => {
      if (!nodesMap.has(node.id)) {
        nodesMap.set(node.id, node);
      } else {
        const cur = nodesMap.get(node.id)!;
        cur.weight = Number((cur.weight + 0.5).toFixed(2));
      }
    };

    const addEdge = (fromNodeId: string, toNodeId: string, relation: string, weight = 1) => {
      if (fromNodeId === toNodeId) return;
      const eid = `${fromNodeId}__${relation}__${toNodeId}`.slice(0, 118);
      if (!edgesMap.has(eid)) {
        edgesMap.set(eid, { id: eid, fromNodeId, toNodeId, relation, weight });
      }
    };

    // 1. Knowledge Base Documents + extracted concept topics
    const docs = db.listKbDocuments(userId);
    for (const d of docs.slice(0, 20)) {
      const docNodeId = `doc_${d.id}`.slice(0, 80);
      addNode({
        id: docNodeId,
        nodeType: 'document',
        label: d.title.slice(0, 70),
        summary: `${d.format.toUpperCase()} · ${d.wordCount} words · ${d.chunkCount} chunks`,
        weight: 3,
        metadata: { fileName: d.fileName, format: d.format },
      });
      const kws = extractKeywords(`${d.title} ${d.summary || ''}`);
      for (const kw of kws.slice(0, 3)) {
        const topicId = slugifyId('concept', kw);
        addNode({
          id: topicId,
          nodeType: 'concept',
          label: kw,
          summary: `Shared concept from "${d.title}"`,
          weight: 1.5,
          metadata: {},
        });
        addEdge(docNodeId, topicId, 'covers_concept', 1.2);
      }
    }

    // 2. Research Sessions + concept links
    const researchList = db.listResearchSessions(userId, 15);
    for (const r of researchList) {
      const resId = `res_${r.id}`.slice(0, 80);
      addNode({
        id: resId,
        nodeType: 'research',
        label: r.query.slice(0, 70),
        summary: `${r.verificationStatus} · ${r.sources.length} source(s)`,
        weight: 2.5,
        metadata: { status: r.verificationStatus, sourcesCount: r.sources.length },
      });
      for (const kw of extractKeywords(`${r.query} ${r.consensusSummary}`).slice(0, 3)) {
        const topicId = slugifyId('concept', kw);
        addNode({
          id: topicId,
          nodeType: 'concept',
          label: kw,
          summary: `Topic explored in "${r.query.slice(0, 50)}"`,
          weight: 1.5,
          metadata: {},
        });
        addEdge(resId, topicId, 'researched_topic', 1.1);
      }
    }

    // 3. JEE Chapter Performance Nodes
    const jee = db.getJeeAnalytics();
    for (const ch of (jee.chapterStats || []).slice(0, 12)) {
      const subjId = slugifyId('topic', ch.subject);
      addNode({
        id: subjId,
        nodeType: 'topic',
        label: ch.subject,
        summary: 'STEM Subject Domain',
        weight: 3.5,
        metadata: { subject: ch.subject },
      });
      const chapId = slugifyId('jee', `${ch.subject}_${ch.chapter}`);
      addNode({
        id: chapId,
        nodeType: 'jee_chapter',
        label: ch.chapter,
        summary: `${ch.accuracyPct}% accuracy across ${ch.attempted} attempt(s)`,
        weight: ch.accuracyPct < 60 ? 2.8 : 2,
        metadata: { subject: ch.subject, accuracyPct: ch.accuracyPct, attempted: ch.attempted },
      });
      addEdge(subjId, chapId, ch.accuracyPct < 60 ? 'needs_revision' : 'mastering', 1.4);
    }

    // 4. Autonomous Tasks
    const tasks = db.listAutonomousTasks(undefined, 12);
    for (const t of tasks) {
      const tid = `task_${t.id}`.slice(0, 80);
      addNode({
        id: tid,
        nodeType: 'task',
        label: t.goal.slice(0, 68),
        summary: `Autonomous Task · ${t.status}`,
        weight: t.status === 'running' || t.status === 'awaiting_confirmation' ? 3 : 1.5,
        metadata: { status: t.status, steps: t.steps.length },
      });
      for (const kw of extractKeywords(t.goal).slice(0, 2)) {
        const topicId = slugifyId('concept', kw);
        addNode({
          id: topicId,
          nodeType: 'concept',
          label: kw,
          summary: 'Task Concept Link',
          weight: 1.2,
          metadata: {},
        });
        addEdge(tid, topicId, 'targets_topic', 1);
      }
    }

    db.replaceKnowledgeGraph(
      userId,
      Array.from(nodesMap.values()),
      Array.from(edgesMap.values())
    );

    return db.queryKnowledgeGraph({ userId });
  }

  static getGraph(opts?: { userId?: string; nodeType?: KnowledgeNodeType; query?: string }) {
    const db = getJarvisDatabase();
    let res = db.queryKnowledgeGraph(opts);
    if (res.nodes.length === 0 && !opts?.query && !opts?.nodeType) {
      res = this.rebuildGraphFromSystem(opts?.userId || 'default');
    }
    return res;
  }
}
