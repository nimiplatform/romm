import {
  defaultPaletteForPlatform,
  normalizeCheatFormat,
  normalizePlatformId,
  normalizePlayStatus,
  normalizeRegion,
  pickMotifForTitle,
  PLATFORM_META,
} from './config';
import { createStarterRomMState } from './starterData';
import {
  CHECKSUM_STATUSES,
  type ChecksumStatus,
  type CheatEntry,
  type CoverMotif,
  type RomCollection,
  type RomGame,
  type RomMState,
  type SaveStateEntry,
} from './types';

export const ROMM_STORAGE_KEY = 'romm.vault.v1';

export interface VaultImportResult {
  readonly state: RomMState;
  readonly format: 'json' | 'csv' | 'launchbox-xml';
  readonly importedGames: number;
  readonly importedCollections: number;
}

const VALID_MOTIFS: readonly CoverMotif[] = [
  'starfield',
  'grid',
  'crest',
  'circuit',
  'crystal',
  'orbit',
  'arcade',
];

function sanitizeSaveState(raw: unknown, idx: number): SaveStateEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === 'string' ? obj.label.trim() : '';
  if (!label) return null;
  const slotNum =
    typeof obj.slotNumber === 'number' && Number.isFinite(obj.slotNumber)
      ? Math.max(0, Math.min(99, Math.trunc(obj.slotNumber)))
      : idx;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `ss-${idx}-${Date.now()}`,
    slotNumber: slotNum,
    label,
    milestoneNote: typeof obj.milestoneNote === 'string' ? obj.milestoneNote.trim() : '',
    timestamp:
      typeof obj.timestamp === 'string' && obj.timestamp.trim()
        ? obj.timestamp.trim()
        : new Date().toISOString().slice(0, 16).replace('T', ' '),
    regionTag: typeof obj.regionTag === 'string' && obj.regionTag.trim() ? obj.regionTag.trim() : 'NTSC',
  };
}

function sanitizeCheat(raw: unknown, idx: number): CheatEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const code = typeof obj.code === 'string' ? obj.code.trim() : '';
  if (!title || !code) return null;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `ch-${idx}-${Date.now()}`,
    title,
    format: normalizeCheatFormat(obj.format),
    code,
    enabled: Boolean(obj.enabled),
    note: typeof obj.note === 'string' ? obj.note.trim() : '',
  };
}

