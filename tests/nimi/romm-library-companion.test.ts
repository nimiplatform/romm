import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LIBRARY_GET_STATS_OP,
  LIBRARY_LIST_PLATFORMS_OP,
  LIBRARY_LIST_ROMS_OP,
  ROMM_LIBRARY_INTEGRATION_ID,
  RommLibraryCompanion,
  type RommLibraryIntegrationClient,
} from '../../src-electron/romm-library-companion';
import {
  RommConnectionStore,
  RommServerOriginAllowlist,
} from '../../src-electron/romm-proxy';
import { startRommWireTestServer } from './romm-test-server';

function createMockIntegrationClient(
  callsToDeliver: readonly NimiIntegrationProviderCall[],
): {
  readonly client: RommLibraryIntegrationClient;
  readonly registered: Array<{ integrationId: string; operationNames: string[] }>;
  readonly completions: Array<{ callId: string; resultJson: string; errorCode: string }>;
  readonly unregistered: string[];
} {
  const registered: Array<{ integrationId: string; operationNames: string[] }> = [];
  const completions: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
  const unregistered: string[] = [];
  let delivered = false;

  const client: RommLibraryIntegrationClient = {
    async registerProvider(input) {
      registered.push({
        integrationId: input.integrationId,
        operationNames: input.operations.map((op) => op.name),
      });
      return { targetRef: 'target-romm-1' };
    },
    async pollProvider() {
      if (!delivered) {
        delivered = true;
        return { calls: [...callsToDeliver], canceledCallIds: [] };
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { calls: [], canceledCallIds: [] };
    },
    async completeProvider(input) {
      completions.push({
        callId: input.callId,
        resultJson: input.resultJson ?? '',
        errorCode: input.errorCode ?? '',
      });
    },
    async unregisterProvider(input) {
      unregistered.push(input.targetRef);
    },
  };

  return { client, registered, completions, unregistered };
}

describe('RomM cross-app integration provider (io.github.nimiplatform.romm.library.v1)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('serves live library.list_platforms, library.list_roms, and library.get_stats backed by RomM server without exposing tokens', async () => {
    const server = await startRommWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new RommServerOriginAllowlist(null, [server.origin]);
    const store = new RommConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      authHeader: `Bearer ${server.accessToken}`,
      refreshToken: server.refreshToken,
      serverVersion: '4.1.2',
      userId: 7,
      username: server.username,
    });

    const mock = createMockIntegrationClient([]);
    const companion = new RommLibraryCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    // 1. library.list_platforms
    const platformsRes = await companion.executeOperation(
      LIBRARY_LIST_PLATFORMS_OP,
      JSON.stringify({ limit: 10 }),
      controller.signal,
    );
    expect(platformsRes.platformCount).toBe(2);
    const platforms = platformsRes.platforms as Array<{ slug: string; romCount: number }>;
    expect(platforms[0].slug).toBe('snes');
    expect(platforms[0].romCount).toBe(2);
    expect(JSON.stringify(platformsRes)).not.toContain(server.accessToken);
    expect(JSON.stringify(platformsRes)).not.toContain(server.refreshToken);

    // 2. library.list_roms (with platform_id & search_term)
    const romsRes = await companion.executeOperation(
      LIBRARY_LIST_ROMS_OP,
      JSON.stringify({ platform_id: 1, search_term: 'chrono', limit: 10, offset: 0 }),
      controller.signal,
    );
    expect(romsRes.total).toBe(1);
    expect(romsRes.count).toBe(1);
    const roms = romsRes.roms as Array<{ name: string; releaseYear: number; genres: string[] }>;
    expect(roms[0].name).toBe('Chrono Trigger');
    expect(roms[0].releaseYear).toBe(1995);
    expect(roms[0].genres).toContain('Role-playing (RPG)');
    expect(JSON.stringify(romsRes)).not.toContain(server.accessToken);

    // 3. library.get_stats
    const statsRes = await companion.executeOperation(
      LIBRARY_GET_STATS_OP,
      '{}',
      controller.signal,
    );
    expect(statsRes.platformsCount).toBe(2);
    expect(statsRes.romsCount).toBe(3);
    expect(statsRes.savesCount).toBe(1);
    expect(statsRes.statesCount).toBe(1);
    expect(statsRes.serverVersion).toBe('4.1.2');
    expect(JSON.stringify(statsRes)).not.toContain(server.accessToken);
  });

  it('fails closed when disconnected or given invalid inputs', async () => {
    const allowlist = new RommServerOriginAllowlist(null, []);
    const store = new RommConnectionStore(null, allowlist);
    const mock = createMockIntegrationClient([]);
    const companion = new RommLibraryCompanion(mock.client, store, allowlist);
    const controller = new AbortController();

    // Disconnected must fail closed with ROMM_NOT_CONNECTED
    await expect(
      companion.executeOperation(LIBRARY_LIST_PLATFORMS_OP, '{}', controller.signal),
    ).rejects.toThrow('ROMM_NOT_CONNECTED');

    await expect(
      companion.executeOperation(LIBRARY_LIST_ROMS_OP, '{"platform_id":1}', controller.signal),
    ).rejects.toThrow('ROMM_NOT_CONNECTED');

    await expect(
      companion.executeOperation(LIBRARY_GET_STATS_OP, '{}', controller.signal),
    ).rejects.toThrow('ROMM_NOT_CONNECTED');

    // Invalid inputs fail closed with ROMM_INVALID_INPUT even when connected
    const server = await startRommWireTestServer();
    cleanups.push(() => server.close());
    await store.save({
      serverUrl: server.origin,
      authHeader: `Bearer ${server.accessToken}`,
    });

    await expect(
      companion.executeOperation(LIBRARY_LIST_PLATFORMS_OP, '{bad-json', controller.signal),
    ).rejects.toThrow('ROMM_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        LIBRARY_LIST_PLATFORMS_OP,
        JSON.stringify({ unknownField: true }),
        controller.signal,
      ),
    ).rejects.toThrow('ROMM_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        LIBRARY_LIST_ROMS_OP,
        JSON.stringify({ limit: 999 }),
        controller.signal,
      ),
    ).rejects.toThrow('ROMM_INVALID_INPUT');

    await expect(
      companion.executeOperation(
        LIBRARY_GET_STATS_OP,
        JSON.stringify({ extra: 1 }),
        controller.signal,
      ),
    ).rejects.toThrow('ROMM_INVALID_INPUT');
  });

  it('registers provider, serves polled calls, and unregisters cleanly on stop()', async () => {
    const server = await startRommWireTestServer();
    cleanups.push(() => server.close());

    const allowlist = new RommServerOriginAllowlist(null, [server.origin]);
    const store = new RommConnectionStore(null, allowlist);
    await store.save({
      serverUrl: server.origin,
      authHeader: `Bearer ${server.accessToken}`,
      serverVersion: '4.1.2',
    });

    const mock = createMockIntegrationClient([
      {
        callId: 'call-platforms-1',
        targetRef: 'target-romm-1',
        consumerRef: 'consumer-app-1',
        operation: LIBRARY_LIST_PLATFORMS_OP,
        inputJson: '{}',
      },
      {
        callId: 'call-stats-2',
        targetRef: 'target-romm-1',
        consumerRef: 'consumer-app-1',
        operation: LIBRARY_GET_STATS_OP,
        inputJson: '{}',
      },
      {
        callId: 'call-invalid-3',
        targetRef: 'target-romm-1',
        consumerRef: 'consumer-app-1',
        operation: LIBRARY_LIST_ROMS_OP,
        inputJson: JSON.stringify({ forbiddenKey: true }),
      },
    ]);

    const companion = new RommLibraryCompanion(mock.client, store, allowlist);
    const servePromise = companion.serve();

    await new Promise((resolve) => setTimeout(resolve, 120));
    companion.stop();
    await servePromise;

    expect(mock.registered).toEqual([
      {
        integrationId: ROMM_LIBRARY_INTEGRATION_ID,
        operationNames: [
          LIBRARY_LIST_PLATFORMS_OP,
          LIBRARY_LIST_ROMS_OP,
          LIBRARY_GET_STATS_OP,
        ],
      },
    ]);

    const platformsCompletion = mock.completions.find((c) => c.callId === 'call-platforms-1');
    expect(platformsCompletion?.errorCode).toBe('');
    expect(JSON.parse(platformsCompletion?.resultJson || '{}').platformCount).toBe(2);

    const statsCompletion = mock.completions.find((c) => c.callId === 'call-stats-2');
    expect(statsCompletion?.errorCode).toBe('');
    expect(JSON.parse(statsCompletion?.resultJson || '{}').romsCount).toBe(3);

    const invalidCompletion = mock.completions.find((c) => c.callId === 'call-invalid-3');
    expect(invalidCompletion?.errorCode).toBe('ROMM_INVALID_INPUT');
    expect(invalidCompletion?.resultJson).toBe('');

    expect(mock.unregistered).toEqual(['target-romm-1']);
  });
});
