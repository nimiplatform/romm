import {
  BarChart3,
  FolderKanban,
  Library,
  Monitor,
  Moon,
  Plus,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { ThemePreference } from '../romm/types';
import { RomMLogo } from './RomMLogo';

export type ActiveNavTab = 'library' | 'collections' | 'stats';

export interface HeaderProps {
  readonly activeTab: ActiveNavTab;
  readonly gameCount: number;
  readonly theme: ThemePreference;
  readonly onChangeTab: (tab: ActiveNavTab) => void;
  readonly onCycleTheme: () => void;
  readonly onOpenAddGame: () => void;
  readonly onOpenAiHistorian: () => void;
}

export function Header({
  activeTab,
  gameCount,
  theme,
  onChangeTab,
  onCycleTheme,
  onOpenAddGame,
  onOpenAiHistorian,
}: HeaderProps) {
  const navItems: readonly {
    readonly id: ActiveNavTab;
    readonly label: string;
    readonly testId: string;
    readonly icon: typeof Library;
  }[] = [
    { id: 'library', label: 'Library', testId: 'romm-nav-library', icon: Library },
    { id: 'collections', label: 'Collections', testId: 'romm-nav-collections', icon: FolderKanban },
    { id: 'stats', label: 'Analytics', testId: 'romm-nav-stats', icon: BarChart3 },
  ];

  const themeLabel =
    theme === 'auto' ? 'Theme: Auto' : theme === 'dark' ? 'Theme: Obsidian' : 'Theme: Light';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--romm-border)] bg-[var(--romm-panel)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onChangeTab('library')}
            className="flex items-center gap-2 rounded-xl text-left transition-opacity hover:opacity-90"
            aria-label="RomM Library Home"
          >
            <RomMLogo />
          </button>

          <span
            data-testid="romm-game-count"
            title="Total cataloged ROMs in vault"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-2.5 py-1 text-xs font-bold tabular-nums text-[var(--romm-fg)]"
          >
            {gameCount}
            <span className="font-medium text-[var(--romm-fg-muted)]">ROMs</span>
          </span>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-1 rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] p-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => onChangeTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all sm:text-sm ${
                  active
                    ? 'bg-[var(--romm-primary-solid)] text-[var(--romm-on-primary)] shadow-sm'
                    : 'text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)] hover:text-[var(--romm-fg)]'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCycleTheme}
            title={themeLabel}
            aria-label={themeLabel}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)] transition-colors hover:bg-[var(--romm-surface-hover)] hover:text-[var(--romm-fg)]"
          >
            {theme === 'dark' ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : theme === 'light' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Monitor className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="romm-add-game-btn"
            onClick={onOpenAddGame}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--romm-fg)] transition-colors hover:bg-[var(--romm-surface-hover)] sm:text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Add ROM</span>
          </button>

          <button
            type="button"
            data-testid="romm-open-ai-btn"
            onClick={onOpenAiHistorian}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--romm-primary-solid)] px-4 py-2 text-xs font-semibold text-[var(--romm-on-primary)] shadow-sm transition-colors hover:bg-[var(--romm-primary-hover)] sm:text-sm"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>AI Historian</span>
          </button>
        </div>
      </div>
    </header>
  );
}
