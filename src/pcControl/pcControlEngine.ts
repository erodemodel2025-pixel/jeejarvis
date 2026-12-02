/**
 * JEE JARVIS 2.0 — Module 1: PC Control Engine
 *
 * Security-first desktop & workspace automation layer:
 * - Strict application allowlist & approved website registry
 * - Zero arbitrary AI-generated shell commands (explicit metacharacter rejection)
 * - Path-confined workspace/user-approved file search across PDF, TXT, DOCX, XLSX, PPTX, CSV, images & code
 * - Confirmation token enforcement before state-changing or destructive operations
 * - Optional Python Local Companion bridge (bearer auth over localhost) with honest offline reporting
 * - Complete SQLite audit trail in pc_action_audit_logs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { DocumentManager } from '../managers/documentManager';
import type {
  FileSearchResultItem,
  PcControlActionType,
  PendingConfirmationRecord,
  SystemMetricsSnapshot,
} from '../types';

export interface ApprovedAppEntry {
  id: string;
  label: string;
  aliases: string[];
  executables: {
    win32: string;
    linux: string;
    darwin: string;
  };
  defaultWebUrl?: string;
}

export const APPROVED_APPS: ApprovedAppEntry[] = [
  {
    id: 'chrome',
    label: 'Google Chrome',
    aliases: ['chrome', 'google chrome', 'browser', 'web browser'],
    executables: { win32: 'chrome', linux: 'google-chrome', darwin: 'Google Chrome' },
    defaultWebUrl: 'https://www.google.com',
  },
  {
    id: 'firefox',
    label: 'Mozilla Firefox',
    aliases: ['firefox', 'mozilla firefox'],
    executables: { win32: 'firefox', linux: 'firefox', darwin: 'Firefox' },
  },
  {
    id: 'edge',
    label: 'Microsoft Edge',
    aliases: ['edge', 'microsoft edge', 'msedge'],
    executables: { win32: 'msedge', linux: 'microsoft-edge', darwin: 'Microsoft Edge' },
  },
  {
    id: 'vscode',
    label: 'Visual Studio Code',
    aliases: ['vscode', 'vs code', 'code', 'visual studio code'],
    executables: { win32: 'code', linux: 'code', darwin: 'Visual Studio Code' },
  },
  {
    id: 'notepad',
    label: 'Notepad / Text Editor',
    aliases: ['notepad', 'text editor', 'editor'],
    executables: { win32: 'notepad', linux: 'gedit', darwin: 'TextEdit' },
  },
  {
    id: 'calculator',
    label: 'Calculator',
    aliases: ['calculator', 'calc'],
    executables: { win32: 'calc', linux: 'gnome-calculator', darwin: 'Calculator' },
  },
  {
    id: 'files',
    label: 'File Explorer',
    aliases: ['files', 'file explorer', 'explorer', 'finder'],
    executables: { win32: 'explorer', linux: 'xdg-open', darwin: 'Finder' },
  },
  {
    id: 'terminal',
    label: 'System Terminal',
    aliases: ['terminal', 'console', 'windows terminal'],
    executables: { win32: 'wt', linux: 'x-terminal-emulator', darwin: 'Terminal' },
  },
  {
    id: 'cmd',
    label: 'Command Prompt (CMD)',
    aliases: ['cmd', 'command prompt'],
    executables: { win32: 'cmd.exe', linux: 'xterm', darwin: 'Terminal' },
  },
  {
    id: 'powershell',
    label: 'Windows PowerShell',
    aliases: ['powershell', 'ps', 'windows powershell'],
    executables: { win32: 'powershell.exe', linux: 'pwsh', darwin: 'pwsh' },
  },
];

export const APPROVED_WEBSITE_DOMAINS: Record<string, string> = {
  google: 'https://www.google.com',
  'google.com': 'https://www.google.com',
  wikipedia: 'https://en.wikipedia.org',
  'wikipedia.org': 'https://en.wikipedia.org',
  'en.wikipedia.org': 'https://en.wikipedia.org',
  isro: 'https://www.isro.gov.in',
  'isro.gov.in': 'https://www.isro.gov.in',
  nasa: 'https://www.nasa.gov',
  'nasa.gov': 'https://www.nasa.gov',
  jeemain: 'https://jeemain.nta.nic.in',
  'jeemain.nta.nic.in': 'https://jeemain.nta.nic.in',
  nta: 'https://www.nta.ac.in',
  'nta.ac.in': 'https://www.nta.ac.in',
  josaa: 'https://josaa.nic.in',
  'josaa.nic.in': 'https://josaa.nic.in',
  tnea: 'https://www.tneaonline.org',
  'tneaonline.org': 'https://www.tneaonline.org',
  github: 'https://github.com',
  'github.com': 'https://github.com',
  arxiv: 'https://arxiv.org',
  'arxiv.org': 'https://arxiv.org',
  scholar: 'https://scholar.google.com',
  'scholar.google.com': 'https://scholar.google.com',
  youtube: 'https://www.youtube.com',
  'youtube.com': 'https://www.youtube.com',
};

export const SUPPORTED_SEARCH_EXTENSIONS = new Set([
  'pdf',
  'txt',
  'docx',
  'xlsx',
  'pptx',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'md',
  'json',
  'ts',
  'tsx',
  'js',
  'py',
  'html',
  'css',
]);

const APPROVED_KEY_SHORTCUTS = new Set([
  'ctrl+c',
  'ctrl+v',
  'ctrl+x',
  'ctrl+s',
  'ctrl+a',
  'ctrl+z',
  'ctrl+f',
  'ctrl+n',
  'ctrl+w',
  'alt+tab',
  'alt+f4',
  'win+d',
  'enter',
  'escape',
  'tab',
  'backspace',
  'space',
]);

const SENSITIVE_ACTIONS = new Set<PcControlActionType>([
  'open_app',
  'close_app',
  'switch_app',
  'minimize_app',
  'maximize_app',
  'open_website',
  'open_file',
  'open_folder',
  'create_folder',
  'rename_file',
  'copy_file',
  'move_file',
  'delete_file',
  'organize_files',
  'open_project',
  'run_project',
  'volume_set',
  'volume_mute',
  'volume_unmute',
  'brightness_set',
  'keyboard_type',
  'keyboard_shortcut',
  'mouse_move',
  'mouse_scroll',
  'mouse_click',
  'mouse_double_click',
  'mouse_right_click',
]);

const SHELL_METACHARACTER_RE = /[;&|`$<>\\!\n\r]|\$\(/;

const BLOCKED_PATH_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.env',
  '.env.local',
  '.ssh',
  'dist',
  '.aistudio',
]);

// Runtime software volume mirror when OS mixer isn't bridged via Local Companion
let softwareVolumeState = {
  level: 75,
  muted: false,
};

export function hasRawShellInjectionRisk(input: string): boolean {
  return SHELL_METACHARACTER_RE.test(input);
}

export function ensureSafeWorkspaceDir(): string {
  const ws = path.resolve(process.cwd(), 'workspace');
  try {
    if (!fs.existsSync(ws)) fs.mkdirSync(ws, { recursive: true });
  } catch {
    // ignore mkdir failure in read-only env
  }
  return ws;
}

export function getAllowedMutableRoots(extraTestRoots?: string[]): string[] {
  const roots: string[] = [];
  const envDirs = (process.env.JARVIS_ALLOWED_DIRS || '')
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter(Boolean);
  for (const d of envDirs) {
    const resolved = path.resolve(d);
    if (fs.existsSync(resolved)) roots.push(resolved);
  }
  const ws = ensureSafeWorkspaceDir();
  if (fs.existsSync(ws)) roots.push(ws);
  if (Array.isArray(extraTestRoots)) {
    for (const r of extraTestRoots) {
      if (r) {
        const resolved = path.resolve(r);
        if (fs.existsSync(resolved)) roots.push(resolved);
      }
    }
  }
  return Array.from(new Set(roots));
}

export function getAllowedSearchRoots(extraTestRoots?: string[]): string[] {
  const roots: string[] = [];
  const envDirs = (process.env.JARVIS_ALLOWED_DIRS || '')
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter(Boolean);

  for (const d of envDirs) {
    const resolved = path.resolve(d);
    if (fs.existsSync(resolved)) roots.push(resolved);
  }

  // Default safe workspace roots (never exposes system root or sensitive dotfiles)
  const projectRoot = process.cwd();
  const safeWorkspace = ensureSafeWorkspaceDir();
  if (fs.existsSync(safeWorkspace)) roots.push(safeWorkspace);
  for (const sub of ['docs', 'companion', 'src', 'scripts']) {
    const candidate = path.resolve(projectRoot, sub);
    if (fs.existsSync(candidate)) roots.push(candidate);
  }
  // Include top-level README / docs markdown files inside workspace safely
  roots.push(projectRoot);

  if (Array.isArray(extraTestRoots)) {
    for (const r of extraTestRoots) {
      if (r && fs.existsSync(path.resolve(r))) {
        roots.push(path.resolve(r));
      }
    }
  }

  return Array.from(new Set(roots));
}

export function isPathConfinedToRoots(targetPath: string, allowedRoots: string[]): boolean {
  if (!targetPath || targetPath.includes('\0')) return false;
  const resolved = path.resolve(targetPath);
  const baseName = path.basename(resolved).toLowerCase();
  if (baseName.startsWith('.env') || baseName.includes('secret') || baseName.endsWith('.key') || baseName.endsWith('.pem')) {
    return false;
  }

  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);
    if (resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep)) {
      const rel = path.relative(resolvedRoot, resolved);
      const parts = rel.split(path.sep).filter(Boolean);
      if (parts.some((p) => BLOCKED_PATH_SEGMENTS.has(p) || p.startsWith('.env'))) {
        return false;
      }
      return true;
    }
  }
  return false;
}

function readZipEntryTexts(buffer: Buffer, entryPattern: RegExp): string {
  // Minimal zero-dependency ZIP local/central reader for DOCX/XLSX/PPTX XML inspection
  const texts: string[] = [];
  let offset = 0;
  while (offset + 30 < buffer.length) {
    // Local file header signature PK\x03\x04
    if (
      buffer[offset] === 0x50 &&
      buffer[offset + 1] === 0x4b &&
      buffer[offset + 2] === 0x03 &&
      buffer[offset + 3] === 0x04
    ) {
      const compressionMethod = buffer.readUInt16LE(offset + 8);
      const compressedSize = buffer.readUInt32LE(offset + 18);
      const fileNameLength = buffer.readUInt16LE(offset + 26);
      const extraLength = buffer.readUInt16LE(offset + 28);
      const nameStart = offset + 30;
      const nameEnd = nameStart + fileNameLength;
      const dataStart = nameEnd + extraLength;
      if (dataStart > buffer.length) break;
      const entryName = buffer.subarray(nameStart, nameEnd).toString('utf8');
      const dataEnd = compressedSize > 0 ? Math.min(buffer.length, dataStart + compressedSize) : dataStart;

      if (entryPattern.test(entryName) && compressedSize > 0 && compressedSize < 4 * 1024 * 1024) {
        const rawSlice = buffer.subarray(dataStart, dataEnd);
        try {
          const xmlBuf =
            compressionMethod === 0
              ? rawSlice
              : compressionMethod === 8
              ? zlib.inflateRawSync(rawSlice)
              : null;
          if (xmlBuf) {
            const stripped = xmlBuf
              .toString('utf8')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (stripped) texts.push(stripped);
          }
        } catch {
          // ignore corrupt zip stream entry
        }
      }
      offset = compressedSize > 0 ? dataEnd : nameEnd + extraLength + 1;
    } else {
      offset += 1;
    }
  }
  return texts.join(' ').slice(0, 12000);
}

function extractSearchableFileText(filePath: string, ext: string): string {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 2 * 1024 * 1024) return '';

    if (
      ext === 'txt' ||
      ext === 'md' ||
      ext === 'csv' ||
      ext === 'json' ||
      ext === 'ts' ||
      ext === 'tsx' ||
      ext === 'js' ||
      ext === 'py' ||
      ext === 'html' ||
      ext === 'css'
    ) {
      return fs.readFileSync(filePath, 'utf8').slice(0, 20000);
    }

    if (ext === 'docx') {
      return readZipEntryTexts(fs.readFileSync(filePath), /^word\/(document|header|footer).*\.xml$/i);
    }
    if (ext === 'pptx') {
      return readZipEntryTexts(fs.readFileSync(filePath), /^ppt\/slides\/slide\d+\.xml$/i);
    }
    if (ext === 'xlsx') {
      return readZipEntryTexts(fs.readFileSync(filePath), /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/i);
    }
    if (ext === 'pdf') {
      const pdf = DocumentManager.extractPdfText(fs.readFileSync(filePath));
      return pdf.text.slice(0, 12000);
    }
  } catch {
    return '';
  }
  return '';
}

export class PcControlEngine {
  static getCompanionConfig(): { configured: boolean; url: string | null; token: string | null } {
    const url = (process.env.JARVIS_COMPANION_URL || '').trim();
    const token = (process.env.JARVIS_COMPANION_TOKEN || '').trim();
    if (!url || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) {
      return { configured: false, url: null, token: null };
    }
    return { configured: Boolean(url), url: url.replace(/\/$/, ''), token: token || null };
  }

  static async probeCompanion(): Promise<SystemMetricsSnapshot['companion']> {
    const cfg = this.getCompanionConfig();
    if (!cfg.configured || !cfg.url) {
      return {
        configured: false,
        online: false,
        url: null,
        capabilities: [],
        error: 'Local Python companion not configured (set JARVIS_COMPANION_URL and JARVIS_COMPANION_TOKEN in server environment).',
      };
    }

    try {
      const headers: Record<string, string> = {};
      if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
      const res = await fetch(`${cfg.url}/health`, {
        headers,
        signal: AbortSignal.timeout(1500),
      });
      if (!res.ok) {
        return {
          configured: true,
          online: false,
          url: cfg.url,
          capabilities: [],
          error: `Local companion returned HTTP ${res.status}`,
        };
      }
      const data: any = await res.json();
      return {
        configured: true,
        online: true,
        url: cfg.url,
        capabilities: Array.isArray(data?.capabilities) ? data.capabilities.map(String) : ['app_control', 'system_metrics', 'ocr'],
        error: null,
      };
    } catch (err: any) {
      return {
        configured: true,
        online: false,
        url: cfg.url,
        capabilities: [],
        error: err?.message || 'Local companion offline or unreachable',
      };
    }
  }

  static async callCompanion<T = any>(endpoint: string, payload?: any): Promise<{ ok: boolean; data?: T; error?: string }> {
    const cfg = this.getCompanionConfig();
    if (!cfg.configured || !cfg.url) {
      return { ok: false, error: 'Local desktop companion is not configured in this environment.' };
    }
    if (!cfg.token) {
      return { ok: false, error: 'JARVIS_COMPANION_TOKEN is required to authenticate with local companion.' };
    }
    try {
      const res = await fetch(`${cfg.url}${endpoint}`, {
        method: payload !== undefined ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(4000),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        return { ok: false, error: json?.error || `Companion HTTP ${res.status}` };
      }
      return { ok: true, data: json as T };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to reach local desktop companion' };
    }
  }

  static resolveApprovedApp(rawName: string): ApprovedAppEntry | null {
    const clean = rawName.trim().toLowerCase();
    if (!clean || hasRawShellInjectionRisk(clean)) return null;
    return (
      APPROVED_APPS.find(
        (app) => app.id === clean || app.aliases.some((a) => clean === a || clean.includes(a))
      ) || null
    );
  }

  static resolveApprovedWebsite(rawTarget: string): { domain: string; url: string } | null {
    const clean = rawTarget.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (!clean || hasRawShellInjectionRisk(rawTarget)) return null;
    if (APPROVED_WEBSITE_DOMAINS[clean]) {
      return { domain: clean, url: APPROVED_WEBSITE_DOMAINS[clean] };
    }
    for (const [key, url] of Object.entries(APPROVED_WEBSITE_DOMAINS)) {
      if (clean === key || clean.endsWith(`.${key}`)) {
        return { domain: key, url };
      }
    }
    return null;
  }

  static async getSystemMetrics(): Promise<SystemMetricsSnapshot> {
    const cpus = os.cpus();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);

    let storage: SystemMetricsSnapshot['storage'] = null;
    try {
      const stat = fs.statfsSync(process.cwd());
      const totalBytes = Number(stat.blocks) * Number(stat.bsize);
      const freeBytes = Number(stat.bavail) * Number(stat.bsize);
      const totalGb = Number((totalBytes / 1024 ** 3).toFixed(2));
      const freeGb = Number((freeBytes / 1024 ** 3).toFixed(2));
      const usedPct = totalBytes > 0 ? Math.round(((totalBytes - freeBytes) / totalBytes) * 100) : 0;
      storage = { path: process.cwd(), totalGb, freeGb, usedPct };
    } catch {
      storage = null;
    }

    // Read Linux battery sysfs if available; otherwise report honestly
    let battery: SystemMetricsSnapshot['battery'] = {
      available: false,
      percent: null,
      charging: null,
      note: 'No hardware battery sensor detected on this host.',
    };
    try {
      const powerDir = '/sys/class/power_supply';
      if (fs.existsSync(powerDir)) {
        const batDir = fs.readdirSync(powerDir).find((d) => /^BAT/i.test(d));
        if (batDir) {
          const capPath = path.join(powerDir, batDir, 'capacity');
          const statusPath = path.join(powerDir, batDir, 'status');
          const pct = fs.existsSync(capPath) ? Number(fs.readFileSync(capPath, 'utf8').trim()) : NaN;
          const st = fs.existsSync(statusPath) ? fs.readFileSync(statusPath, 'utf8').trim().toLowerCase() : '';
          if (Number.isFinite(pct)) {
            battery = {
              available: true,
              percent: pct,
              charging: st === 'charging' || st === 'full',
              note: `Battery ${pct}% (${st || 'detected'})`,
            };
          }
        }
      }
    } catch {
      // keep honest unavailable report
    }

    const companion = await this.probeCompanion();
    let wifi: SystemMetricsSnapshot['wifi'] = {
      available: false,
      connected: false,
      interfaceName: null,
      note: 'No active external network interfaces detected.',
    };
    try {
      const ifaces = os.networkInterfaces();
      const activeNames = Object.entries(ifaces)
        .filter(([name, addrs]) => name !== 'lo' && Array.isArray(addrs) && addrs.some((a) => !a.internal))
        .map(([name]) => name);
      const isConnected = activeNames.length > 0;
      wifi = {
        available: isConnected,
        connected: isConnected,
        interfaceName: activeNames[0] || null,
        note: isConnected ? `Active interfaces: ${activeNames.slice(0, 5).join(', ')}` : 'No active external network interfaces detected.',
      };
    } catch {
      wifi = {
        available: false,
        connected: false,
        interfaceName: null,
        note: 'Unable to inspect network interfaces.',
      };
    }

    const load1m = Number((os.loadavg()[0] || 0).toFixed(2));
    const estimatedCpuPct = cpus.length > 0 ? Math.min(100, Math.round((load1m / cpus.length) * 100)) : 0;

    return {
      platform: os.platform(),
      arch: os.arch(),
      hostname: os.hostname(),
      cpuModel: cpus[0]?.model || 'Unknown CPU',
      cpuCores: cpus.length,
      cpuPct: estimatedCpuPct,
      loadAverage1m: load1m,
      memoryTotalMb: Math.round(totalMem / (1024 * 1024)),
      memoryUsedMb: Math.round(usedMem / (1024 * 1024)),
      memoryAvailableMb: Math.round(freeMem / (1024 * 1024)),
      memoryUsedPct: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
      uptimeSeconds: Math.round(os.uptime()),
      storage,
      battery,
      wifi,
      volume: {
        level: softwareVolumeState.level,
        muted: softwareVolumeState.muted,
        source: companion.online ? 'companion_os' : 'software_state',
      },
      companion,
      timestamp: new Date().toISOString(),
    };
  }

  static searchLocalFiles(params: {
    query?: string;
    extension?: string;
    folder?: string;
    searchContent?: boolean;
    recentOnly?: boolean;
    limit?: number;
    allowedRootsOverride?: string[];
  }): { ok: boolean; error?: string; searchedRoots: string[]; results: FileSearchResultItem[] } {
    const roots = params.allowedRootsOverride?.length
      ? params.allowedRootsOverride.map((r) => path.resolve(r))
      : getAllowedSearchRoots();

    if (params.folder) {
      if (hasRawShellInjectionRisk(params.folder)) {
        return { ok: false, error: 'Rejected invalid characters in folder filter.', searchedRoots: roots, results: [] };
      }
    }

    const rawQuery = (params.query || '').trim().toLowerCase();
    const rawExt = (params.extension || '').trim().toLowerCase().replace(/^\./, '');
    if (rawExt && !SUPPORTED_SEARCH_EXTENSIONS.has(rawExt)) {
      return {
        ok: false,
        error: `Extension ".${rawExt}" is not in the supported file types (${Array.from(SUPPORTED_SEARCH_EXTENSIONS).join(', ')}).`,
        searchedRoots: roots,
        results: [],
      };
    }

    const limit = Math.max(1, Math.min(50, Number(params.limit || 20)));
    const visited = new Set<string>();
    const matches: FileSearchResultItem[] = [];

    const walk = (dir: string, root: string, depth: number) => {
      if (depth > 4 || matches.length >= 150) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const ent of entries) {
        if (matches.length >= 150) break;
        const full = path.join(dir, ent.name);
        if (visited.has(full)) continue;
        visited.add(full);

        if (BLOCKED_PATH_SEGMENTS.has(ent.name) || ent.name.startsWith('.env')) continue;
        if (!isPathConfinedToRoots(full, roots)) continue;

        if (ent.isDirectory()) {
          // Only recurse inside dedicated non-workspace-root subdirectories when walking workspace root
          if (dir === process.cwd() && ent.name !== 'workspace' && ent.name !== 'docs' && ent.name !== 'src' && ent.name !== 'companion' && ent.name !== 'scripts') {
            continue;
          }
          walk(full, root, depth + 1);
          continue;
        }

        if (!ent.isFile()) continue;
        const ext = path.extname(ent.name).slice(1).toLowerCase();
        if (!SUPPORTED_SEARCH_EXTENSIONS.has(ext)) continue;
        if (rawExt && ext !== rawExt) continue;
        if (params.folder && !full.toLowerCase().includes(params.folder.toLowerCase())) continue;

        let stat: fs.Stats;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }

        const nameLower = ent.name.toLowerCase();
        let matchReason: FileSearchResultItem['matchReason'] | null = null;
        let excerpt: string | undefined;

        if (!rawQuery) {
          matchReason = rawExt ? 'extension' : 'filename';
        } else if (nameLower.includes(rawQuery)) {
          matchReason = 'filename';
        } else if (params.searchContent !== false) {
          const text = extractSearchableFileText(full, ext);
          const idx = text.toLowerCase().indexOf(rawQuery);
          if (idx !== -1) {
            matchReason = 'content';
            const start = Math.max(0, idx - 50);
            excerpt = text.slice(start, start + 180).trim();
          }
        }

        if (!matchReason) continue;

        matches.push({
          name: ent.name,
          path: full,
          relativePath: path.relative(process.cwd(), full) || ent.name,
          directory: path.dirname(full),
          extension: ext,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          matchReason,
          excerpt,
        });
      }
    };

    for (const r of roots) {
      walk(r, r, 0);
    }

    matches.sort((a, b) => {
      if (params.recentOnly) {
        return b.modifiedAt.localeCompare(a.modifiedAt);
      }
      if (a.matchReason !== b.matchReason) {
        if (a.matchReason === 'filename') return -1;
        if (b.matchReason === 'filename') return 1;
      }
      return b.modifiedAt.localeCompare(a.modifiedAt);
    });

    return {
      ok: true,
      searchedRoots: roots,
      results: matches.slice(0, limit),
    };
  }

  static resolveConfinedPath(
    rawPath: string,
    allowedRootsOverride?: string[],
    preferMutableWorkspace: boolean = false
  ): { ok: true; resolved: string } | { ok: false; error: string } {
    const clean = String(rawPath || '').trim();
    if (!clean || clean.includes('\0') || hasRawShellInjectionRisk(clean)) {
      return { ok: false, error: 'Invalid or unsafe file path.' };
    }
    const roots = preferMutableWorkspace
      ? getAllowedMutableRoots(allowedRootsOverride)
      : getAllowedSearchRoots(allowedRootsOverride);

    let candidate: string;
    if (path.isAbsolute(clean)) {
      candidate = path.resolve(clean);
    } else if (preferMutableWorkspace) {
      const ws = ensureSafeWorkspaceDir();
      const stripped = clean.replace(/^workspace[\\/]/i, '');
      candidate = path.resolve(ws, stripped);
    } else {
      const ws = ensureSafeWorkspaceDir();
      const wsCand = path.resolve(ws, clean.replace(/^workspace[\\/]/i, ''));
      const cwdCand = path.resolve(process.cwd(), clean);
      candidate = fs.existsSync(wsCand) ? wsCand : cwdCand;
    }

    if (!isPathConfinedToRoots(candidate, roots)) {
      return {
        ok: false,
        error: `Access denied: "${path.basename(clean)}" resolves outside approved ${preferMutableWorkspace ? 'workspace / JARVIS_ALLOWED_DIRS' : 'search'} roots.`,
      };
    }
    return { ok: true, resolved: candidate };
  }

  static async checkInternetConnectivity(): Promise<{
    online: boolean;
    latencyMs: number | null;
    interfaces: string[];
    message: string;
  }> {
    const ifaces = os.networkInterfaces();
    const activeNames = Object.entries(ifaces)
      .filter(([name, addrs]) => name !== 'lo' && Array.isArray(addrs) && addrs.some((a) => !a.internal))
      .map(([name]) => name);

    const t0 = Date.now();
    try {
      const res = await fetch('https://dns.google/resolve?name=example.com&type=A', {
        signal: AbortSignal.timeout(3500),
      });
      const latencyMs = Date.now() - t0;
      const online = res.ok;
      return {
        online,
        latencyMs,
        interfaces: activeNames,
        message: online
          ? `Internet connection verified (${latencyMs}ms latency via ${activeNames[0] || 'network interface'}).`
          : `Network interface active, but live DNS check returned HTTP ${res.status}.`,
      };
    } catch {
      return {
        online: false,
        latencyMs: null,
        interfaces: activeNames,
        message: activeNames.length > 0
          ? `Local network interfaces detected (${activeNames.join(', ')}), but public internet check timed out or is offline.`
          : 'No active internet connection detected.',
      };
    }
  }

  static scanDuplicateFiles(opts?: { folder?: string; allowedRootsOverride?: string[] }): {
    ok: boolean;
    error?: string;
    totalScanned: number;
    duplicateGroups: Array<{ hash: string; sizeBytes: number; files: string[] }>;
  } {
    const roots = getAllowedMutableRoots(opts?.allowedRootsOverride);
    const scanTarget = opts?.folder ? this.resolveConfinedPath(opts.folder, opts.allowedRootsOverride, true) : null;
    if (scanTarget && !scanTarget.ok) {
      return { ok: false, error: scanTarget.error, totalScanned: 0, duplicateGroups: [] };
    }
    const targetDirs = scanTarget?.ok ? [scanTarget.resolved] : roots;
    const bySize = new Map<number, string[]>();
    let totalScanned = 0;

    const walk = (dir: string, depth: number) => {
      if (depth > 4 || totalScanned >= 500) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (totalScanned >= 500) break;
        if (BLOCKED_PATH_SEGMENTS.has(ent.name) || ent.name.startsWith('.env')) continue;
        const full = path.join(dir, ent.name);
        if (!isPathConfinedToRoots(full, roots)) continue;
        if (ent.isDirectory()) {
          walk(full, depth + 1);
        } else if (ent.isFile()) {
          try {
            const st = fs.statSync(full);
            if (st.size > 0 && st.size <= 15 * 1024 * 1024) {
              totalScanned += 1;
              const list = bySize.get(st.size) || [];
              list.push(full);
              bySize.set(st.size, list);
            }
          } catch {
            // ignore
          }
        }
      }
    };

    for (const d of targetDirs) walk(d, 0);

    const byHash = new Map<string, { sizeBytes: number; files: string[] }>();
    for (const [size, paths] of bySize.entries()) {
      if (paths.length < 2) continue;
      for (const p of paths) {
        try {
          const hash = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
          const cur = byHash.get(hash) || { sizeBytes: size, files: [] };
          cur.files.push(p);
          byHash.set(hash, cur);
        } catch {
          // ignore
        }
      }
    }

    const duplicateGroups = Array.from(byHash.entries())
      .filter(([, v]) => v.files.length >= 2)
      .map(([hash, v]) => ({ hash: hash.slice(0, 16), sizeBytes: v.sizeBytes, files: v.files }));

    return { ok: true, totalScanned, duplicateGroups };
  }

  static async executeAction(input: {
    action: PcControlActionType;
    params?: Record<string, any>;
    sessionId?: string;
    confirmed?: boolean;
    confirmationToken?: string;
    allowedRootsOverride?: string[];
  }): Promise<{
    ok: boolean;
    status: 'executed' | 'awaiting_confirmation' | 'blocked' | 'failed';
    message: string;
    data?: any;
    pendingConfirmation?: PendingConfirmationRecord;
    executor: 'companion_bridge' | 'server_sandbox';
  }> {
    const db = getJarvisDatabase();
    const action = input.action;
    const params = input.params || {};
    const sessionId = input.sessionId || 'default';

    // Reject unknown actions or raw shell injection payloads immediately
    const serialized = JSON.stringify(params);
    if (hasRawShellInjectionRisk(serialized)) {
      db.logPcActionAudit({
        action,
        target: String(params.target || params.app || params.filePath || ''),
        params,
        status: 'blocked_injection',
        requiresConfirmation: true,
        approved: false,
        errorMessage: 'Blocked disallowed shell metacharacters.',
      });
      return {
        ok: false,
        status: 'blocked',
        executor: 'server_sandbox',
        message: 'Action blocked: raw shell syntax and command chaining are disallowed by the JARVIS security allowlist.',
      };
    }

    let approvedByToken = Boolean(input.confirmed);
    if (input.confirmationToken) {
      const pending = db.getPendingConfirmation(input.confirmationToken);
      if (!pending || pending.status !== 'pending') {
        return {
          ok: false,
          status: 'blocked',
          executor: 'server_sandbox',
          message: 'Confirmation token is invalid, expired, or already used.',
        };
      }
      db.resolvePendingConfirmation(pending.token, 'approved');
      approvedByToken = true;
    }

    // Validate allowlists and security guards BEFORE creating a confirmation prompt
    if (action === 'open_app' || action === 'close_app' || action === 'switch_app' || action === 'minimize_app' || action === 'maximize_app') {
      const rawApp = String(params.appId || params.app || '').replace(/\s+(?:please|app|application)$/i, '').trim();
      if (!this.resolveApprovedApp(rawApp)) {
        const msg = `"${rawApp || 'app'}" is not in the approved application allowlist (${APPROVED_APPS.map((a) => a.label).join(', ')}). Unsupported or unapproved apps cannot be launched.`;
        db.logPcActionAudit({ action, target: rawApp, params, status: 'blocked', requiresConfirmation: false, approved: false, errorMessage: msg });
        return { ok: false, status: 'blocked', executor: 'server_sandbox', message: msg };
      }
    }

    if (action === 'open_website') {
      const rawSite = String(params.url || params.website || '').trim();
      if (!this.resolveApprovedWebsite(rawSite)) {
        const msg = `"${rawSite}" is not in the approved website registry.`;
        db.logPcActionAudit({ action, target: rawSite, params, status: 'blocked', requiresConfirmation: false, approved: false, errorMessage: msg });
        return { ok: false, status: 'blocked', executor: 'server_sandbox', message: msg };
      }
    }

    if (action === 'keyboard_type') {
      const fieldHint = String(params.fieldHint || params.target || '').toLowerCase();
      const textVal = String(params.text || '').toLowerCase();
      if (
        /\b(password|passcode|pin|otp|cvv|secret)\b/i.test(fieldHint) ||
        /\b(?:into|in|to|on)\s+(?:the\s+)?(?:password|passcode|pin|otp|cvv|secret)(?:\s+(?:field|box|input))?\b/i.test(textVal)
      ) {
        const msg = 'Refusing automated typing into password or credential fields for safety.';
        db.logPcActionAudit({ action, target: fieldHint || 'password_field', status: 'blocked', requiresConfirmation: false, approved: false, errorMessage: msg });
        return { ok: false, status: 'blocked', executor: 'server_sandbox', message: msg };
      }
    }

    // Require explicit user confirmation for sensitive/destructive actions
    if (SENSITIVE_ACTIONS.has(action) && !approvedByToken) {
      const targetLabel =
        params.app ||
        params.website ||
        params.filePath ||
        params.target ||
        (params.level !== undefined ? `${params.level}%` : action);

      const pending = db.createPendingConfirmation({
        module: 'pc_control',
        action,
        title: `Confirm PC Control: ${action.replace(/_/g, ' ')}`,
        description: `Approve executing "${action.replace(/_/g, ' ')}" targeting "${String(targetLabel).slice(0, 100)}"?`,
        params,
        sessionId,
      });

      db.logPcActionAudit({
        action,
        target: String(targetLabel),
        params,
        status: 'awaiting_confirmation',
        requiresConfirmation: true,
        approved: false,
      });

      return {
        ok: true,
        status: 'awaiting_confirmation',
        executor: 'server_sandbox',
        pendingConfirmation: pending,
        message: `Confirmation required before I execute ${action.replace(/_/g, ' ')} (${String(targetLabel)}). Reply "confirm" or click Approve to proceed.`,
      };
    }

    switch (action) {
      case 'list_approved_apps': {
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: {
            apps: APPROVED_APPS.map((a) => ({ id: a.id, label: a.label })),
            websites: Object.keys(APPROVED_WEBSITE_DOMAINS),
          },
          message: `Approved apps: ${APPROVED_APPS.map((a) => a.label).join(', ')}.`,
        };
      }

      case 'system_info':
      case 'battery_status':
      case 'storage_info':
      case 'companion_status': {
        const metrics = await this.getSystemMetrics();
        db.logPcActionAudit({ action, target: 'host', status: 'executed', approved: true });
        if (action === 'battery_status') {
          return {
            ok: true,
            status: 'executed',
            executor: metrics.companion.online ? 'companion_bridge' : 'server_sandbox',
            data: metrics.battery,
            message: metrics.battery.note,
          };
        }
        if (action === 'storage_info' && metrics.storage) {
          return {
            ok: true,
            status: 'executed',
            executor: 'server_sandbox',
            data: metrics.storage,
            message: `Storage at workspace drive: ${metrics.storage.freeGb} GB free of ${metrics.storage.totalGb} GB (${metrics.storage.usedPct}% used).`,
          };
        }
        if (action === 'companion_status') {
          return {
            ok: true,
            status: 'executed',
            executor: metrics.companion.online ? 'companion_bridge' : 'server_sandbox',
            data: metrics.companion,
            message: metrics.companion.online
              ? `Local Python desktop companion is online at ${metrics.companion.url}.`
              : metrics.companion.error || 'Local desktop companion is offline.',
          };
        }
        return {
          ok: true,
          status: 'executed',
          executor: metrics.companion.online ? 'companion_bridge' : 'server_sandbox',
          data: metrics,
          message: `System metrics (${metrics.platform}/${metrics.arch}): ${metrics.cpuCores} CPU cores, ${metrics.memoryUsedMb}/${metrics.memoryTotalMb} MB RAM (${metrics.memoryUsedPct}% used)${
            metrics.storage ? `, ${metrics.storage.freeGb} GB storage free` : ''
          }.`,
        };
      }

      case 'file_search': {
        const searchRes = this.searchLocalFiles({
          query: params.query,
          extension: params.extension,
          folder: params.folder,
          searchContent: params.searchContent !== false,
          recentOnly: Boolean(params.recentOnly),
          limit: params.limit,
          allowedRootsOverride: input.allowedRootsOverride,
        });
        db.logPcActionAudit({
          action,
          target: String(params.query || params.extension || '*'),
          status: searchRes.ok ? 'executed' : 'blocked',
          errorMessage: searchRes.error,
        });
        if (!searchRes.ok) {
          return { ok: false, status: 'blocked', executor: 'server_sandbox', message: searchRes.error || 'File search blocked.' };
        }
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: searchRes,
          message:
            searchRes.results.length > 0
              ? `Found ${searchRes.results.length} matching file(s): ${searchRes.results
                  .slice(0, 5)
                  .map((f) => f.relativePath)
                  .join(', ')}.`
              : 'No matching files were found inside the approved workspace folders.',
        };
      }

      case 'open_file': {
        const targetPath = String(params.filePath || params.target || '').trim();
        const roots = getAllowedSearchRoots(input.allowedRootsOverride);
        if (!isPathConfinedToRoots(targetPath, roots) || !fs.existsSync(targetPath)) {
          db.logPcActionAudit({
            action,
            target: targetPath,
            status: 'blocked',
            requiresConfirmation: true,
            approved: true,
            errorMessage: 'File missing or outside allowed directories.',
          });
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: 'Access denied or file not found: file path must stay within approved folders.',
          };
        }
        const companionRes = await this.callCompanion('/pc/open-file', { path: path.resolve(targetPath) });
        if (companionRes.ok) {
          db.logPcActionAudit({ action, target: targetPath, status: 'executed', requiresConfirmation: true, approved: true, executor: 'companion_bridge' });
          return {
            ok: true,
            status: 'executed',
            executor: 'companion_bridge',
            data: companionRes.data,
            message: `Opened ${path.basename(targetPath)} via your local desktop companion.`,
          };
        }
        const ext = path.extname(targetPath).slice(1).toLowerCase();
        const preview = extractSearchableFileText(path.resolve(targetPath), ext).slice(0, 600);
        db.logPcActionAudit({ action, target: targetPath, status: 'executed', requiresConfirmation: true, approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { path: path.resolve(targetPath), preview, companionNote: companionRes.error },
          message: `Local desktop launcher is offline in this environment, so I verified ${path.basename(targetPath)} inside approved storage (${preview ? 'preview extracted' : 'ready for desktop launch when companion runs'}).`,
        };
      }

      case 'read_file': {
        const targetPath = String(params.filePath || params.target || '').trim();
        const resolved = this.resolveConfinedPath(targetPath, input.allowedRootsOverride, false);
        if (!resolved.ok || !fs.existsSync(resolved.resolved) || !fs.statSync(resolved.resolved).isFile()) {
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: resolved.ok ? 'Requested file does not exist.' : resolved.error,
          };
        }
        const ext = path.extname(resolved.resolved).slice(1).toLowerCase();
        const text = extractSearchableFileText(resolved.resolved, ext);
        db.logPcActionAudit({ action, target: resolved.resolved, status: 'executed', approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { path: resolved.resolved, fileName: path.basename(resolved.resolved), content: text },
          message: text
            ? `Read ${path.basename(resolved.resolved)} (${text.length} chars):\n\n${text.slice(0, 1200)}${text.length > 1200 ? '...' : ''}`
            : `Verified file ${path.basename(resolved.resolved)} (binary or empty text content).`,
        };
      }

      case 'create_file': {
        const targetPath = String(params.filePath || params.target || '').trim();
        const resolved = this.resolveConfinedPath(targetPath, input.allowedRootsOverride, true);
        if (!resolved.ok) {
          return { ok: false, status: 'blocked', executor: 'server_sandbox', message: resolved.error };
        }
        const content = typeof params.content === 'string' ? params.content : '';
        if (fs.existsSync(resolved.resolved) && !approvedByToken) {
          const pending = db.createPendingConfirmation({
            module: 'pc_control',
            action: 'create_file',
            title: `Overwrite Existing File: ${path.basename(resolved.resolved)}`,
            description: `File "${path.basename(resolved.resolved)}" already exists. Confirm overwriting it?`,
            params: { ...params, filePath: resolved.resolved },
            sessionId,
          });
          return {
            ok: true,
            status: 'awaiting_confirmation',
            executor: 'server_sandbox',
            pendingConfirmation: pending,
            message: `File "${path.basename(resolved.resolved)}" already exists. Reply "confirm" or click Approve before I overwrite it.`,
          };
        }
        fs.mkdirSync(path.dirname(resolved.resolved), { recursive: true });
        fs.writeFileSync(resolved.resolved, content, 'utf8');
        db.logPcActionAudit({ action, target: resolved.resolved, status: 'executed', approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { path: resolved.resolved, bytes: Buffer.byteLength(content, 'utf8') },
          message: `Created file ${path.basename(resolved.resolved)} inside workspace.`,
        };
      }

      case 'duplicate_scan': {
        const scan = this.scanDuplicateFiles({
          folder: params.folder ? String(params.folder) : undefined,
          allowedRootsOverride: input.allowedRootsOverride,
        });
        if (!scan.ok) {
          return { ok: false, status: 'blocked', executor: 'server_sandbox', message: scan.error || 'Duplicate scan blocked.' };
        }
        db.logPcActionAudit({ action, target: String(params.folder || 'workspace'), status: 'executed', approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: scan,
          message:
            scan.duplicateGroups.length > 0
              ? `Scanned ${scan.totalScanned} file(s) and found ${scan.duplicateGroups.length} duplicate group(s):\n${scan.duplicateGroups
                  .slice(0, 5)
                  .map((g, i) => `${i + 1}. (${g.sizeBytes} bytes, hash ${g.hash}): ${g.files.map((f) => path.relative(process.cwd(), f)).join(' == ')}`)
                  .join('\n')}`
              : `Scanned ${scan.totalScanned} file(s) in workspace; no duplicate files were found.`,
        };
      }

      case 'organize_files': {
        const targetDir = params.folder ? String(params.folder) : ensureSafeWorkspaceDir();
        const resolved = this.resolveConfinedPath(targetDir, input.allowedRootsOverride, true);
        if (!resolved.ok || !fs.existsSync(resolved.resolved) || !fs.statSync(resolved.resolved).isDirectory()) {
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: resolved.ok ? 'Target folder does not exist inside approved workspace.' : resolved.error,
          };
        }
        const entries = fs.readdirSync(resolved.resolved, { withFileTypes: true }).filter((e) => e.isFile());
        const moved: Array<{ file: string; destFolder: string }> = [];
        const categoryForExt = (ext: string) => {
          if (['pdf', 'docx', 'txt', 'md'].includes(ext)) return 'documents';
          if (['csv', 'xlsx', 'json'].includes(ext)) return 'data';
          if (['png', 'jpg', 'jpeg'].includes(ext)) return 'images';
          if (['ts', 'tsx', 'js', 'py', 'html', 'css'].includes(ext)) return 'code';
          return 'other';
        };
        for (const ent of entries) {
          if (BLOCKED_PATH_SEGMENTS.has(ent.name) || ent.name.startsWith('.env')) continue;
          const ext = path.extname(ent.name).slice(1).toLowerCase();
          const bucket = categoryForExt(ext);
          const bucketDir = path.join(resolved.resolved, bucket);
          fs.mkdirSync(bucketDir, { recursive: true });
          const src = path.join(resolved.resolved, ent.name);
          const dst = path.join(bucketDir, ent.name);
          if (!fs.existsSync(dst)) {
            fs.renameSync(src, dst);
            moved.push({ file: ent.name, destFolder: bucket });
          }
        }
        db.logPcActionAudit({ action, target: resolved.resolved, status: 'executed', requiresConfirmation: true, approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { baseDir: resolved.resolved, moved },
          message:
            moved.length > 0
              ? `Organized ${moved.length} file(s) by type inside ${path.basename(resolved.resolved)} (${Array.from(new Set(moved.map((m) => m.destFolder))).join(', ')}).`
              : `No loose files to organize inside ${path.basename(resolved.resolved)}.`,
        };
      }

      case 'net_connectivity': {
        const netReport = await this.checkInternetConnectivity();
        db.logPcActionAudit({ action, target: 'internet', status: 'executed', approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: netReport,
          message: netReport.message,
        };
      }

      case 'delete_file': {
        const targetPath = String(params.filePath || params.target || '').trim();
        const mutableRoots = getAllowedMutableRoots(input.allowedRootsOverride);
        const resolved = this.resolveConfinedPath(targetPath, input.allowedRootsOverride, true);
        if (!resolved.ok || !isPathConfinedToRoots(resolved.resolved, mutableRoots)) {
          db.logPcActionAudit({
            action,
            target: targetPath,
            status: 'blocked',
            requiresConfirmation: true,
            approved: true,
            errorMessage: 'Delete restricted to workspace / JARVIS_ALLOWED_DIRS only.',
          });
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: 'File deletion is restricted to approved workspace / JARVIS_ALLOWED_DIRS folders for safety.',
          };
        }
        if (!fs.existsSync(resolved.resolved)) {
          return { ok: false, status: 'failed', executor: 'server_sandbox', message: 'Target file does not exist.' };
        }
        fs.unlinkSync(resolved.resolved);
        db.logPcActionAudit({ action, target: resolved.resolved, status: 'executed', requiresConfirmation: true, approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { deleted: resolved.resolved },
          message: `Confirmed and deleted ${path.basename(resolved.resolved)}.`,
        };
      }

      case 'list_running_apps': {
        const compRes = await this.callCompanion('/pc/running-apps');
        if (compRes.ok && compRes.data) {
          const apps = Array.isArray(compRes.data.apps) ? compRes.data.apps : [];
          db.logPcActionAudit({ action, target: 'host', status: 'executed', approved: true, executor: 'companion_bridge' });
          return {
            ok: true,
            status: 'executed',
            executor: 'companion_bridge',
            data: compRes.data,
            message: apps.length
              ? `Running processes (${apps.length}): ${apps.slice(0, 6).map((a: any) => a.name).join(', ')}.`
              : 'No running desktop apps returned.',
          };
        }
        return {
          ok: true,
          status: 'executed',
          executor: 'server_sandbox',
          data: { apps: [{ pid: process.pid, name: 'jee-jarvis-server (node)', memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)) }] },
          message: 'Host Windows process list requires the local Windows companion. Currently monitoring server host process only.',
        };
      }

      case 'wifi_status': {
        const metrics = await this.getSystemMetrics();
        const compRes = metrics.companion.online ? await this.callCompanion('/pc/system') : { ok: false, data: null };
        const wifi = compRes.ok && compRes.data?.wifi ? compRes.data.wifi : metrics.wifi;
        return {
          ok: true,
          status: 'executed',
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
          data: wifi,
          message: wifi?.connected
            ? `Network connected${wifi.ssid ? ` (${wifi.ssid}${wifi.signal ? `, signal ${wifi.signal}` : ''})` : ''}.`
            : 'No active Wi-Fi interface detected.',
        };
      }

      case 'open_app':
      case 'close_app':
      case 'switch_app':
      case 'minimize_app':
      case 'maximize_app':
      case 'check_app_status': {
        const appName = String(params.app || params.target || '').trim();
        const app = this.resolveApprovedApp(appName);
        if (!app) {
          db.logPcActionAudit({ action, target: appName, status: 'blocked', errorMessage: 'Application not on allowlist.' });
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: `Application "${appName}" is not in JARVIS's approved application allowlist.`,
          };
        }
        const companionEndpoint =
          action === 'open_app'
            ? '/pc/open-app'
            : action === 'close_app'
            ? '/pc/close-app'
            : action === 'check_app_status'
            ? '/pc/app-status'
            : action === 'switch_app' || action === 'minimize_app' || action === 'maximize_app'
            ? '/pc/window'
            : '/pc/app-status';
        const compPayload =
          companionEndpoint === '/pc/window'
            ? { appId: app.id, mode: action === 'minimize_app' ? 'minimize' : action === 'maximize_app' ? 'maximize' : 'switch' }
            : { appId: app.id };
        const compRes = await this.callCompanion(companionEndpoint, compPayload);
        if (compRes.ok) {
          db.logPcActionAudit({ action, target: app.id, status: 'executed', requiresConfirmation: SENSITIVE_ACTIONS.has(action), approved: true, executor: 'companion_bridge' });
          return {
            ok: true,
            status: 'executed',
            executor: 'companion_bridge',
            data: compRes.data,
            message: compRes.data?.message || `${action.replace(/_/g, ' ')} executed for ${app.label}.`,
          };
        }

        // Honest reporting when running in web container without server-side companion
        db.logPcActionAudit({
          action,
          target: app.id,
          status: 'companion_offline',
          requiresConfirmation: SENSITIVE_ACTIONS.has(action),
          approved: true,
          errorMessage: compRes.error,
        });
        return {
          ok: false,
          status: 'failed',
          executor: 'server_sandbox',
          data: {
            appId: app.id,
            label: app.label,
            windowMode: action === 'minimize_app' ? 'minimize' : action === 'maximize_app' ? 'maximize' : 'switch',
            approved: true,
            companionRequired: true,
            openUrlFallback: action === 'open_app' ? app.defaultWebUrl : undefined,
          },
          message: `${app.label} is approved, and OS-level "${action.replace(/_/g, ' ')}" is ready for your Local Windows Companion (connect companion in Computer Operator if running on your PC).`,
        };
      }

      case 'open_folder': {
        const targetPath = String(params.folderPath || params.filePath || params.target || '').trim();
        const roots = getAllowedSearchRoots(input.allowedRootsOverride);
        if (!isPathConfinedToRoots(targetPath, roots) || !fs.existsSync(targetPath)) {
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: 'Access denied or folder not found: folder path must stay inside approved roots.',
          };
        }
        const compRes = await this.callCompanion('/pc/open-folder', { path: path.resolve(targetPath) });
        db.logPcActionAudit({ action, target: targetPath, status: 'executed', requiresConfirmation: true, approved: true, executor: compRes.ok ? 'companion_bridge' : 'server_sandbox' });
        return {
          ok: true,
          status: 'executed',
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
          data: { path: path.resolve(targetPath) },
          message: compRes.ok
            ? `Opened folder ${path.basename(targetPath)} in File Explorer.`
            : `Verified folder ${path.basename(targetPath)} (${path.resolve(targetPath)}). Use the Local Windows Companion to open it in Explorer.`,
        };
      }

      case 'create_folder':
      case 'rename_file':
      case 'copy_file':
      case 'move_file': {
        const mutableRoots = getAllowedMutableRoots(input.allowedRootsOverride);
        const rawTarget = String(params.folderPath || params.sourcePath || params.filePath || params.target || '').trim();
        const confinedTarget = this.resolveConfinedPath(rawTarget, input.allowedRootsOverride, true);
        if (!confinedTarget.ok || !isPathConfinedToRoots(confinedTarget.resolved, mutableRoots)) {
          const compEndpoint =
            action === 'create_folder'
              ? '/pc/files/create-folder'
              : action === 'rename_file'
              ? '/pc/files/rename'
              : action === 'copy_file'
              ? '/pc/files/copy'
              : '/pc/files/move';
          const compRes = await this.callCompanion(compEndpoint, params);
          if (compRes.ok) {
            db.logPcActionAudit({ action, target: rawTarget, status: 'executed', requiresConfirmation: true, approved: true, executor: 'companion_bridge' });
            return {
              ok: true,
              status: 'executed',
              executor: 'companion_bridge',
              data: compRes.data,
              message: compRes.data?.message || `${action.replace(/_/g, ' ')} executed on desktop.`,
            };
          }
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            data: { companionRequired: true, action, params },
            message: `File mutation "${action.replace(/_/g, ' ')}" requires an approved path inside workspace/ or JARVIS_ALLOWED_DIRS (or Local Windows Companion connected).`,
          };
        }

        const resolvedTarget = confinedTarget.resolved;
        if (action === 'create_folder') {
          fs.mkdirSync(resolvedTarget, { recursive: true });
          db.logPcActionAudit({ action, target: resolvedTarget, status: 'executed', requiresConfirmation: true, approved: true });
          return { ok: true, status: 'executed', executor: 'server_sandbox', data: { path: resolvedTarget }, message: `Created folder ${path.basename(resolvedTarget)} in workspace.` };
        }
        if (action === 'rename_file') {
          const newName = String(params.newName || '').trim();
          if (!newName || newName.includes('/') || newName.includes('\\')) {
            return { ok: false, status: 'blocked', executor: 'server_sandbox', message: 'Invalid new file name.' };
          }
          const dest = path.resolve(path.dirname(resolvedTarget), newName);
          if (!isPathConfinedToRoots(dest, mutableRoots) || fs.existsSync(dest)) {
            return { ok: false, status: 'blocked', executor: 'server_sandbox', message: 'Destination name invalid or already exists.' };
          }
          if (!fs.existsSync(resolvedTarget)) {
            return { ok: false, status: 'failed', executor: 'server_sandbox', message: 'Source file does not exist.' };
          }
          fs.renameSync(resolvedTarget, dest);
          db.logPcActionAudit({ action, target: dest, status: 'executed', requiresConfirmation: true, approved: true });
          return { ok: true, status: 'executed', executor: 'server_sandbox', data: { path: dest }, message: `Renamed to ${newName}.` };
        }
        const rawDest = String(params.destPath || '').trim();
        const confinedDest = this.resolveConfinedPath(rawDest, input.allowedRootsOverride, true);
        if (!confinedDest.ok || !isPathConfinedToRoots(confinedDest.resolved, mutableRoots)) {
          return { ok: false, status: 'blocked', executor: 'server_sandbox', message: 'Destination path must stay inside allowed directories.' };
        }
        if (!fs.existsSync(resolvedTarget)) {
          return { ok: false, status: 'failed', executor: 'server_sandbox', message: 'Source file does not exist.' };
        }
        const resolvedDest = fs.existsSync(confinedDest.resolved) && fs.statSync(confinedDest.resolved).isDirectory()
          ? path.join(confinedDest.resolved, path.basename(resolvedTarget))
          : confinedDest.resolved;
        if (fs.existsSync(resolvedDest) && !params.overwrite) {
          return { ok: false, status: 'failed', executor: 'server_sandbox', message: `Target "${path.basename(resolvedDest)}" already exists (overwrite disabled).` };
        }
        fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
        if (action === 'copy_file') {
          fs.copyFileSync(resolvedTarget, resolvedDest);
        } else {
          fs.renameSync(resolvedTarget, resolvedDest);
        }
        db.logPcActionAudit({ action, target: resolvedDest, status: 'executed', requiresConfirmation: true, approved: true });
        return { ok: true, status: 'executed', executor: 'server_sandbox', data: { path: resolvedDest }, message: `${action === 'copy_file' ? 'Copied' : 'Moved'} ${path.basename(resolvedTarget)} to ${path.relative(process.cwd(), resolvedDest)}.` };
      }

      case 'open_project':
      case 'run_project': {
        const query = String(params.query || params.project || params.path || '').trim();
        const roots = getAllowedSearchRoots(input.allowedRootsOverride);
        const candidates: Array<{ name: string; path: string; markers: string[] }> = [];
        for (const root of roots) {
          if (!fs.existsSync(root)) continue;
          const pkgPath = path.join(root, 'package.json');
          if (fs.existsSync(pkgPath)) {
            candidates.push({ name: path.basename(root), path: root, markers: ['package.json'] });
          }
          try {
            for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
              if (!ent.isDirectory() || BLOCKED_PATH_SEGMENTS.has(ent.name)) continue;
              const sub = path.join(root, ent.name);
              const subMarkers = ['package.json', 'pyproject.toml', 'requirements.txt'].filter((m) => fs.existsSync(path.join(sub, m)));
              if (subMarkers.length > 0 && (!query || ent.name.toLowerCase().includes(query.toLowerCase()) || sub.toLowerCase().includes(query.toLowerCase()))) {
                candidates.push({ name: ent.name, path: sub, markers: subMarkers });
              }
            }
          } catch {
            // ignore unreadable dir
          }
        }
        const unique = Array.from(new Map(candidates.map((c) => [c.path, c])).values());
        const targetProj = params.path
          ? unique.find((u) => path.resolve(u.path) === path.resolve(String(params.path))) || (isPathConfinedToRoots(String(params.path), roots) ? { name: path.basename(String(params.path)), path: path.resolve(String(params.path)), markers: [] } : null)
          : unique.find((u) => !query || u.name.toLowerCase().includes(query.toLowerCase())) || unique[0] || null;

        if (!targetProj) {
          return { ok: false, status: 'failed', executor: 'server_sandbox', message: `No project matching "${query || 'workspace'}" was found inside approved roots.` };
        }
        const mode = action === 'run_project' ? 'run' : 'open';
        const compRes = await this.callCompanion('/pc/projects/run', { path: targetProj.path, mode });
        db.logPcActionAudit({ action, target: targetProj.path, status: compRes.ok ? 'executed' : 'companion_offline', requiresConfirmation: true, approved: true });
        return {
          ok: true,
          status: 'executed',
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
          data: { project: targetProj, mode, companionExecuted: compRes.ok },
          message: compRes.ok
            ? compRes.data?.message || `${mode === 'run' ? 'Started' : 'Opened'} project ${targetProj.name}.`
            : `Project "${targetProj.name}" located (${targetProj.path}). Connect your Local Windows Companion to ${mode === 'run' ? 'start its dev runner' : 'launch it in VS Code'} on your desktop.`,
        };
      }

      case 'open_website': {
        const target = String(params.website || params.url || params.target || '').trim();
        const resolved = this.resolveApprovedWebsite(target);
        if (!resolved) {
          db.logPcActionAudit({ action, target, status: 'blocked', errorMessage: 'Website domain not on allowlist.' });
          return {
            ok: false,
            status: 'blocked',
            executor: 'server_sandbox',
            message: `Website "${target}" is not in the approved safe domains allowlist.`,
          };
        }
        const compRes = await this.callCompanion('/pc/open-website', { url: resolved.url });
        db.logPcActionAudit({
          action,
          target: resolved.url,
          status: compRes.ok ? 'executed' : 'browser_handoff',
          requiresConfirmation: true,
          approved: true,
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
        });
        return {
          ok: true,
          status: 'executed',
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
          data: { url: resolved.url, domain: resolved.domain, companionExecuted: compRes.ok },
          message: compRes.ok
            ? `Opened ${resolved.url} via your local companion.`
            : `Approved safe link ready: ${resolved.url}. (Local companion is offline, so you can open the verified link directly from the card.)`,
        };
      }

      case 'volume_set':
      case 'volume_mute':
      case 'volume_unmute': {
        if (action === 'volume_mute') {
          softwareVolumeState = { ...softwareVolumeState, muted: true };
        } else if (action === 'volume_unmute') {
          softwareVolumeState = { ...softwareVolumeState, muted: false };
        } else {
          const lvl = Math.max(0, Math.min(100, Math.round(Number(params.level ?? softwareVolumeState.level))));
          softwareVolumeState = { level: lvl, muted: lvl === 0 };
        }
        const compRes = await this.callCompanion('/pc/volume', {
          action,
          level: softwareVolumeState.level,
          muted: softwareVolumeState.muted,
        });
        db.logPcActionAudit({
          action,
          target: `${softwareVolumeState.level}%`,
          status: 'executed',
          requiresConfirmation: true,
          approved: true,
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
        });
        return {
          ok: true,
          status: 'executed',
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
          data: { ...softwareVolumeState, osSynced: compRes.ok },
          message: compRes.ok
            ? `System volume updated: ${softwareVolumeState.muted ? 'Muted' : `${softwareVolumeState.level}%`}.`
            : `JARVIS audio preference set to ${softwareVolumeState.muted ? 'Muted' : `${softwareVolumeState.level}%`} (Windows system mixer updates when Local Companion is paired).`,
        };
      }

      case 'brightness_set': {
        const level = Math.max(5, Math.min(100, Math.round(Number(params.level ?? 70))));
        const compRes = await this.callCompanion('/pc/brightness', { level });
        db.logPcActionAudit({
          action,
          target: `${level}%`,
          status: compRes.ok ? 'executed' : 'companion_offline',
          requiresConfirmation: true,
          approved: true,
          executor: compRes.ok ? 'companion_bridge' : 'server_sandbox',
        });
        if (!compRes.ok) {
          return {
            ok: false,
            status: 'failed',
            executor: 'server_sandbox',
            data: { level, companionRequired: true },
            message: `Screen brightness adjustment (${level}%) requires the Local Windows Companion (${compRes.error}).`,
          };
        }
        return {
          ok: true,
          status: 'executed',
          executor: 'companion_bridge',
          data: compRes.data,
          message: compRes.data?.message || `Screen brightness set to ${level}%.`,
        };
      }

      case 'keyboard_type':
      case 'keyboard_shortcut':
      case 'mouse_move':
      case 'mouse_scroll':
      case 'mouse_click':
      case 'mouse_double_click':
      case 'mouse_right_click': {
        if (action === 'keyboard_type') {
          const txt = String(params.text || '');
          if (/\b(?:password|passcode|pin|otp|api[_\s]?key)\b/i.test(String(params.fieldHint || '')) || txt.length === 0) {
            db.logPcActionAudit({ action, target: 'blocked_input', status: 'blocked', errorMessage: 'Empty text or sensitive password field blocked.' });
            return {
              ok: false,
              status: 'blocked',
              executor: 'server_sandbox',
              message: txt.length === 0 ? 'Text to type cannot be empty.' : 'Refusing automated typing into password or credential fields for safety.',
            };
          }
        }
        if (action === 'keyboard_shortcut') {
          const sc = String(params.shortcut || '').trim().toLowerCase();
          if (!APPROVED_KEY_SHORTCUTS.has(sc)) {
            db.logPcActionAudit({ action, target: sc, status: 'blocked', errorMessage: 'Shortcut not allowlisted.' });
            return {
              ok: false,
              status: 'blocked',
              executor: 'server_sandbox',
              message: `Keyboard shortcut "${sc}" is not in the approved shortcut allowlist (${Array.from(APPROVED_KEY_SHORTCUTS).join(', ')}).`,
            };
          }
        }
        const compRes = await this.callCompanion('/pc/input', {
          action,
          text: params.text,
          shortcut: params.shortcut,
          delta: params.delta,
          button: params.button,
          x: params.x,
          y: params.y,
        });
        if (!compRes.ok) {
          db.logPcActionAudit({ action, target: String(params.shortcut || params.text || action), status: 'companion_offline', requiresConfirmation: true, approved: true, errorMessage: compRes.error });
          return {
            ok: false,
            status: 'failed',
            executor: 'server_sandbox',
            data: { companionRequired: true, action, params },
            message: `Desktop input action "${action.replace(/_/g, ' ')}" cannot execute directly because your Local Windows Companion is not connected (${compRes.error}). Start companion/jarvis_companion.py on your PC to enable real OS mouse & keyboard control.`,
          };
        }
        db.logPcActionAudit({ action, target: String(params.shortcut || action), status: 'executed', requiresConfirmation: true, approved: true, executor: 'companion_bridge' });
        return {
          ok: true,
          status: 'executed',
          executor: 'companion_bridge',
          data: compRes.data,
          message: compRes.data?.message || `Executed ${action.replace(/_/g, ' ')}.`,
        };
      }

      default:
        db.logPcActionAudit({ action: String(action), status: 'blocked', errorMessage: 'Unknown action.' });
        return {
          ok: false,
          status: 'blocked',
          executor: 'server_sandbox',
          message: `Unsupported PC control operation "${String(action)}".`,
        };
    }
  }
}
