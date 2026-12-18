import { useEffect, useState } from 'react';
import { AddGameModal } from './components/AddGameModal';
import {
  AiHistorianDrawer,
  type HistorianDraftState,
  type HistorianDrawerTab,
} from './components/AiHistorianDrawer';
import { CollectionsView } from './components/CollectionsView';
import { GameDetailModal } from './components/GameDetailModal';
import { Header, type ActiveNavTab } from './components/Header';
import { LibraryView } from './components/LibraryView';
import { StatsView } from './components/StatsView';
import type { ParsedStrategyHint, RetroGemPick } from './nimi/historian';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';
import { createGameEntry, DEFAULT_LIBRARY_FILTER } from './romm/library';
import { loadRomMState, saveRomMState } from './romm/portability';
import { createStarterRomMState } from './romm/starterData';
import type { LibraryFilter, RomGame, RomMState, ThemePreference } from './romm/types';

const THEME_STORAGE_KEY = 'romm.theme.v1';

function loadThemePreference(): ThemePreference {
  if (typeof window === 'undefined' || !window.localStorage) return 'auto';
  const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
  return raw === 'dark' || raw === 'light' || raw === 'auto' ? raw : 'auto';
}

export function App() {
  const [vault, setVault] = useState<RomMState>(() => loadRomMState());
  const [activeTab, setActiveTab] = useState<ActiveNavTab>('library');
  const [filter, setFilter] = useState<LibraryFilter>(DEFAULT_LIBRARY_FILTER);
  const [theme, setTheme] = useState<ThemePreference>(() => loadThemePreference());
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiDrawerTab, setAiDrawerTab] = useState<HistorianDrawerTab>('curate');
  const [aiDraft, setAiDraft] = useState<HistorianDraftState>(() => ({
    targetPlatform: 'all',
    vibePrompt: '',
    recommendRawText: '',
    recommendResult: null,
    hintGameId: '',
    hintFocus: 'boss',
    playerQuestion: '',
    hintRawText: '',
    hintResult: null,
  }));

  useEffect(() => {
    saveRomMState(vault);
  }, [vault]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write failure.
    }
  }, [theme]);

  useEffect(() => {
    // Passive lifecycle observer: cancels in-flight streams on disconnect,
    // never wipes local games, save-states, cheats, or collections on transient disconnect.
    return startPassiveNimiLifecycleObserver();
  }, []);

  const selectedGame = vault.games.find((g) => g.id === selectedGameId) ?? null;

  const handleCycleTheme = () => {
    setTheme((prev) => (prev === 'auto' ? 'dark' : prev === 'dark' ? 'light' : 'auto'));
  };

  const handleUpdateGame = (gameId: string, updater: (prev: RomGame) => RomGame) => {
    setVault((prev) => ({
      ...prev,
      games: prev.games.map((g) => (g.id === gameId ? updater(g) : g)),
    }));
  };

  const handleToggleFavorite = (gameId: string) => {
    handleUpdateGame(gameId, (prev) => ({ ...prev, favorite: !prev.favorite }));
  };

  const handleDeleteGame = (gameId: string) => {
    setVault((prev) => ({
      ...prev,
      games: prev.games.filter((g) => g.id !== gameId),
      collections: prev.collections.map((c) => ({
        ...c,
        gameIds: c.gameIds.filter((id) => id !== gameId),
      })),
    }));
  };

  const handleAddGame = (game: RomGame) => {
    setVault((prev) => ({
      ...prev,
      games: [game, ...prev.games],
    }));
  };

  const handleCreateCollection = (name: string, description: string, curatorTag: string) => {
    setVault((prev) => ({
      ...prev,
      collections: [
        {
          id: `col-${Date.now().toString(36)}`,
          name,
          description,
          curatorTag,
          gameIds: [],
          createdAt: new Date().toISOString().slice(0, 10),
        },
        ...prev.collections,
      ],
    }));
  };

  const handleDeleteCollection = (collectionId: string) => {
    setVault((prev) => ({
      ...prev,
      collections: prev.collections.filter((c) => c.id !== collectionId),
    }));
  };

  const handleToggleCollectionMembership = (collectionId: string, gameId: string) => {
    setVault((prev) => ({
      ...prev,
      collections: prev.collections.map((col) => {
        if (col.id !== collectionId) return col;
        const exists = col.gameIds.includes(gameId);
        return {
          ...col,
          gameIds: exists
            ? col.gameIds.filter((id) => id !== gameId)
            : [...col.gameIds, gameId],
        };
      }),
    }));
  };

  const handleAddPickToLibrary = (pick: RetroGemPick) => {
    setVault((prev) => {
      const exists = prev.games.some(
        (g) => g.title.trim().toLowerCase() === pick.title.trim().toLowerCase(),
      );
      if (exists) return prev;
      const newGame = createGameEntry({
        title: pick.title,
        platform: pick.platform,
        releaseYear: pick.releaseYear,
        developer: pick.developer,
        genres: pick.genres,
        region: pick.region,
        status: 'backlog',
        notes: `Curated by AI Retro Historian: ${pick.historicalPitch}`,
      });
      return {
        ...prev,
        games: [newGame, ...prev.games],
      };
    });
  };

  const handleSaveHintToNotes = (gameId: string, hint: ParsedStrategyHint) => {
    const formatted = [
      `[${hint.title}]`,
      hint.nudge,
      ...hint.tacticalTips.map((tip) => `• ${tip}`),
      hint.gentleWarning ? `Note: ${hint.gentleWarning}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    handleUpdateGame(gameId, (prev) => ({
      ...prev,
      notes: prev.notes.trim() ? `${prev.notes.trim()}\n\n${formatted}` : formatted,
    }));
  };

  const handleOpenSpoilerFreeHint = (gameId: string) => {
    setAiDraft((prev) => ({ ...prev, hintGameId: gameId }));
    setAiDrawerTab('hint');
    setAiDrawerOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        activeTab={activeTab}
        gameCount={vault.games.length}
        theme={theme}
        onChangeTab={setActiveTab}
        onCycleTheme={handleCycleTheme}
        onOpenAddGame={() => setAddModalOpen(true)}
        onOpenAiHistorian={() => setAiDrawerOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {activeTab === 'library' && (
          <LibraryView
            games={vault.games}
            filter={filter}
            onChangeFilter={setFilter}
            onSelectGame={(id) => setSelectedGameId(id)}
            onToggleFavorite={handleToggleFavorite}
          />
        )}

        {activeTab === 'collections' && (
          <CollectionsView
            collections={vault.collections}
            games={vault.games}
            onSelectGame={(id) => setSelectedGameId(id)}
            onCreateCollection={handleCreateCollection}
            onDeleteCollection={handleDeleteCollection}
            onToggleMembership={handleToggleCollectionMembership}
          />
        )}

        {activeTab === 'stats' && (
          <StatsView
            state={vault}
            onImportState={(nextState) => setVault(nextState)}
            onResetStarter={() => setVault(createStarterRomMState())}
          />
        )}
      </main>

      <GameDetailModal
        game={selectedGame}
        collections={vault.collections}
        onClose={() => setSelectedGameId(null)}
        onUpdateGame={handleUpdateGame}
        onDeleteGame={handleDeleteGame}
        onToggleCollectionMembership={handleToggleCollectionMembership}
        onOpenSpoilerFreeHint={handleOpenSpoilerFreeHint}
      />

      <AddGameModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSaveGame={handleAddGame}
      />

      <AiHistorianDrawer
        open={aiDrawerOpen}
        tab={aiDrawerTab}
        games={vault.games}
        draft={aiDraft}
        onChangeTab={setAiDrawerTab}
        onUpdateDraft={setAiDraft}
        onAddPickToLibrary={handleAddPickToLibrary}
        onSaveHintToNotes={handleSaveHintToNotes}
        onClose={() => setAiDrawerOpen(false)}
      />
    </div>
  );
}
