import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  normalizePlatformId,
  normalizeRegion,
  PLATFORM_META,
  PLAY_STATUS_META,
} from '../romm/config';
import type { PlatformId, RomGame, RomRegion } from '../romm/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type NimiRequireRuntimeBlockedResult,
} from './runtime';

export const ROMM_HISTORIAN_SLOT_ID = 'retro_historian' as const;
export const ROMM_HISTORIAN_MAX_TOKENS = 2400;

export interface RetroGemPick {
  readonly title: string;
  readonly platform: PlatformId;
  readonly releaseYear: number;
  readonly developer: string;
  readonly genres: readonly string[];
  readonly region: RomRegion;
  readonly historicalPitch: string;
}

export interface ParsedRetroRecommendations {
  readonly curatorNote: string;
  readonly picks: readonly RetroGemPick[];
  readonly rawText: string;
}

export type RetroRecommendationsOutcome =
  | { readonly status: 'completed'; readonly result: ParsedRetroRecommendations }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type StrategyHintFocus = 'progression' | 'boss' | 'secrets';

export interface ParsedStrategyHint {
  readonly focus: StrategyHintFocus;
  readonly title: string;
  readonly nudge: string;
  readonly tacticalTips: readonly string[];
  readonly gentleWarning: string;
  readonly rawText: string;
}

export type StrategyHintOutcome =
  | { readonly status: 'completed'; readonly result: ParsedStrategyHint }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

type RawStreamOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

async function runHistorianTextStream(input: {
  readonly messages: NimiLocalAppTextMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RawStreamOutcome> {
  const guard = await guardNimiRuntime({
    feature: 'AI Retro Historian',
    slotId: ROMM_HISTORIAN_SLOT_ID,
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let streamCancel: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void streamCancel?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onCallerAbort = () => triggerCancel();
  const onScopeAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  scope.signal.addEventListener('abort', onScopeAbort, { once: true });

  let accumulated = '';
  let sawTerminal = false;

  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: ROMM_HISTORIAN_SLOT_ID },
      messages: input.messages,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      maxTokens: input.maxTokens ?? ROMM_HISTORIAN_MAX_TOKENS,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    streamCancel = () => stream.cancel();

    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || input.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta') {
        accumulated += event.text;
        input.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        return { status: 'completed', text: accumulated };
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const message = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `AI Retro Historian failed (${event.reasonCode})`;
        return { status: 'failed', message, partialText: accumulated };
      }
    }

    if (!sawTerminal) {
      if (cancelled) {
        return { status: 'cancelled', partialText: accumulated };
      }
      if (accumulated.trim().length > 0) {
        return { status: 'completed', text: accumulated };
      }
      return {
        status: 'failed',
        message: 'Stream ended before returning text.',
        partialText: accumulated,
      };
    }

    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onCallerAbort);
    scope.signal.removeEventListener('abort', onScopeAbort);
  }
}

function cleanText(value: string): string {
  return value
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

function parseReleaseYear(raw: unknown, fallbackPlatform: PlatformId): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const y = Math.trunc(raw);
    if (y >= 1972 && y <= 2030) return y;
  }
  if (typeof raw === 'string') {
    const match = raw.match(/\d{4}/);
    if (match) {
      const y = Number.parseInt(match[0], 10);
      if (y >= 1972 && y <= 2030) return y;
    }
  }
  return PLATFORM_META[fallbackPlatform].launchYear + 2;
}

