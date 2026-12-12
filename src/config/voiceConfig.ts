import type { FishVoiceOption } from '../types';

export const DEFAULT_FISH_VOICE_ID = '76de3cc618454f5a9bb50863db63e409';

export const REMOVED_LEGACY_FISH_VOICE_IDS = new Set<string>([
  '933563129e564b19a115bedd57b7406a',
  'c742ee30e8f84c7d89a22827ca8aa4ff',
  '8d6099dd938949d584f57dceb9c734f3',
  'default',
  '58b7fe5bbc584bd29d16f0a909114620',
  '2f31179be6774d7a8d45c3c68e6bbd4b',
  'bf322df2096a46f18c579d0baa36f41d',
]);

export const FISH_VOICE_PRESETS: FishVoiceOption[] = [
  {
    id: '76de3cc618454f5a9bb50863db63e409',
    name: 'Suprise',
    description: 'Configured Fish Audio persona voice model.',
    isDefault: true,
  },
  {
    id: '0585ed24e8aa4074ab462a1ad78751e5',
    name: 'Anirudh',
    description: 'Alternate selected Fish Audio voice profile.',
  },
  {
    id: 'cf50aed701cd4c1cbe60c4d306192079',
    name: 'Madara',
    description: 'Custom Fish Audio voice model.',
  },
  {
    id: 'f9f460f0347b47039b4dcba199f745f9',
    name: 'Mario',
    description: 'Energetic, precise technical delivery for STEM problem-solving.',
  },
  {
    id: '65c3640b94a942c6abc56eb727740a64',
    name: 'Arjun Das',
    description: 'Deep, calm, authoritative Fish Audio voice profile.',
  },
];

export function normalizeFishVoiceId(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed || trimmed.toLowerCase() === 'default') return '';
  const urlMatch = trimmed.match(/fish\.audio\/(?:m|model|voice)\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const queryMatch = trimmed.match(/[?&](?:model|id|reference_id)=([A-Za-z0-9_-]+)/i);
  if (queryMatch?.[1]) return queryMatch[1];
  return trimmed.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
}
