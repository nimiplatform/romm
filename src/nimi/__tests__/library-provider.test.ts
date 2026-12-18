import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { describe, expect, it, vi } from 'vitest';
import { createStarterRomMState } from '../../romm/starterData';
import {
  buildRomMLibraryStats,
  dispatchRomMLibraryOperation,
  probeLibraryIntegrationScope,
  ROMM_GET_STATS_OP,
  ROMM_LIBRARY_INTEGRATION_ID,
  ROMM_LIBRARY_OPERATIONS,
  ROMM_LIST_GAMES_OP,
  serveRomMLibraryScope,
} from '../library-provider';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, setRequireRuntimeOverride } from '../runtime';

describe('RomM Cross-App Integration Provider (io.github.nimiplatform.romm.library.v1)', () => {
  it('declares library.list_games and library.get_stats with retryPolicy: none and supportsCancel: false', () => {
    expect(ROMM_LIBRARY_INTEGRATION_ID).toBe('io.github.nimiplatform.romm.library.v1');
    expect(ROMM_LIBRARY_OPERATIONS).toHaveLength(2);
    for (const op of ROMM_LIBRARY_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
    expect(ROMM_LIBRARY_OPERATIONS.map((o) => o.name)).toEqual([
      ROMM_LIST_GAMES_OP,
      ROMM_GET_STATS_OP,
    ]);
  });

  it('dispatches library.list_games with platform, status, favoriteOnly, minRating, genre, and limit filters', () => {
    const starter = createStarterRomMState();

    const snes = dispatchRomMLibraryOperation(
      () => starter,
      ROMM_LIST_GAMES_OP,
      JSON.stringify({ platform: 'snes', favoriteOnly: true }),
    ) as { totalMatched: number; games: { title: string }[] };
    expect(snes.totalMatched).toBe(3);
    expect(snes.games.map((g) => g.title)).toContain('Chrono Trigger');

    const metroidvanias = dispatchRomMLibraryOperation(
      () => starter,
      ROMM_LIST_GAMES_OP,
      JSON.stringify({ genre: 'Metroidvania', minRating: 5, limit: 2 }),
    ) as { totalMatched: number; games: { title: string }[] };
    expect(metroidvanias.totalMatched).toBe(3);
    expect(metroidvanias.games).toHaveLength(2);

    expect(() =>
      dispatchRomMLibraryOperation(() => starter, 'library.unknown', '{}'),
    ).toThrow('ROMM_UNSUPPORTED_OPERATION');
    expect(() =>
      dispatchRomMLibraryOperation(
        () => starter,
        ROMM_LIST_GAMES_OP,
        JSON.stringify({ platform: 'atari2600' }),
      ),
    ).toThrow('ROMM_INVALID_INPUT');
  });

  it('dispatches library.get_stats with 16-game totals and 7-platform counts', () => {
    const starter = createStarterRomMState();
    const stats = dispatchRomMLibraryOperation(
      () => starter,
      ROMM_GET_STATS_OP,
      '{}',
    ) as ReturnType<typeof buildRomMLibraryStats>;

    expect(stats.totalGames).toBe(16);
    expect(stats.countsByPlatform.snes).toBe(3);
    expect(stats.countsByPlatform.gba).toBe(3);
    expect(stats.countsByPlatform.psx).toBe(3);
    expect(stats.countsByPlatform.n64).toBe(2);
    expect(stats.countsByPlatform.saturn).toBe(2);
    expect(stats.countsByPlatform.dreamcast).toBe(2);
    expect(stats.countsByPlatform.arcade).toBe(1);
    expect(stats.collectionsCount).toBe(3);
  });

  it('serves live calls via direct scope.client.integration and unregisters cleanly on abort', async () => {
    const starter = createStarterRomMState();
    const controller = new AbortController();

    const completeProvider = vi.fn().mockImplementation(async () => {
      controller.abort();
      return {};
    });
    const unregisterProvider = vi.fn().mockResolvedValue({});
    const registerProvider = vi.fn().mockResolvedValue({
      targetRef: 'target-romm-1',
    });
    const pollProvider = vi.fn().mockResolvedValue({
      calls: [
        {
          callId: 'call-romm-stats-1',
          targetRef: 'target-romm-1',
          operation: ROMM_GET_STATS_OP,
          inputJson: '{}',
        },
      ],
      canceledCallIds: [],
    });

    const provider = {
      registerProvider,
      pollProvider,
      completeProvider,
      unregisterProvider,
    } as unknown as NimiAppIntegrationProvider;

    await serveRomMLibraryScope(provider, () => starter, controller.signal);

    expect(registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: 'io.github.nimiplatform.romm.library.v1',
      }),
    );
    expect(completeProvider).toHaveBeenCalledTimes(1);
    const completedArg = completeProvider.mock.calls[0][0] as {
      callId: string;
      resultJson: string;
      errorCode: string;
    };
    expect(completedArg.callId).toBe('call-romm-stats-1');
    expect(completedArg.errorCode).toBe('');
    const parsedStats = JSON.parse(completedArg.resultJson) as { totalGames: number };
    expect(parsedStats.totalGames).toBe(16);
    expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target-romm-1' });
  });

  it('omits action when calling requireNimiRuntime for integration probing', async () => {
    const requireSpy = vi.fn().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: false,
    });
    setRequireRuntimeOverride(requireSpy);

    const scope = await probeLibraryIntegrationScope();
    expect(scope).toBeNull();
    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'RomM Library Integration',
      silent: true,
    });
    expect(requireSpy.mock.calls[0][0]).not.toHaveProperty('action');
  });
});
