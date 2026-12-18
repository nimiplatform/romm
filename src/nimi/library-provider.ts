import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { computeLibraryStats } from '../romm/library';
import { loadRomMState } from '../romm/portability';
import {
  PLATFORMS,
  PLAY_STATUSES,
  type PlatformId,
  type PlayStatus,
  type RomMState,
  type RomRegion,
} from '../romm/types';
import { guardNimiRuntime } from './runtime';

export const ROMM_LIBRARY_INTEGRATION_ID = 'io.github.nimiplatform.romm.library.v1';
export const ROMM_LIBRARY_DISPLAY_NAME = 'RomM · Retro Game Vault';
export const ROMM_LIST_GAMES_OP = 'library.list_games';
export const ROMM_GET_STATS_OP = 'library.get_stats';

export interface RomMExportedGame {
  readonly id: string;
  readonly title: string;
  readonly platform: PlatformId;
  readonly releaseYear: number;
  readonly developer: string;
  readonly publisher: string;
  readonly genres: readonly string[];
  readonly region: RomRegion;
  readonly revision: string;
  readonly crc32: string;
  readonly sha1: string;
  readonly checksumVerified: boolean;
  readonly status: PlayStatus;
  readonly rating: number | null;
  readonly playtimeHours: number;
  readonly favorite: boolean;
  readonly saveStatesCount: number;
  readonly cheatsCount: number;
}

export interface ListLibraryGamesInput {
  readonly platform?: PlatformId;
  readonly status?: PlayStatus;
  readonly favoriteOnly?: boolean;
  readonly verifiedOnly?: boolean;
  readonly minRating?: number;
  readonly genre?: string;
  readonly limit?: number;
}

export interface ListLibraryGamesOutput {
  readonly totalMatched: number;
  readonly games: readonly RomMExportedGame[];
}

export interface GetLibraryStatsOutput {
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
  readonly averageRating: number | null;
  readonly totalSaveStates: number;
  readonly totalCheats: number;
  readonly collectionsCount: number;
  readonly countsByPlatform: Readonly<Record<PlatformId, number>>;
  readonly topGenres: readonly { readonly genre: string; readonly count: number }[];
}

const LIST_GAMES_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    platform: { type: 'string', enum: [...PLATFORMS] },
    status: { type: 'string', enum: [...PLAY_STATUSES] },
    favoriteOnly: { type: 'boolean' },
    verifiedOnly: { type: 'boolean' },
    minRating: { type: 'number', minimum: 0.5, maximum: 5 },
    genre: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const LIST_GAMES_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalMatched: { type: 'integer' },
    games: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          platform: { type: 'string', enum: [...PLATFORMS] },
          releaseYear: { type: 'integer' },
          developer: { type: 'string' },
          publisher: { type: 'string' },
          genres: { type: 'array', items: { type: 'string' } },
          region: { type: 'string' },
          revision: { type: 'string' },
          crc32: { type: 'string' },
          sha1: { type: 'string' },
          checksumVerified: { type: 'boolean' },
          status: { type: 'string', enum: [...PLAY_STATUSES] },
          rating: { type: ['number', 'null'] },
          playtimeHours: { type: 'number' },
          favorite: { type: 'boolean' },
          saveStatesCount: { type: 'integer' },
          cheatsCount: { type: 'integer' },
        },
        required: [
          'id',
          'title',
          'platform',
          'releaseYear',
          'developer',
          'publisher',
          'genres',
          'region',
          'revision',
          'crc32',
          'sha1',
          'checksumVerified',
          'status',
          'rating',
          'playtimeHours',
          'favorite',
          'saveStatesCount',
          'cheatsCount',
        ],
      },
    },
  },
  required: ['totalMatched', 'games'],
});

const GET_STATS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {},
});

