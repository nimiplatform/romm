import React, { useEffect } from 'react';
import {
  BookOpen,
  Calendar,
  Compass,
  Cpu,
  Gamepad2,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import {
  formatFileSize,
  getRomCoverPath,
  getRomDisplayName,
  getRomGenres,
  getRomPlatformLabel,
  getRomReleaseYear,
  type RommClient,
  type RommDetailedRom,
  type RommRom,
} from '@/api/romm-client';

interface GameDetailModalProps {
  readonly rom: RommRom | null;
  readonly detail: RommDetailedRom | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly client: RommClient;
  readonly onClose: () => void;
  readonly onAskGuide: (rom: RommRom | RommDetailedRom) => void;
}

export const GameDetailModal: React.FC<GameDetailModalProps> = ({
  rom,
  detail,
  loading,
  error,
  client,
  onClose,
  onAskGuide,
}) => {
  useEffect(() => {
    if (!rom) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rom, onClose]);

  if (!rom) {
    return null;
  }

  const active = detail ?? rom;
  const displayName = getRomDisplayName(active);
  const platformLabel = getRomPlatformLabel(active);
  const year = getRomReleaseYear(active);
  const genres = getRomGenres(active);
  const regions = active.regions ?? [];
  const languages = active.languages ?? [];
  const coverPath = getRomCoverPath(active, true);
  const coverUrl = client.resolveAssetUrl(coverPath);
  const developers = active.metadatum?.developers ?? active.metadatum?.companies ?? [];
  const publishers = active.metadatum?.publishers ?? [];
  const franchises = active.metadatum?.franchises ?? [];
  const gameModes = active.metadatum?.game_modes ?? [];
  const rating =
    typeof active.metadatum?.average_rating === 'number' &&
    Number.isFinite(active.metadatum.average_rating)
      ? Math.round(active.metadatum.average_rating)
      : null;

  const providerBadges = [
    active.igdb_id ? `IGDB #${active.igdb_id}` : null,
    active.ss_id ? `ScreenScraper #${active.ss_id}` : null,
    active.moby_id ? `MobyGames #${active.moby_id}` : null,
    active.ra_id ? `RetroAchievements #${active.ra_id}` : null,
  ].filter((badge): badge is string => Boolean(badge));

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 8, 20, 0.65)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={displayName}
        className="rm-card w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5"
          style={{ borderBottom: '1px solid var(--rm-border)' }}
        >
          <div className="min-w-0 flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 shrink-0" style={{ color: 'var(--rm-accent)' }} />
            <h2 className="text-base font-semibold truncate m-0">{displayName}</h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onAskGuide(active)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer border-0"
              style={{ backgroundColor: 'var(--rm-accent)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Retro Guide
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close game details"
              className="p-1.5 rounded-lg cursor-pointer border-0 bg-transparent"
              style={{ color: 'var(--rm-text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto rm-scrollbar p-5">
          <div className="flex flex-col sm:flex-row gap-5">
            <div className="w-44 shrink-0 mx-auto sm:mx-0">
              <div
                className="aspect-[3/4] w-full rounded-xl overflow-hidden flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--rm-surface-muted)',
                  border: '1px solid var(--rm-border)',
                }}
              >
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={`${displayName} cover art`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <Gamepad2 className="w-9 h-9" style={{ color: 'var(--rm-text-subtle)' }} />
                    <span className="text-xs font-medium" style={{ color: 'var(--rm-text-subtle)' }}>
                      {platformLabel}
                    </span>
                  </div>
                )}
              </div>

              {rating !== null && (
                <div
                  className="mt-2.5 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--rm-accent-soft)',
                    color: 'var(--rm-accent)',
                    border: '1px solid var(--rm-accent-border)',
                  }}
                >
                  <Star className="w-3.5 h-3.5" />
                  Score {rating} / 100
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium"
                  style={{
                    backgroundColor: 'var(--rm-accent-soft)',
                    color: 'var(--rm-accent)',
                  }}
                >
                  <Cpu className="w-3 h-3" />
                  {platformLabel}
                </span>
                {year && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: 'var(--rm-surface-muted)',
                      color: 'var(--rm-text-muted)',
                    }}
                  >
                    <Calendar className="w-3 h-3" />
                    {year}
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full rm-mono"
                  style={{
                    backgroundColor: 'var(--rm-surface-muted)',
                    color: 'var(--rm-text-muted)',
                  }}
                >
                  <HardDrive className="w-3 h-3" />
                  {formatFileSize(active.fs_size_bytes)}
                </span>
                {active.has_manual && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: 'var(--rm-green-soft)',
                      color: 'var(--rm-green)',
                    }}
                  >
                    <BookOpen className="w-3 h-3" />
                    Manual available
                  </span>
                )}
              </div>

              {loading && (
                <div
                  className="flex items-center gap-2 text-xs py-1"
                  style={{ color: 'var(--rm-text-subtle)' }}
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Loading full metadata from RomM server…
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg text-xs"
                  style={{
                    backgroundColor: 'var(--rm-rose-soft)',
                    color: 'var(--rm-rose)',
                  }}
                >
                  Could not refresh full ROM details: {error}
                </div>
              )}

              <div>
                <h3
                  className="text-xs font-semibold uppercase tracking-wider mb-1.5 m-0"
                  style={{ color: 'var(--rm-text-subtle)' }}
                >
                  Summary
                </h3>
                <p
                  className="text-sm leading-relaxed m-0"
                  style={{ color: active.summary ? 'var(--rm-text)' : 'var(--rm-text-subtle)' }}
                >
                  {active.summary?.trim() || 'No summary metadata reported by your RomM server.'}
                </p>
              </div>

              {genres.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5" style={{ color: 'var(--rm-text-subtle)' }} />
                  {genres.map((genre) => (
                    <span
                      key={genre}
                      className="px-2 py-0.5 rounded-md text-xs"
                      style={{
                        backgroundColor: 'var(--rm-surface-muted)',
                        color: 'var(--rm-text-muted)',
                        border: '1px solid var(--rm-border)',
                      }}
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-lg text-xs"
                style={{
                  backgroundColor: 'var(--rm-surface-muted)',
                  border: '1px solid var(--rm-border)',
                }}
              >
                <div>
                  <span style={{ color: 'var(--rm-text-subtle)' }}>ROM File:</span>
                  <div className="rm-mono truncate mt-0.5" title={active.fs_name}>
                    {active.fs_name}
                  </div>
                </div>
                {regions.length > 0 && (
                  <div>
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--rm-text-subtle)' }}>
                      <Globe className="w-3 h-3" /> Regions:
                    </span>
                    <div className="mt-0.5">{regions.join(', ')}</div>
                  </div>
                )}
                {languages.length > 0 && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Languages:</span>
                    <div className="mt-0.5">{languages.join(', ')}</div>
                  </div>
                )}
                {developers.length > 0 && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Developer:</span>
                    <div className="mt-0.5">{developers.join(', ')}</div>
                  </div>
                )}
                {publishers.length > 0 && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Publisher:</span>
                    <div className="mt-0.5">{publishers.join(', ')}</div>
                  </div>
                )}
                {franchises.length > 0 && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Franchise:</span>
                    <div className="mt-0.5">{franchises.join(', ')}</div>
                  </div>
                )}
                {gameModes.length > 0 && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Game Modes:</span>
                    <div className="mt-0.5">{gameModes.join(', ')}</div>
                  </div>
                )}
                {(active.revision || active.version) && (
                  <div>
                    <span style={{ color: 'var(--rm-text-subtle)' }}>Revision / Version:</span>
                    <div className="mt-0.5">
                      {[active.revision, active.version].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                )}
              </div>

              {detail &&
                ((detail.user_saves?.length ?? 0) > 0 ||
                  (detail.user_states?.length ?? 0) > 0 ||
                  (detail.user_collections?.length ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {(detail.user_saves?.length ?? 0) > 0 && (
                      <span
                        className="px-2.5 py-1 rounded-md"
                        style={{
                          backgroundColor: 'var(--rm-surface-muted)',
                          border: '1px solid var(--rm-border)',
                        }}
                      >
                        Saves: <strong>{detail.user_saves?.length}</strong>
                      </span>
                    )}
                    {(detail.user_states?.length ?? 0) > 0 && (
                      <span
                        className="px-2.5 py-1 rounded-md"
                        style={{
                          backgroundColor: 'var(--rm-surface-muted)',
                          border: '1px solid var(--rm-border)',
                        }}
                      >
                        States: <strong>{detail.user_states?.length}</strong>
                      </span>
                    )}
                    {detail.user_collections?.map((col) => (
                      <span
                        key={col.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md"
                        style={{
                          backgroundColor: 'var(--rm-accent-soft)',
                          color: 'var(--rm-accent)',
                        }}
                      >
                        <Layers className="w-3 h-3" />
                        {col.name}
                      </span>
                    ))}
                  </div>
                )}

              {providerBadges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <Compass className="w-3.5 h-3.5" style={{ color: 'var(--rm-text-subtle)' }} />
                  {providerBadges.map((badge) => (
                    <span
                      key={badge}
                      className="rm-mono px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: 'var(--rm-surface-muted)',
                        color: 'var(--rm-text-subtle)',
                      }}
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
