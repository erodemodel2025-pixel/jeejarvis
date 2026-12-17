/**
 * JEE JARVIS — SYSTEM 4: INFINITE PROJECT CONTINUITY ENGINE
 *
 * Persistent multi-project workspaces with categorized memory, chronological timelines,
 * attached file/visual references, cross-device sync emission, ambiguity-safe
 * natural-language project resolution ("Resume SIMPS AI", "Continue my previous project"),
 * and JSON / Markdown export & edit/delete/pause controls.
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import type {
  ProjectFileRef,
  ProjectMemoryCategory,
  ProjectMemoryRecord,
  ProjectTimelineEvent,
  ProjectWorkspaceRecord,
} from '../types';

export interface ProjectResolutionResult {
  matched: ProjectWorkspaceRecord | null;
  ambiguousCandidates: ProjectWorkspaceRecord[];
  resumeBrief: string | null;
  intent:
    | 'resume_named'
    | 'continue_previous'
    | 'query_decisions'
    | 'add_note'
    | 'none';
}

const VALID_MEMORY_CATEGORIES = new Set<ProjectMemoryCategory>([
  'identity',
  'preferences',
  'technical_decision',
  'architecture',
  'file',
  'task',
  'bug',
  'milestone',
  'pending_work',
  'dependency',
  'deployment',
  'constraint',
  'visual_ref',
]);

export class ProjectContinuityEngine {
  private static emitSync(userId: string, projectId: string, action: 'upsert' | 'delete', payload: Record<string, any> = {}) {
    try {
      const db = getJarvisDatabase();
      db.appendSyncEvent({
        userId: userId || 'default',
        entityType: 'project',
        entityId: projectId,
        action,
        payload,
      });
    } catch {
      // Non-fatal if sync_events unavailable
    }
  }

  static createProject(input: {
    userId?: string;
    name: string;
    objective?: string;
    description?: string;
    architectureSummary?: string;
    importantUrls?: string[];
    knownProblems?: string[];
    nextRecommendedAction?: string;
  }): ProjectWorkspaceRecord {
    const uid = String(input.userId || 'default');
    const cleanName = String(input.name || '').trim();
    if (!cleanName) {
      throw new Error('Project name is required.');
    }
    const db = getJarvisDatabase();
    const proj = db.createProjectWorkspace({
      userId: uid,
      name: cleanName,
      objective: input.objective || '',
      description: input.description || '',
      architectureSummary: input.architectureSummary || '',
      importantUrls: input.importantUrls || [],
      knownProblems: input.knownProblems || [],
      nextRecommendedAction: input.nextRecommendedAction || '',
    });

    if (input.objective?.trim()) {
      db.addProjectMemory({
        projectId: proj.id,
        userId: uid,
        category: 'identity',
        title: 'Primary Objective',
        content: input.objective.trim(),
        origin: 'project_creation',
        confirmedByUser: true,
      });
    }

    if (input.architectureSummary?.trim()) {
      db.addProjectMemory({
        projectId: proj.id,
        userId: uid,
        category: 'architecture',
        title: 'Initial Architecture',
        content: input.architectureSummary.trim(),
        origin: 'project_creation',
        confirmedByUser: true,
      });
    }

    const refreshed = db.getProjectWorkspace(proj.id, uid) || proj;
    this.emitSync(uid, refreshed.id, 'upsert', {
      name: refreshed.name,
      status: refreshed.status,
      updatedAt: refreshed.updatedAt,
    });
    return refreshed;
  }

  static listProjects(userId = 'default', limit = 40): ProjectWorkspaceRecord[] {
    return getJarvisDatabase().listProjectWorkspaces(userId, limit);
  }

  static getProject(projectId: string, userId = 'default'): ProjectWorkspaceRecord | null {
    if (!projectId) return null;
    return getJarvisDatabase().getProjectWorkspace(projectId, userId);
  }

  static updateProject(
    projectId: string,
    userId: string,
    patch: Partial<{
      name: string;
      objective: string;
      description: string;
      status: ProjectWorkspaceRecord['status'];
      memoryPaused: boolean;
      architectureSummary: string;
      importantUrls: string[];
      knownProblems: string[];
      nextRecommendedAction: string;
      linkedMissionIds: string[];
    }>
  ): ProjectWorkspaceRecord | null {
    const db = getJarvisDatabase();
    const prev = db.getProjectWorkspace(projectId, userId);
    if (!prev) return null;
    const updated = db.updateProjectWorkspace(projectId, userId, patch);
    if (!updated) return null;

    if (patch.memoryPaused !== undefined && patch.memoryPaused !== prev.memoryPaused) {
      db.addProjectTimelineEvent({
        projectId,
        userId,
        eventType: 'note',
        summary: patch.memoryPaused ? 'Project memory capture paused by user' : 'Project memory capture resumed by user',
      });
    } else if (patch.status && patch.status !== prev.status) {
      db.addProjectTimelineEvent({
        projectId,
        userId,
        eventType: 'note',
        summary: `Project status updated to ${patch.status}`,
      });
    }

    const finalProj = db.getProjectWorkspace(projectId, userId) || updated;
    this.emitSync(userId, projectId, 'upsert', {
      name: finalProj.name,
      status: finalProj.status,
      updatedAt: finalProj.updatedAt,
    });
    return finalProj;
  }

  static deleteProject(projectId: string, userId = 'default'): boolean {
    const ok = getJarvisDatabase().deleteProjectWorkspace(projectId, userId);
    if (ok) {
      this.emitSync(userId, projectId, 'delete', { projectId });
    }
    return ok;
  }

  static addMemory(input: {
    projectId: string;
    userId?: string;
    category: ProjectMemoryCategory;
    title: string;
    content: string;
    origin?: string;
    confirmedByUser?: boolean;
  }): { ok: boolean; memory: ProjectMemoryRecord | null; reason?: string } {
    const uid = String(input.userId || 'default');
    const db = getJarvisDatabase();
    const proj = db.getProjectWorkspace(input.projectId, uid);
    if (!proj) {
      return { ok: false, memory: null, reason: 'Project workspace not found for this user.' };
    }
    if (proj.memoryPaused && input.origin !== 'explicit_user_override') {
      return {
        ok: false,
        memory: null,
        reason: `Automatic memory capture is currently paused for "${proj.name}".`,
      };
    }
    const category: ProjectMemoryCategory = VALID_MEMORY_CATEGORIES.has(input.category)
      ? input.category
      : 'technical_decision';

    const memory = db.addProjectMemory({
      projectId: input.projectId,
      userId: uid,
      category,
      title: input.title,
      content: input.content,
      origin: input.origin || 'user',
      confirmedByUser: input.confirmedByUser !== false,
    });

    if (memory) {
      const eventType: ProjectTimelineEvent['eventType'] =
        category === 'bug'
          ? 'bug_fix'
          : category === 'technical_decision' || category === 'architecture'
          ? 'decision'
          : category === 'deployment'
          ? 'deployment'
          : 'note';
      db.addProjectTimelineEvent({
        projectId: input.projectId,
        userId: uid,
        eventType,
        summary: `Saved ${category.replace(/_/g, ' ')}: ${memory.title}`,
        detail: memory.content.slice(0, 300),
      });

      if (category === 'bug' && !proj.knownProblems.includes(memory.title)) {
        db.updateProjectWorkspace(input.projectId, uid, {
          knownProblems: [memory.title, ...proj.knownProblems].slice(0, 30),
        });
      }

      this.emitSync(uid, input.projectId, 'upsert', { memoryId: memory.id, updatedAt: memory.updatedAt });
    }

    return { ok: Boolean(memory), memory };
  }

  static updateMemory(
    projectId: string,
    memId: string,
    userId: string,
    patch: { title?: string; content?: string; category?: ProjectMemoryCategory; confirmedByUser?: boolean }
  ): boolean {
    const ok = getJarvisDatabase().updateProjectMemory(projectId, memId, userId, patch);
    if (ok) {
      this.emitSync(userId, projectId, 'upsert', { memoryId: memId, updatedAt: new Date().toISOString() });
    }
    return ok;
  }

  static deleteMemory(projectId: string, memId: string, userId = 'default'): boolean {
    const ok = getJarvisDatabase().deleteProjectMemory(projectId, memId, userId);
    if (ok) {
      this.emitSync(userId, projectId, 'upsert', { deletedMemoryId: memId, updatedAt: new Date().toISOString() });
    }
    return ok;
  }

  static toggleMemoryPaused(projectId: string, userId: string, paused: boolean): ProjectWorkspaceRecord | null {
    return this.updateProject(projectId, userId, { memoryPaused: paused });
  }

  static attachFileOrVisual(input: {
    projectId: string;
    userId?: string;
    name: string;
    fileType: string;
    summary: string;
    sourceRef?: string | null;
  }): ProjectFileRef | null {
    const uid = String(input.userId || 'default');
    const db = getJarvisDatabase();
    const ref = db.attachProjectFileRef({
      projectId: input.projectId,
      userId: uid,
      name: input.name,
      fileType: input.fileType,
      summary: input.summary,
      sourceRef: input.sourceRef,
    });
    if (ref) {
      this.emitSync(uid, input.projectId, 'upsert', { fileId: ref.id, updatedAt: ref.createdAt });
    }
    return ref;
  }

  static recordTimeline(input: {
    projectId: string;
    userId?: string;
    eventType: ProjectTimelineEvent['eventType'];
    summary: string;
    detail?: string | null;
  }): ProjectTimelineEvent | null {
    const uid = String(input.userId || 'default');
    const db = getJarvisDatabase();
    const proj = db.getProjectWorkspace(input.projectId, uid);
    if (!proj) return null;
    const ev = db.addProjectTimelineEvent(input);
    if (ev) {
      this.emitSync(uid, input.projectId, 'upsert', { timelineEventId: ev.id, updatedAt: ev.createdAt });
    }
    return ev;
  }

  static linkMissionToProject(projectId: string, userId: string, missionId: string, missionName: string): void {
    const db = getJarvisDatabase();
    const proj = db.getProjectWorkspace(projectId, userId);
    if (!proj) return;
    const nextIds = Array.from(new Set([missionId, ...proj.linkedMissionIds])).slice(0, 50);
    db.updateProjectWorkspace(projectId, userId, { linkedMissionIds: nextIds });
    db.addProjectTimelineEvent({
      projectId,
      userId,
      eventType: 'mission',
      summary: `Mission linked: ${missionName}`,
      detail: `Mission ID: ${missionId}`,
    });
    this.emitSync(userId, projectId, 'upsert', { linkedMissionId: missionId, updatedAt: new Date().toISOString() });
  }

  static buildResumeBrief(project: ProjectWorkspaceRecord): string {
    const decisions = project.memories
      .filter((m) => m.category === 'technical_decision' || m.category === 'architecture')
      .slice(0, 5);
    const pending = project.memories
      .filter((m) => m.category === 'pending_work' || m.category === 'task')
      .slice(0, 5);
    const bugs = project.memories.filter((m) => m.category === 'bug').slice(0, 4);

    const lines: string[] = [
      `Resuming project **${project.name}** (${project.status})`,
      project.objective ? `- **Objective:** ${project.objective}` : '',
      project.architectureSummary ? `- **Architecture:** ${project.architectureSummary}` : '',
      decisions.length > 0
        ? `- **Recent Decisions:** ${decisions.map((d) => `${d.title}: ${d.content.slice(0, 110)}`).join(' | ')}`
        : '',
      pending.length > 0
        ? `- **Pending Work:** ${pending.map((p) => p.title).join(', ')}`
        : '',
      bugs.length > 0 || project.knownProblems.length > 0
        ? `- **Known Issues:** ${[...bugs.map((b) => b.title), ...project.knownProblems].slice(0, 4).join(', ')}`
        : '',
      project.nextRecommendedAction
        ? `- **Recommended Next Step:** ${project.nextRecommendedAction}`
        : `- **Timeline Events Recorded:** ${project.timeline.length} | **Files Attached:** ${project.files.length}`,
    ];

    return lines.filter(Boolean).join('\n');
  }

  static buildProjectContextPrompt(project: ProjectWorkspaceRecord | null): string {
    if (!project) return '';
    const topMemories = project.memories.slice(0, 10);
    return [
      `[ACTIVE_PROJECT_WORKSPACE]`,
      `Name: ${project.name} (ID: ${project.id}, Status: ${project.status})`,
      project.objective ? `Objective: ${project.objective}` : '',
      project.architectureSummary ? `Architecture: ${project.architectureSummary}` : '',
      project.knownProblems.length ? `Known Problems: ${project.knownProblems.join('; ')}` : '',
      project.nextRecommendedAction ? `Next Recommended Action: ${project.nextRecommendedAction}` : '',
      topMemories.length
        ? `Key Project Memories:\n${topMemories.map((m) => `- [${m.category}] ${m.title}: ${m.content.slice(0, 220)}`).join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  static resolveProjectFromCommand(userId: string, commandText: string): ProjectResolutionResult {
    const projects = this.listProjects(userId, 50);
    if (projects.length === 0) {
      return { matched: null, ambiguousCandidates: [], resumeBrief: null, intent: 'none' };
    }

    const clean = String(commandText || '').trim();
    const lower = clean.toLowerCase();

    // Explicit named resume/continue/open pattern: "Resume SIMPS AI", "Continue work on Orbit"
    const namedMatch = clean.match(
      /\b(?:resume|continue(?:\s+work\s+on)?|open|switch\s+to|load)\s+(?:project\s+)?["']?([A-Za-z0-9][A-Za-z0-9 _.-]{1,60})["']?/i
    );

    if (
      /\b(continue\s+(?:my\s+)?(?:previous|last|recent)\s+project|resume\s+(?:my\s+)?(?:last|previous)\s+project|pick\s+up\s+where\s+we\s+left\s+off)\b/i.test(
        lower
      )
    ) {
      const latest = projects.find((p) => p.status === 'active') || projects[0];
      return {
        matched: latest,
        ambiguousCandidates: [],
        resumeBrief: this.buildResumeBrief(latest),
        intent: 'continue_previous',
      };
    }

    if (namedMatch) {
      const candidateQuery = namedMatch[1]
        .replace(/\b(?:project|workspace|and\s+.*)$/i, '')
        .trim()
        .toLowerCase();

      if (candidateQuery && !/^(my|the|previous|last|this|that)$/.test(candidateQuery)) {
        const exact = projects.filter((p) => p.name.toLowerCase() === candidateQuery);
        if (exact.length === 1) {
          return {
            matched: exact[0],
            ambiguousCandidates: [],
            resumeBrief: this.buildResumeBrief(exact[0]),
            intent: 'resume_named',
          };
        }

        const partial = projects.filter(
          (p) =>
            p.name.toLowerCase().includes(candidateQuery) ||
            candidateQuery.includes(p.name.toLowerCase())
        );
        if (partial.length === 1) {
          return {
            matched: partial[0],
            ambiguousCandidates: [],
            resumeBrief: this.buildResumeBrief(partial[0]),
            intent: 'resume_named',
          };
        }
        if (partial.length > 1) {
          return {
            matched: null,
            ambiguousCandidates: partial.slice(0, 5),
            resumeBrief: null,
            intent: 'resume_named',
          };
        }
      }
    }

    // Substring match against any known project name
    const directMention = projects.filter(
      (p) => p.name.length >= 3 && lower.includes(p.name.toLowerCase())
    );
    if (directMention.length === 1) {
      const p = directMention[0];
      const isDecisionQuery = /\b(what\s+did\s+we\s+decide|decisions?|why\s+did\s+we|architecture|timeline|status)\b/i.test(
        lower
      );
      return {
        matched: p,
        ambiguousCandidates: [],
        resumeBrief: this.buildResumeBrief(p),
        intent: isDecisionQuery ? 'query_decisions' : 'resume_named',
      };
    }
    if (directMention.length > 1) {
      return {
        matched: null,
        ambiguousCandidates: directMention.slice(0, 5),
        resumeBrief: null,
        intent: 'resume_named',
      };
    }

    if (/\b(what\s+did\s+we\s+decide|previous\s+project|project\s+status|pending\s+work)\b/i.test(lower)) {
      const latest = projects[0];
      return {
        matched: latest,
        ambiguousCandidates: [],
        resumeBrief: this.buildResumeBrief(latest),
        intent: 'query_decisions',
      };
    }

    return { matched: null, ambiguousCandidates: [], resumeBrief: null, intent: 'none' };
  }

  static exportProject(
    projectId: string,
    userId = 'default',
    format: 'json' | 'markdown' = 'json'
  ): { ok: boolean; mimeType: string; filename: string; content: string } | null {
    const project = this.getProject(projectId, userId);
    if (!project) return null;

    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
    if (format === 'markdown') {
      const md = [
        `# ${project.name}`,
        `- **Status:** ${project.status}`,
        `- **Objective:** ${project.objective || 'N/A'}`,
        `- **Architecture:** ${project.architectureSummary || 'N/A'}`,
        `- **Next Recommended Action:** ${project.nextRecommendedAction || 'N/A'}`,
        `- **Updated:** ${project.updatedAt}`,
        '',
        '## Known Problems',
        ...(project.knownProblems.length ? project.knownProblems.map((p) => `- ${p}`) : ['- None recorded']),
        '',
        '## Categorized Project Memories',
        ...(project.memories.length
          ? project.memories.map((m) => `- **[${m.category}] ${m.title}**: ${m.content} _(origin: ${m.origin})_`)
          : ['- None recorded']),
        '',
        '## Attached Files & Visual References',
        ...(project.files.length
          ? project.files.map((f) => `- **${f.name}** (${f.fileType}): ${f.summary}`)
          : ['- None attached']),
        '',
        '## Chronological Timeline',
        ...(project.timeline.length
          ? project.timeline.map((t) => `- \`${t.createdAt}\` **[${t.eventType}]** ${t.summary}${t.detail ? ` — ${t.detail}` : ''}`)
          : ['- No timeline events']),
      ].join('\n');
      return {
        ok: true,
        mimeType: 'text/markdown; charset=utf-8',
        filename: `${slug}-workspace.md`,
        content: md,
      };
    }

    return {
      ok: true,
      mimeType: 'application/json; charset=utf-8',
      filename: `${slug}-workspace.json`,
      content: JSON.stringify(project, null, 2),
    };
  }
}
