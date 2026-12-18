export const PLATFORMS = [
  'snes',
  'gba',
  'psx',
  'n64',
  'saturn',
  'dreamcast',
  'arcade',
] as const;

export type PlatformId = (typeof PLATFORMS)[number];

export const PLAY_STATUSES = [
  'backlog',
  'playing',
  'beaten',
  'completed',
] as const;

export type PlayStatus = (typeof PLAY_STATUSES)[number];

export const ROM_REGIONS = ['USA', 'JPN', 'EUR', 'World'] as const;
export type RomRegion = (typeof ROM_REGIONS)[number];

export const CHECKSUM_STATUSES = ['verified', 'unverified', 'custom'] as const;
export type ChecksumStatus = (typeof CHECKSUM_STATUSES)[number];

export const CHEAT_FORMATS = [
  'GameShark',
  'Action Replay',
  'Game Genie',
  'Pro Action Replay',
] as const;
export type CheatFormat = (typeof CHEAT_FORMATS)[number];

export type CoverMotif =
  | 'starfield'
  | 'grid'
  | 'crest'
  | 'circuit'
  | 'crystal'
  | 'orbit'
  | 'arcade';

export interface SaveStateEntry {
  readonly id: string;
  readonly slotNumber: number;
  readonly label: string;
  readonly milestoneNote: string;
  readonly timestamp: string;
  readonly regionTag: string;
}

export interface CheatEntry {
  readonly id: string;
  readonly title: string;
  readonly format: CheatFormat;
  readonly code: string;
  readonly enabled: boolean;
  readonly note: string;
}

export interface RomGame {
  readonly id: string;
  readonly title: string;
  readonly platform: PlatformId;
  readonly releaseYear: number;
  readonly developer: string;
  readonly publisher: string;
  readonly genres: readonly string[];
  readonly region: RomRegion;
  readonly revision: string;
  readonly fileName: string;
  readonly fileSizeMb: number;
  readonly crc32: string;
  readonly sha1: string;
  readonly sha256: string;
  readonly checksumStatus: ChecksumStatus;
  readonly status: PlayStatus;
  readonly rating: number | null;
  readonly playtimeHours: number;
  readonly favorite: boolean;
  readonly notes: string;
  readonly saveStates: readonly SaveStateEntry[];
  readonly cheats: readonly CheatEntry[];
  readonly addedAt: string;
  readonly coverPalette: readonly [string, string, string];
  readonly coverMotif: CoverMotif;
}

export interface RomCollection {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly curatorTag: string;
  readonly gameIds: readonly string[];
  readonly createdAt: string;
}

export interface RomMState {
  readonly version: 1;
  readonly games: readonly RomGame[];
  readonly collections: readonly RomCollection[];
}

export type ThemePreference = 'auto' | 'dark' | 'light';

export type LibrarySortKey =
  | 'title'
  | 'year'
  | 'rating'
  | 'playtime'
  | 'platform'
  | 'addedAt';

export interface LibraryFilter {
  readonly platform: PlatformId | 'all';
  readonly status: PlayStatus | 'all';
  readonly query: string;
  readonly genre: string;
  readonly favoritesOnly: boolean;
  readonly verifiedOnly: boolean;
  readonly sortBy: LibrarySortKey;
  readonly sortDir: 'asc' | 'desc';
}
