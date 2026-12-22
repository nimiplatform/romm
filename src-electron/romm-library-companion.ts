import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  encodeRommProxyBaseUrl,
  handleRommProxyRequest,
  INTERNAL_ROMM_COMPANION_ORIGIN,
  type RommConnectionStore,
  type RommServerOriginAllowlist,
} from './romm-proxy.js';

export type RommLibraryIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export const ROMM_LIBRARY_INTEGRATION_ID = 'io.github.nimiplatform.romm.library.v1';
export const ROMM_LIBRARY_INTEGRATION_DISPLAY_NAME = 'RomM · Connected Retro Library';

export const LIBRARY_LIST_PLATFORMS_OP = 'library.list_platforms';
export const LIBRARY_LIST_ROMS_OP = 'library.list_roms';
export const LIBRARY_GET_STATS_OP = 'library.get_stats';

export interface RommIntegrationPlatformSummary {
  readonly id: number;
  readonly slug: string;
  readonly name: string;
  readonly displayName: string;
  readonly romCount: number;
  readonly fsSizeBytes: number;
  readonly category: string | null;
  readonly generation: number | null;
  readonly firstReleaseYear: number | null;
  readonly familyName: string | null;
}

export interface RommIntegrationRomSummary {
  readonly id: number;
  readonly name: string;
  readonly platformId: number | null;
  readonly platformSlug: string | null;
  readonly platformName: string | null;
  readonly fsName: string;
  readonly fsSizeBytes: number;
  readonly summary: string | null;
  readonly genres: readonly string[];
  readonly regions: readonly string[];
  readonly languages: readonly string[];
  readonly releaseYear: number | null;
  readonly developers: readonly string[];
  readonly publishers: readonly string[];
  readonly averageRating: number | null;
  readonly coverPath: string | null;
  readonly hasManual: boolean;
}

export const ROMM_LIBRARY_OPERATIONS = [
  {
    name: LIBRARY_LIST_PLATFORMS_OP,
    displayName: 'List RomM platforms',
    description:
      'Reads live retro platforms and ROM counts from your connected self-hosted RomM server via GET /api/platforms. Never exposes credentials or tokens.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: LIBRARY_LIST_ROMS_OP,
    displayName: 'List or search RomM games',
    description:
      'Queries your connected self-hosted RomM server via GET /api/roms filtered by platform_id, collection_id, search_term, limit, and offset. Never exposes credentials or tokens.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        platform_id: { type: 'integer', minimum: 1, maximum: 1_000_000 },
        collection_id: { type: 'integer', minimum: 1, maximum: 1_000_000 },
        search_term: { type: 'string', minLength: 1, maxLength: 160 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        offset: { type: 'integer', minimum: 0, maximum: 100_000 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: LIBRARY_GET_STATS_OP,
    displayName: 'Get RomM library statistics',
    description:
      'Reads live platform, ROM, save, state, screenshot, and total filesize counts from your connected self-hosted RomM server. Never exposes credentials or tokens.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

export type RommLibraryOperationName = (typeof ROMM_LIBRARY_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(ROMM_LIBRARY_OPERATIONS.map((op) => op.name));

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown, maxItems = 24): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      result.push(item.trim());
      if (result.length >= maxItems) break;
    }
  }
  return result;
}

function extractReleaseYear(firstReleaseDate: unknown): number | null {
  if (typeof firstReleaseDate !== 'number' || !Number.isFinite(firstReleaseDate)) {
    return null;
  }
  // RomM stores first_release_date as Unix ms (or seconds in older versions)
  const ms = Math.abs(firstReleaseDate) < 1e11 ? firstReleaseDate * 1000 : firstReleaseDate;
  const year = new Date(ms).getUTCFullYear();
  return year >= 1950 && year <= 2100 ? year : null;
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('ROMM_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ROMM_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('ROMM_INVALID_INPUT');
    }
  }
}

