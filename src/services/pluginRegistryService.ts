import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { PluginDefinitionRecord } from '../types';

const BUILTIN_PLUGINS: Array<Omit<PluginDefinitionRecord, 'updatedAt'>> = [
  {
    id: 'plugin_math_solver',
    name: 'Symbolic Math & Unit Engine',
    version: '2.1.0',
    description: 'Deterministic algebra, calculus, matrix, and scientific constant calculator.',
    category: 'math',
    permissions: ['math:evaluate'],
    enabled: true,
    isBuiltin: true,
    status: 'active',
  },
  {
    id: 'plugin_open_meteo',
    name: 'Live Weather Telemetry',
    version: '1.4.0',
    description: 'Keyless real-time weather & forecasts via Open-Meteo API.',
    category: 'web',
    permissions: ['network:open-meteo'],
    enabled: true,
    isBuiltin: true,
    status: 'active',
  },
  {
    id: 'plugin_data_profiler',
    name: 'CSV & JSON Data Science Profiler',
    version: '1.0.0',
    description: 'Statistical schema inference, anomaly detection, and cleaned CSV/JSON previews.',
    category: 'data',
    permissions: ['data:read_upload'],
    enabled: true,
    isBuiltin: true,
    status: 'active',
  },
  {
    id: 'plugin_knowledge_graph',
    name: 'Semantic Knowledge Graph Builder',
    version: '1.0.0',
    description: 'Links documents, research sessions, tasks, and JEE chapters into an explorable graph.',
    category: 'data',
    permissions: ['db:read_workspace'],
    enabled: true,
    isBuiltin: true,
    status: 'active',
  },
  {
    id: 'plugin_google_workspace',
    name: 'Google Workspace OAuth Bridge',
    version: '2.0.0',
    description: 'Gmail inbox/compose and Google Calendar read/write with human confirmation gates.',
    category: 'workspace',
    permissions: ['oauth:gmail', 'oauth:calendar', 'confirmation:required_for_send'],
    enabled: true,
    isBuiltin: true,
    status: 'requires_config',
  },
  {
    id: 'plugin_windows_companion',
    name: 'Local Windows Companion Bridge',
    version: '1.5.0',
    description: 'Connects to 127.0.0.1:8765 with token auth for desktop app launching and system telemetry.',
    category: 'desktop',
    permissions: ['local_companion:http', 'confirmation:required_for_destructive'],
    enabled: true,
    isBuiltin: true,
    status: 'requires_config',
  },
];

export class PluginRegistryService {
  static ensureSeeded(): void {
    const db = getJarvisDatabase();
    const existing = db.listPlugins();
    const existingIds = new Set(existing.map((p) => p.id));
    for (const p of BUILTIN_PLUGINS) {
      if (!existingIds.has(p.id)) {
        db.upsertPlugin(p);
      }
    }
  }

  static listPlugins(): PluginDefinitionRecord[] {
    this.ensureSeeded();
    const db = getJarvisDatabase();
    const list = db.listPlugins();
    const hasGoogle = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim());
    return list.map((p) => {
      if (p.id === 'plugin_google_workspace') {
        return {
          ...p,
          status: !p.enabled ? 'disabled' : hasGoogle ? 'active' : 'requires_config',
        };
      }
      return p;
    });
  }

  static setPluginEnabled(id: string, enabled: boolean): PluginDefinitionRecord | null {
    this.ensureSeeded();
    return getJarvisDatabase().setPluginEnabled(id, enabled);
  }
}
