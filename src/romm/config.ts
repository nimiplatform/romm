import {
  CHEAT_FORMATS,
  PLATFORMS,
  PLAY_STATUSES,
  ROM_REGIONS,
  type CheatFormat,
  type CoverMotif,
  type PlatformId,
  type PlayStatus,
  type RomRegion,
} from './types';

export interface PlatformMeta {
  readonly id: PlatformId;
  readonly label: string;
  readonly shortLabel: string;
  readonly manufacturer: string;
  readonly launchYear: number;
  readonly accent: string;
  readonly accentDeep: string;
  readonly fileExt: string;
  readonly shellStyle: 'cartridge' | 'handheld' | 'jewel' | 'longbox' | 'arcade';
  readonly launchBoxName: string;
}

export const PLATFORM_META: Readonly<Record<PlatformId, PlatformMeta>> = {
  snes: {
    id: 'snes',
    label: 'Super Nintendo',
    shortLabel: 'SNES',
    manufacturer: 'Nintendo',
    launchYear: 1990,
    accent: '#8B74E8',
    accentDeep: '#4C369E',
    fileExt: '.sfc',
    shellStyle: 'cartridge',
    launchBoxName: 'Super Nintendo Entertainment System',
  },
  gba: {
    id: 'gba',
    label: 'Game Boy Advance',
    shortLabel: 'GBA',
    manufacturer: 'Nintendo',
    launchYear: 2001,
    accent: '#6366F1',
    accentDeep: '#3730A3',
    fileExt: '.gba',
    shellStyle: 'handheld',
    launchBoxName: 'Nintendo Game Boy Advance',
  },
  psx: {
    id: 'psx',
    label: 'PlayStation',
    shortLabel: 'PSX',
    manufacturer: 'Sony',
    launchYear: 1994,
    accent: '#38BDF8',
    accentDeep: '#0369A1',
    fileExt: '.chd',
    shellStyle: 'jewel',
    launchBoxName: 'Sony Playstation',
  },
  n64: {
    id: 'n64',
    label: 'Nintendo 64',
    shortLabel: 'N64',
    manufacturer: 'Nintendo',
    launchYear: 1996,
    accent: '#34D399',
    accentDeep: '#047857',
    fileExt: '.z64',
    shellStyle: 'cartridge',
    launchBoxName: 'Nintendo 64',
  },
  saturn: {
    id: 'saturn',
    label: 'Sega Saturn',
    shortLabel: 'Saturn',
    manufacturer: 'Sega',
    launchYear: 1994,
    accent: '#F59E0B',
    accentDeep: '#B45309',
    fileExt: '.chd',
    shellStyle: 'longbox',
    launchBoxName: 'Sega Saturn',
  },
  dreamcast: {
    id: 'dreamcast',
    label: 'Dreamcast',
    shortLabel: 'DC',
    manufacturer: 'Sega',
    launchYear: 1998,
    accent: '#FB7185',
    accentDeep: '#BE123C',
    fileExt: '.gdi',
    shellStyle: 'jewel',
    launchBoxName: 'Sega Dreamcast',
  },
  arcade: {
    id: 'arcade',
    label: 'Arcade',
    shortLabel: 'Arcade',
    manufacturer: 'MVS / CPS-2',
    launchYear: 1990,
    accent: '#E1A38D',
    accentDeep: '#9A4B33',
    fileExt: '.zip',
    shellStyle: 'arcade',
    launchBoxName: 'Arcade',
  },
};

export interface PlayStatusMeta {
  readonly id: PlayStatus;
  readonly label: string;
  readonly shortLabel: string;
  readonly toneClass: string;
}

export const PLAY_STATUS_META: Readonly<Record<PlayStatus, PlayStatusMeta>> = {
  backlog: {
    id: 'backlog',
    label: 'Backlog',
    shortLabel: 'Backlog',
    toneClass: 'romm-status-backlog',
  },
  playing: {
    id: 'playing',
    label: 'Playing',
    shortLabel: 'Playing',
    toneClass: 'romm-status-playing',
  },
  beaten: {
    id: 'beaten',
    label: 'Beaten',
    shortLabel: 'Beaten',
    toneClass: 'romm-status-beaten',
  },
  completed: {
    id: 'completed',
    label: '100% Completed',
    shortLabel: '100%',
    toneClass: 'romm-status-completed',
  },
};

export const REGION_META: Readonly<
  Record<RomRegion, { readonly code: RomRegion; readonly label: string }>
> = {
  USA: { code: 'USA', label: 'North America (NTSC-U)' },
  JPN: { code: 'JPN', label: 'Japan (NTSC-J)' },
  EUR: { code: 'EUR', label: 'Europe (PAL)' },
  World: { code: 'World', label: 'World / Multi-Region' },
};