function sanitizeGame(raw: unknown, index: number): RomGame | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return null;

  const platform = normalizePlatformId(obj.platform, 'snes');
  const meta = PLATFORM_META[platform];
  const region = normalizeRegion(obj.region, 'USA');
  const crc32 = typeof obj.crc32 === 'string' ? obj.crc32.trim().toUpperCase() : '';
  const sha1 = typeof obj.sha1 === 'string' ? obj.sha1.trim().toUpperCase() : '';
  const sha256 = typeof obj.sha256 === 'string' ? obj.sha256.trim().toLowerCase() : '';

  const rawChecksumStatus = typeof obj.checksumStatus === 'string' ? obj.checksumStatus : '';
  const checksumStatus: ChecksumStatus = (CHECKSUM_STATUSES as readonly string[]).includes(
    rawChecksumStatus,
  )
    ? (rawChecksumStatus as ChecksumStatus)
    : crc32 || sha256
      ? 'verified'
      : 'unverified';

  const rawGenres = obj.genres;
  const genres = Array.isArray(rawGenres)
    ? rawGenres
        .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        .map((g) => g.trim())
        .slice(0, 6)
    : typeof rawGenres === 'string'
      ? rawGenres
          .split(/[;|,/]+/)
          .map((g) => g.trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];

  const rawYear =
    typeof obj.releaseYear === 'number'
      ? obj.releaseYear
      : typeof obj.releaseYear === 'string'
        ? Number.parseInt(obj.releaseYear, 10)
        : Number.NaN;
  const releaseYear =
    Number.isFinite(rawYear) && rawYear >= 1972 && rawYear <= 2030
      ? Math.trunc(rawYear)
      : meta.launchYear + 2;

  const rawRating =
    typeof obj.rating === 'number'
      ? obj.rating
      : typeof obj.rating === 'string' && obj.rating.trim()
        ? Number.parseFloat(obj.rating)
        : Number.NaN;
  const rating =
    Number.isFinite(rawRating) && rawRating > 0
      ? Math.max(0.5, Math.min(5, Math.round(rawRating * 2) / 2))
      : null;

  const rawHours =
    typeof obj.playtimeHours === 'number'
      ? obj.playtimeHours
      : typeof obj.playtimeHours === 'string'
        ? Number.parseFloat(obj.playtimeHours)
        : 0;
  const playtimeHours =
    Number.isFinite(rawHours) && rawHours >= 0 ? Number(rawHours.toFixed(1)) : 0;

  const rawSize =
    typeof obj.fileSizeMb === 'number'
      ? obj.fileSizeMb
      : typeof obj.fileSizeMb === 'string'
        ? Number.parseFloat(obj.fileSizeMb)
        : 4.0;
  const fileSizeMb = Number.isFinite(rawSize) && rawSize >= 0 ? Number(rawSize.toFixed(2)) : 4.0;

  const saveStates = Array.isArray(obj.saveStates)
    ? obj.saveStates
        .map((entry, idx) => sanitizeSaveState(entry, idx))
        .filter((e): e is SaveStateEntry => e !== null)
    : [];

  const cheats = Array.isArray(obj.cheats)
    ? obj.cheats
        .map((entry, idx) => sanitizeCheat(entry, idx))
        .filter((e): e is CheatEntry => e !== null)
    : [];

  const paletteCandidate = obj.coverPalette;
  const coverPalette: readonly [string, string, string] =
    Array.isArray(paletteCandidate) &&
    paletteCandidate.length === 3 &&
    paletteCandidate.every((c) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c))
      ? ([paletteCandidate[0], paletteCandidate[1], paletteCandidate[2]] as [string, string, string])
      : defaultPaletteForPlatform(platform, title);

  const motifCandidate = obj.coverMotif;
  const coverMotif: CoverMotif =
    typeof motifCandidate === 'string' && (VALID_MOTIFS as readonly string[]).includes(motifCandidate)
      ? (motifCandidate as CoverMotif)
      : pickMotifForTitle(title, platform);

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `rom-import-${index}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`;

  return {
    id,
    title,
    platform,
    releaseYear,
    developer: typeof obj.developer === 'string' && obj.developer.trim() ? obj.developer.trim() : 'Unknown Studio',
    publisher: typeof obj.publisher === 'string' && obj.publisher.trim() ? obj.publisher.trim() : meta.manufacturer,
    genres,
    region,
    revision: typeof obj.revision === 'string' && obj.revision.trim() ? obj.revision.trim() : 'Rev 1.0',
    fileName:
      typeof obj.fileName === 'string' && obj.fileName.trim()
        ? obj.fileName.trim()
        : `${title} (${region})${meta.fileExt}`,
    fileSizeMb,
    crc32,
    sha1,
    sha256,
    checksumStatus,
    status: normalizePlayStatus(obj.status, 'backlog'),
    rating,
    playtimeHours,
    favorite: Boolean(obj.favorite),
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    saveStates,
    cheats,
    addedAt:
      typeof obj.addedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.addedAt.trim())
        ? obj.addedAt.trim()
        : new Date().toISOString().slice(0, 10),
    coverPalette,
    coverMotif,
  };
}

function sanitizeCollection(
  raw: unknown,
  validGameIds: ReadonlySet<string>,
  idx: number,
): RomCollection | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return null;
  const gameIds = Array.isArray(obj.gameIds)
    ? [...new Set(obj.gameIds.filter((id): id is string => typeof id === 'string' && validGameIds.has(id)))]
    : [];
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `col-import-${idx}`,
    name,
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    curatorTag: typeof obj.curatorTag === 'string' && obj.curatorTag.trim() ? obj.curatorTag.trim() : 'Playlist',
    gameIds,
    createdAt:
      typeof obj.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.createdAt.trim())
        ? obj.createdAt.trim()
        : new Date().toISOString().slice(0, 10),
  };
}

export function loadRomMState(): RomMState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createStarterRomMState();
  }
  try {
    const raw = window.localStorage.getItem(ROMM_STORAGE_KEY);
    if (!raw) return createStarterRomMState();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createStarterRomMState();
    }
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.games)) {
      return createStarterRomMState();
    }
    const games = obj.games
      .map((entry, idx) => sanitizeGame(entry, idx))
      .filter((g): g is RomGame => g !== null);
    const validIds = new Set(games.map((g) => g.id));
    const collections = Array.isArray(obj.collections)
      ? obj.collections
          .map((entry, idx) => sanitizeCollection(entry, validIds, idx))
          .filter((c): c is RomCollection => c !== null)
      : [];
    return {
      version: 1,
      games,
      collections,
    };
  } catch {
    return createStarterRomMState();
  }
}

