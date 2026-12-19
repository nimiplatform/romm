import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  formatFileSize,
  getPlatformDisplayName,
  getRomDisplayName,
  getRomGenres,
  getRomPlatformLabel,
  getRomReleaseYear,
  type RommCollection,
  type RommDetailedRom,
  type RommPlatform,
  type RommRom,
} from '@/api/romm-client';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const RETRO_GUIDE_SLOT_ID = 'guide';
export const RETRO_GUIDE_MAX_TOKENS = 1024;

export type RetroGuideMode = 'backlog' | 'tips' | 'curation';

export interface RetroGuidePlatformRecord {
  readonly id: number;
  readonly slug: string;
  readonly name: string;
  readonly romCount: number;
}

export interface RetroGuideRomRecord {
  readonly id: number;
  readonly name: string;
  readonly platform: string;
  readonly year: number | null;
  readonly genres: readonly string[];
  readonly regions: readonly string[];
  readonly fileSize: string;
  readonly summary: string | null;
  readonly rating: number | null;
  readonly backlogged: boolean;
  readonly nowPlaying: boolean;
}

export interface RetroGuideCollectionRecord {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly romCount: number;
}

export interface RetroGuideContext {
  readonly platformCount: number;
  readonly romCount: number;
  readonly collectionCount: number;
  readonly activeFilterLabel: string;
  readonly selectedRom: RetroGuideRomRecord | null;
  readonly platforms: readonly RetroGuidePlatformRecord[];
  readonly roms: readonly RetroGuideRomRecord[];
  readonly collections: readonly RetroGuideCollectionRecord[];
}