const GET_STATS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalGames: { type: 'integer' },
    backlogCount: { type: 'integer' },
    playingCount: { type: 'integer' },
    beatenCount: { type: 'integer' },
    completedCount: { type: 'integer' },
    clearedCount: { type: 'integer' },
    completionRatePct: { type: 'integer' },
    favoritesCount: { type: 'integer' },
    verifiedCount: { type: 'integer' },
    totalPlaytimeHours: { type: 'number' },
    averageRating: { type: ['number', 'null'] },
    totalSaveStates: { type: 'integer' },
    totalCheats: { type: 'integer' },
    collectionsCount: { type: 'integer' },
    countsByPlatform: { type: 'object' },
    topGenres: { type: 'array' },
  },
  required: [
    'totalGames',
    'backlogCount',
    'playingCount',
    'beatenCount',
    'completedCount',
    'clearedCount',
    'completionRatePct',
    'favoritesCount',
    'verifiedCount',
    'totalPlaytimeHours',
    'averageRating',
    'totalSaveStates',
    'totalCheats',
    'collectionsCount',
    'countsByPlatform',
    'topGenres',
  ],
});

export const ROMM_LIBRARY_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: ROMM_LIST_GAMES_OP,
      displayName: 'List retro games in RomM vault',
      description:
        'Read classic games from RomM filtered by platform, play status, favorite flag, checksum verification, minimum star rating, or genre.',
      inputSchemaJson: LIST_GAMES_INPUT_SCHEMA,
      outputSchemaJson: LIST_GAMES_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: ROMM_GET_STATS_OP,
      displayName: 'Get RomM library & completion statistics',
      description:
        'Read summary statistics across the local RomM retro library including platform counts, completion rate, total playtime, save-states, and top genres.',
      inputSchemaJson: GET_STATS_INPUT_SCHEMA,
      outputSchemaJson: GET_STATS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export function selectRomMLibraryGames(
  state: RomMState,
  input: ListLibraryGamesInput = {},
): ListLibraryGamesOutput {
  const rawLimit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.trunc(input.limit)
      : 50;
  const limit = Math.max(1, Math.min(200, rawLimit));
  const normalizedGenre = (input.genre ?? '').trim().toLowerCase();

  const matched = state.games
    .filter((game) => {
      if (input.platform && game.platform !== input.platform) return false;
      if (input.status && game.status !== input.status) return false;
      if (input.favoriteOnly && !game.favorite) return false;
      if (input.verifiedOnly && game.checksumStatus !== 'verified') return false;
      if (
        typeof input.minRating === 'number' &&
        Number.isFinite(input.minRating) &&
        (game.rating === null || game.rating < input.minRating)
      ) {
        return false;
      }
      if (
        normalizedGenre &&
        !game.genres.some((g) => g.trim().toLowerCase() === normalizedGenre)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title));

  const games: RomMExportedGame[] = matched.slice(0, limit).map((game) => ({
    id: game.id,
    title: game.title,
    platform: game.platform,
    releaseYear: game.releaseYear,
    developer: game.developer,
    publisher: game.publisher,
    genres: [...game.genres],
    region: game.region,
    revision: game.revision,
    crc32: game.crc32,
    sha1: game.sha1,
    checksumVerified: game.checksumStatus === 'verified',
    status: game.status,
    rating: game.rating,
    playtimeHours: game.playtimeHours,
    favorite: game.favorite,
    saveStatesCount: game.saveStates.length,
    cheatsCount: game.cheats.length,
  }));

  return {
    totalMatched: matched.length,
    games,
  };
}

export function buildRomMLibraryStats(state: RomMState): GetLibraryStatsOutput {
  const stats = computeLibraryStats(state);
  const countsByPlatform: Record<PlatformId, number> = {
    snes: 0,
    gba: 0,
    psx: 0,
    n64: 0,
    saturn: 0,
    dreamcast: 0,
    arcade: 0,
  };
  for (const row of stats.platformBreakdown) {
    countsByPlatform[row.platform] = row.count;
  }

  return {
    totalGames: stats.totalGames,
    backlogCount: stats.backlogCount,
    playingCount: stats.playingCount,
    beatenCount: stats.beatenCount,
    completedCount: stats.completedCount,
    clearedCount: stats.clearedCount,
    completionRatePct: stats.completionRatePct,
    favoritesCount: stats.favoritesCount,
    verifiedCount: stats.verifiedCount,
    totalPlaytimeHours: stats.totalPlaytimeHours,
    averageRating: stats.averageRating,
    totalSaveStates: stats.totalSaveStates,
    totalCheats: stats.totalCheats,
    collectionsCount: stats.collectionsCount,
    countsByPlatform,
    topGenres: stats.topGenres,
  };
}

export function dispatchRomMLibraryOperation(
  readState: () => RomMState,
  operation: string,
  inputJson: string,
): unknown {
  if (operation === ROMM_GET_STATS_OP) {
    return buildRomMLibraryStats(readState());
  }

  if (operation !== ROMM_LIST_GAMES_OP) {
    throw new Error('ROMM_UNSUPPORTED_OPERATION');
  }

  const parsed = inputJson ? (JSON.parse(inputJson) as unknown) : {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ROMM_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  let platform: PlatformId | undefined;
  if (obj.platform !== undefined) {
    if (
      typeof obj.platform !== 'string' ||
      !(PLATFORMS as readonly string[]).includes(obj.platform)
    ) {
      throw new Error('ROMM_INVALID_INPUT');
    }
    platform = obj.platform as PlatformId;
  }

  let status: PlayStatus | undefined;
  if (obj.status !== undefined) {
    if (
      typeof obj.status !== 'string' ||
      !(PLAY_STATUSES as readonly string[]).includes(obj.status)
    ) {
      throw new Error('ROMM_INVALID_INPUT');
    }
    status = obj.status as PlayStatus;
  }

  const favoriteOnly = typeof obj.favoriteOnly === 'boolean' ? obj.favoriteOnly : undefined;
  const verifiedOnly = typeof obj.verifiedOnly === 'boolean' ? obj.verifiedOnly : undefined;
  const minRating = typeof obj.minRating === 'number' ? obj.minRating : undefined;
  const genre = typeof obj.genre === 'string' ? obj.genre : undefined;
  const limit = typeof obj.limit === 'number' ? obj.limit : undefined;

  return selectRomMLibraryGames(readState(), {
    platform,
    status,
    favoriteOnly,
    verifiedOnly,
    minRating,
    genre,
    limit,
  });
}

/**
 * Silent runtime probe for integration calls — intentionally omits `action`
 * per Nimi v2 integration contract.
 */
export async function probeLibraryIntegrationScope(): Promise<NimiAppScope | null> {
  const result = await guardNimiRuntime({
    feature: 'RomM Library Integration',
    silent: true,
  });
  return result.ok ? result.scope : null;
}

export function extractIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    !candidate ||
    typeof candidate.registerProvider !== 'function' ||
    typeof candidate.pollProvider !== 'function' ||
    typeof candidate.completeProvider !== 'function' ||
    typeof candidate.unregisterProvider !== 'function'
  ) {
    return null;
  }
  return candidate as NimiAppIntegrationProvider;
}

export async function serveRomMLibraryScope(
  provider: NimiAppIntegrationProvider,
  readState: () => RomMState,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: ROMM_LIBRARY_INTEGRATION_ID,
    displayName: ROMM_LIBRARY_DISPLAY_NAME,
    skill:
      'Read personal retro game library entries (SNES, GBA, PlayStation, N64, Sega Saturn, Dreamcast, Arcade) and completion analytics from RomM.',
    operations: [...ROMM_LIBRARY_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('ROMM_TARGET_MISMATCH');
          }
          const payload = dispatchRomMLibraryOperation(
            readState,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^ROMM_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'ROMM_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers RomM as a local
 * `integration.provide` provider whenever the Runtime scope is connected.
 * Never opens Nimi Center or interrupts guest browsing.
 */
export function attachRomMLibraryProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readState?: () => RomMState;
  } = {},
): () => void {
  const readState = options.readState ?? loadRomMState;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = extractIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveRomMLibraryScope(provider, readState, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