export function saveRomMState(state: RomMState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ROMM_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota exceeded or unavailable; keep in-memory state active.
  }
}

export function exportVaultToJson(state: RomMState): string {
  return JSON.stringify(
    {
      schema: 'romm.vault.v1',
      exportedAt: new Date().toISOString(),
      ...state,
    },
    null,
    2,
  );
}

function mergeVaultStates(
  existing: RomMState,
  incomingGames: readonly RomGame[],
  incomingCollections: readonly RomCollection[],
  mode: 'merge' | 'replace',
): RomMState {
  if (mode === 'replace') {
    const validIds = new Set(incomingGames.map((g) => g.id));
    return {
      version: 1,
      games: [...incomingGames],
      collections: incomingCollections.map((c) => ({
        ...c,
        gameIds: c.gameIds.filter((id) => validIds.has(id)),
      })),
    };
  }

  const byKey = new Map<string, RomGame>();
  for (const game of existing.games) {
    byKey.set(`${game.platform}:${game.title.toLowerCase()}`, game);
  }
  for (const game of incomingGames) {
    const key = `${game.platform}:${game.title.toLowerCase()}`;
    const prev = byKey.get(key);
    if (prev) {
      byKey.set(key, {
        ...prev,
        ...game,
        id: prev.id,
        saveStates: game.saveStates.length > 0 ? game.saveStates : prev.saveStates,
        cheats: game.cheats.length > 0 ? game.cheats : prev.cheats,
      });
    } else {
      byKey.set(key, game);
    }
  }
  const mergedGames = [...byKey.values()];
  const validIds = new Set(mergedGames.map((g) => g.id));

  const colMap = new Map<string, RomCollection>();
  for (const col of existing.collections) {
    colMap.set(col.id, col);
  }
  for (const col of incomingCollections) {
    colMap.set(col.id, {
      ...col,
      gameIds: col.gameIds.filter((id) => validIds.has(id)),
    });
  }

  return {
    version: 1,
    games: mergedGames,
    collections: [...colMap.values()],
  };
}