function validateBoundedInt(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error('ROMM_INVALID_INPUT');
  }
  return value;
}

function validateBoundedString(value: unknown, minLen: number, maxLen: number): string {
  if (typeof value !== 'string') {
    throw new Error('ROMM_INVALID_INPUT');
  }
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new Error('ROMM_INVALID_INPUT');
  }
  return trimmed;
}

function sanitizePlatformSummary(raw: unknown): RommIntegrationPlatformSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = asFiniteNumber(obj.id);
  if (id === null || !Number.isSafeInteger(id)) {
    return null;
  }
  const name = asNonEmptyString(obj.name) ?? asNonEmptyString(obj.slug) ?? `Platform #${id}`;
  const displayName =
    asNonEmptyString(obj.display_name) ?? asNonEmptyString(obj.custom_name) ?? name;
  return {
    id,
    slug: asNonEmptyString(obj.slug) ?? asNonEmptyString(obj.fs_slug) ?? String(id),
    name,
    displayName,
    romCount: Math.max(0, Math.trunc(asFiniteNumber(obj.rom_count) ?? 0)),
    fsSizeBytes: Math.max(0, Math.trunc(asFiniteNumber(obj.fs_size_bytes) ?? 0)),
    category: asNonEmptyString(obj.category),
    generation: asFiniteNumber(obj.generation),
    firstReleaseYear: asFiniteNumber(obj.first_release_year),
    familyName: asNonEmptyString(obj.family_name),
  };
}

function sanitizeRomSummary(raw: unknown): RommIntegrationRomSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = asFiniteNumber(obj.id);
  if (id === null || !Number.isSafeInteger(id)) {
    return null;
  }
  const metadatum =
    obj.metadatum && typeof obj.metadatum === 'object' && !Array.isArray(obj.metadatum)
      ? (obj.metadatum as Record<string, unknown>)
      : {};
  const fsName = asNonEmptyString(obj.fs_name) ?? '';
  const name =
    asNonEmptyString(obj.name) ?? asNonEmptyString(obj.fs_name_no_tags) ?? fsName ?? `ROM #${id}`;
  const coverPath =
    asNonEmptyString(obj.path_cover_small) ?? asNonEmptyString(obj.path_cover_large);

  return {
    id,
    name,
    platformId: asFiniteNumber(obj.platform_id),
    platformSlug: asNonEmptyString(obj.platform_slug),
    platformName:
      asNonEmptyString(obj.platform_display_name) ??
      asNonEmptyString(obj.platform_custom_name) ??
      asNonEmptyString(obj.platform_name) ??
      asNonEmptyString(obj.platform_slug),
    fsName,
    fsSizeBytes: Math.max(0, Math.trunc(asFiniteNumber(obj.fs_size_bytes) ?? 0)),
    summary: asNonEmptyString(obj.summary)?.slice(0, 400) ?? null,
    genres: asStringArray(metadatum.genres ?? obj.genres, 12),
    regions: asStringArray(obj.regions, 8),
    languages: asStringArray(obj.languages, 8),
    releaseYear: extractReleaseYear(metadatum.first_release_date ?? obj.first_release_date),
    developers: asStringArray(metadatum.developers ?? metadatum.companies, 6),
    publishers: asStringArray(metadatum.publishers, 6),
    averageRating: asFiniteNumber(metadatum.average_rating),
    coverPath: coverPath && coverPath.startsWith('/') ? coverPath : null,
    hasManual: Boolean(obj.has_manual),
  };
}