export function extractBalancedJson(text: string): string | null {
  const fencedMatches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner && (inner.startsWith('{') || inner.startsWith('['))) {
      return inner;
    }
  }

  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  let openCh = '{';
  let closeCh = '}';

  if (startObj !== -1 && (startArr === -1 || startObj < startArr)) {
    start = startObj;
    openCh = '{';
    closeCh = '}';
  } else if (startArr !== -1) {
    start = startArr;
    openCh = '[';
    closeCh = ']';
  }
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === openCh) depth += 1;
      else if (ch === closeCh) {
        depth -= 1;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

function normalizePickList(
  rawList: readonly unknown[],
  fallbackPlatform: PlatformId,
): RetroGemPick[] {
  const seen = new Set<string>();
  const picks: RetroGemPick[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? cleanText(obj.title) : '';
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const platform = normalizePlatformId(
      obj.platform ?? obj.system ?? obj.console,
      fallbackPlatform,
    );
    const rawYear = obj.releaseYear ?? obj.year ?? obj.release_year;
    const rawDev = obj.developer ?? obj.studio ?? obj.creator;
    const rawGenres = obj.genres ?? obj.genre ?? obj.tags;
    const genres = Array.isArray(rawGenres)
      ? rawGenres
          .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
          .map((g) => cleanText(g))
          .slice(0, 4)
      : typeof rawGenres === 'string'
        ? rawGenres
            .split(/[,/|;]+/)
            .map((g) => cleanText(g))
            .filter(Boolean)
            .slice(0, 4)
        : ['Retro Classic'];

    const rawPitch =
      obj.historicalPitch ?? obj.historical_pitch ?? obj.pitch ?? obj.reason ?? obj.description;

    picks.push({
      title,
      platform,
      releaseYear: parseReleaseYear(rawYear, platform),
      developer: typeof rawDev === 'string' && cleanText(rawDev) ? cleanText(rawDev) : 'Classic Studio',
      genres: genres.length > 0 ? genres : ['Retro Classic'],
      region: normalizeRegion(obj.region, 'USA'),
      historicalPitch:
        typeof rawPitch === 'string' && cleanText(rawPitch)
          ? cleanText(rawPitch)
          : 'A celebrated retro deep cut matching your vault preferences.',
    });

    if (picks.length >= 3) break;
  }

  return picks;
}

/**
 * Extracts structured retro game recommendations from raw JSON, fenced JSON blocks,
 * prose-embedded JSON, or structured markdown bullets.
 */
export function parseRetroRecommendations(
  rawText: string,
  fallbackPlatform: PlatformId = 'snes',
): ParsedRetroRecommendations {
  const trimmed = rawText.trim();
  const jsonCandidate = extractBalancedJson(trimmed);

  if (jsonCandidate) {
    try {
      const parsed = JSON.parse(jsonCandidate) as unknown;
      if (Array.isArray(parsed)) {
        const picks = normalizePickList(parsed, fallbackPlatform);
        if (picks.length > 0) {
          return {
            curatorNote: 'Three retro hidden gems selected from your favorite platforms and completions.',
            picks,
            rawText: trimmed,
          };
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const rawPicks = Array.isArray(obj.picks)
          ? obj.picks
          : Array.isArray(obj.recommendations)
            ? obj.recommendations
            : Array.isArray(obj.games)
              ? obj.games
              : [];
        const picks = normalizePickList(rawPicks, fallbackPlatform);
        const noteCandidate =
          obj.curatorNote ?? obj.curator_note ?? obj.tasteProfile ?? obj.summary;
        const curatorNote =
          typeof noteCandidate === 'string' && cleanText(noteCandidate)
            ? cleanText(noteCandidate)
            : 'Three retro hidden gems selected from your favorite platforms and completions.';
        if (picks.length > 0 || typeof noteCandidate === 'string') {
          return {
            curatorNote,
            picks,
            rawText: trimmed,
          };
        }
      }
    } catch {
      // Fall through to markdown line fallback.
    }
  }

  const picks: RetroGemPick[] = [];
  const seen = new Set<string>();
  for (const line of trimmed.split(/\r?\n/)) {
    const match = line.match(
      /^(?:[-*]|\d+\.)\s+(?:\*\*([^*]+?)\*\*|([^(\[\-—]+?))(?:\s*\(([^)]+)\))?(?:\s*\[([^\]]+)\])?\s*(?:—|–|\s-\s|:\s)\s*(.+)$/,
    );
    if (!match) continue;
    const title = cleanText(match[1] ?? match[2] ?? '');
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const metaParens = match[3] ?? '';
    const bracketPlatform = match[4] ?? metaParens;
    const platform = normalizePlatformId(bracketPlatform, fallbackPlatform);
    picks.push({
      title,
      platform,
      releaseYear: parseReleaseYear(metaParens, platform),
      developer: 'Classic Studio',
      genres: ['Retro Gem'],
      region: 'USA',
      historicalPitch: cleanText(match[5]),
    });
    if (picks.length >= 3) break;
  }

  return {
    curatorNote:
      picks.length > 0
        ? 'Curated retro backlog picks grounded in your collection.'
        : trimmed.slice(0, 280) || 'Retro curation complete.',
    picks,
    rawText: trimmed,
  };
}

export function buildRetroRecommendationMessages(
  games: readonly RomGame[],
  options: {
    readonly targetPlatform?: PlatformId | 'all';
    readonly vibePrompt?: string;
  } = {},
): NimiLocalAppTextMessage[] {
  const highlights = [...games]
    .sort((a, b) => {
      const scoreA = (a.favorite ? 4 : 0) + (a.rating ?? 0) + (a.status === 'completed' ? 2 : a.status === 'beaten' ? 1 : 0);
      const scoreB = (b.favorite ? 4 : 0) + (b.rating ?? 0) + (b.status === 'completed' ? 2 : b.status === 'beaten' ? 1 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 10);

  const highlightLines = highlights.map((game) => {
    const platformName = PLATFORM_META[game.platform].shortLabel;
    const statusLabel = PLAY_STATUS_META[game.status].label;
    const ratingStr = game.rating !== null ? `${game.rating.toFixed(1)}★` : 'unrated';
    const genreStr = game.genres.length > 0 ? ` [${game.genres.join(', ')}]` : '';
    return `- [${platformName}] ${game.title} (${game.releaseYear}, ${game.developer}) | ${statusLabel} | ${ratingStr}${game.favorite ? ' ★FAV' : ''}${genreStr}`;
  });

  const existingTitles = games.map((g) => g.title).slice(0, 45);
  const platformConstraint =
    options.targetPlatform && options.targetPlatform !== 'all'
      ? `All 3 picks MUST be released on "${options.targetPlatform}" (${PLATFORM_META[options.targetPlatform].label}).`
      : 'Choose 3 distinct classic picks from supported platforms: snes, gba, psx, n64, saturn, dreamcast, arcade.';

  const systemPrompt = [
    'You are RomM AI Retro Game Historian & Backlog Curator, an encyclopedic preservationist of 16-bit, 32-bit, 64-bit, handheld, and arcade history.',
    'Recommend EXACTLY 3 classic hidden gems or essential backlog picks NOT already in the user’s vault.',
    'Respond with valid JSON ONLY (or inside a single ```json code block) matching this exact schema:',
    '{',
    '  "curatorNote": "1-2 vivid sentences summarizing the player’s retro taste and console eras.",',
    '  "picks": [',
    '    {',
    '      "title": "Exact game title",',
    '      "platform": "snes | gba | psx | n64 | saturn | dreamcast | arcade",',
    '      "releaseYear": 1996,',
    '      "developer": "Original developer studio",',
    '      "genres": ["Genre 1", "Genre 2"],',
    '      "region": "USA | JPN | EUR | World",',
    '      "historicalPitch": "2 crisp, spoiler-free sentences explaining its design craft, historical context, and why it fits their favorite completions."',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    'My top games, favorites, and completions in RomM:',
    ...(highlightLines.length > 0
      ? highlightLines
      : ['- (Empty vault — curate 3 landmark classics across SNES, PSX, and Sega Saturn)']),
    '',
    existingTitles.length > 0
      ? `Already in my RomM vault (DO NOT repeat): ${existingTitles.join(', ')}`
      : '',
    platformConstraint,
    options.vibePrompt?.trim()
      ? `Special curation request: ${options.vibePrompt.trim()}`
      : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export async function streamRetroRecommendations(input: {
  readonly games: readonly RomGame[];
  readonly targetPlatform?: PlatformId | 'all';
  readonly vibePrompt?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RetroRecommendationsOutcome> {
  const messages = buildRetroRecommendationMessages(input.games, {
    targetPlatform: input.targetPlatform,
    vibePrompt: input.vibePrompt,
  });

  const outcome = await runHistorianTextStream({
    messages,
    temperature: 0.65,
    maxTokens: ROMM_HISTORIAN_MAX_TOKENS,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (outcome.status !== 'completed') return outcome;

  const fallbackPlatform: PlatformId =
    input.targetPlatform && input.targetPlatform !== 'all' ? input.targetPlatform : 'snes';

  return {
    status: 'completed',
    result: parseRetroRecommendations(outcome.text, fallbackPlatform),
  };
}

export function buildStrategyHintMessages(
  game: RomGame,
  options: {
    readonly focus: StrategyHintFocus;
    readonly playerQuestion: string;
  },
): NimiLocalAppTextMessage[] {
  const platformLabel = PLATFORM_META[game.platform].label;
  const focusDescription =
    options.focus === 'boss'
      ? 'Boss encounter tactics, movement patterns, elemental/weapon weaknesses, and pre-fight loadout prep.'
      : options.focus === 'secrets'
        ? 'Missable items, secret unlocks, alternate routes, and 100% completion signposts without spoiling plot twists.'
        : 'Gentle spoiler-free progression nudges, exploration cues, and mechanics tips.';

  const systemPrompt = [
    'You are RomM AI Retro Game Historian acting like a thoughtful 1990s strategy-guide companion.',
    'Provide STRICTLY SPOILER-FREE gameplay hints — never reveal late-game story twists or endings.',
    'Respond using this exact labeled format:',
    'TITLE: <Short evocative strategy header>',
    'NUDGE: <2 sentences giving an immediate spoiler-free directional nudge>',
    'TACTICAL_TIPS:',
    '- <Actionable tip 1>',
    '- <Actionable tip 2>',
    '- <Actionable tip 3>',
    'GENTLE_WARNING: <1 concise missable or preparation reminder without story spoilers>',
  ].join('\n');

  const userLines = [
    `Game: ${game.title} (${platformLabel}, ${game.releaseYear}, ${game.developer})`,
    `Genres: ${game.genres.join(', ') || 'Retro Classic'}`,
    `Current play status: ${PLAY_STATUS_META[game.status].label} (${game.playtimeHours.toFixed(1)}h logged)`,
    game.notes.trim() ? `My current playthrough notes: ${game.notes.trim().slice(0, 260)}` : '',
    `Hint focus: ${focusDescription}`,
    `Where I need a spoiler-free hint: ${options.playerQuestion.trim() || 'Give me key early-to-midgame mechanics tips and missable pitfalls to watch out for.'}`,
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseStrategyHintOutput(
  rawText: string,
  focus: StrategyHintFocus,
  game: RomGame,
): ParsedStrategyHint {
  const trimmed = rawText.trim();
  const titleMatch = trimmed.match(/^(?:\*\*)?TITLE(?:\*\*)?\s*:\s*(.+)$/im);
  const nudgeMatch = trimmed.match(
    /(?:^|\r?\n)(?:\*\*)?NUDGE(?:\*\*)?\s*:\s*([\s\S]*?)(?=\r?\n(?:\*\*)?(?:TACTICAL_TIPS|GENTLE_WARNING)(?:\*\*)?\s*:|$)/i,
  );
  const tipsMatch = trimmed.match(
    /(?:^|\r?\n)(?:\*\*)?TACTICAL_TIPS(?:\*\*)?\s*:\s*([\s\S]*?)(?=\r?\n(?:\*\*)?GENTLE_WARNING(?:\*\*)?\s*:|$)/i,
  );
  const warningMatch = trimmed.match(
    /(?:^|\r?\n)(?:\*\*)?GENTLE_WARNING(?:\*\*)?\s*:\s*([\s\S]+)$/i,
  );

  const tacticalTips = (tipsMatch ? tipsMatch[1] : '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+\.)\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const title = titleMatch ? cleanText(titleMatch[1]) : `${game.title} · Spoiler-Free Field Guide`;
  const nudge = nudgeMatch ? nudgeMatch[1].trim() : trimmed;
  const gentleWarning = warningMatch ? warningMatch[1].trim() : '';

  return {
    focus,
    title,
    nudge,
    tacticalTips,
    gentleWarning,
    rawText: trimmed,
  };
}

export async function streamStrategyHint(input: {
  readonly game: RomGame;
  readonly focus: StrategyHintFocus;
  readonly playerQuestion: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<StrategyHintOutcome> {
  const messages = buildStrategyHintMessages(input.game, {
    focus: input.focus,
    playerQuestion: input.playerQuestion,
  });

  const outcome = await runHistorianTextStream({
    messages,
    temperature: 0.45,
    maxTokens: ROMM_HISTORIAN_MAX_TOKENS,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (outcome.status !== 'completed') return outcome;

  return {
    status: 'completed',
    result: parseStrategyHintOutput(outcome.text, input.focus, input.game),
  };
}