export function importVaultFromJson(
  jsonText: string,
  existingState: RomMState,
  mode: 'merge' | 'replace' = 'merge',
): VaultImportResult {
  const parsed = JSON.parse(jsonText) as unknown;
  let rawGames: unknown[] = [];
  let rawCollections: unknown[] = [];

  if (Array.isArray(parsed)) {
    rawGames = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.games)) rawGames = obj.games;
    if (Array.isArray(obj.collections)) rawCollections = obj.collections;
  } else {
    throw new Error('Invalid JSON vault structure.');
  }

  const games = rawGames
    .map((entry, idx) => sanitizeGame(entry, idx))
    .filter((g): g is RomGame => g !== null);
  if (games.length === 0) {
    throw new Error('No valid game records found in JSON file.');
  }
  const validIds = new Set(games.map((g) => g.id));
  const collections = rawCollections
    .map((entry, idx) => sanitizeCollection(entry, validIds, idx))
    .filter((c): c is RomCollection => c !== null);

  return {
    state: mergeVaultStates(existingState, games, collections, mode),
    format: 'json',
    importedGames: games.length,
    importedCollections: collections.length,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const CSV_HEADERS = [
  'title',
  'platform',
  'releaseYear',
  'developer',
  'publisher',
  'genres',
  'region',
  'revision',
  'fileName',
  'fileSizeMb',
  'crc32',
  'sha1',
  'sha256',
  'status',
  'rating',
  'playtimeHours',
  'favorite',
  'notes',
] as const;

export function exportGamesToCsv(games: readonly RomGame[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const game of games) {
    const row = [
      game.title,
      game.platform,
      String(game.releaseYear),
      game.developer,
      game.publisher,
      game.genres.join('; '),
      game.region,
      game.revision,
      game.fileName,
      String(game.fileSizeMb),
      game.crc32,
      game.sha1,
      game.sha256,
      game.status,
      game.rating === null ? '' : String(game.rating),
      String(game.playtimeHours),
      game.favorite ? 'true' : 'false',
      game.notes,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\n');
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // handled on \n or standalone
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function importGamesFromCsv(
  csvText: string,
  existingState: RomMState,
  mode: 'merge' | 'replace' = 'merge',
): VaultImportResult {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  if (rows.length < 2) {
    throw new Error('CSV file must include a header row and at least one game.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const colIndex = (names: readonly string[]): number =>
    headers.findIndex((h) => names.includes(h));

  const titleIdx = colIndex(['title', 'name', 'game']);
  if (titleIdx === -1) {
    throw new Error('CSV header is missing required "title" column.');
  }

  const idxPlatform = colIndex(['platform', 'system', 'console']);
  const idxYear = colIndex(['releaseyear', 'year', 'released']);
  const idxDev = colIndex(['developer', 'studio']);
  const idxPub = colIndex(['publisher']);
  const idxGenres = colIndex(['genres', 'genre', 'tags']);
  const idxRegion = colIndex(['region']);
  const idxRev = colIndex(['revision', 'version']);
  const idxFile = colIndex(['filename', 'rom', 'file']);
  const idxSize = colIndex(['filesizemb', 'sizemb', 'size']);
  const idxCrc = colIndex(['crc32', 'crc']);
  const idxSha1 = colIndex(['sha1']);
  const idxSha256 = colIndex(['sha256']);
  const idxStatus = colIndex(['status', 'playstatus']);
  const idxRating = colIndex(['rating', 'stars']);
  const idxHours = colIndex(['playtimehours', 'playtime', 'hours']);
  const idxFav = colIndex(['favorite', 'favourite']);
  const idxNotes = colIndex(['notes', 'comment']);

  const read = (r: string[], idx: number): string => (idx >= 0 && idx < r.length ? r[idx].trim() : '');

  const games: RomGame[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const title = read(r, titleIdx);
    if (!title) continue;
    const favStr = read(r, idxFav).toLowerCase();
    const game = sanitizeGame(
      {
        title,
        platform: read(r, idxPlatform) || 'snes',
        releaseYear: read(r, idxYear),
        developer: read(r, idxDev),
        publisher: read(r, idxPub),
        genres: read(r, idxGenres),
        region: read(r, idxRegion) || 'USA',
        revision: read(r, idxRev) || 'Rev 1.0',
        fileName: read(r, idxFile),
        fileSizeMb: read(r, idxSize),
        crc32: read(r, idxCrc),
        sha1: read(r, idxSha1),
        sha256: read(r, idxSha256),
        status: read(r, idxStatus) || 'backlog',
        rating: read(r, idxRating),
        playtimeHours: read(r, idxHours),
        favorite: favStr === 'true' || favStr === '1' || favStr === 'yes',
        notes: read(r, idxNotes),
      },
      i,
    );
    if (game) games.push(game);
  }

  if (games.length === 0) {
    throw new Error('No valid game entries could be parsed from CSV.');
  }

  return {
    state: mergeVaultStates(existingState, games, [], mode),
    format: 'csv',
    importedGames: games.length,
    importedCollections: 0,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function exportGamesToLaunchBoxXml(games: readonly RomGame[]): string {
  const blocks = games.map((game) => {
    const platformName = PLATFORM_META[game.platform].launchBoxName;
    const completedFlag = game.status === 'beaten' || game.status === 'completed';
    const playSeconds = Math.round(game.playtimeHours * 3600);
    return [
      '  <Game>',
      `    <ID>${escapeXml(game.id)}</ID>`,
      `    <Title>${escapeXml(game.title)}</Title>`,
      `    <Platform>${escapeXml(platformName)}</Platform>`,
      `    <ReleaseDate>${game.releaseYear}-01-01T00:00:00Z</ReleaseDate>`,
      `    <Developer>${escapeXml(game.developer)}</Developer>`,
      `    <Publisher>${escapeXml(game.publisher)}</Publisher>`,
      `    <Genre>${escapeXml(game.genres.join('; '))}</Genre>`,
      `    <Region>${escapeXml(game.region)}</Region>`,
      `    <Version>${escapeXml(game.revision)}</Version>`,
      `    <ApplicationPath>${escapeXml(`Games/${game.platform}/${game.fileName}`)}</ApplicationPath>`,
      `    <Status>${escapeXml(game.status)}</Status>`,
      `    <Completed>${completedFlag ? 'true' : 'false'}</Completed>`,
      `    <Favorite>${game.favorite ? 'true' : 'false'}</Favorite>`,
      `    <StarRatingFloat>${game.rating === null ? '0' : game.rating.toFixed(1)}</StarRatingFloat>`,
      `    <PlayTime>${playSeconds}</PlayTime>`,
      `    <CRC32>${escapeXml(game.crc32)}</CRC32>`,
      `    <SHA1>${escapeXml(game.sha1)}</SHA1>`,
      `    <SHA256>${escapeXml(game.sha256)}</SHA256>`,
      `    <Notes>${escapeXml(game.notes)}</Notes>`,
      '  </Game>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" standalone="yes"?>',
    '<LaunchBox>',
    ...blocks,
    '</LaunchBox>',
  ].join('\n');
}

function readXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i');
  const match = block.match(re);
  return match ? unescapeXml(match[1].trim()) : '';
}

export function importGamesFromLaunchBoxXml(
  xmlText: string,
  existingState: RomMState,
  mode: 'merge' | 'replace' = 'merge',
): VaultImportResult {
  const gameMatches = [...xmlText.matchAll(/<Game>([\s\S]*?)<\/Game>/gi)];
  if (gameMatches.length === 0) {
    throw new Error('No <Game> entries found in LaunchBox XML.');
  }

  const games: RomGame[] = [];
  for (let i = 0; i < gameMatches.length; i += 1) {
    const block = gameMatches[i][1];
    const title = readXmlTag(block, 'Title');
    if (!title) continue;

    const releaseRaw = readXmlTag(block, 'ReleaseDate');
    const yearMatch = releaseRaw.match(/\d{4}/);
    const appPath = readXmlTag(block, 'ApplicationPath');
    const fileName = appPath ? appPath.split(/[\\/]/).pop() ?? '' : '';
    const statusRaw = readXmlTag(block, 'Status');
    const completedRaw = readXmlTag(block, 'Completed').toLowerCase() === 'true';
    const favoriteRaw = readXmlTag(block, 'Favorite').toLowerCase() === 'true';
    const ratingRaw =
      readXmlTag(block, 'StarRatingFloat') || readXmlTag(block, 'CommunityStarRating');
    const playSecondsRaw = Number.parseFloat(readXmlTag(block, 'PlayTime') || '0');
    const playtimeHours =
      Number.isFinite(playSecondsRaw) && playSecondsRaw > 0
        ? Number((playSecondsRaw / 3600).toFixed(1))
        : 0;

    const game = sanitizeGame(
      {
        id: readXmlTag(block, 'ID') || undefined,
        title,
        platform: readXmlTag(block, 'Platform') || 'snes',
        releaseYear: yearMatch ? Number.parseInt(yearMatch[0], 10) : undefined,
        developer: readXmlTag(block, 'Developer'),
        publisher: readXmlTag(block, 'Publisher'),
        genres: readXmlTag(block, 'Genre'),
        region: readXmlTag(block, 'Region') || 'USA',
        revision: readXmlTag(block, 'Version') || 'Rev 1.0',
        fileName,
        crc32: readXmlTag(block, 'CRC32'),
        sha1: readXmlTag(block, 'SHA1'),
        sha256: readXmlTag(block, 'SHA256'),
        status: statusRaw || (completedRaw ? 'beaten' : 'backlog'),
        rating: ratingRaw,
        playtimeHours,
        favorite: favoriteRaw,
        notes: readXmlTag(block, 'Notes'),
      },
      i,
    );
    if (game) games.push(game);
  }

  if (games.length === 0) {
    throw new Error('No valid games could be parsed from LaunchBox XML.');
  }

  return {
    state: mergeVaultStates(existingState, games, [], mode),
    format: 'launchbox-xml',
    importedGames: games.length,
    importedCollections: 0,
  };
}

export function detectAndImportVault(
  rawText: string,
  fileName: string,
  existingState: RomMState,
  mode: 'merge' | 'replace' = 'merge',
): VaultImportResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xml') || trimmed.startsWith('<')) {
    return importGamesFromLaunchBoxXml(trimmed, existingState, mode);
  }
  if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return importVaultFromJson(trimmed, existingState, mode);
  }
  return importGamesFromCsv(trimmed, existingState, mode);
}