export class RommLibraryCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: RommLibraryIntegrationClient,
    private readonly connectionStore: RommConnectionStore,
    private readonly allowlist: RommServerOriginAllowlist,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: ROMM_LIBRARY_INTEGRATION_ID,
      displayName: ROMM_LIBRARY_INTEGRATION_DISPLAY_NAME,
      operations: [...ROMM_LIBRARY_OPERATIONS],
      skill:
        'List retro platforms, search or list ROM metadata, and read library statistics live from the user-connected self-hosted RomM server without exposing raw tokens or passwords. Home grants each operation individually.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: RommLibraryOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const connection = this.connectionStore.get();
    if (!connection || !this.allowlist.isAllowed(connection.serverOrigin)) {
      throw new Error('ROMM_NOT_CONNECTED');
    }

    const proxyBase = encodeRommProxyBaseUrl(
      connection.serverUrl,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      connection.connectionId,
    );

    const callProxyGet = async (apiPath: string): Promise<Response> => {
      const req = new Request(`${proxyBase}${apiPath}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
      });
      return handleRommProxyRequest(req, {
        allowlist: this.allowlist,
        fetchImpl: this.fetchImpl,
        getActiveConnection: () => this.connectionStore.getActiveConnection(),
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        requireActiveConnection: true,
        signal,
        timeoutMs: 20_000,
      });
    };

    switch (operation) {
      case LIBRARY_LIST_PLATFORMS_OP: {
        assertOnlyAllowedKeys(input, ['limit']);
        const limit =
          input.limit !== undefined ? validateBoundedInt(input.limit, 1, 200) : 200;

        const resp = await callProxyGet('/api/platforms');
        if (!resp.ok) {
          throw new Error(`ROMM_REQUEST_${resp.status}`);
        }
        const rawList = (await resp.json()) as unknown;
        if (!Array.isArray(rawList)) {
          throw new Error('ROMM_UPSTREAM_INVALID');
        }

        const platforms = rawList
          .map((item) => sanitizePlatformSummary(item))
          .filter((item): item is RommIntegrationPlatformSummary => item !== null)
          .slice(0, limit);

        return {
          serverOrigin: connection.serverOrigin,
          platformCount: platforms.length,
          platforms,
        };
      }

      case LIBRARY_LIST_ROMS_OP: {
        assertOnlyAllowedKeys(input, [
          'platform_id',
          'collection_id',
          'search_term',
          'limit',
          'offset',
        ]);

        const params = new URLSearchParams();
        const limit = input.limit !== undefined ? validateBoundedInt(input.limit, 1, 100) : 25;
        const offset =
          input.offset !== undefined ? validateBoundedInt(input.offset, 0, 100_000) : 0;
        params.set('limit', String(limit));
        params.set('offset', String(offset));
        params.set('with_char_index', 'false');

        if (input.platform_id !== undefined) {
          const platformId = validateBoundedInt(input.platform_id, 1, 1_000_000);
          params.set('platform_id', String(platformId));
          params.set('platform_ids', String(platformId));
        }
        if (input.collection_id !== undefined) {
          const collectionId = validateBoundedInt(input.collection_id, 1, 1_000_000);
          params.set('collection_id', String(collectionId));
        }
        if (input.search_term !== undefined) {
          params.set('search_term', validateBoundedString(input.search_term, 1, 160));
        }

        const resp = await callProxyGet(`/api/roms?${params.toString()}`);
        if (!resp.ok) {
          throw new Error(`ROMM_REQUEST_${resp.status}`);
        }
        const payload = (await resp.json()) as
          | {
              items?: unknown;
              total?: unknown;
              limit?: unknown;
              offset?: unknown;
            }
          | unknown[];

        const rawItems = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.items)
            ? payload.items
            : null;
        if (!rawItems) {
          throw new Error('ROMM_UPSTREAM_INVALID');
        }

        const roms = rawItems
          .map((item) => sanitizeRomSummary(item))
          .filter((item): item is RommIntegrationRomSummary => item !== null);
        const total = Array.isArray(payload)
          ? roms.length
          : (asFiniteNumber(payload.total) ?? roms.length);

        return {
          serverOrigin: connection.serverOrigin,
          total,
          limit,
          offset,
          count: roms.length,
          roms,
        };
      }

      case LIBRARY_GET_STATS_OP: {
        assertOnlyAllowedKeys(input, []);

        const [statsRes, platformsRes] = await Promise.all([
          callProxyGet('/api/stats'),
          callProxyGet('/api/platforms'),
        ]);

        if (!platformsRes.ok && !statsRes.ok) {
          throw new Error(`ROMM_REQUEST_${statsRes.status}`);
        }

        const platformsRaw = platformsRes.ok ? ((await platformsRes.json()) as unknown) : [];
        const platforms = Array.isArray(platformsRaw)
          ? platformsRaw
              .map((item) => sanitizePlatformSummary(item))
              .filter((item): item is RommIntegrationPlatformSummary => item !== null)
          : [];

        const statsPayload = statsRes.ok
          ? ((await statsRes.json()) as Record<string, unknown> | null)
          : null;

        const computedRomsCount = platforms.reduce((acc, p) => acc + p.romCount, 0);
        const computedBytes = platforms.reduce((acc, p) => acc + p.fsSizeBytes, 0);

        const topPlatforms = [...platforms]
          .sort((a, b) => b.romCount - a.romCount)
          .slice(0, 12)
          .map((p) => ({
            id: p.id,
            slug: p.slug,
            displayName: p.displayName,
            romCount: p.romCount,
            fsSizeBytes: p.fsSizeBytes,
          }));

        return {
          serverOrigin: connection.serverOrigin,
          serverVersion: connection.serverVersion,
          platformsCount:
            asFiniteNumber(statsPayload?.PLATFORMS) ?? platforms.length,
          romsCount:
            asFiniteNumber(statsPayload?.ROMS) ?? computedRomsCount,
          savesCount: asFiniteNumber(statsPayload?.SAVES) ?? 0,
          statesCount: asFiniteNumber(statsPayload?.STATES) ?? 0,
          screenshotsCount: asFiniteNumber(statsPayload?.SCREENSHOTS) ?? 0,
          totalFilesizeBytes:
            asFiniteNumber(statsPayload?.TOTAL_FILESIZE_BYTES) ?? computedBytes,
          topPlatforms,
        };
      }
    }
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (
      call.targetRef !== this.target ||
      !call.consumerRef ||
      !OPERATION_NAMES.has(call.operation)
    ) {
      throw new Error('ROMM_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(
      call.operation as RommLibraryOperationName,
      call.inputJson,
      signal,
    );
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode =
          error instanceof Error && /^ROMM_[A-Z0-9_]+$/u.test(error.message)
            ? error.message
            : 'ROMM_REQUEST_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}

export interface RommCompanionHandle {
  serve(): Promise<void>;
  stop(): void;
}

export function createRommSessionLifecycleHandlers(options: {
  readonly createCompanion: (
    services: NimiElectronAppBusinessServices,
  ) => RommCompanionHandle | null;
  readonly resetRenderer: () => void;
  readonly onCompanionError?: (error: unknown) => void;
}): {
  readonly onSessionReady: (services: NimiElectronAppBusinessServices) => void;
  readonly onSessionInvalidated: (cause?: unknown) => void;
  readonly stopActiveCompanion: () => void;
  readonly getActiveCompanion: () => RommCompanionHandle | undefined;
} {
  let activeCompanion: RommCompanionHandle | undefined;

  const stopActiveCompanion = (): void => {
    activeCompanion?.stop();
    activeCompanion = undefined;
  };

  return {
    onSessionReady: (services) => {
      stopActiveCompanion();
      const nextCompanion = options.createCompanion(services);
      if (!nextCompanion) {
        return;
      }
      activeCompanion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        options.onCompanionError?.(error);
      });
    },
    // Unconditional session invalidation: never inspect or retain state on cause.retryable.
    onSessionInvalidated: (_cause?: unknown) => {
      stopActiveCompanion();
      options.resetRenderer();
    },
    stopActiveCompanion,
    getActiveCompanion: () => activeCompanion,
  };
}
