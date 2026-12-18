import { Check, Clock, FolderPlus, Plus, Trash2, Trophy } from 'lucide-react';
import { useState } from 'react';
import { formatPlaytime, PLATFORM_META, PLAY_STATUS_META } from '../romm/config';
import type { RomCollection, RomGame } from '../romm/types';
import { BoxArtSleeve } from './BoxArtSleeve';

export interface CollectionsViewProps {
  readonly collections: readonly RomCollection[];
  readonly games: readonly RomGame[];
  readonly onSelectGame: (gameId: string) => void;
  readonly onCreateCollection: (name: string, description: string, curatorTag: string) => void;
  readonly onDeleteCollection: (collectionId: string) => void;
  readonly onToggleMembership: (collectionId: string, gameId: string) => void;
}

export function CollectionsView({
  collections,
  games,
  onSelectGame,
  onCreateCollection,
  onDeleteCollection,
  onToggleMembership,
}: CollectionsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(collections[0]?.id ?? '');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTag, setNewTag] = useState('Curated');

  const gameMap = new Map(games.map((g) => [g.id, g]));
  const activeCollection =
    collections.find((c) => c.id === selectedId) ?? collections[0] ?? null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateCollection(newName.trim(), newDesc.trim(), newTag.trim() || 'Curated');
    setNewName('');
    setNewDesc('');
    setNewTag('Curated');
    setShowCreateForm(false);
  };

  return (
    <section className="space-y-6" data-testid="romm-collections-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--romm-fg)]">
            Curated Collections &amp; Playlists
          </h1>
          <p className="mt-0.5 text-sm text-[var(--romm-fg-muted)]">
            Group retro gems by era, couch co-op nights, or completion marathons.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--romm-primary-solid)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
        >
          <FolderPlus className="h-4 w-4" />
          <span>New Collection</span>
        </button>
      </div>

      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="romm-glass-panel grid gap-3 rounded-2xl p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-4">
            <label className="text-xs font-bold text-[var(--romm-fg-secondary)]">
              Collection Name *
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Treasure Action Showcase"
              className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="text-xs font-bold text-[var(--romm-fg-secondary)]">Badge Tag</label>
            <input
              type="text"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="e.g. Weekend Run"
              className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="text-xs font-bold text-[var(--romm-fg-secondary)]">
              Curator Note
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="What ties these classics together?"
              className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
            />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-12">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-xl border border-[var(--romm-border)] px-3.5 py-1.5 text-xs font-semibold text-[var(--romm-fg-secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--romm-primary-solid)] px-4 py-1.5 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Playlist</span>
            </button>
          </div>
        </form>
      )}

      {/* Playlist Overview Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {collections.map((col) => {
          const members = col.gameIds
            .map((id) => gameMap.get(id))
            .filter((g): g is RomGame => g !== undefined);
          const cleared = members.filter(
            (g) => g.status === 'beaten' || g.status === 'completed',
          ).length;
          const totalHours = members.reduce((sum, g) => sum + g.playtimeHours, 0);
          const pct = members.length > 0 ? Math.round((cleared / members.length) * 100) : 0;
          const isSelected = activeCollection?.id === col.id;

          return (
            <button
              key={col.id}
              type="button"
              onClick={() => setSelectedId(col.id)}
              className={`romm-surface-card flex flex-col justify-between rounded-2xl p-4 text-left ${
                isSelected ? 'ring-2 ring-[var(--romm-primary)]' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[var(--romm-primary-solid)]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--romm-primary)]">
                    {col.curatorTag}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-[var(--romm-fg-muted)]">
                    {members.length} games
                  </span>
                </div>

                {/* Box-art preview fan */}
                <div className="mt-3 flex -space-x-3 overflow-hidden py-1">
                  {members.slice(0, 4).map((g) => (
                    <div
                      key={g.id}
                      className="h-16 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--romm-border-strong)] shadow-md"
                    >
                      <BoxArtSleeve game={g} />
                    </div>
                  ))}
                  {members.length === 0 && (
                    <div className="flex h-16 w-full items-center justify-center rounded-xl border border-dashed border-[var(--romm-border)] text-xs text-[var(--romm-fg-muted)]">
                      Empty playlist — add titles below
                    </div>
                  )}
                </div>

                <h2 className="mt-3 text-base font-extrabold text-[var(--romm-fg)]">
                  {col.name}
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-[var(--romm-fg-muted)]">
                  {col.description || 'Curated retro playlist.'}
                </p>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--romm-fg-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Trophy className="h-3 w-3 text-[var(--romm-gold)]" />
                    {cleared}/{members.length} cleared ({pct}%)
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="h-3 w-3" />
                    {formatPlaytime(totalHours)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--romm-border)]">
                  <div
                    className="h-full rounded-full bg-[var(--romm-primary-solid)] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Collection Inspector */}
      {activeCollection && (
        <div className="romm-glass-panel space-y-5 rounded-3xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--romm-border)] pb-4">
            <div>
              <h3 className="text-xl font-extrabold text-[var(--romm-fg)]">
                {activeCollection.name}
              </h3>
              <p className="mt-1 text-sm text-[var(--romm-fg-muted)]">
                {activeCollection.description || 'Toggle titles from your vault to curate this shelf.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDeleteCollection(activeCollection.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--romm-danger)]/35 px-3 py-1.5 text-xs font-semibold text-[var(--romm-danger)] hover:bg-[var(--romm-danger)]/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Playlist</span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {games.map((game) => {
              const inCollection = activeCollection.gameIds.includes(game.id);
              const meta = PLATFORM_META[game.platform];
              const statusMeta = PLAY_STATUS_META[game.status];
              return (
                <div
                  key={game.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-2.5 transition-colors ${
                    inCollection
                      ? 'border-[var(--romm-primary)]/50 bg-[var(--romm-primary-solid)]/12'
                      : 'border-[var(--romm-border)] bg-[var(--romm-surface)] opacity-80 hover:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectGame(game.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <div className="h-12 w-8 shrink-0 overflow-hidden rounded-md border border-[var(--romm-border)]">
                      <BoxArtSleeve game={game} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-[var(--romm-fg)]">
                        {game.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--romm-fg-muted)]">
                        <span style={{ color: meta.accent }} className="font-bold">
                          {meta.shortLabel}
                        </span>
                        <span>·</span>
                        <span>{statusMeta.shortLabel}</span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleMembership(activeCollection.id, game.id)}
                    aria-label={
                      inCollection
                        ? `Remove ${game.title} from ${activeCollection.name}`
                        : `Add ${game.title} to ${activeCollection.name}`
                    }
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                      inCollection
                        ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)] text-white'
                        : 'border-[var(--romm-border)] bg-[var(--romm-panel-solid)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
                    }`}
                  >
                    {inCollection ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
