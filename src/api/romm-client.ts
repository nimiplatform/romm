export interface RommHeartbeatResponse {
  readonly SYSTEM?: {
    readonly VERSION?: string;
    readonly GIT_BRANCH?: string | null;
    readonly SHOW_SETUP_WIZARD?: boolean;
  };
  readonly METADATA_SOURCES?: Record<string, boolean>;
}

export interface RommUser {
  readonly id: number;
  readonly username: string;
  readonly email?: string | null;
  readonly role?: string;
  readonly enabled?: boolean;
  readonly avatar_path?: string | null;
}

export interface RommPlatform {
  readonly id: number;
  readonly slug: string;
  readonly fs_slug?: string;
  readonly name: string;
  readonly display_name?: string;
  readonly custom_name?: string | null;
  readonly rom_count: number;
  readonly fs_size_bytes?: number;
  readonly category?: string | null;
  readonly generation?: number | null;
  readonly first_release_year?: number | null;
  readonly family_name?: string | null;
  readonly url_logo?: string | null;
}

export interface RommMetadata {
  readonly rom_id?: number;
  readonly genres?: readonly string[];
  readonly franchises?: readonly string[];
  readonly collections?: readonly string[];
  readonly companies?: readonly string[];
  readonly publishers?: readonly string[];
  readonly developers?: readonly string[];
  readonly game_modes?: readonly string[];
  readonly age_ratings?: readonly string[];
  readonly player_count?: string | null;
  readonly first_release_date?: number | null;
  readonly average_rating?: number | null;
}

export interface RommRomUser {
  readonly backlogged?: boolean;
  readonly now_playing?: boolean;
  readonly rating?: number;
  readonly completion?: number;
  readonly status?: string | null;
  readonly last_played?: string | null;
}

export interface RommRom {
  readonly id: number;
  readonly igdb_id?: number | null;
  readonly ss_id?: number | null;
  readonly moby_id?: number | null;
  readonly ra_id?: number | null;
  readonly platform_id: number;
  readonly platform_slug?: string;
  readonly platform_display_name?: string;
  readonly platform_custom_name?: string | null;
  readonly platform_name?: string;
  readonly fs_name: string;
  readonly fs_name_no_tags?: string;
  readonly fs_name_no_ext?: string;
  readonly fs_extension?: string;
  readonly fs_size_bytes: number;
  readonly name?: string | null;
  readonly slug?: string | null;
  readonly summary?: string | null;
  readonly alternative_names?: readonly string[];
  readonly metadatum?: RommMetadata | null;
  readonly genres?: readonly string[];
  readonly path_cover_small?: string | null;
  readonly path_cover_large?: string | null;
  readonly url_cover?: string | null;
  readonly has_manual?: boolean;
  readonly path_manual?: string | null;
  readonly revision?: string | null;
  readonly version?: string | null;
  readonly regions?: readonly string[];
  readonly languages?: readonly string[];
  readonly rom_user?: RommRomUser | null;
}

export interface RommDetailedRom extends RommRom {
  readonly user_saves?: readonly { readonly id: number; readonly file_name?: string }[];
  readonly user_states?: readonly { readonly id: number; readonly file_name?: string }[];
  readonly user_screenshots?: readonly {
    readonly id: number;
    readonly download_path?: string;
    readonly file_name?: string;
  }[];
  readonly user_collections?: readonly { readonly id: number; readonly name: string }[];
  readonly files?: readonly {
    readonly id: number;
    readonly file_name: string;
    readonly file_size_bytes: number;
    readonly crc_hash?: string | null;
    readonly md5_hash?: string | null;
    readonly sha1_hash?: string | null;
  }[];
}

export interface RommRomsPage {
  readonly items: readonly RommRom[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface RommCollection {
  readonly id: number;
  readonly name: string;
  readonly description?: string;
  readonly rom_ids?: readonly number[];
  readonly rom_count?: number;
  readonly path_cover_small?: string | null;
  readonly path_cover_large?: string | null;
  readonly path_covers_small?: readonly string[];
  readonly path_covers_large?: readonly string[];
  readonly is_public?: boolean;
  readonly is_favorite?: boolean;
  readonly owner_username?: string;
  readonly created_at?: string;
  readonly updated_at?: string;
}

export interface RommStats {
  readonly PLATFORMS: number;
  readonly ROMS: number;
  readonly SAVES: number;
  readonly STATES: number;
  readonly SCREENSHOTS: number;
  readonly TOTAL_FILESIZE_BYTES: number;
}

export interface ListRomsQuery {
  readonly platformId?: number | null;
  readonly collectionId?: number | null;
  readonly searchTerm?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly signal?: AbortSignal;
}

export class RommApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'RommApiError';
    this.status = status;
  }
}

export function getPlatformDisplayName(platform: RommPlatform): string {
  return platform.display_name?.trim() || platform.custom_name?.trim() || platform.name || platform.slug;
}

export function getRomDisplayName(rom: RommRom): string {
  return rom.name?.trim() || rom.fs_name_no_tags?.trim() || rom.fs_name || `ROM #${rom.id}`;
}

export function getRomPlatformLabel(rom: RommRom): string {
  return (
    rom.platform_display_name?.trim() ||
    rom.platform_custom_name?.trim() ||
    rom.platform_name?.trim() ||
    rom.platform_slug?.trim() ||
    `Platform #${rom.platform_id}`
  );
}