const PLATFORM_PALETTES: Readonly<Record<PlatformId, readonly [string, string, string][]>> = {
  snes: [
    ['#312169', '#553E98', '#E1A38D'],
    ['#1B2B4B', '#4338CA', '#FBBF24'],
    ['#2E1A47', '#7C3AED', '#67E8F9'],
  ],
  gba: [
    ['#1E1B4B', '#4F46E5', '#38BDF8'],
    ['#2A1747', '#7E22CE', '#F472B6'],
    ['#162A3E', '#2563EB', '#F59E0B'],
  ],
  psx: [
    ['#0F172A', '#1E3A8A', '#38BDF8'],
    ['#1F122B', '#6D28D9', '#E1A38D'],
    ['#18181B', '#3F3F46', '#FB7185'],
  ],
  n64: [
    ['#0E2F26', '#047857', '#FDE047'],
    ['#1D1B4B', '#4338CA', '#34D399'],
    ['#2B193D', '#7C3AED', '#FBBF24'],
  ],
  saturn: [
    ['#2D1C0B', '#B45309', '#FDE68A'],
    ['#1C192E', '#4C1D95', '#F59E0B'],
    ['#0E2235', '#0369A1', '#FBBF24'],
  ],
  dreamcast: [
    ['#331022', '#BE123C', '#FDA4AF'],
    ['#14253D', '#0284C7', '#FB7185'],
    ['#261439', '#7E22CE', '#F97316'],
  ],
  arcade: [
    ['#361812', '#9A3412', '#FDBA74'],
    ['#291233', '#7E22CE', '#F43F5E'],
    ['#112432', '#0369A1', '#FACC15'],
  ],
};

const MOTIFS: readonly CoverMotif[] = [
  'starfield',
  'grid',
  'crest',
  'circuit',
  'crystal',
  'orbit',
  'arcade',
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

export function defaultPaletteForPlatform(
  platform: PlatformId,
  seed = '',
): readonly [string, string, string] {
  const options = PLATFORM_PALETTES[platform];
  const idx = seed ? hashString(seed) % options.length : 0;
  return options[idx];
}

export function pickMotifForTitle(title: string, platform: PlatformId): CoverMotif {
  if (platform === 'arcade') return 'arcade';
  const idx = hashString(`${platform}:${title}`) % MOTIFS.length;
  return MOTIFS[idx];
}

export function normalizePlatformId(
  raw: unknown,
  fallback: PlatformId = 'snes',
): PlatformId {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  if ((PLATFORMS as readonly string[]).includes(cleaned)) {
    return cleaned as PlatformId;
  }
  if (cleaned.includes('super nintendo') || cleaned.includes('super famicom') || cleaned === 'sfc') {
    return 'snes';
  }
  if (cleaned.includes('game boy advance') || cleaned.includes('gameboy advance')) {
    return 'gba';
  }
  if (
    cleaned === 'ps1' ||
    cleaned === 'ps' ||
    cleaned.includes('playstation') ||
    cleaned.includes('psone')
  ) {
    return 'psx';
  }
  if (cleaned.includes('nintendo 64') || cleaned === 'nintendo64') {
    return 'n64';
  }
  if (cleaned.includes('saturn')) {
    return 'saturn';
  }
  if (cleaned.includes('dreamcast') || cleaned === 'dc') {
    return 'dreamcast';
  }
  if (
    cleaned.includes('arcade') ||
    cleaned.includes('mame') ||
    cleaned.includes('neo geo') ||
    cleaned.includes('neogeo') ||
    cleaned.includes('cps')
  ) {
    return 'arcade';
  }
  return fallback;
}

export function normalizePlayStatus(
  raw: unknown,
  fallback: PlayStatus = 'backlog',
): PlayStatus {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  if ((PLAY_STATUSES as readonly string[]).includes(cleaned)) {
    return cleaned as PlayStatus;
  }
  if (cleaned.includes('100') || cleaned.includes('complete') || cleaned.includes('master')) {
    return 'completed';
  }
  if (cleaned.includes('beat') || cleaned.includes('clear') || cleaned.includes('finish')) {
    return 'beaten';
  }
  if (cleaned.includes('play') || cleaned.includes('progress') || cleaned.includes('active')) {
    return 'playing';
  }
  return fallback;
}

export function normalizeRegion(raw: unknown, fallback: RomRegion = 'USA'): RomRegion {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toUpperCase();
  if ((ROM_REGIONS as readonly string[]).includes(cleaned)) {
    return cleaned as RomRegion;
  }
  if (cleaned.includes('NORTH AMERICA') || cleaned === 'US' || cleaned === 'NTSC-U') return 'USA';
  if (cleaned.includes('JAPAN') || cleaned === 'JP' || cleaned === 'NTSC-J') return 'JPN';
  if (cleaned.includes('EUROPE') || cleaned === 'EU' || cleaned === 'PAL') return 'EUR';
  if (cleaned.includes('WORLD') || cleaned.includes('MULTI')) return 'World';
  return fallback;
}

export function normalizeCheatFormat(
  raw: unknown,
  fallback: CheatFormat = 'GameShark',
): CheatFormat {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  for (const format of CHEAT_FORMATS) {
    if (format.toLowerCase() === cleaned) return format;
  }
  if (cleaned.includes('pro action')) return 'Pro Action Replay';
  if (cleaned.includes('action')) return 'Action Replay';
  if (cleaned.includes('genie')) return 'Game Genie';
  return fallback;
}

export function formatPlaytime(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0.0h';
  return `${hours.toFixed(1)}h`;
}

export function formatRating(rating: number | null): string {
  if (rating === null || !Number.isFinite(rating)) return 'Unrated';
  return `${rating.toFixed(1)} / 5.0`;
}
