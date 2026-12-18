import {
  defaultPaletteForPlatform,
  pickMotifForTitle,
  PLATFORM_META,
  PLAY_STATUS_META,
} from './config';
import {
  PLATFORMS,
  PLAY_STATUSES,
  type ChecksumStatus,
  type LibraryFilter,
  type PlatformId,
  type PlayStatus,
  type RomGame,
  type RomMState,
  type RomRegion,
} from './types';

export const DEFAULT_LIBRARY_FILTER: LibraryFilter = {
  platform: 'all',
  status: 'all',
  query: '',
  genre: '',
  favoritesOnly: false,
  verifiedOnly: false,
  sortBy: 'title',
  sortDir: 'asc',
};

export interface PlatformStatRow {
  readonly platform: PlatformId;
  readonly label: string;
  readonly shortLabel: string;
  readonly accent: string;
  readonly count: number;
  readonly clearedCount: number;
  readonly playtimeHours: number;
  readonly sharePct: number;
}

export interface StatusStatRow {
  readonly status: PlayStatus;
  readonly label: string;
  readonly count: number;
  readonly sharePct: number;
}

export interface LibraryStats {
  readonly totalGames: number;
  readonly backlogCount: number;
  readonly playingCount: number;
  readonly beatenCount: number;
  readonly completedCount: number;
  readonly clearedCount: number;
  readonly completionRatePct: number;
  readonly favoritesCount: number;
  readonly verifiedCount: number;
  readonly totalPlaytimeHours: number;
  readonly ratedCount: number;
  readonly averageRating: number | null;
  readonly totalSaveStates: number;
  readonly totalCheats: number;
  readonly collectionsCount: number;
  readonly platformBreakdown: readonly PlatformStatRow[];
  readonly statusBreakdown: readonly StatusStatRow[];
  readonly topGenres: readonly { readonly genre: string; readonly count: number }[];
}

