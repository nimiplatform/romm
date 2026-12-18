import type { NimiAppScope } from '@nimiplatform/app-shell';
import { describe, expect, it, vi } from 'vitest';
import { createStarterRomMState } from '../../romm/starterData';
import {
  parseRetroRecommendations,
  parseStrategyHintOutput,
  ROMM_HISTORIAN_MAX_TOKENS,
  ROMM_HISTORIAN_SLOT_ID,
  streamRetroRecommendations,
} from '../historian';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE, setRequireRuntimeOverride } from '../runtime';

describe('RomM AI Retro Historian Parser & Runtime Contract', () => {
  it('parses fenced JSON with surrounding prose into 3 structured retro recommendations', () => {
    const raw = `
Here are three essential hidden gems tailored to your SNES & Saturn library:
\`\`\`json
{
  "curatorNote": "Your taste favors handcrafted pixel RPGs and daring Sega 32-bit design.",
  "picks": [
    {
      "title": "Terranigma",
      "platform": "Super Nintendo",
      "releaseYear": 1995,
      "developer": "Quintet",
      "genres": ["Action RPG", "Adventure"],
      "region": "EUR",
      "historicalPitch": "Quintet's sweeping resurrection epic blends crisp action combat with poignant world restoration."
    },
    {
      "title": "Shining Force III",
      "platform": "Sega Saturn",
      "releaseYear": 1997,
      "developer": "Camelot",
      "genres": ["Tactical RPG"],
      "region": "USA",
      "historicalPitch": "Ambitious multi-scenario Saturn strategy RPG rivaling Panzer Dragoon Saga in scope."
    },
    {
      "title": "Garou: Mark of the Wolves",
      "platform": "Neo Geo MVS Arcade",
      "releaseYear": 1999,
      "developer": "SNK",
      "genres": ["Fighting", "Arcade"],
      "region": "World",
      "historicalPitch": "SNK's pixel-art crown jewel with tight Just Defend parries."
    }
  ]
}
\`\`\`
Enjoy exploring these classics!`;

    const parsed = parseRetroRecommendations(raw);
    expect(parsed.curatorNote).toContain('handcrafted pixel RPGs');
    expect(parsed.picks).toHaveLength(3);
    expect(parsed.picks[0]).toMatchObject({
      title: 'Terranigma',
      platform: 'snes',
      releaseYear: 1995,
      developer: 'Quintet',
      region: 'EUR',
    });
    expect(parsed.picks[1].platform).toBe('saturn');
    expect(parsed.picks[2].platform).toBe('arcade');
  });

  it('falls back to numbered markdown bullets when model omits JSON', () => {
    const raw = `
1. **Live A Live** (1994) [SNES] — Seven genre-bending short stories by Takashi Tokita.
2. **Klonoa: Door to Phantomile** (1997) [PS1] — Emotional 2.5D platforming classic.
3. **Power Stone 2** (2000) [Dreamcast] — Dynamic four-player arena brawler.`;

    const parsed = parseRetroRecommendations(raw);
    expect(parsed.picks).toHaveLength(3);
    expect(parsed.picks[0].platform).toBe('snes');
    expect(parsed.picks[1].platform).toBe('psx');
    expect(parsed.picks[2].platform).toBe('dreamcast');
  });

  it('parses structured spoiler-free strategy and boss hint responses', () => {
    const game = createStarterRomMState().games[1]; // Super Metroid
    const raw = [
      'TITLE: Maridia Boss Prep — Staying Dry & Mobile',
      'NUDGE: Make sure you explore the Wrecked Ship before committing to deep Maridia water rooms.',
      'TACTICAL_TIPS:',
      '- Equip the Gravity Suit to eliminate underwater drag during evasive jumps.',
      '- Watch the side wall turrets; destroying them creates an unexpected electrical opening.',
      '- Charge Beam shots conserve Super Missiles during phase transitions.',
      'GENTLE_WARNING: Save at the glass-tube adjacent station before heading further east.',
    ].join('\n');

    const hint = parseStrategyHintOutput(raw, 'boss', game);
    expect(hint.title).toContain('Maridia Boss Prep');
    expect(hint.nudge).toContain('Wrecked Ship');
    expect(hint.tacticalTips).toHaveLength(3);
    expect(hint.gentleWarning).toContain('glass-tube');
  });

  it('calls requireNimiRuntime with retro_historian slot and streams with maxTokens: 2400', async () => {
    const streamTurnSpy = vi.fn().mockImplementation(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: JSON.stringify({
            curatorNote: 'Curated for JRPG fans.',
            picks: [
              {
                title: 'Suikoden II',
                platform: 'psx',
                releaseYear: 1998,
                developer: 'Konami',
                genres: ['JRPG'],
                region: 'USA',
                historicalPitch: '108 recruitable stars and masterful political storytelling.',
              },
            ],
          }),
        };
        yield { type: 'completed' };
      }
      return Object.assign(gen(), { cancel: vi.fn().mockResolvedValue(undefined) });
    });

    const controller = new AbortController();
    const requireSpy = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: controller.signal,
        viewKey: 'test-view',
        features: {},
        client: { ai: { text: { streamTurn: streamTurnSpy } } },
      } as unknown as NimiAppScope,
    });
    setRequireRuntimeOverride(requireSpy);

    const outcome = await streamRetroRecommendations({
      games: createStarterRomMState().games,
      targetPlatform: 'psx',
    });

    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'AI Retro Historian',
      slotId: ROMM_HISTORIAN_SLOT_ID,
    });
    expect(streamTurnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: 'retro_historian' },
        maxTokens: ROMM_HISTORIAN_MAX_TOKENS,
      }),
    );
    expect(ROMM_HISTORIAN_MAX_TOKENS).toBe(2400);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.result.picks[0].title).toBe('Suikoden II');
    }
  });

  it('returns connection-required cleanly when runtime is unavailable', async () => {
    setRequireRuntimeOverride(async () => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
      slotId: ROMM_HISTORIAN_SLOT_ID,
    }));

    const outcome = await streamRetroRecommendations({
      games: createStarterRomMState().games,
    });
    expect(outcome.status).toBe('connection-required');
  });
});
