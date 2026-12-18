import {
  BookmarkPlus,
  Check,
  Compass,
  Lightbulb,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  ROMM_HISTORIAN_SLOT_ID,
  streamRetroRecommendations,
  streamStrategyHint,
  type ParsedRetroRecommendations,
  type ParsedStrategyHint,
  type RetroGemPick,
  type StrategyHintFocus,
} from '../nimi/historian';
import { PLATFORM_META } from '../romm/config';
import { PLATFORMS, type PlatformId, type RomGame } from '../romm/types';

export type HistorianDrawerTab = 'curate' | 'hint';

export interface HistorianDraftState {
  readonly targetPlatform: PlatformId | 'all';
  readonly vibePrompt: string;
  readonly recommendRawText: string;
  readonly recommendResult: ParsedRetroRecommendations | null;
  readonly hintGameId: string;
  readonly hintFocus: StrategyHintFocus;
  readonly playerQuestion: string;
  readonly hintRawText: string;
  readonly hintResult: ParsedStrategyHint | null;
}

export interface AiHistorianDrawerProps {
  readonly open: boolean;
  readonly tab: HistorianDrawerTab;
  readonly games: readonly RomGame[];
  readonly draft: HistorianDraftState;
  readonly onChangeTab: (tab: HistorianDrawerTab) => void;
  readonly onUpdateDraft: (updater: (prev: HistorianDraftState) => HistorianDraftState) => void;
  readonly onAddPickToLibrary: (pick: RetroGemPick) => void;
  readonly onSaveHintToNotes: (gameId: string, hint: ParsedStrategyHint) => void;
  readonly onClose: () => void;
}