export type RetroGuideOutcome =
  | {
      readonly status: 'completed';
      readonly text: string;
      readonly context: RetroGuideContext;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

export const DEFAULT_RETRO_GUIDE_PROMPTS: Readonly<Record<RetroGuideMode, string>> = {
  backlog:
    'Pick 3 standout games strictly from my loaded RomM library to play next, balancing session length, genre variety, and platform variety.',
  tips:
    'Give me spoiler-free gameplay tips, early-game habits, and classic manual-style control reminders for my selected game (or top loaded titles).',
  curation:
    'Suggest 3 themed RomM collections I can organize using only the real games currently in my library, and explain how each collection fits together.',
};

function toRomRecord(rom: RommRom | RommDetailedRom): RetroGuideRomRecord {
  const rating =
    typeof rom.metadatum?.average_rating === 'number' &&
    Number.isFinite(rom.metadatum.average_rating)
      ? Math.round(rom.metadatum.average_rating)
      : null;

  return {
    id: rom.id,
    name: getRomDisplayName(rom),
    platform: getRomPlatformLabel(rom),
    year: getRomReleaseYear(rom),
    genres: getRomGenres(rom).slice(0, 5),
    regions: Array.isArray(rom.regions) ? rom.regions.slice(0, 4) : [],
    fileSize: formatFileSize(rom.fs_size_bytes),
    summary: rom.summary?.trim().slice(0, 200) || null,
    rating,
    backlogged: Boolean(rom.rom_user?.backlogged),
    nowPlaying: Boolean(rom.rom_user?.now_playing),
  };
}

/**
 * Builds a credential-free, bounded metadata context grounded strictly in the
 * live platforms, ROMs, selected game detail, and collections from the user's
 * connected self-hosted RomM server.
 */
export function buildRetroGuideContext(options: {
  readonly platforms: readonly RommPlatform[];
  readonly roms: readonly RommRom[];
  readonly collections: readonly RommCollection[];
  readonly selectedRom?: RommRom | RommDetailedRom | null;
  readonly activeFilterLabel?: string;
  readonly maxPlatforms?: number;
  readonly maxRoms?: number;
  readonly maxCollections?: number;
}): RetroGuideContext {
  const maxPlatforms = options.maxPlatforms ?? 16;
  const maxRoms = options.maxRoms ?? 24;
  const maxCollections = options.maxCollections ?? 12;

  const platforms: RetroGuidePlatformRecord[] = options.platforms
    .slice(0, maxPlatforms)
    .map((platform) => ({
      id: platform.id,
      slug: platform.slug,
      name: getPlatformDisplayName(platform),
      romCount: platform.rom_count,
    }));

  const roms: RetroGuideRomRecord[] = options.roms.slice(0, maxRoms).map(toRomRecord);

  const collections: RetroGuideCollectionRecord[] = options.collections
    .slice(0, maxCollections)
    .map((collection) => ({
      id: collection.id,
      name: collection.name,
      description: (collection.description ?? '').trim().slice(0, 120),
      romCount:
        typeof collection.rom_count === 'number'
          ? collection.rom_count
          : Array.isArray(collection.rom_ids)
            ? collection.rom_ids.length
            : 0,
    }));

  return {
    platformCount: options.platforms.length,
    romCount: options.roms.length,
    collectionCount: options.collections.length,
    activeFilterLabel: options.activeFilterLabel?.trim() || 'Connected RomM Library',
    selectedRom: options.selectedRom ? toRomRecord(options.selectedRom) : null,
    platforms,
    roms,
    collections,
  };
}

export function buildRetroGuideMessages(options: {
  readonly mode: RetroGuideMode;
  readonly context: RetroGuideContext;
  readonly userPrompt?: string;
}): readonly NimiLocalAppTextMessage[] {
  const prompt =
    options.userPrompt?.trim().slice(0, 450) || DEFAULT_RETRO_GUIDE_PROMPTS[options.mode];

  const platformLines = options.context.platforms
    .map((p) => `- ${p.name} [${p.slug}] (${p.romCount} ROMs)`)
    .join('\n');

  const romLines = options.context.roms
    .map((r) => {
      const year = r.year ? String(r.year) : 'Year unknown';
      const genres = r.genres.length > 0 ? r.genres.join(', ') : 'Uncategorized';
      const regions = r.regions.length > 0 ? ` | Regions: ${r.regions.join(', ')}` : '';
      const flags = [
        r.nowPlaying ? 'now-playing' : null,
        r.backlogged ? 'backlogged' : null,
        r.rating !== null ? `rating:${r.rating}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      const desc = r.summary ? ` | Summary: ${r.summary}` : '';
      return `- ${r.name} (${r.platform}, ${year}) | Genres: ${genres}${regions}${flags ? ` | ${flags}` : ''}${desc}`;
    })
    .join('\n');

  const collectionLines = options.context.collections
    .map(
      (c) =>
        `- ${c.name} (${c.romCount} games)${c.description ? `: ${c.description}` : ''}`,
    )
    .join('\n');

  const modeInstructions: Record<RetroGuideMode, string> = {
    backlog:
      'Focus on "What to Play Next" backlog picks: recommend ONLY titles explicitly listed in the user\'s live RomM library below. Give 2-3 clear picks with platform, year, mood/session length, and why it stands out.',
    tips:
      'Focus on spoiler-free retro gameplay tips and manual-style control reminders: keep every tip strictly spoiler-free (no late-game plot twists or hidden boss reveals). Reference the focused game\'s real platform button conventions (e.g. SNES, GBA, PS1, N64) and core mechanics.',
    curation:
      'Focus on RomM collection curation: propose cohesive themed collections using ONLY games present in the user\'s loaded RomM library below, avoiding duplicates of existing collections where helpful.',
  };

  const systemText = [
    'You are RomM Retro Guide Copilot, a knowledgeable retro gaming assistant.',
    'Ground all library recommendations and curation strictly in the real connected RomM server data supplied below. Never invent games that are not in the user\'s library when making backlog or collection picks.',
    modeInstructions[options.mode],
  ].join('\n');

  const selectedBlock = options.context.selectedRom
    ? [
        'Focused Game:',
        `- ${options.context.selectedRom.name} (${options.context.selectedRom.platform}, ${options.context.selectedRom.year ?? 'Year unknown'})`,
        `  Genres: ${options.context.selectedRom.genres.join(', ') || 'Unspecified'} | Regions: ${options.context.selectedRom.regions.join(', ') || 'Unspecified'} | Size: ${options.context.selectedRom.fileSize}`,
        ...(options.context.selectedRom.summary
          ? [`  Summary: ${options.context.selectedRom.summary}`]
          : []),
      ].join('\n')
    : 'Focused Game: (None selected — consider the loaded library view)';

  const userText = [
    `Request: ${prompt}`,
    `Active View: ${options.context.activeFilterLabel}`,
    selectedBlock,
    `Connected Platforms (${options.context.platforms.length} of ${options.context.platformCount}):`,
    platformLines || '(No platforms loaded)',
    `Loaded ROMs (${options.context.roms.length} of ${options.context.romCount}):`,
    romLines || '(No ROMs loaded in current view)',
    `Existing Collections (${options.context.collections.length} of ${options.context.collectionCount}):`,
    collectionLines || '(No collections yet)',
  ].join('\n');

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userText },
  ];
}

export async function runRetroGuide(options: {
  readonly mode: RetroGuideMode;
  readonly platforms: readonly RommPlatform[];
  readonly roms: readonly RommRom[];
  readonly collections: readonly RommCollection[];
  readonly selectedRom?: RommRom | RommDetailedRom | null;
  readonly activeFilterLabel?: string;
  readonly userPrompt?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<RetroGuideOutcome> {
  const context = buildRetroGuideContext({
    platforms: options.platforms,
    roms: options.roms,
    collections: options.collections,
    selectedRom: options.selectedRom,
    activeFilterLabel: options.activeFilterLabel,
  });
  const messages = buildRetroGuideMessages({
    mode: options.mode,
    context,
    userPrompt: options.userPrompt,
  });

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'Retro Guide Copilot',
    slotId: RETRO_GUIDE_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: RETRO_GUIDE_SLOT_ID },
      messages: [...messages],
      maxTokens: RETRO_GUIDE_MAX_TOKENS,
      temperature: 0.4,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Retro Guide generation failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const trimmed = accumulated.trim();
        if (!trimmed) {
          return {
            status: 'failed',
            message: 'Model returned an empty response. Check your configured model in Nimi Center and retry.',
            partialText: '',
          };
        }
        return {
          status: 'completed',
          text: trimmed,
          context,
        };
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const trimmed = accumulated.trim();
    if (!trimmed) {
      return {
        status: 'failed',
        message: 'Model finished without returning text.',
        partialText: '',
      };
    }

    return {
      status: 'completed',
      text: trimmed,
      context,
    };
  } catch (cause) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: cause instanceof Error ? cause.message : String(cause),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