export function filterAndSortGames(
  games: readonly RomGame[],
  filter: LibraryFilter,
): RomGame[] {
  const q = filter.query.trim().toLowerCase();
  const normalizedGenre = filter.genre.trim().toLowerCase();

  const filtered = games.filter((game) => {
    if (filter.platform !== 'all' && game.platform !== filter.platform) return false;
    if (filter.status !== 'all' && game.status !== filter.status) return false;
    if (filter.favoritesOnly && !game.favorite) return false;
    if (filter.verifiedOnly && game.checksumStatus !== 'verified') return false;
    if (
      normalizedGenre &&
      !game.genres.some((g) => g.trim().toLowerCase() === normalizedGenre)
    ) {
      return false;
    }
    if (q) {
      const haystack = [
        game.title,
        game.developer,
        game.publisher,
        game.fileName,
        game.crc32,
        game.sha1,
        game.sha256,
        game.region,
        game.revision,
        PLATFORM_META[game.platform].label,
        PLATFORM_META[game.platform].shortLabel,
        ...game.genres,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const dir = filter.sortDir === 'desc' ? -1 : 1;

  return filtered.sort((a, b) => {
    let cmp = 0;
    switch (filter.sortBy) {
      case 'title':
        cmp = a.title.localeCompare(b.title);
        break;
      case 'year':
        cmp = a.releaseYear - b.releaseYear;
        break;
      case 'rating':
        cmp = (a.rating ?? -1) - (b.rating ?? -1);
        break;
      case 'playtime':
        cmp = a.playtimeHours - b.playtimeHours;
        break;
      case 'platform':
        cmp =
          PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform) ||
          a.title.localeCompare(b.title);
        break;
      case 'addedAt':
        cmp = a.addedAt.localeCompare(b.addedAt);
        break;
    }
    if (cmp === 0) {
      return a.title.localeCompare(b.title);
    }
    return cmp * dir;
  });
}

export function computeLibraryStats(state: RomMState): LibraryStats {
  const games = state.games;
  const totalGames = games.length;

  let backlogCount = 0;
  let playingCount = 0;
  let beatenCount = 0;
  let completedCount = 0;
  let favoritesCount = 0;
  let verifiedCount = 0;
  let totalPlaytimeHours = 0;
  let ratingSum = 0;
  let ratedCount = 0;
  let totalSaveStates = 0;
  let totalCheats = 0;

  const platformCounts = new Map<PlatformId, { count: number; cleared: number; hours: number }>();
  for (const platform of PLATFORMS) {
    platformCounts.set(platform, { count: 0, cleared: 0, hours: 0 });
  }
  const genreCounts = new Map<string, number>();

  for (const game of games) {
    if (game.status === 'backlog') backlogCount += 1;
    else if (game.status === 'playing') playingCount += 1;
    else if (game.status === 'beaten') beatenCount += 1;
    else if (game.status === 'completed') completedCount += 1;

    if (game.favorite) favoritesCount += 1;
    if (game.checksumStatus === 'verified') verifiedCount += 1;

    const hours = Number.isFinite(game.playtimeHours) ? Math.max(0, game.playtimeHours) : 0;
    totalPlaytimeHours += hours;

    if (game.rating !== null && Number.isFinite(game.rating)) {
      ratingSum += game.rating;
      ratedCount += 1;
    }

    totalSaveStates += game.saveStates.length;
    totalCheats += game.cheats.length;

    const bucket = platformCounts.get(game.platform);
    if (bucket) {
      bucket.count += 1;
      bucket.hours += hours;
      if (game.status === 'beaten' || game.status === 'completed') {
        bucket.cleared += 1;
      }
    }

    for (const genre of game.genres) {
      const trimmed = genre.trim();
      if (!trimmed) continue;
      genreCounts.set(trimmed, (genreCounts.get(trimmed) ?? 0) + 1);
    }
  }

  const clearedCount = beatenCount + completedCount;
  const completionRatePct =
    totalGames > 0 ? Math.round((clearedCount / totalGames) * 100) : 0;

  const platformBreakdown: PlatformStatRow[] = PLATFORMS.map((platform) => {
    const meta = PLATFORM_META[platform];
    const bucket = platformCounts.get(platform) ?? { count: 0, cleared: 0, hours: 0 };
    return {
      platform,
      label: meta.label,
      shortLabel: meta.shortLabel,
      accent: meta.accent,
      count: bucket.count,
      clearedCount: bucket.cleared,
      playtimeHours: Number(bucket.hours.toFixed(1)),
      sharePct: totalGames > 0 ? Math.round((bucket.count / totalGames) * 100) : 0,
    };
  });

  const statusCounts: Record<PlayStatus, number> = {
    backlog: backlogCount,
    playing: playingCount,
    beaten: beatenCount,
    completed: completedCount,
  };

  const statusBreakdown: StatusStatRow[] = PLAY_STATUSES.map((status) => ({
    status,
    label: PLAY_STATUS_META[status].label,
    count: statusCounts[status],
    sharePct: totalGames > 0 ? Math.round((statusCounts[status] / totalGames) * 100) : 0,
  }));

  const topGenres = [...genreCounts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
    .slice(0, 8);

  return {
    totalGames,
    backlogCount,
    playingCount,
    beatenCount,
    completedCount,
    clearedCount,
    completionRatePct,
    favoritesCount,
    verifiedCount,
    totalPlaytimeHours: Number(totalPlaytimeHours.toFixed(1)),
    ratedCount,
    averageRating: ratedCount > 0 ? Number((ratingSum / ratedCount).toFixed(2)) : null,
    totalSaveStates,
    totalCheats,
    collectionsCount: state.collections.length,
    platformBreakdown,
    statusBreakdown,
    topGenres,
  };
}

export function collectAllGenres(games: readonly RomGame[]): string[] {
  const set = new Set<string>();
  for (const game of games) {
    for (const genre of game.genres) {
      const cleaned = genre.trim();
      if (cleaned) set.add(cleaned);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

export interface CreateGameDraft {
  readonly id?: string;
  readonly title: string;
  readonly platform: PlatformId;
  readonly releaseYear?: number;
  readonly developer?: string;
  readonly publisher?: string;
  readonly genres?: readonly string[];
  readonly region?: RomRegion;
  readonly revision?: string;
  readonly fileName?: string;
  readonly fileSizeMb?: number;
  readonly crc32?: string;
  readonly sha1?: string;
  readonly sha256?: string;
  readonly checksumStatus?: ChecksumStatus;
  readonly status?: PlayStatus;
  readonly rating?: number | null;
  readonly playtimeHours?: number;
  readonly favorite?: boolean;
  readonly notes?: string;
}

export function createGameEntry(draft: CreateGameDraft): RomGame {
  const title = draft.title.trim();
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  const id = draft.id?.trim() || `rom-${slug || 'entry'}-${Date.now().toString(36)}`;
  const platformMeta = PLATFORM_META[draft.platform];
  const region: RomRegion = draft.region ?? 'USA';
  const fileName =
    draft.fileName?.trim() || `${title} (${region})${platformMeta.fileExt}`;
  const crc32 = (draft.crc32 ?? '').trim().toUpperCase();
  const sha1 = (draft.sha1 ?? '').trim().toUpperCase();
  const sha256 = (draft.sha256 ?? '').trim().toLowerCase();
  const checksumStatus: ChecksumStatus =
    draft.checksumStatus ?? (sha256 || (crc32 && sha1) ? 'verified' : 'unverified');

  return {
    id,
    title,
    platform: draft.platform,
    releaseYear:
      typeof draft.releaseYear === 'number' &&
      Number.isFinite(draft.releaseYear) &&
      draft.releaseYear >= 1972 &&
      draft.releaseYear <= 2030
        ? Math.trunc(draft.releaseYear)
        : platformMeta.launchYear + 2,
    developer: draft.developer?.trim() || 'Unknown Studio',
    publisher: draft.publisher?.trim() || draft.developer?.trim() || platformMeta.manufacturer,
    genres: (draft.genres ?? [])
      .map((g) => g.trim())
      .filter(Boolean)
      .slice(0, 5),
    region,
    revision: draft.revision?.trim() || 'Rev 1.0',
    fileName,
    fileSizeMb:
      typeof draft.fileSizeMb === 'number' && Number.isFinite(draft.fileSizeMb) && draft.fileSizeMb >= 0
        ? Number(draft.fileSizeMb.toFixed(2))
        : 4.0,
    crc32,
    sha1,
    sha256,
    checksumStatus,
    status: draft.status ?? 'backlog',
    rating:
      typeof draft.rating === 'number' && Number.isFinite(draft.rating)
        ? Math.max(0.5, Math.min(5, Math.round(draft.rating * 2) / 2))
        : null,
    playtimeHours:
      typeof draft.playtimeHours === 'number' && Number.isFinite(draft.playtimeHours)
        ? Math.max(0, Number(draft.playtimeHours.toFixed(1)))
        : 0,
    favorite: Boolean(draft.favorite),
    notes: draft.notes?.trim() ?? '',
    saveStates: [],
    cheats: [],
    addedAt: new Date().toISOString().slice(0, 10),
    coverPalette: defaultPaletteForPlatform(draft.platform, title),
    coverMotif: pickMotifForTitle(title, draft.platform),
  };
}
