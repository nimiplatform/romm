import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileCheck2,
  FolderPlus,
  Heart,
  KeyRound,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { analyzeRomFile, type RomFileAnalysis } from '../romm/checksum';
import { formatPlaytime, PLATFORM_META, PLAY_STATUS_META, REGION_META } from '../romm/config';
import {
  CHEAT_FORMATS,
  PLAY_STATUSES,
  type CheatEntry,
  type CheatFormat,
  type PlayStatus,
  type RomCollection,
  type RomGame,
  type SaveStateEntry,
} from '../romm/types';
import { BoxArtSleeve } from './BoxArtSleeve';
import { StarRating } from './StarRating';

type DetailTab = 'overview' | 'saves' | 'cheats' | 'analyzer';

export interface GameDetailModalProps {
  readonly game: RomGame | null;
  readonly collections: readonly RomCollection[];
  readonly onClose: () => void;
  readonly onUpdateGame: (gameId: string, updater: (prev: RomGame) => RomGame) => void;
  readonly onDeleteGame: (gameId: string) => void;
  readonly onToggleCollectionMembership: (collectionId: string, gameId: string) => void;
  readonly onOpenSpoilerFreeHint: (gameId: string) => void;
}

export function GameDetailModal({
  game,
  collections,
  onClose,
  onUpdateGame,
  onDeleteGame,
  onToggleCollectionMembership,
  onOpenSpoilerFreeHint,
}: GameDetailModalProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [copiedId, setCopiedId] = useState('');

  // Save-state form
  const [slotNumber, setSlotNumber] = useState('0');
  const [slotLabel, setSlotLabel] = useState('');
  const [slotNote, setSlotNote] = useState('');

  // Cheat form
  const [cheatTitle, setCheatTitle] = useState('');
  const [cheatFormat, setCheatFormat] = useState<CheatFormat>('GameShark');
  const [cheatCode, setCheatCode] = useState('');
  const [cheatNote, setCheatNote] = useState('');

  // ROM / Save File Checksum Analyzer
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<RomFileAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    setTab('overview');
    setAnalysis(null);
    setAnalysisError('');
  }, [game?.id]);

  useEffect(() => {
    if (!game) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [game, onClose]);

  if (!game) return null;

  const platformMeta = PLATFORM_META[game.platform];
  const regionMeta = REGION_META[game.region];

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(key);
    setTimeout(() => setCopiedId((curr) => (curr === key ? '' : curr)), 1600);
  };

  const handleAddSaveState = (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotLabel.trim()) return;
    const nextSlot: SaveStateEntry = {
      id: `ss-${Date.now().toString(36)}`,
      slotNumber: Math.max(0, Math.min(99, Number.parseInt(slotNumber, 10) || 0)),
      label: slotLabel.trim(),
      milestoneNote: slotNote.trim(),
      timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
      regionTag: game.region,
    };
    onUpdateGame(game.id, (prev) => ({
      ...prev,
      saveStates: [nextSlot, ...prev.saveStates],
    }));
    setSlotLabel('');
    setSlotNote('');
  };

  const handleAddCheat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cheatTitle.trim() || !cheatCode.trim()) return;
    const nextCheat: CheatEntry = {
      id: `ch-${Date.now().toString(36)}`,
      title: cheatTitle.trim(),
      format: cheatFormat,
      code: cheatCode.trim().toUpperCase(),
      enabled: true,
      note: cheatNote.trim(),
    };
    onUpdateGame(game.id, (prev) => ({
      ...prev,
      cheats: [nextCheat, ...prev.cheats],
    }));
    setCheatTitle('');
    setCheatCode('');
    setCheatNote('');
  };

  const handleAnalyzeFile = async (file: File) => {
    setAnalyzing(true);
    setAnalysisError('');
    try {
      const result = await analyzeRomFile(file, {
        crc32: game.crc32 || undefined,
        sha256: game.sha256 || undefined,
      });
      setAnalysis(result);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to hash file.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleApplyAnalysisToGame = () => {
    if (!analysis) return;
    onUpdateGame(game.id, (prev) => ({
      ...prev,
      fileName: analysis.fileKind === 'rom' || analysis.fileKind === 'archive' ? analysis.fileName : prev.fileName,
      fileSizeMb:
        analysis.fileKind === 'rom' || analysis.fileKind === 'archive'
          ? Number((analysis.sizeBytes / (1024 * 1024)).toFixed(2))
          : prev.fileSizeMb,
      crc32: analysis.crc32,
      sha256: analysis.sha256,
      checksumStatus: 'verified',
    }));
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${game.title} details`}
      data-testid="romm-game-detail-modal"
      onClick={onClose}
    >
      <div
        className="romm-glass-panel flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Hero Header */}
        <div className="flex flex-col gap-4 border-b border-[var(--romm-border)] p-5 sm:flex-row sm:items-start">
          <div className="h-44 w-28 shrink-0 overflow-hidden rounded-xl border border-[var(--romm-border-strong)] shadow-lg">
            <BoxArtSleeve game={game} />
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white"
                    style={{ backgroundColor: platformMeta.accentDeep }}
                  >
                    {platformMeta.label}
                  </span>
                  <span className="rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--romm-fg-secondary)]">
                    {regionMeta.code} · {game.revision}
                  </span>
                  {game.checksumStatus === 'verified' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--romm-success)]/15 px-2 py-0.5 text-[11px] font-bold text-[var(--romm-success)]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verified Checksum
                    </span>
                  )}
                </div>

                <h2 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[var(--romm-fg)]">
                  {game.title}
                </h2>
                <p className="text-xs text-[var(--romm-fg-muted)]">
                  {game.developer} · Published by {game.publisher} · {game.releaseYear}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateGame(game.id, (prev) => ({ ...prev, favorite: !prev.favorite }))
                  }
                  aria-label={game.favorite ? 'Remove from favorites' : 'Mark favorite'}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                    game.favorite
                      ? 'border-[var(--romm-fav)] bg-[var(--romm-fav)]/15 text-[var(--romm-fav)]'
                      : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
                  }`}
                >
                  <Heart className="h-4 w-4" fill={game.favorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close game detail"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {game.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-md border border-[var(--romm-border)] bg-[var(--romm-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--romm-fg-secondary)]"
                >
                  {genre}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="romm-detail-hint-btn"
                onClick={() => {
                  onClose();
                  onOpenSpoilerFreeHint(game.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--romm-primary-solid)] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--romm-primary-hover)]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Spoiler-Free Strategy Hint</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('analyzer')}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--romm-fg)] hover:bg-[var(--romm-surface-hover)]"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>Verify .rom / .sav</span>
              </button>
            </div>
          </div>
        </div>

        {/* Detail Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--romm-border)] px-5 py-2.5">
          {(
            [
              { id: 'overview', label: 'Metadata & Notes', icon: Clock },
              { id: 'saves', label: `Save-States (${game.saveStates.length})`, icon: Save },
              { id: 'cheats', label: `Cheat Vault (${game.cheats.length})`, icon: KeyRound },
              { id: 'analyzer', label: 'ROM / Save Checksum', icon: FileCheck2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`romm-detail-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--romm-primary-solid)] text-white'
                    : 'text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {tab === 'overview' && (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {/* Play Status & Rating */}
                <div className="space-y-4 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-4">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                      Play Status
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {PLAY_STATUSES.map((st: PlayStatus) => {
                        const active = game.status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() =>
                              onUpdateGame(game.id, (prev) => ({ ...prev, status: st }))
                            }
                            className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                              active
                                ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)] text-white'
                                : 'border-[var(--romm-border)] bg-[var(--romm-panel-solid)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
                            }`}
                          >
                            {PLAY_STATUS_META[st].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                      Personal Rating
                    </label>
                    <div className="mt-1.5">
                      <StarRating
                        value={game.rating}
                        onChange={(next) =>
                          onUpdateGame(game.id, (prev) => ({ ...prev, rating: next }))
                        }
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                      Playtime Tracker
                    </label>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-1.5 font-mono text-sm font-bold text-[var(--romm-fg)]">
                        {formatPlaytime(game.playtimeHours)}
                      </span>
                      {[0.5, 1, 2.5].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() =>
                            onUpdateGame(game.id, (prev) => ({
                              ...prev,
                              playtimeHours: Number((prev.playtimeHours + delta).toFixed(1)),
                            }))
                          }
                          className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-2.5 py-1.5 text-xs font-semibold text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
                        >
                          +{delta}h
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* ROM File & Checksum Fingerprint */}
                <div className="space-y-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                      ROM Fingerprint
                    </span>
                    <span className="text-xs font-semibold text-[var(--romm-fg-muted)]">
                      {game.fileSizeMb.toFixed(1)} MiB
                    </span>
                  </div>

                  <div className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 font-mono text-xs text-[var(--romm-fg)] break-all">
                    {game.fileName}
                  </div>

                  {(
                    [
                      { key: 'crc32', label: 'CRC32', value: game.crc32 },
                      { key: 'sha1', label: 'SHA-1', value: game.sha1 },
                      { key: 'sha256', label: 'SHA-256', value: game.sha256 },
                    ] as const
                  ).map((row) => (
                    <div
                      key={row.key}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase text-[var(--romm-fg-muted)]">
                          {row.label}
                        </span>
                        <div className="truncate font-mono text-xs text-[var(--romm-fg-secondary)]">
                          {row.value || 'Not recorded — verify via Analyzer'}
                        </div>
                      </div>
                      {row.value && (
                        <button
                          type="button"
                          onClick={() => handleCopy(row.key, row.value)}
                          aria-label={`Copy ${row.label}`}
                          className="shrink-0 rounded-lg p-1.5 text-[var(--romm-fg-muted)] hover:bg-[var(--romm-surface-hover)] hover:text-[var(--romm-fg)]"
                        >
                          {copiedId === row.key ? (
                            <Check className="h-3.5 w-3.5 text-[var(--romm-success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Personal Playthrough Notes */}
              <div className="space-y-2">
                <label
                  htmlFor="romm-playthrough-notes"
                  className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]"
                >
                  Personal Playthrough Notes &amp; Boss Logs
                </label>
                <textarea
                  id="romm-playthrough-notes"
                  rows={4}
                  value={game.notes}
                  onChange={(e) =>
                    onUpdateGame(game.id, (prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Jot down route reminders, ending progress, codec frequencies, or emulator shader settings…"
                  className="w-full rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3.5 text-sm text-[var(--romm-fg)] placeholder:text-[var(--romm-fg-muted)]"
                />
              </div>

              {/* Playlists Membership */}
              {collections.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                    <FolderPlus className="h-3.5 w-3.5" />
                    <span>Curated Collections</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {collections.map((col) => {
                      const inCol = col.gameIds.includes(game.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => onToggleCollectionMembership(col.id, game.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                            inCol
                              ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)] text-white'
                              : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]'
                          }`}
                        >
                          {inCol ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                          <span>{col.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[var(--romm-border)] pt-4">
                <span className="text-xs text-[var(--romm-fg-muted)]">
                  Cataloged on {game.addedAt}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteGame(game.id);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--romm-danger)]/35 px-3 py-1.5 text-xs font-semibold text-[var(--romm-danger)] hover:bg-[var(--romm-danger)]/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove from Vault</span>
                </button>
              </div>
            </>
          )}

          {tab === 'saves' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddSaveState}
                className="grid gap-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-4 sm:grid-cols-12"
              >
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">Slot #</label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={slotNumber}
                    onChange={(e) => setSlotNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">
                    Checkpoint Label *
                  </label>
                  <input
                    type="text"
                    required
                    value={slotLabel}
                    onChange={(e) => setSlotLabel(e.target.value)}
                    placeholder="e.g. Pre-Final Boss Airship"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">
                    Milestone Note
                  </label>
                  <input
                    type="text"
                    value={slotNote}
                    onChange={(e) => setSlotNote(e.target.value)}
                    placeholder="Party level, equipment, route…"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  />
                </div>
                <div className="flex items-end sm:col-span-2">
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--romm-primary-solid)] px-3 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Log Slot</span>
                  </button>
                </div>
              </form>

              {game.saveStates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--romm-border-strong)] p-8 text-center text-sm text-[var(--romm-fg-muted)]">
                  No save-state milestones logged yet. Record your emulator slot numbers and checkpoint notes above.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {game.saveStates.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3.5"
                    >
                      <div className="flex items-start gap-3">
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--romm-primary-solid)]/20 font-mono text-sm font-extrabold text-[var(--romm-primary)]">
                          #{slot.slotNumber}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[var(--romm-fg)]">{slot.label}</span>
                            <span className="rounded bg-[var(--romm-panel-solid)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--romm-fg-muted)]">
                              {slot.timestamp}
                            </span>
                            <span className="rounded bg-[var(--romm-panel-solid)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--romm-fg-muted)]">
                              {slot.regionTag}
                            </span>
                          </div>
                          {slot.milestoneNote && (
                            <p className="mt-1 text-xs text-[var(--romm-fg-secondary)]">
                              {slot.milestoneNote}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete save-state ${slot.label}`}
                        onClick={() =>
                          onUpdateGame(game.id, (prev) => ({
                            ...prev,
                            saveStates: prev.saveStates.filter((s) => s.id !== slot.id),
                          }))
                        }
                        className="rounded-lg p-1.5 text-[var(--romm-fg-muted)] hover:bg-[var(--romm-danger)]/15 hover:text-[var(--romm-danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'cheats' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddCheat}
                className="grid gap-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-4 sm:grid-cols-12"
              >
                <div className="sm:col-span-4">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">
                    Cheat Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={cheatTitle}
                    onChange={(e) => setCheatTitle(e.target.value)}
                    placeholder="e.g. 60fps Widescreen Patch"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">Format</label>
                  <select
                    value={cheatFormat}
                    onChange={(e) => setCheatFormat(e.target.value as CheatFormat)}
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  >
                    {CHEAT_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label className="text-[11px] font-bold text-[var(--romm-fg-muted)]">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={cheatCode}
                    onChange={(e) => setCheatCode(e.target.value)}
                    placeholder="e.g. 80097BB4 0063"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 font-mono text-sm text-[var(--romm-fg)]"
                  />
                </div>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={cheatNote}
                    onChange={(e) => setCheatNote(e.target.value)}
                    placeholder="Optional note (e.g. Rev 1.0 NTSC-U only)…"
                    className="w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-xs text-[var(--romm-fg)]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--romm-primary-solid)] px-3 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save Cheat</span>
                  </button>
                </div>
              </form>

              {game.cheats.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--romm-border-strong)] p-8 text-center text-sm text-[var(--romm-fg-muted)]">
                  No GameShark, Action Replay, or Game Genie codes saved for this title yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {game.cheats.map((cheat) => (
                    <div
                      key={cheat.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[var(--romm-fg)]">{cheat.title}</span>
                          <span className="rounded-full bg-[var(--romm-primary-solid)]/20 px-2 py-0.5 text-[10px] font-bold text-[var(--romm-primary)]">
                            {cheat.format}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              cheat.enabled
                                ? 'bg-[var(--romm-success)]/15 text-[var(--romm-success)]'
                                : 'bg-[var(--romm-panel-solid)] text-[var(--romm-fg-muted)]'
                            }`}
                          >
                            {cheat.enabled ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <code className="rounded-lg bg-[var(--romm-panel-solid)] px-2.5 py-1 font-mono text-xs text-[var(--romm-accent)]">
                            {cheat.code}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(cheat.id, cheat.code)}
                            className="rounded-md p-1 text-[var(--romm-fg-muted)] hover:bg-[var(--romm-surface-hover)]"
                            aria-label={`Copy cheat ${cheat.title}`}
                          >
                            {copiedId === cheat.id ? (
                              <Check className="h-3.5 w-3.5 text-[var(--romm-success)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        {cheat.note && (
                          <p className="mt-1 text-xs text-[var(--romm-fg-muted)]">{cheat.note}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateGame(game.id, (prev) => ({
                              ...prev,
                              cheats: prev.cheats.map((c) =>
                                c.id === cheat.id ? { ...c, enabled: !c.enabled } : c,
                              ),
                            }))
                          }
                          className="rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-2.5 py-1 text-xs font-semibold text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
                        >
                          {cheat.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete cheat ${cheat.title}`}
                          onClick={() =>
                            onUpdateGame(game.id, (prev) => ({
                              ...prev,
                              cheats: prev.cheats.filter((c) => c.id !== cheat.id),
                            }))
                          }
                          className="rounded-lg p-1.5 text-[var(--romm-fg-muted)] hover:bg-[var(--romm-danger)]/15 hover:text-[var(--romm-danger)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'analyzer' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void handleAnalyzeFile(dropped);
                }}
                className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                  dragActive
                    ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)]/15'
                    : 'border-[var(--romm-border-strong)] bg-[var(--romm-surface)]'
                }`}
              >
                <Upload className="mx-auto h-8 w-8 text-[var(--romm-primary)]" />
                <h3 className="mt-2 text-sm font-bold text-[var(--romm-fg)]">
                  Drop a local .rom, .sfc, .gba, .z64, .chd, or .sav file
                </h3>
                <p className="mt-1 text-xs text-[var(--romm-fg-muted)]">
                  Computes real <strong>SHA-256</strong> (Web Crypto API) and <strong>CRC32</strong>{' '}
                  entirely in your browser. Files never leave this device.
                </p>
                <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[var(--romm-primary-solid)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]">
                  <span>{analyzing ? 'Hashing file…' : 'Select ROM or Save File'}</span>
                  <input
                    type="file"
                    data-testid="romm-checksum-file-input"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAnalyzeFile(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>

              {analysisError && (
                <div className="rounded-xl border border-[var(--romm-danger)]/40 bg-[var(--romm-danger)]/10 p-3 text-xs text-[var(--romm-danger)]">
                  {analysisError}
                </div>
              )}

              {analysis && (
                <div
                  data-testid="romm-checksum-result"
                  className="space-y-3 rounded-2xl border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-sm font-bold text-[var(--romm-fg)]">
                        {analysis.fileName}
                      </div>
                      <div className="text-xs text-[var(--romm-fg-muted)]">
                        Type: <strong className="uppercase">{analysis.fileKind}</strong> · Size:{' '}
                        {analysis.sizeFormatted}
                      </div>
                    </div>

                    {analysis.matchesExpectedSha256 === true ||
                    analysis.matchesExpectedCrc32 === true ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--romm-success)]/15 px-3 py-1 text-xs font-bold text-[var(--romm-success)]">
                        <CheckCircle2 className="h-4 w-4" />
                        Exact Vault Match
                      </span>
                    ) : analysis.matchesExpectedCrc32 === false ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--romm-warning)]/15 px-3 py-1 text-xs font-bold text-[var(--romm-warning)]">
                        <ShieldAlert className="h-4 w-4" />
                        Different Revision / Custom Dump
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-2 font-mono text-xs">
                    <div className="rounded-xl bg-[var(--romm-panel-solid)] p-2.5">
                      <span className="text-[10px] font-bold uppercase text-[var(--romm-fg-muted)]">
                        CRC32
                      </span>
                      <div className="mt-0.5 text-[var(--romm-fg)]">{analysis.crc32}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--romm-panel-solid)] p-2.5">
                      <span className="text-[10px] font-bold uppercase text-[var(--romm-fg-muted)]">
                        SHA-256 (Web Crypto)
                      </span>
                      <div className="mt-0.5 break-all text-[var(--romm-fg)]">
                        {analysis.sha256}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyAnalysisToGame}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--romm-primary-solid)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Apply Verified Checksum to This Entry</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
