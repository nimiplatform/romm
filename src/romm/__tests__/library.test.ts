import { describe, expect, it } from 'vitest';
import { analyzeRomBuffer, computeCrc32Hex, computeSha256Hex } from '../checksum';
import {
  computeLibraryStats,
  createGameEntry,
  DEFAULT_LIBRARY_FILTER,
  filterAndSortGames,
} from '../library';
import {
  detectAndImportVault,
  exportGamesToCsv,
  exportGamesToLaunchBoxXml,
  exportVaultToJson,
  importGamesFromCsv,
  importGamesFromLaunchBoxXml,
  importVaultFromJson,
} from '../portability';
import { createStarterRomMState } from '../starterData';
import { PLATFORMS } from '../types';

describe('RomM Catalog, Analytics, Checksum & Portability', () => {
  it('seeds 16 iconic retro games across all 7 platforms and 3 curated collections', () => {
    const starter = createStarterRomMState();
    expect(starter.games).toHaveLength(16);
    expect(starter.collections).toHaveLength(3);

    const platformsRepresented = new Set(starter.games.map((g) => g.platform));
    for (const platform of PLATFORMS) {
      expect(platformsRepresented.has(platform)).toBe(true);
    }
  });

  it('filters and sorts catalog by platform, status, favorite, CRC32 query, genre, and playtime', () => {
    const { games } = createStarterRomMState();

    const snesGames = filterAndSortGames(games, {
      ...DEFAULT_LIBRARY_FILTER,
      platform: 'snes',
      sortBy: 'year',
      sortDir: 'asc',
    });
    expect(snesGames.map((g) => g.title)).toEqual([
      'EarthBound',
      'Super Metroid',
      'Chrono Trigger',
    ]);

    const completedFavs = filterAndSortGames(games, {
      ...DEFAULT_LIBRARY_FILTER,
      status: 'completed',
      favoritesOnly: true,
      sortBy: 'playtime',
      sortDir: 'desc',
    });
    expect(completedFavs.map((g) => g.title)).toEqual([
      'Chrono Trigger',
      'Castlevania: Symphony of the Night',
      'Castlevania: Aria of Sorrow',
    ]);

    const byCrc = filterAndSortGames(games, {
      ...DEFAULT_LIBRARY_FILTER,
      query: '2D206BF7',
    });
    expect(byCrc).toHaveLength(1);
    expect(byCrc[0].title).toBe('Chrono Trigger');

    const byGenre = filterAndSortGames(games, {
      ...DEFAULT_LIBRARY_FILTER,
      genre: 'Metroidvania',
    });
    expect(byGenre).toHaveLength(4);
  });

  it('computes accurate platform breakdown, completion rate, and playtime analytics', () => {
    const starter = createStarterRomMState();
    const stats = computeLibraryStats(starter);

    expect(stats.totalGames).toBe(16);
    expect(stats.completedCount).toBe(3);
    expect(stats.beatenCount).toBe(6);
    expect(stats.clearedCount).toBe(9);
    expect(stats.playingCount).toBe(3);
    expect(stats.backlogCount).toBe(4);
    expect(stats.completionRatePct).toBe(56);
    expect(stats.verifiedCount).toBe(16);
    expect(stats.collectionsCount).toBe(3);
    expect(stats.totalPlaytimeHours).toBeGreaterThan(200);
    expect(stats.platformBreakdown).toHaveLength(7);

    const snesRow = stats.platformBreakdown.find((p) => p.platform === 'snes');
    expect(snesRow?.count).toBe(3);
    expect(snesRow?.clearedCount).toBe(2);
  });

  it('computes exact IEEE 802.3 CRC32 and FIPS 180-4 SHA-256 checksums via Web Crypto', async () => {
    const encoder = new TextEncoder();

    const crc = computeCrc32Hex(encoder.encode('123456789'));
    expect(crc).toBe('CBF43926');

    const sha256Abc = await computeSha256Hex(encoder.encode('abc'));
    expect(sha256Abc).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );

    const analysis = await analyzeRomBuffer(
      'Terranigma (EUR).sfc',
      encoder.encode('abc'),
      {
        crc32: '352441C2',
        sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      },
    );
    expect(analysis.fileKind).toBe('rom');
    expect(analysis.inferredPlatform).toBe('snes');
    expect(analysis.crc32).toBe('352441C2');
    expect(analysis.matchesExpectedCrc32).toBe(true);
    expect(analysis.matchesExpectedSha256).toBe(true);
  });

  it('exports and imports JSON, CSV, and LaunchBox XML archives cleanly', () => {
    const starter = createStarterRomMState();
    const extraGame = createGameEntry({
      title: 'Terranigma',
      platform: 'snes',
      releaseYear: 1995,
      developer: 'Quintet',
      genres: ['Action RPG', 'Adventure'],
      region: 'EUR',
      status: 'beaten',
      rating: 5.0,
      playtimeHours: 18.5,
      favorite: true,
      notes: 'Soul Blazer trilogy finale, unforgettable overworld theme.',
    });

    // JSON roundtrip
    const jsonText = exportVaultToJson({
      ...starter,
      games: [extraGame, ...starter.games],
    });
    const jsonImported = importVaultFromJson(jsonText, starter, 'replace');
    expect(jsonImported.format).toBe('json');
    expect(jsonImported.state.games).toHaveLength(17);
    expect(jsonImported.state.collections).toHaveLength(3);
    expect(jsonImported.state.games[0].title).toBe('Terranigma');

    // CSV roundtrip (with commas in notes)
    const csvText = exportGamesToCsv([extraGame]);
    const csvMerged = importGamesFromCsv(csvText, starter, 'merge');
    expect(csvMerged.format).toBe('csv');
    expect(csvMerged.importedGames).toBe(1);
    expect(csvMerged.state.games).toHaveLength(17);
    const importedCsvGame = csvMerged.state.games.find((g) => g.title === 'Terranigma');
    expect(importedCsvGame?.notes).toContain('Soul Blazer trilogy finale');
    expect(importedCsvGame?.favorite).toBe(true);

    // LaunchBox XML roundtrip + format auto-detection
    const xmlText = exportGamesToLaunchBoxXml([extraGame, starter.games[0]]);
    expect(xmlText).toContain('<LaunchBox>');
    expect(xmlText).toContain('<Platform>Super Nintendo Entertainment System</Platform>');
    const xmlImported = importGamesFromLaunchBoxXml(xmlText, starter, 'merge');
    expect(xmlImported.format).toBe('launchbox-xml');
    expect(xmlImported.importedGames).toBe(2);
    expect(xmlImported.state.games.some((g) => g.title === 'Terranigma')).toBe(true);

    const detected = detectAndImportVault(xmlText, 'LaunchBox.xml', starter, 'replace');
    expect(detected.format).toBe('launchbox-xml');
    expect(detected.state.games).toHaveLength(2);
  });
});
