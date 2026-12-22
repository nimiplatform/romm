import type { NimiLocalAppTextTurnEvent, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { describe, expect, it } from 'vitest';
import type { RommCollection, RommPlatform, RommRom } from '@/api/romm-client';
import {
  buildRetroGuideContext,
  buildRetroGuideMessages,
  RETRO_GUIDE_SLOT_ID,
  runRetroGuide,
} from '@/nimi/retro-guide';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, type RequireRuntimeFn } from '@/nimi/runtime';

const LIVE_PLATFORMS: readonly RommPlatform[] = [
  {
    id: 1,
    slug: 'snes',
    name: 'Super Nintendo Entertainment System',
    display_name: 'SNES',
    rom_count: 2,
    fs_size_bytes: 7_340_032,
  },
  {
    id: 2,
    slug: 'gba',
    name: 'Game Boy Advance',
    display_name: 'Game Boy Advance',
    rom_count: 1,
    fs_size_bytes: 16_777_216,
  },
];

const LIVE_ROMS: readonly RommRom[] = [
  {
    id: 101,
    platform_id: 1,
    platform_slug: 'snes',
    platform_display_name: 'SNES',
    fs_name: 'Chrono Trigger (USA).sfc',
    fs_size_bytes: 4_194_304,
    name: 'Chrono Trigger',
    summary: 'A time-traveling JRPG classic across eras.',
    regions: ['USA'],
    metadatum: {
      genres: ['Role-playing (RPG)', 'Adventure'],
      first_release_date: 794880000000,
      average_rating: 96,
    },
    rom_user: {
      backlogged: true,
      now_playing: false,
    },
  },
  {
    id: 201,
    platform_id: 2,
    platform_slug: 'gba',
    platform_display_name: 'Game Boy Advance',
    fs_name: 'Advance Wars (USA).gba',
    fs_size_bytes: 16_777_216,
    name: 'Advance Wars',
    summary: 'Turn-based tactical warfare leading Orange Star commanding officers.',
    regions: ['USA'],
    metadatum: {
      genres: ['Turn-based strategy (TBS)', 'Tactical'],
      first_release_date: 1000080000000,
      average_rating: 91,
    },
    rom_user: {
      backlogged: true,
      now_playing: false,
    },
  },
];

const LIVE_COLLECTIONS: readonly RommCollection[] = [
  {
    id: 10,
    name: '16-Bit RPG Essentials',
    description: 'Golden-era RPG classics.',
    rom_ids: [101],
    rom_count: 1,
  },
];

describe('RomM Retro Guide Copilot (guide slot, grounded live library context)', () => {
  it('builds grounded prompts strictly from live RomM platforms, ROMs, focused game, and collections', () => {
    const context = buildRetroGuideContext({
      platforms: LIVE_PLATFORMS,
      roms: LIVE_ROMS,
      collections: LIVE_COLLECTIONS,
      selectedRom: LIVE_ROMS[0],
      activeFilterLabel: 'SNES',
    });

    expect(context.platformCount).toBe(2);
    expect(context.romCount).toBe(2);
    expect(context.selectedRom?.name).toBe('Chrono Trigger');
    expect(context.selectedRom?.year).toBe(1995);

    const messages = buildRetroGuideMessages({
      mode: 'tips',
      context,
      userPrompt: 'Spoiler-free early tips and SNES controls for Chrono Trigger.',
    });

    const joined = messages.map((m) => m.text).join('\n');
    expect(joined).toContain('Chrono Trigger');
    expect(joined).toContain('SNES');
    expect(joined).toContain('1995');
    expect(joined).toContain('Role-playing (RPG)');
    expect(joined).toContain('Advance Wars');
    expect(joined).toContain('16-Bit RPG Essentials');
    expect(joined).toContain('spoiler-free');
  });

  it('streams grounded backlog picks through the guide slot', async () => {
    let capturedSlotId: string | undefined;
    let capturedTurnInput: NimiLocalAppTextTurnInput | undefined;
    const streamedChunks: string[] = [];

    const mockChunks = [
      '1. **Chrono Trigger (SNES, 1995)** — Fast-paced classic JRPG already in your backlog.\n',
      '2. **Advance Wars (Game Boy Advance, 2001)** — Crisp bite-sized tactical missions.',
    ];

    const fakeRequireRuntime: RequireRuntimeFn = async (opts) => {
      capturedSlotId = opts?.slotId;
      const scopeController = new AbortController();
        return {
          ok: true,
          scope: {
            viewKey: 'connection-test-1',
            features: {
              modelSettings: true,
              localAgents: false,
              agentManagement: false,
            },
            signal: scopeController.signal,
            client: {
              ai: {
                text: {
                  async streamTurn(input: NimiLocalAppTextTurnInput) {
                    capturedTurnInput = input;
                    async function* generate(): AsyncGenerator<NimiLocalAppTextTurnEvent> {
                      for (const chunk of mockChunks) {
                        yield { type: 'delta', text: chunk } as NimiLocalAppTextTurnEvent;
                      }
                      yield { type: 'completed' } as NimiLocalAppTextTurnEvent;
                    }
                    const iter = generate();
                    return {
                      [Symbol.asyncIterator]: () => iter,
                      cancel: async () => undefined,
                    };
                  },
                },
              },
            },
          },
        } as unknown as Awaited<ReturnType<RequireRuntimeFn>>;
    };

    const outcome = await runRetroGuide({
      mode: 'backlog',
      platforms: LIVE_PLATFORMS,
      roms: LIVE_ROMS,
      collections: LIVE_COLLECTIONS,
      onDelta: (delta) => streamedChunks.push(delta),
      requireRuntimeFn: fakeRequireRuntime,
    });

    expect(capturedSlotId).toBe(RETRO_GUIDE_SLOT_ID);
    expect(capturedTurnInput?.selection).toEqual({ slotId: 'guide' });
    expect(streamedChunks).toHaveLength(mockChunks.length);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.text).toContain('Chrono Trigger');
      expect(outcome.text).toContain('Advance Wars');
    }
  });

  it('returns connection-required without faking output when Nimi Runtime is disconnected', async () => {
    const blockedRequireRuntime: RequireRuntimeFn = async () => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    });

    const outcome = await runRetroGuide({
      mode: 'curation',
      platforms: LIVE_PLATFORMS,
      roms: LIVE_ROMS,
      collections: LIVE_COLLECTIONS,
      requireRuntimeFn: blockedRequireRuntime,
    });

    expect(outcome.status).toBe('connection-required');
  });
});