export function AiHistorianDrawer({
  open,
  tab,
  games,
  draft,
  onChangeTab,
  onUpdateDraft,
  onAddPickToLibrary,
  onSaveHintToNotes,
  onClose,
}: AiHistorianDrawerProps) {
  const [recommendBusy, setRecommendBusy] = useState(false);
  const [recommendError, setRecommendError] = useState('');
  const recommendAbortRef = useRef<AbortController | null>(null);

  const [hintBusy, setHintBusy] = useState(false);
  const [hintError, setHintError] = useState('');
  const [hintSaved, setHintSaved] = useState(false);
  const hintAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    setHintSaved(false);
  }, [draft.hintGameId, draft.hintFocus]);

  if (!open) return null;

  const existingTitleSet = new Set(games.map((g) => g.title.trim().toLowerCase()));
  const selectedGame =
    games.find((g) => g.id === draft.hintGameId) ??
    games.find((g) => g.status === 'playing') ??
    games[0] ??
    null;

  const topSignals = [...games]
    .filter((g) => g.favorite || g.status === 'completed' || g.status === 'beaten')
    .slice(0, 5);

  const handleCurateGems = async () => {
    recommendAbortRef.current?.abort();
    const controller = new AbortController();
    recommendAbortRef.current = controller;
    setRecommendBusy(true);
    setRecommendError('');

    onUpdateDraft((prev) => ({
      ...prev,
      recommendRawText: '',
      recommendResult: null,
    }));

    const outcome = await streamRetroRecommendations({
      games,
      targetPlatform: draft.targetPlatform,
      vibePrompt: draft.vibePrompt,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, recommendRawText: accumulated }));
      },
    });

    setRecommendBusy(false);

    if (outcome.status === 'completed') {
      onUpdateDraft((prev) => ({
        ...prev,
        recommendRawText: outcome.result.rawText,
        recommendResult: outcome.result,
      }));
    } else if (outcome.status === 'failed') {
      setRecommendError(outcome.message);
    }
    // `connection-required` opens Nimi Center cleanly without redundant error toasts.
  };

  const handleGenerateHint = async () => {
    if (!selectedGame) return;
    hintAbortRef.current?.abort();
    const controller = new AbortController();
    hintAbortRef.current = controller;
    setHintBusy(true);
    setHintError('');
    setHintSaved(false);

    onUpdateDraft((prev) => ({
      ...prev,
      hintRawText: '',
      hintResult: null,
    }));

    const outcome = await streamStrategyHint({
      game: selectedGame,
      focus: draft.hintFocus,
      playerQuestion: draft.playerQuestion,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, hintRawText: accumulated }));
      },
    });

    setHintBusy(false);

    if (outcome.status === 'completed') {
      onUpdateDraft((prev) => ({
        ...prev,
        hintRawText: outcome.result.rawText,
        hintResult: outcome.result,
      }));
    } else if (outcome.status === 'failed') {
      setHintError(outcome.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="AI Retro Historian & Backlog Curator"
      onClick={onClose}
    >
      <aside
        data-testid="romm-ai-drawer"
        className="romm-glass-panel flex h-full w-full max-w-lg flex-col border-l border-[var(--romm-border-strong)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with exclusive <nimi-model-pill> mount */}
        <div className="space-y-3 border-b border-[var(--romm-border)] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--romm-primary)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>On-Demand AI Curator</span>
              </div>
              <h2 className="mt-0.5 text-lg font-extrabold text-[var(--romm-fg)]">
                AI Retro Game Historian
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Retro Historian drawer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2">
            <span className="text-[11px] font-semibold text-[var(--romm-fg-muted)]">
              Active Historian Model
            </span>
            <nimi-model-pill slot-id={ROMM_HISTORIAN_SLOT_ID}></nimi-model-pill>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-1">
            <button
              type="button"
              data-testid="romm-ai-tab-curate"
              onClick={() => onChangeTab('curate')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                tab === 'curate'
                  ? 'bg-[var(--romm-primary-solid)] text-white'
                  : 'text-[var(--romm-fg-secondary)] hover:text-[var(--romm-fg)]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Hidden Gems</span>
            </button>
            <button
              type="button"
              data-testid="romm-ai-tab-hint"
              onClick={() => onChangeTab('hint')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                tab === 'hint'
                  ? 'bg-[var(--romm-primary-solid)] text-white'
                  : 'text-[var(--romm-fg-secondary)] hover:text-[var(--romm-fg)]'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span>Spoiler-Free Hint</span>
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {tab === 'curate' ? (
            <>
              <div className="rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--romm-fg-muted)]">
                  Taste Grounding ({topSignals.length} vault highlights)
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {topSignals.map((g) => (
                    <span
                      key={g.id}
                      className="rounded-full border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--romm-fg-secondary)]"
                    >
                      {g.title} · {PLATFORM_META[g.platform].shortLabel}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="romm-ai-platform"
                    className="text-xs font-bold text-[var(--romm-fg-secondary)]"
                  >
                    Target Platform
                  </label>
                  <select
                    id="romm-ai-platform"
                    value={draft.targetPlatform}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({
                        ...prev,
                        targetPlatform: e.target.value as PlatformId | 'all',
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  >
                    <option value="all">All Classic Platforms</option>
                    {PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {PLATFORM_META[p].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="romm-ai-vibe"
                    className="text-xs font-bold text-[var(--romm-fg-secondary)]"
                  >
                    Curation Focus (optional)
                  </label>
                  <input
                    id="romm-ai-vibe"
                    type="text"
                    value={draft.vibePrompt}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({ ...prev, vibePrompt: e.target.value }))
                    }
                    placeholder="e.g. Under-10-hour atmospheric 32-bit action RPGs…"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)] placeholder:text-[var(--romm-fg-muted)]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="romm-ai-recommend-btn"
                    disabled={recommendBusy}
                    onClick={() => void handleCurateGems()}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--romm-primary-solid)] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[var(--romm-primary-hover)] disabled:opacity-60"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>
                      {recommendBusy
                        ? 'Consulting Retro Archives…'
                        : 'Curate Hidden Gems & Backlog Picks'}
                    </span>
                  </button>

                  {recommendBusy && (
                    <button
                      type="button"
                      onClick={() => recommendAbortRef.current?.abort()}
                      aria-label="Cancel curation"
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--romm-border-strong)] px-3 py-2.5 text-xs font-bold text-[var(--romm-fg-secondary)]"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {recommendError && (
                <div
                  data-testid="romm-ai-error"
                  role="alert"
                  className="rounded-2xl border border-[var(--romm-danger)]/40 bg-[var(--romm-danger)]/10 p-3.5 text-xs font-semibold text-[var(--romm-danger)]"
                >
                  {recommendError}
                </div>
              )}

              {recommendBusy && draft.recommendRawText && (
                <div className="rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3 font-mono text-[11px] text-[var(--romm-fg-muted)] whitespace-pre-wrap">
                  {draft.recommendRawText}
                </div>
              )}

              {draft.recommendResult && (
                <div className="space-y-3">
                  <p className="rounded-2xl border border-[var(--romm-primary)]/30 bg-[var(--romm-primary-solid)]/10 p-3.5 text-xs leading-relaxed text-[var(--romm-fg-secondary)]">
                    {draft.recommendResult.curatorNote}
                  </p>

                  {draft.recommendResult.picks.map((pick) => {
                    const alreadyOwned = existingTitleSet.has(pick.title.trim().toLowerCase());
                    const platformMeta = PLATFORM_META[pick.platform];
                    return (
                      <article
                        key={`${pick.platform}-${pick.title}`}
                        className="space-y-2.5 rounded-2xl border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                                style={{ backgroundColor: platformMeta.accentDeep }}
                              >
                                {platformMeta.shortLabel}
                              </span>
                              <span className="text-[11px] font-semibold text-[var(--romm-fg-muted)]">
                                {pick.releaseYear} · {pick.developer} · {pick.region}
                              </span>
                            </div>
                            <h3 className="mt-1 text-base font-extrabold text-[var(--romm-fg)]">
                              {pick.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {pick.genres.map((genre) => (
                            <span
                              key={genre}
                              className="rounded-md bg-[var(--romm-panel-solid)] px-2 py-0.5 text-[10px] font-semibold text-[var(--romm-fg-muted)]"
                            >
                              {genre}
                            </span>
                          ))}
                        </div>

                        <p className="text-xs leading-relaxed text-[var(--romm-fg-secondary)]">
                          {pick.historicalPitch}
                        </p>

                        <button
                          type="button"
                          data-testid="romm-ai-add-btn"
                          disabled={alreadyOwned}
                          onClick={() => onAddPickToLibrary(pick)}
                          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                            alreadyOwned
                              ? 'border border-[var(--romm-success)]/40 bg-[var(--romm-success)]/12 text-[var(--romm-success)]'
                              : 'bg-[var(--romm-primary-solid)] text-white hover:bg-[var(--romm-primary-hover)]'
                          }`}
                        >
                          {alreadyOwned ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Added to Library</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3.5 w-3.5" />
                              <span>Add Pick to Library</span>
                            </>
                          )}
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="romm-hint-game"
                    className="text-xs font-bold text-[var(--romm-fg-secondary)]"
                  >
                    Selected Game
                  </label>
                  <select
                    id="romm-hint-game"
                    value={selectedGame?.id ?? ''}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({ ...prev, hintGameId: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
                  >
                    {games.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title} ({PLATFORM_META[g.platform].shortLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="text-xs font-bold text-[var(--romm-fg-secondary)]">
                    Hint Focus
                  </span>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'progression', label: 'Progression' },
                        { id: 'boss', label: 'Boss Tactics' },
                        { id: 'secrets', label: 'Secrets / 100%' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateDraft((prev) => ({ ...prev, hintFocus: opt.id }))
                        }
                        className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-colors ${
                          draft.hintFocus === opt.id
                            ? 'border-[var(--romm-primary)] bg-[var(--romm-primary-solid)] text-white'
                            : 'border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="romm-hint-question"
                    className="text-xs font-bold text-[var(--romm-fg-secondary)]"
                  >
                    Where are you stuck? (Spoiler-free response guaranteed)
                  </label>
                  <textarea
                    id="romm-hint-question"
                    rows={3}
                    value={draft.playerQuestion}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({ ...prev, playerQuestion: e.target.value }))
                    }
                    placeholder="e.g. Struggling with Draygon in Maridia without spoiling late-game bosses…"
                    className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3 text-sm text-[var(--romm-fg)] placeholder:text-[var(--romm-fg-muted)]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="romm-ai-hint-btn"
                    disabled={hintBusy || !selectedGame}
                    onClick={() => void handleGenerateHint()}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--romm-primary-solid)] px-4 py-2.5 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)] disabled:opacity-60"
                  >
                    <Lightbulb className="h-4 w-4" />
                    <span>
                      {hintBusy ? 'Writing Spoiler-Free Hint…' : 'Get Spoiler-Free Strategy Hint'}
                    </span>
                  </button>
                  {hintBusy && (
                    <button
                      type="button"
                      onClick={() => hintAbortRef.current?.abort()}
                      className="rounded-xl border border-[var(--romm-border-strong)] px-3 py-2.5 text-xs font-bold text-[var(--romm-fg-secondary)]"
                    >
                      Stop
                    </button>
                  )}
                </div>
              </div>

              {hintError && (
                <div
                  data-testid="romm-ai-error"
                  role="alert"
                  className="rounded-2xl border border-[var(--romm-danger)]/40 bg-[var(--romm-danger)]/10 p-3.5 text-xs font-semibold text-[var(--romm-danger)]"
                >
                  {hintError}
                </div>
              )}

              {hintBusy && draft.hintRawText && (
                <div className="rounded-2xl border border-[var(--romm-border)] bg-[var(--romm-surface)] p-3 text-xs text-[var(--romm-fg-muted)] whitespace-pre-wrap">
                  {draft.hintRawText}
                </div>
              )}

              {draft.hintResult && selectedGame && (
                <div className="space-y-3 rounded-2xl border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] p-4">
                  <h3 className="text-base font-extrabold text-[var(--romm-fg)]">
                    {draft.hintResult.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--romm-fg-secondary)]">
                    {draft.hintResult.nudge}
                  </p>
                  {draft.hintResult.tacticalTips.length > 0 && (
                    <ul className="space-y-1.5 text-xs text-[var(--romm-fg-secondary)]">
                      {draft.hintResult.tacticalTips.map((tip, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--romm-primary)]" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {draft.hintResult.gentleWarning && (
                    <div className="rounded-xl border border-[var(--romm-accent)]/35 bg-[var(--romm-accent)]/10 p-2.5 text-xs text-[var(--romm-accent)]">
                      {draft.hintResult.gentleWarning}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={hintSaved}
                    onClick={() => {
                      onSaveHintToNotes(selectedGame.id, draft.hintResult!);
                      setHintSaved(true);
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--romm-border-strong)] bg-[var(--romm-panel-solid)] px-3 py-2 text-xs font-bold text-[var(--romm-fg)] hover:bg-[var(--romm-surface-hover)] disabled:opacity-60"
                  >
                    {hintSaved ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--romm-success)]" />
                        <span>Appended to Playthrough Notes</span>
                      </>
                    ) : (
                      <span>Append Hint to {selectedGame.title} Notes</span>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-[var(--romm-border)] px-5 py-3 text-[11px] text-[var(--romm-fg-muted)]">
          AI outputs are generated on demand via your Nimi Runtime slot and stay local to this
          device.
        </div>
      </aside>
    </div>
  );
}
