import {
  ArrowDownUp,
  Clock,
  Heart,
  LayoutGrid,
  List,
  Rows3,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatPlaytime, PLATFORM_META, PLAY_STATUS_META } from '../romm/config';
import { collectAllGenres, filterAndSortGames } from '../romm/library';
import {
  PLATFORMS,
  PLAY_STATUSES,
  type LibraryFilter,
  type LibrarySortKey,
  type PlatformId,
  type PlayStatus,
  type RomGame,
} from '../romm/types';
import { BoxArtSleeve } from './BoxArtSleeve';
import { StarRating } from './StarRating';

export type LibraryLayoutMode = 'grid' | 'shelves' | 'list';

export interface LibraryViewProps {
  readonly games: readonly RomGame[];
  readonly filter: LibraryFilter;
  readonly onChangeFilter: (updater: (prev: LibraryFilter) => LibraryFilter) => void;
  readonly onSelectGame: (gameId: string) => void;
  readonly onToggleFavorite: (gameId: string) => void;
}

export function LibraryView({
  games,
  filter,
  onChangeFilter,
  onSelectGame,
  onToggleFavorite,
}: LibraryViewProps) {
  const [layoutMode, setLayoutMode] = useState<LibraryLayoutMode>('grid');

  const visibleGames = useMemo(() => filterAndSortGames(games, filter), [games, filter]);
  const allGenres = useMemo(() => collectAllGenres(games), [games]);

  const platformCounts = useMemo(() => {
    const counts = new Map<PlatformId, number>();
    for (const p of PLATFORMS) counts.set(p, 0);
    for (const g of games) counts.set(g.platform, (counts.get(g.platform) ?? 0) + 1);
    return counts;
  }, [games]);

  const gamesByPlatform = useMemo(() => {
    const map = new Map<PlatformId, RomGame[]>();
    for (const p of PLATFORMS) map.set(p, []);
    for (const g of visibleGames) {
      map.get(g.platform)?.push(g);
    }
    return PLATFORMS.map((p) => ({
      platform: p,
      meta: PLATFORM_META[p],
      items: map.get(p) ?? [],
    })).filter((shelf) => shelf.items.length > 0);
  }, [visibleGames]);

  const hasActiveFilters =
    filter.platform !== 'all' ||
    filter.status !== 'all' ||
    filter.query.trim().length > 0 ||
    filter.genre.length > 0 ||
    filter.favoritesOnly ||
    filter.verifiedOnly;

  const renderCard = (game: RomGame) => {
    const platformMeta = PLATFORM_META[game.platform];
    const statusMeta = PLAY_STATUS_META[game.status];
    return (
      <article
        key={game.id}
        data-testid={`romm-game-card-${game.id}`}
        className="romm-game-card group relative flex flex-col overflow-hidden rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)]"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#120e21]">
          <button
            type="button"
            onClick={() => onSelectGame(game.id)}
            className="block h-full w-full text-left"
            aria-label={`Open ${game.title}`}
          >
            <BoxArtSleeve
              game={game}
              className="transition-transform duration-300 group-hover:scale-[1.03]"
            />
          </button>

          {/* Top overlay badges */}
          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2">
            {game.checksumStatus === 'verified' ? (
              <span
                title={`Verified CRC32 ${game.crc32}`}
                className="inline-flex items-center gap-1 rounded-full bg-black/72 px-2 py-0.5 text-[10px] font-bold text-[#4ade80] backdrop-blur-md"
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                <span>CRC</span>
              </span>
            ) : (
              <span className="rounded-full bg-black/68 px-2 py-0.5 text-[10px] font-semibold text-white/75 backdrop-blur-md">
                {game.revision}
              </span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(game.id);
              }}
              aria-label={game.favorite ? `Unfavorite ${game.title}` : `Favorite ${game.title}`}
              className={`pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 backdrop-blur-md transition-transform hover:scale-110 ${
                game.favorite ? 'text-[#ff4f6b]' : 'text-white/75 hover:text-white'
              }`}
            >
              <Heart className="h-3.5 w-3.5" fill={game.favorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider"
                style={{ color: platformMeta.accent }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: platformMeta.accent }}
                  aria-hidden="true"
                />
                {platformMeta.shortLabel}
              </span>
              <span className="text-[11px] font-medium text-[var(--romm-fg-muted)]">
                {game.region} · {game.revision}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onSelectGame(game.id)}
              className="mt-1 line-clamp-1 text-left text-sm font-bold text-[var(--romm-fg)] transition-colors hover:text-[var(--romm-primary)]"
            >
              {game.title}
            </button>

            <p className="mt-0.5 line-clamp-1 text-xs text-[var(--romm-fg-muted)]">
              {game.developer} · {game.releaseYear}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--romm-border)]">
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${statusMeta.toneClass}`}
            >
              {statusMeta.label}
            </span>
            <div className="flex items-center gap-2 text-[11px] text-[var(--romm-fg-muted)]">
              {game.rating !== null && (
                <span className="font-bold tabular-nums text-[var(--romm-gold)]">
                  ★ {game.rating.toFixed(1)}
                </span>
              )}
              <span className="inline-flex items-center gap-0.5 tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {formatPlaytime(game.playtimeHours)}
              </span>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-5" data-testid="romm-library-view">
      {/* Platform Shelf Ribbon */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChangeFilter((prev) => ({ ...prev, platform: 'all' }))}
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
            filter.platform === 'all'
              ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)] text-[var(--romm-on-primary)]'
              : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
          }`}
        >
          <span>All Platforms</span>
          <span className="rounded-full bg-black/20 px-1.5 py-0.5 text-[10px] tabular-nums">
            {games.length}
          </span>
        </button>

        {PLATFORMS.map((platform) => {
          const meta = PLATFORM_META[platform];
          const active = filter.platform === platform;
          const count = platformCounts.get(platform) ?? 0;
          return (
            <button
              key={platform}
              type="button"
              data-testid={`romm-platform-pill-${platform}`}
              onClick={() =>
                onChangeFilter((prev) => ({
                  ...prev,
                  platform: prev.platform === platform ? 'all' : platform,
                }))
              }
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all ${
                active
                  ? 'border-transparent text-white shadow-sm'
                  : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
              }`}
              style={active ? { backgroundColor: meta.accentDeep } : undefined}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: active ? '#ffffff' : meta.accent }}
                aria-hidden="true"
              />
              <span>{meta.shortLabel}</span>
              <span className="rounded-full bg-black/20 px-1.5 py-0.5 text-[10px] tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter & Sort Command Bar */}
      <div className="romm-glass-panel flex flex-col gap-3 rounded-2xl p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--romm-fg-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filter.query}
              onChange={(e) =>
                onChangeFilter((prev) => ({ ...prev, query: e.target.value }))
              }
              placeholder="Search title, developer, genre, filename, CRC32…"
              aria-label="Search retro library"
              className="w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] py-2 pl-9 pr-3 text-sm text-[var(--romm-fg)] placeholder:text-[var(--romm-fg-muted)]"
            />
          </div>

          <select
            aria-label="Filter by play status"
            value={filter.status}
            onChange={(e) =>
              onChangeFilter((prev) => ({
                ...prev,
                status: e.target.value as PlayStatus | 'all',
              }))
            }
            className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--romm-fg)]"
          >
            <option value="all">All Statuses</option>
            {PLAY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {PLAY_STATUS_META[st].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by genre"
            value={filter.genre}
            onChange={(e) =>
              onChangeFilter((prev) => ({ ...prev, genre: e.target.value }))
            }
            className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--romm-fg)]"
          >
            <option value="">All Genres</option>
            {allGenres.map((genre) => (
              <option key={genre} value={genre}>
                {genre}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              onChangeFilter((prev) => ({ ...prev, favoritesOnly: !prev.favoritesOnly }))
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              filter.favoritesOnly
                ? 'border-[var(--romm-fav)] bg-[var(--romm-fav)]/15 text-[var(--romm-fav)]'
                : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
            }`}
          >
            <Heart className="h-3.5 w-3.5" fill={filter.favoritesOnly ? 'currentColor' : 'none'} />
            <span>Favorites</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeFilter((prev) => ({ ...prev, verifiedOnly: !prev.verifiedOnly }))
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              filter.verifiedOnly
                ? 'border-[var(--romm-success)] bg-[var(--romm-success)]/15 text-[var(--romm-success)]'
                : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Verified ROMs</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() =>
                onChangeFilter((prev) => ({
                  ...prev,
                  platform: 'all',
                  status: 'all',
                  query: '',
                  genre: '',
                  favoritesOnly: false,
                  verifiedOnly: false,
                }))
              }
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-[var(--romm-accent)] hover:bg-[var(--romm-surface-hover)]"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <select
              aria-label="Sort games by"
              value={filter.sortBy}
              onChange={(e) =>
                onChangeFilter((prev) => ({
                  ...prev,
                  sortBy: e.target.value as LibrarySortKey,
                }))
              }
              className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-2.5 py-2 text-xs font-semibold text-[var(--romm-fg)]"
            >
              <option value="title">Title</option>
              <option value="year">Release Year</option>
              <option value="rating">Star Rating</option>
              <option value="playtime">Playtime</option>
              <option value="platform">Platform</option>
              <option value="addedAt">Date Added</option>
            </select>
            <button
              type="button"
              onClick={() =>
                onChangeFilter((prev) => ({
                  ...prev,
                  sortDir: prev.sortDir === 'asc' ? 'desc' : 'asc',
                }))
              }
              title={`Sort ${filter.sortDir === 'asc' ? 'descending' : 'ascending'}`}
              aria-label="Toggle sort direction"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
            >
              <ArrowDownUp className="h-4 w-4" />
            </button>
          </div>

          <div
            className="flex items-center rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-0.5"
            role="group"
            aria-label="Library view mode"
          >
            {(
              [
                { id: 'grid', label: 'Gallery Grid', icon: LayoutGrid },
                { id: 'shelves', label: 'Platform Shelves', icon: Rows3 },
                { id: 'list', label: 'Compact List', icon: List },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = layoutMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  title={mode.label}
                  aria-label={mode.label}
                  onClick={() => setLayoutMode(mode.id)}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-[var(--romm-primary-solid)] text-[var(--romm-on-primary)]'
                      : 'text-[var(--romm-fg-muted)] hover:text-[var(--romm-fg)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Results Summary */}
      <div className="flex items-center justify-between text-xs text-[var(--romm-fg-muted)]">
        <span>
          Showing <strong className="text-[var(--romm-fg)]">{visibleGames.length}</strong> of{' '}
          {games.length} retro games
        </span>
        <span>Click any box-art card to inspect metadata, save-states, cheats &amp; file hashes</span>
      </div>

      {/* Empty State */}
      {visibleGames.length === 0 ? (
        <div className="romm-glass-panel rounded-2xl p-12 text-center">
          <p className="text-base font-bold text-[var(--romm-fg)]">No matching ROMs in your vault</p>
          <p className="mt-1 text-sm text-[var(--romm-fg-muted)]">
            Try clearing your platform, genre, or checksum filter to browse the museum.
          </p>
        </div>
      ) : layoutMode === 'grid' ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {visibleGames.map(renderCard)}
        </div>
      ) : layoutMode === 'shelves' ? (
        <div className="space-y-8">
          {gamesByPlatform.map((shelf) => (
            <div key={shelf.platform} className="space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--romm-border)] pb-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: shelf.meta.accent }}
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-extrabold tracking-tight text-[var(--romm-fg)]">
                    {shelf.meta.label}
                  </h2>
                  <span className="rounded-full bg-[var(--romm-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--romm-fg-muted)]">
                    {shelf.items.length} {shelf.items.length === 1 ? 'title' : 'titles'}
                  </span>
                </div>
                <span className="text-xs text-[var(--romm-fg-muted)]">
                  {shelf.meta.manufacturer} · {shelf.meta.launchYear} · {shelf.meta.fileExt}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                {shelf.items.map(renderCard)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="romm-glass-panel overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--romm-border)] text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                <th className="px-4 py-3">Game</th>
                <th className="px-3 py-3">Platform</th>
                <th className="px-3 py-3">Region / Rev</th>
                <th className="px-3 py-3">CRC32</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Rating</th>
                <th className="px-3 py-3 text-right">Playtime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--romm-border)]">
              {visibleGames.map((game) => {
                const platformMeta = PLATFORM_META[game.platform];
                const statusMeta = PLAY_STATUS_META[game.status];
                return (
                  <tr
                    key={game.id}
                    onClick={() => onSelectGame(game.id)}
                    className="cursor-pointer transition-colors hover:bg-[var(--romm-surface-hover)]"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="h-12 w-8 shrink-0 overflow-hidden rounded-md border border-[var(--romm-border)]">
                          <BoxArtSleeve game={game} />
                        </div>
                        <div>
                          <div className="font-bold text-[var(--romm-fg)]">{game.title}</div>
                          <div className="text-xs text-[var(--romm-fg-muted)]">
                            {game.developer} · {game.releaseYear}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-bold"
                        style={{ color: platformMeta.accent }}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: platformMeta.accent }}
                        />
                        {platformMeta.shortLabel}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--romm-fg-secondary)]">
                      {game.region} · {game.revision}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-[var(--romm-fg-secondary)]">
                      {game.crc32 || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${statusMeta.toneClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <StarRating value={game.rating} size="sm" />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-[var(--romm-fg-secondary)]">
                      {formatPlaytime(game.playtimeHours)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
