import {
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  Star,
  Trophy,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { analyzeRomFile, type RomFileAnalysis } from '../romm/checksum';
import { formatPlaytime } from '../romm/config';
import { computeLibraryStats } from '../romm/library';
import {
  detectAndImportVault,
  exportGamesToCsv,
  exportGamesToLaunchBoxXml,
  exportVaultToJson,
} from '../romm/portability';
import type { PlayStatus, RomMState } from '../romm/types';

export interface StatsViewProps {
  readonly state: RomMState;
  readonly onImportState: (nextState: RomMState) => void;
  readonly onResetStarter: () => void;
}

const STATUS_COLORS: Readonly<Record<PlayStatus, string>> = {
  completed: '#FFD700',
  beaten: '#4ADE80',
  playing: '#60A5FA',
  backlog: '#8B74E8',
};

function triggerBrowserDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function StatsView({ state, onImportState, onResetStarter }: StatsViewProps) {
  const stats = useMemo(() => computeLibraryStats(state), [state]);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importFeedback, setImportFeedback] = useState('');
  const [importError, setImportError] = useState('');
  const [quickHash, setQuickHash] = useState<RomFileAnalysis | null>(null);
  const [matchedGameTitle, setMatchedGameTitle] = useState<string | null>(null);

  const maxPlatformCount = Math.max(1, ...stats.platformBreakdown.map((p) => p.count));

  // SVG Donut ring geometry
  const donutRadius = 52;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningOffset = 0;
  const statusArcs = stats.statusBreakdown.map((row) => {
    const fraction = stats.totalGames > 0 ? row.count / stats.totalGames : 0;
    const dashLen = fraction * donutCircumference;
    const arc = {
      ...row,
      color: STATUS_COLORS[row.status],
      dashArray: `${dashLen} ${donutCircumference}`,
      dashOffset: -runningOffset,
    };
    runningOffset += dashLen;
    return arc;
  });

  const handleImportFile = async (file: File) => {
    setImportError('');
    setImportFeedback('');
    try {
      const text = await file.text();
      const result = detectAndImportVault(text, file.name, state, importMode);
      onImportState(result.state);
      setImportFeedback(
        `Imported ${result.importedGames} game${result.importedGames === 1 ? '' : 's'} (${result.format.toUpperCase()}) via ${importMode}.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse import file.');
    }
  };

  const handleQuickChecksum = async (file: File) => {
    const result = await analyzeRomFile(file);
    setQuickHash(result);
    const matched = state.games.find(
      (g) =>
        (g.crc32 && g.crc32.toUpperCase() === result.crc32) ||
        (g.sha256 && g.sha256.toLowerCase() === result.sha256),
    );
    setMatchedGameTitle(matched ? matched.title : null);
  };

  return (
    <section className="space-y-6" data-testid="romm-stats-view">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--romm-fg)]">
          Completion Analytics &amp; Vault Portability
        </h1>
        <p className="mt-0.5 text-sm text-[var(--romm-fg-muted)]">
          Platform distribution, completion progress, browser SHA-256 checksum tools, and lossless
          JSON / CSV / LaunchBox XML backups.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: 'Total ROMs',
            value: String(stats.totalGames),
            sub: `${stats.collectionsCount} collections`,
            icon: Trophy,
          },
          {
            label: 'Completion Rate',
            value: `${stats.completionRatePct}%`,
            sub: `${stats.clearedCount} beaten/100%`,
            icon: CheckCircle2,
          },
          {
            label: 'Total Playtime',
            value: formatPlaytime(stats.totalPlaytimeHours),
            sub: `${stats.playingCount} in progress`,
            icon: Clock,
          },
          {
            label: 'Verified Hashes',
            value: `${stats.verifiedCount}/${stats.totalGames}`,
            sub: 'CRC32 / SHA-256',
            icon: ShieldCheck,
          },
          {
            label: 'Average Rating',
            value: stats.averageRating !== null ? `${stats.averageRating.toFixed(2)}★` : '—',
            sub: `${stats.ratedCount} rated titles`,
            icon: Star,
          },
          {
            label: 'Saves & Cheats',
            value: `${stats.totalSaveStates} / ${stats.totalCheats}`,
            sub: 'slots & codes logged',
            icon: KeyRound,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="romm-glass-panel flex flex-col justify-between rounded-2xl p-4"
            >
              <div className="flex items-center justify-between text-[var(--romm-primary)]">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                  {card.label}
                </span>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--romm-fg)]">
                {card.value}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--romm-fg-muted)]">{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Platform Breakdown SVG Bar Chart */}
        <div className="romm-glass-panel rounded-3xl p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-[var(--romm-fg)]">
                Platform Shelf Breakdown
              </h2>
              <p className="text-xs text-[var(--romm-fg-muted)]">
                Cataloged titles, beaten clears, and logged hours across all 7 retro systems
              </p>
            </div>
          </div>

          <svg
            viewBox="0 0 560 250"
            className="mt-4 w-full"
            role="img"
            aria-label="Platform breakdown bar chart"
            data-testid="romm-platform-chart"
          >
            {stats.platformBreakdown.map((row, idx) => {
              const y = 12 + idx * 33;
              const barMaxW = 310;
              const barW = Math.max(8, (row.count / maxPlatformCount) * barMaxW);
              const clearedW =
                row.count > 0 ? (row.clearedCount / maxPlatformCount) * barMaxW : 0;
              return (
                <g key={row.platform} transform={`translate(0, ${y})`}>
                  <text
                    x="0"
                    y="15"
                    fill="currentColor"
                    fontSize="12"
                    fontWeight="700"
                    className="fill-[var(--romm-fg)]"
                  >
                    {row.shortLabel}
                  </text>
                  <rect
                    x="74"
                    y="3"
                    width={barMaxW}
                    height="16"
                    rx="8"
                    fill="currentColor"
                    className="fill-[var(--romm-surface)]"
                  />
                  <rect
                    x="74"
                    y="3"
                    width={barW}
                    height="16"
                    rx="8"
                    fill={row.accent}
                    fillOpacity="0.35"
                  />
                  {clearedW > 0 && (
                    <rect
                      x="74"
                      y="3"
                      width={Math.max(8, clearedW)}
                      height="16"
                      rx="8"
                      fill={row.accent}
                    />
                  )}
                  <text
                    x="396"
                    y="15"
                    fontSize="11.5"
                    fontWeight="700"
                    className="fill-[var(--romm-fg)]"
                  >
                    {row.count} ROMs ({row.clearedCount} cleared)
                  </text>
                  <text
                    x="556"
                    y="15"
                    fontSize="11"
                    textAnchor="end"
                    className="fill-[var(--romm-fg-muted)]"
                  >
                    {row.playtimeHours.toFixed(1)}h
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Completion Status Donut */}
        <div className="romm-glass-panel flex flex-col justify-between rounded-3xl p-5 lg:col-span-5">
          <div>
            <h2 className="text-base font-extrabold text-[var(--romm-fg)]">
              Play Status Distribution
            </h2>
            <p className="text-xs text-[var(--romm-fg-muted)]">
              Backlog vs active playthroughs, beaten credits, and 100% masters
            </p>
          </div>

          <div className="my-4 flex flex-col items-center gap-5 sm:flex-row">
            <svg
              viewBox="0 0 140 140"
              className="h-36 w-36 shrink-0"
              role="img"
              aria-label="Play status breakdown donut chart"
              data-testid="romm-status-chart"
            >
              <circle
                cx="70"
                cy="70"
                r={donutRadius}
                fill="none"
                stroke="var(--romm-surface)"
                strokeWidth="16"
              />
              {statusArcs.map((arc) =>
                arc.count > 0 ? (
                  <circle
                    key={arc.status}
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth="16"
                    strokeDasharray={arc.dashArray}
                    strokeDashoffset={arc.dashOffset}
                    transform="rotate(-90 70 70)"
                  />
                ) : null,
              )}
              <text
                x="70"
                y="67"
                textAnchor="middle"
                fontSize="20"
                fontWeight="800"
                className="fill-[var(--romm-fg)]"
              >
                {stats.completionRatePct}%
              </text>
              <text
                x="70"
                y="84"
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                className="fill-[var(--romm-fg-muted)]"
              >
                CLEARED
              </text>
            </svg>

            <div className="w-full space-y-2">
              {statusArcs.map((arc) => (
                <div
                  key={arc.status}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="inline-flex items-center gap-2 font-semibold text-[var(--romm-fg)]">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: arc.color }}
                    />
                    {arc.label}
                  </span>
                  <span className="font-mono font-bold text-[var(--romm-fg-secondary)]">
                    {arc.count} ({arc.sharePct}%)
                  </span>
                </div>
              ))}
            </div>
          </div>

          {stats.topGenres.length > 0 && (
            <div className="border-t border-[var(--romm-border)] pt-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                Top Vault Genres
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {stats.topGenres.map((row) => (
                  <span
                    key={row.genre}
                    className="rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--romm-fg-secondary)]"
                  >
                    {row.genre} · {row.count}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Export / Import + Standalone Web Crypto Checksum Row */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Export / Import Vault */}
        <div className="romm-glass-panel space-y-4 rounded-3xl p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[var(--romm-fg)]">
                Portable Library Export &amp; Import
              </h2>
              <p className="text-xs text-[var(--romm-fg-muted)]">
                Back up or migrate between RomM JSON, spreadsheet CSV, and LaunchBox XML.
              </p>
            </div>
            <button
              type="button"
              onClick={onResetStarter}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--romm-border)] px-3 py-1.5 text-xs font-semibold text-[var(--romm-fg-muted)] hover:bg-[var(--romm-surface-hover)] hover:text-[var(--romm-fg)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restore 16 Starter Classics</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="romm-export-json-btn"
              onClick={() =>
                triggerBrowserDownload(
                  exportVaultToJson(state),
                  'romm-vault.json',
                  'application/json',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--romm-primary-solid)] px-3.5 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
            >
              <FileJson className="h-4 w-4" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              data-testid="romm-export-csv-btn"
              onClick={() =>
                triggerBrowserDownload(
                  exportGamesToCsv(state.games),
                  'romm-library.csv',
                  'text/csv;charset=utf-8',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-3.5 py-2 text-xs font-bold text-[var(--romm-fg)] hover:bg-[var(--romm-surface-hover)]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              data-testid="romm-export-xml-btn"
              onClick={() =>
                triggerBrowserDownload(
                  exportGamesToLaunchBoxXml(state.games),
                  'LaunchBox.xml',
                  'application/xml;charset=utf-8',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-3.5 py-2 text-xs font-bold text-[var(--romm-fg)] hover:bg-[var(--romm-surface-hover)]"
            >
              <FileCode2 className="h-4 w-4" />
              <span>Export LaunchBox XML</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-[var(--romm-fg-secondary)]">Import mode:</span>
              {(['merge', 'replace'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setImportMode(mode)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold capitalize ${
                    importMode === mode
                      ? 'bg-[var(--romm-primary-solid)] text-white'
                      : 'bg-[var(--romm-panel-solid)] text-[var(--romm-fg-muted)]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--romm-border-strong)] bg-[var(--romm-panel-solid)] px-3.5 py-2 text-xs font-bold text-[var(--romm-fg)] hover:bg-[var(--romm-surface-hover)]">
              <Upload className="h-4 w-4 text-[var(--romm-primary)]" />
              <span>Import JSON / CSV / XML</span>
              <input
                type="file"
                accept=".json,.csv,.xml,application/json,text/csv,application/xml,text/xml"
                data-testid="romm-import-file-input"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.currentTarget.value = '';
                }}
              />
            </label>
          </div>

          {importFeedback && (
            <div className="rounded-xl border border-[var(--romm-success)]/40 bg-[var(--romm-success)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--romm-success)]">
              {importFeedback}
            </div>
          )}
          {importError && (
            <div className="rounded-xl border border-[var(--romm-danger)]/40 bg-[var(--romm-danger)]/10 px-3.5 py-2 text-xs font-semibold text-[var(--romm-danger)]">
              {importError}
            </div>
          )}
        </div>

        {/* Quick In-Browser Checksum Verifier */}
        <div className="romm-glass-panel space-y-3 rounded-3xl p-5 lg:col-span-5">
          <div>
            <h2 className="text-base font-extrabold text-[var(--romm-fg)]">
              Quick ROM / Save Checksum Scanner
            </h2>
            <p className="text-xs text-[var(--romm-fg-muted)]">
              Compute real SHA-256 (Web Crypto) &amp; CRC32 locally and match against your vault.
            </p>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--romm-border-strong)] bg-[var(--romm-surface)] p-5 text-center transition-colors hover:bg-[var(--romm-surface-hover)]">
            <Download className="h-6 w-6 rotate-180 text-[var(--romm-primary)]" />
            <span className="mt-2 text-xs font-bold text-[var(--romm-fg)]">
              Choose any .rom, .sfc, .gba, .z64, or .sav file
            </span>
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleQuickChecksum(f);
                e.currentTarget.value = '';
              }}
            />
          </label>

          {quickHash && (
            <div className="space-y-1.5 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3 font-mono text-[11px]">
              <div className="flex items-center justify-between">
                <strong className="truncate text-[var(--romm-fg)]">{quickHash.fileName}</strong>
                <span className="text-[var(--romm-fg-muted)]">{quickHash.sizeFormatted}</span>
              </div>
              <div className="text-[var(--romm-fg-secondary)]">CRC32: {quickHash.crc32}</div>
              <div className="break-all text-[var(--romm-fg-muted)]">
                SHA-256: {quickHash.sha256}
              </div>
              {matchedGameTitle ? (
                <div className="pt-1 font-sans text-xs font-bold text-[var(--romm-success)]">
                  Matches catalog entry: {matchedGameTitle}
                </div>
              ) : (
                <div className="pt-1 font-sans text-xs text-[var(--romm-fg-muted)]">
                  No existing vault entry shares this checksum yet.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