export function getRomGenres(rom: RommRom): readonly string[] {
  if (Array.isArray(rom.metadatum?.genres) && rom.metadatum.genres.length > 0) {
    return rom.metadatum.genres;
  }
  if (Array.isArray(rom.genres) && rom.genres.length > 0) {
    return rom.genres;
  }
  return [];
}

export function getRomReleaseYear(rom: RommRom): number | null {
  const raw = rom.metadatum?.first_release_date;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return null;
  }
  const ms = Math.abs(raw) < 1e11 ? raw * 1000 : raw;
  const year = new Date(ms).getUTCFullYear();
  return year >= 1950 && year <= 2100 ? year : null;
}

export function getRomCoverPath(rom: RommRom, preferLarge = false): string | null {
  const candidates = preferLarge
    ? [rom.path_cover_large, rom.path_cover_small]
    : [rom.path_cover_small, rom.path_cover_large];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().startsWith('/')) {
      return candidate.trim();
    }
  }
  return null;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export interface RommClient {
  readonly proxyBaseUrl: string;
  readonly getHeartbeat: (signal?: AbortSignal) => Promise<RommHeartbeatResponse>;
  readonly getMe: (signal?: AbortSignal) => Promise<RommUser>;
  readonly listPlatforms: (signal?: AbortSignal) => Promise<readonly RommPlatform[]>;
  readonly listRoms: (query?: ListRomsQuery) => Promise<RommRomsPage>;
  readonly getRom: (id: number, signal?: AbortSignal) => Promise<RommDetailedRom>;
  readonly listCollections: (signal?: AbortSignal) => Promise<readonly RommCollection[]>;
  readonly getStats: (signal?: AbortSignal) => Promise<RommStats>;
  readonly resolveAssetUrl: (assetPath: string | null | undefined) => string | null;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(text) as { detail?: unknown; message?: unknown; error?: unknown };
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail.trim();
      if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
      if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim();
    } catch {
      // Plain text error body
    }
    return text.slice(0, 180);
  } catch {
    return `HTTP ${response.status}`;
  }
}

export function createRommClient(
  rawProxyBaseUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): RommClient {
  const proxyBaseUrl = rawProxyBaseUrl.replace(/\/+$/u, '');

  const requestJson = async <T>(apiPath: string, signal?: AbortSignal): Promise<T> => {
    const response = await fetchImpl(`${proxyBaseUrl}${apiPath}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      const detail = await readApiError(response);
      throw new RommApiError(detail, response.status);
    }
    return (await response.json()) as T;
  };

  return {
    proxyBaseUrl,

    getHeartbeat(signal) {
      return requestJson<RommHeartbeatResponse>('/api/heartbeat', signal);
    },

    getMe(signal) {
      return requestJson<RommUser>('/api/users/me', signal);
    },

    async listPlatforms(signal) {
      const data = await requestJson<unknown>('/api/platforms', signal);
      return Array.isArray(data) ? (data as RommPlatform[]) : [];
    },

    async listRoms(query = {}) {
      const limit = query.limit ?? 48;
      const offset = query.offset ?? 0;
      const params = new URLSearchParams();
      params.set('limit', String(limit));
      params.set('offset', String(offset));
      params.set('with_char_index', 'false');

      if (typeof query.platformId === 'number' && Number.isSafeInteger(query.platformId)) {
        params.set('platform_id', String(query.platformId));
        params.set('platform_ids', String(query.platformId));
      }
      if (typeof query.collectionId === 'number' && Number.isSafeInteger(query.collectionId)) {
        params.set('collection_id', String(query.collectionId));
      }
      if (query.searchTerm && query.searchTerm.trim()) {
        params.set('search_term', query.searchTerm.trim());
      }

      const raw = await requestJson<
        { items?: RommRom[]; total?: number; limit?: number; offset?: number } | RommRom[]
      >(`/api/roms?${params.toString()}`, query.signal);

      if (Array.isArray(raw)) {
        return {
          items: raw,
          total: raw.length,
          limit,
          offset,
        };
      }

      const items = Array.isArray(raw?.items) ? raw.items : [];
      return {
        items,
        total: typeof raw?.total === 'number' && Number.isFinite(raw.total) ? raw.total : items.length,
        limit: typeof raw?.limit === 'number' && Number.isFinite(raw.limit) ? raw.limit : limit,
        offset: typeof raw?.offset === 'number' && Number.isFinite(raw.offset) ? raw.offset : offset,
      };
    },

    getRom(id, signal) {
      if (!Number.isSafeInteger(id) || id < 1) {
        return Promise.reject(new RommApiError('Invalid ROM ID.', 400));
      }
      return requestJson<RommDetailedRom>(`/api/roms/${id}`, signal);
    },

    async listCollections(signal) {
      const data = await requestJson<unknown>('/api/collections', signal);
      return Array.isArray(data) ? (data as RommCollection[]) : [];
    },

    getStats(signal) {
      return requestJson<RommStats>('/api/stats', signal);
    },

    resolveAssetUrl(assetPath) {
      if (typeof assetPath !== 'string') {
        return null;
      }
      const trimmed = assetPath.trim();
      // Only allow same-origin relative RomM asset paths (e.g. /assets/romm/resources/...)
      if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
        return null;
      }
      return `${proxyBaseUrl}${trimmed}`;
    },
  };
}
