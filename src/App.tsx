import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gamepad2,
  Globe,
  HardDrive,
  Heart,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createRommClient,
  formatFileSize,
  getPlatformDisplayName,
  getRomCoverPath,
  getRomDisplayName,
  getRomGenres,
  getRomPlatformLabel,
  getRomReleaseYear,
  type RommCollection,
  type RommDetailedRom,
  type RommPlatform,
  type RommRom,
} from '@/api/romm-client';
import type { RommHostConnectionInfo, RommReconnectHint } from '@/nimi-elements';
import { abortAllActiveNimiOperations, attachPassiveNimiLifecycle } from '@/nimi/runtime';
import type { RetroGuideMode } from '@/nimi/retro-guide';
import { ConnectServerView } from './components/ConnectServerView';
import { GameDetailModal } from './components/GameDetailModal';
import { RetroGuideDrawer } from './components/RetroGuideDrawer';
import { RomMLogo } from './components/RomMLogo';

type WorkspaceSection = 'games' | 'collections';
type ViewLayout = 'grid' | 'list';

const PAGE_LIMIT = 48;

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [connection, setConnection] = useState<RommHostConnectionInfo | null>(null);
  const [reconnectHint, setReconnectHint] = useState<RommReconnectHint | null>(null);
  const [switchingServer, setSwitchingServer] = useState(false);

  const [section, setSection] = useState<WorkspaceSection>('games');
  const [layout, setLayout] = useState<ViewLayout>('grid');
  const [selectedPlatformId, setSelectedPlatformId] = useState<number | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [offset, setOffset] = useState(0);

  const [platforms, setPlatforms] = useState<readonly RommPlatform[]>([]);
  const [collections, setCollections] = useState<readonly RommCollection[]>([]);
  const [roms, setRoms] = useState<readonly RommRom[]>([]);
  const [totalRoms, setTotalRoms] = useState(0);

  const [loadingSidebar, setLoadingSidebar] = useState(false);
  const [loadingRoms, setLoadingRoms] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedRom, setSelectedRom] = useState<RommRom | null>(null);
  const [selectedRomDetail, setSelectedRomDetail] = useState<RommDetailedRom | null>(null);
  const [loadingRomDetail, setLoadingRomDetail] = useState(false);
  const [romDetailError, setRomDetailError] = useState<string | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [guideInitialMode, setGuideInitialMode] = useState<RetroGuideMode | undefined>(undefined);
  const [guideFocusedRom, setGuideFocusedRom] = useState<RommRom | RommDetailedRom | null>(null);
  const [guideSessionEpoch, setGuideSessionEpoch] = useState(0);

  const sidebarAbortRef = useRef<AbortController | null>(null);
  const romsAbortRef = useRef<AbortController | null>(null);
  const romDetailAbortRef = useRef<AbortController | null>(null);

  // Passive Nimi lifecycle listener only — never triggers requireNimiRuntime on startup.
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      onAccountSessionCleared: () => {
        setGuideSessionEpoch((prev) => prev + 1);
      },
    });
  }, []);

  // Load saved RomM server connection from main-process store on startup.
  useEffect(() => {
    let active = true;
    const loadSaved = async () => {
      try {
        const [saved, hint] = await Promise.all([
          window.rommNimiHost?.getConnection(),
          window.rommNimiHost?.getReconnectHint?.().catch(() => null),
        ]);
        if (active) {
          setConnection(saved ?? null);
          setReconnectHint(saved ? null : (hint ?? null));
        }
      } catch {
        if (active) {
          setConnection(null);
          setReconnectHint(null);
        }
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    };
    void loadSaved();
    return () => {
      active = false;
    };
  }, []);

  // Global Alt+R keyboard shortcut for on-demand Retro Guide Copilot drawer.
  useEffect(() => {
    if (!connection || switchingServer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        setGuideFocusedRom(selectedRomDetail ?? selectedRom);
        setGuideInitialMode(selectedRom ? 'tips' : 'backlog');
        setGuideOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connection, switchingServer, selectedRom, selectedRomDetail]);

  const client = useMemo(
    () => (connection ? createRommClient(connection.proxyBaseUrl) : null),
    [connection],
  );

  const loadSidebarData = useCallback(async () => {
    if (!client) return;
    sidebarAbortRef.current?.abort();
    const controller = new AbortController();
    sidebarAbortRef.current = controller;

    setLoadingSidebar(true);
    try {
      const [platformList, collectionList] = await Promise.all([
        client.listPlatforms(controller.signal),
        client.listCollections(controller.signal).catch(() => [] as readonly RommCollection[]),
      ]);
      if (controller.signal.aborted) {
        return;
      }
      const sortedPlatforms = [...platformList].sort(
        (a, b) => b.rom_count - a.rom_count || getPlatformDisplayName(a).localeCompare(getPlatformDisplayName(b)),
      );
      setPlatforms(sortedPlatforms);
      setCollections(collectionList);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setErrorMessage(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingSidebar(false);
      }
    }
  }, [client]);

  const loadRomsPage = useCallback(async () => {
    if (!client || section !== 'games') return;
    romsAbortRef.current?.abort();
    const controller = new AbortController();
    romsAbortRef.current = controller;

    setLoadingRoms(true);
    setErrorMessage(null);
    try {
      const page = await client.listRoms({
        platformId: selectedPlatformId,
        collectionId: selectedCollectionId,
        searchTerm: appliedSearch,
        limit: PAGE_LIMIT,
        offset,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setRoms(page.items);
        setTotalRoms(page.total);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setErrorMessage(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingRoms(false);
      }
    }
  }, [client, section, selectedPlatformId, selectedCollectionId, appliedSearch, offset]);

  useEffect(() => {
    if (!client) return;
    void loadSidebarData();
    return () => {
      sidebarAbortRef.current?.abort();
    };
  }, [client, loadSidebarData]);

  useEffect(() => {
    if (!client || section !== 'games') return;
    void loadRomsPage();
    return () => {
      romsAbortRef.current?.abort();
    };
  }, [client, section, loadRomsPage]);

  const handleOpenRomDetail = useCallback(
    async (rom: RommRom) => {
      romDetailAbortRef.current?.abort();
      const controller = new AbortController();
      romDetailAbortRef.current = controller;

      setSelectedRom(rom);
      setSelectedRomDetail(null);
      setRomDetailError(null);
      if (!client) return;
      setLoadingRomDetail(true);
      try {
        const detailed = await client.getRom(rom.id, controller.signal);
        if (!controller.signal.aborted) {
          setSelectedRomDetail(detailed);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setRomDetailError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingRomDetail(false);
        }
      }
    },
    [client],
  );

  const resetLibraryWorkspaceState = useCallback(() => {
    sidebarAbortRef.current?.abort();
    sidebarAbortRef.current = null;
    romsAbortRef.current?.abort();
    romsAbortRef.current = null;
    romDetailAbortRef.current?.abort();
    romDetailAbortRef.current = null;
    abortAllActiveNimiOperations();

    setSection('games');
    setPlatforms([]);
    setCollections([]);
    setRoms([]);
    setTotalRoms(0);
    setLoadingSidebar(false);
    setLoadingRoms(false);
    setSelectedPlatformId(null);
    setSelectedCollectionId(null);
    setSelectedRom(null);
    setSelectedRomDetail(null);
    setLoadingRomDetail(false);
    setRomDetailError(null);
    setSearchInput('');
    setAppliedSearch('');
    setOffset(0);
    setErrorMessage(null);
    setGuideOpen(false);
    setGuideInitialMode(undefined);
    setGuideFocusedRom(null);
  }, []);

  const handleDisconnect = async () => {
    await window.rommNimiHost?.disconnect();
    resetLibraryWorkspaceState();
    setConnection(null);
    setReconnectHint(null);
    setSwitchingServer(false);
  };

  const handleConnected = (next: RommHostConnectionInfo) => {
    resetLibraryWorkspaceState();
    setConnection(next);
    setReconnectHint(null);
    setSwitchingServer(false);
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSection('games');
    setOffset(0);
    setAppliedSearch(searchInput.trim());
  };

  const activePlatform = useMemo(
    () => platforms.find((p) => p.id === selectedPlatformId) ?? null,
    [platforms, selectedPlatformId],
  );

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) ?? null,
    [collections, selectedCollectionId],
  );

  const activeFilterLabel = useMemo(() => {
    if (section === 'collections') return 'Collections';
    const parts: string[] = [];
    if (activePlatform) parts.push(getPlatformDisplayName(activePlatform));
    if (activeCollection) parts.push(`Collection: ${activeCollection.name}`);
    if (appliedSearch) parts.push(`Search: "${appliedSearch}"`);
    return parts.length > 0 ? parts.join(' · ') : 'All Games';
  }, [section, activePlatform, activeCollection, appliedSearch]);

  const totalLibraryRoms = useMemo(
    () => platforms.reduce((sum, p) => sum + p.rom_count, 0),
    [platforms],
  );

  if (booting) {
    return (
      <div
        className="h-screen w-full flex items-center justify-center gap-2 text-sm"
        style={{ backgroundColor: 'var(--rm-bg)', color: 'var(--rm-text-muted)' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--rm-accent)' }} />
        Loading RomM Companion…
      </div>
    );
  }

  if (!connection || switchingServer || !client) {
    return (
      <ConnectServerView
        initialServerUrl={connection?.serverUrl ?? reconnectHint?.serverUrl ?? ''}
        reconnectHint={connection ? null : reconnectHint}
        onConnected={handleConnected}
        onCancelSwitch={connection ? () => setSwitchingServer(false) : undefined}
      />
    );
  }

  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1;
  const totalPages = Math.max(1, Math.ceil(totalRoms / PAGE_LIMIT));

  return (
    <div
      className="h-screen w-full flex overflow-hidden"
      style={{ backgroundColor: 'var(--rm-bg)', color: 'var(--rm-text)' }}
    >
      {/* Sidebar */}
      <aside
        className="w-64 shrink-0 h-full flex flex-col"
        style={{
          backgroundColor: 'var(--rm-surface)',
          borderRight: '1px solid var(--rm-border)',
        }}
      >
        <div
          className="px-4 py-3.5"
          style={{ borderBottom: '1px solid var(--rm-border)' }}
        >
          <RomMLogo />
        </div>

        <div className="px-3 py-3 space-y-1">
          <button
            type="button"
            onClick={() => {
              setSection('games');
              setSelectedPlatformId(null);
              setSelectedCollectionId(null);
              setOffset(0);
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium cursor-pointer border-0 transition-colors"
            style={{
              backgroundColor:
                section === 'games' && selectedPlatformId === null && selectedCollectionId === null
                  ? 'var(--rm-accent-soft)'
                  : 'transparent',
              color:
                section === 'games' && selectedPlatformId === null && selectedCollectionId === null
                  ? 'var(--rm-accent)'
                  : 'var(--rm-text)',
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Gamepad2 className="w-4 h-4" />
              All Games
            </span>
            <span className="text-xs rm-mono opacity-80">{totalLibraryRoms}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSection('collections');
              setSelectedPlatformId(null);
              setSelectedCollectionId(null);
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium cursor-pointer border-0 transition-colors"
            style={{
              backgroundColor:
                section === 'collections' || selectedCollectionId !== null
                  ? 'var(--rm-accent-soft)'
                  : 'transparent',
              color:
                section === 'collections' || selectedCollectionId !== null
                  ? 'var(--rm-accent)'
                  : 'var(--rm-text)',
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Layers className="w-4 h-4" />
              Collections
            </span>
            <span className="text-xs rm-mono opacity-80">{collections.length}</span>
          </button>
        </div>

        <div className="px-4 pt-2 pb-1.5 flex items-center justify-between">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--rm-text-subtle)' }}
          >
            Platforms ({platforms.length})
          </span>
          {loadingSidebar && (
            <Loader2 className="w-3 h-3 animate-spin" style={{ color: 'var(--rm-accent)' }} />
          )}
        </div>

        <nav className="flex-1 overflow-y-auto rm-scrollbar px-3 pb-3 space-y-0.5">
          {platforms.length === 0 && !loadingSidebar ? (
            <p className="text-xs px-2 py-2 m-0" style={{ color: 'var(--rm-text-subtle)' }}>
              No platforms returned by server.
            </p>
          ) : (
            platforms.map((platform) => {
              const active = section === 'games' && selectedPlatformId === platform.id;
              return (
                <button
                  key={platform.id}
                  type="button"
                  onClick={() => {
                    setSection('games');
                    setSelectedPlatformId(platform.id);
                    setSelectedCollectionId(null);
                    setOffset(0);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer border-0 transition-colors text-left"
                  style={{
                    backgroundColor: active ? 'var(--rm-accent-soft)' : 'transparent',
                    color: active ? 'var(--rm-accent)' : 'var(--rm-text-muted)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Cpu className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{getPlatformDisplayName(platform)}</span>
                  </span>
                  <span className="rm-mono shrink-0 opacity-80">{platform.rom_count}</span>
                </button>
              );
            })
          )}
        </nav>

        <div
          className="p-3 space-y-2"
          style={{
            borderTop: '1px solid var(--rm-border)',
            backgroundColor: 'var(--rm-surface-muted)',
          }}
        >
          <div className="flex items-start gap-2 min-w-0">
            <Server className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--rm-accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-medium truncate" title={connection.serverOrigin}>
                {connection.serverOrigin.replace(/^https?:\/\//u, '')}
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--rm-text-subtle)' }}>
                {connection.username || 'Connected'}
                {connection.serverVersion
                  ? ` · v${connection.serverVersion.replace(/^v/iu, '')}`
                  : ''}
              </div>
              {connection.sessionOnly && (
                <div className="text-[10px] truncate" style={{ color: 'var(--rm-amber)' }}>
                  Session-only (not saved to disk)
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSwitchingServer(true)}
              className="px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--rm-surface)',
                color: 'var(--rm-text)',
                border: '1px solid var(--rm-border-strong)',
              }}
            >
              Switch Server
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--rm-surface)',
                color: 'var(--rm-rose)',
                border: '1px solid var(--rm-border-strong)',
              }}
            >
              <LogOut className="w-3 h-3" />
              Disconnect
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 h-full flex flex-col">
        {/* Top Toolbar */}
        <header
          className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--rm-surface)',
            borderBottom: '1px solid var(--rm-border)',
          }}
        >
          <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[220px] max-w-md relative">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--rm-text-subtle)' }}
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search ROMs by title or filename…"
              aria-label="Search ROMs"
              className="rm-input w-full pl-9 pr-8 py-2 text-sm"
            />
            {(searchInput || appliedSearch) && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setOffset(0);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer border-0 bg-transparent"
                style={{ color: 'var(--rm-text-subtle)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          <div className="flex items-center gap-2">
            {section === 'games' && (
              <div
                className="inline-flex rounded-lg p-0.5"
                style={{
                  backgroundColor: 'var(--rm-surface-muted)',
                  border: '1px solid var(--rm-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  aria-label="Grid view"
                  className="p-1.5 rounded-md cursor-pointer border-0"
                  style={{
                    backgroundColor: layout === 'grid' ? 'var(--rm-surface)' : 'transparent',
                    color: layout === 'grid' ? 'var(--rm-accent)' : 'var(--rm-text-subtle)',
                  }}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('list')}
                  aria-label="List view"
                  className="p-1.5 rounded-md cursor-pointer border-0"
                  style={{
                    backgroundColor: layout === 'list' ? 'var(--rm-surface)' : 'transparent',
                    color: layout === 'list' ? 'var(--rm-accent)' : 'var(--rm-text-subtle)',
                  }}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                void loadSidebarData();
                if (section === 'games') {
                  void loadRomsPage();
                }
              }}
              aria-label="Refresh library"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--rm-surface-muted)',
                color: 'var(--rm-text)',
                border: '1px solid var(--rm-border)',
              }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingRoms || loadingSidebar ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => {
                setGuideFocusedRom(selectedRomDetail ?? selectedRom);
                setGuideInitialMode(selectedRom ? 'tips' : 'backlog');
                setGuideOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer border-0"
              style={{ backgroundColor: 'var(--rm-accent)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Retro Guide
            </button>
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 overflow-y-auto rm-scrollbar p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h1 className="text-lg font-semibold m-0">{activeFilterLabel}</h1>
              <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--rm-text-subtle)' }}>
                {section === 'collections'
                  ? `${collections.length} collection${collections.length === 1 ? '' : 's'} on your RomM server`
                  : `${totalRoms} matching game${totalRoms === 1 ? '' : 's'}`}
              </p>
            </div>

            {(selectedPlatformId !== null || selectedCollectionId !== null || appliedSearch) &&
              section === 'games' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlatformId(null);
                    setSelectedCollectionId(null);
                    setSearchInput('');
                    setAppliedSearch('');
                    setOffset(0);
                  }}
                  className="text-xs px-2.5 py-1 rounded-md cursor-pointer bg-transparent"
                  style={{
                    color: 'var(--rm-accent)',
                    border: '1px solid var(--rm-accent-border)',
                  }}
                >
                  Clear filters
                </button>
              )}
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 p-3.5 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--rm-rose-soft)',
                color: 'var(--rm-rose)',
                border: '1px solid color-mix(in srgb, var(--rm-rose) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {section === 'collections' ? (
            collections.length === 0 ? (
              <div
                className="rm-card p-10 text-center text-sm"
                style={{ color: 'var(--rm-text-subtle)' }}
              >
                <Layers className="w-8 h-8 mx-auto mb-2 opacity-60" />
                No collections found on your connected RomM server.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {collections.map((collection) => {
                  const coverUrl = client.resolveAssetUrl(
                    collection.path_cover_large ||
                      collection.path_cover_small ||
                      collection.path_covers_small?.[0],
                  );
                  const count =
                    typeof collection.rom_count === 'number'
                      ? collection.rom_count
                      : (collection.rom_ids?.length ?? 0);

                  return (
                    <button
                      key={collection.id}
                      type="button"
                      onClick={() => {
                        setSelectedCollectionId(collection.id);
                        setSelectedPlatformId(null);
                        setSection('games');
                        setOffset(0);
                      }}
                      className="rm-card rm-game-card text-left overflow-hidden cursor-pointer flex flex-col p-0"
                    >
                      <div
                        className="h-36 w-full flex items-center justify-center overflow-hidden"
                        style={{ backgroundColor: 'var(--rm-surface-muted)' }}
                      >
                        {coverUrl ? (
                          <img
                            src={coverUrl}
                            alt={`${collection.name} cover`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Layers className="w-9 h-9" style={{ color: 'var(--rm-text-subtle)' }} />
                        )}
                      </div>
                      <div className="p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold truncate">{collection.name}</span>
                          {collection.is_favorite && (
                            <span title="Favorite collection" aria-label="Favorite collection">
                              <Heart className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--rm-rose)' }} />
                            </span>
                          )}
                        </div>
                        {collection.description && (
                          <p
                            className="text-xs mt-1 mb-0 line-clamp-2"
                            style={{ color: 'var(--rm-text-muted)' }}
                          >
                            {collection.description}
                          </p>
                        )}
                        <div
                          className="mt-2.5 flex items-center justify-between text-[11px]"
                          style={{ color: 'var(--rm-text-subtle)' }}
                        >
                          <span className="rm-mono">
                            {count} game{count === 1 ? '' : 's'}
                          </span>
                          <span>
                            {collection.is_public ? 'Public' : 'Private'}
                            {collection.owner_username ? ` · ${collection.owner_username}` : ''}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : loadingRoms && roms.length === 0 ? (
            <div
              className="rm-card p-12 flex items-center justify-center gap-2 text-sm"
              style={{ color: 'var(--rm-text-subtle)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--rm-accent)' }} />
              Loading games from your RomM server…
            </div>
          ) : roms.length === 0 ? (
            <div
              className="rm-card p-12 text-center text-sm"
              style={{ color: 'var(--rm-text-subtle)' }}
            >
              <Gamepad2 className="w-8 h-8 mx-auto mb-2 opacity-60" />
              No ROMs matched your current filter on this RomM server.
            </div>
          ) : layout === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-4">
              {roms.map((rom) => {
                const title = getRomDisplayName(rom);
                const platform = getRomPlatformLabel(rom);
                const year = getRomReleaseYear(rom);
                const coverUrl = client.resolveAssetUrl(getRomCoverPath(rom, false));
                const genres = getRomGenres(rom).slice(0, 2);

                return (
                  <button
                    key={rom.id}
                    type="button"
                    onClick={() => void handleOpenRomDetail(rom)}
                    className="rm-card rm-game-card text-left overflow-hidden cursor-pointer flex flex-col p-0"
                  >
                    <div
                      className="aspect-[3/4] w-full flex items-center justify-center overflow-hidden"
                      style={{ backgroundColor: 'var(--rm-surface-muted)' }}
                    >
                      {coverUrl ? (
                        <img
                          src={coverUrl}
                          alt={`${title} box art`}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1.5 p-3 text-center">
                          <Gamepad2 className="w-7 h-7" style={{ color: 'var(--rm-text-subtle)' }} />
                          <span
                            className="text-[11px] font-medium line-clamp-2"
                            style={{ color: 'var(--rm-text-subtle)' }}
                          >
                            {platform}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col">
                      <div
                        className="text-xs font-semibold line-clamp-2 leading-snug"
                        title={title}
                      >
                        {title}
                      </div>
                      <div
                        className="mt-1 text-[11px] flex items-center justify-between gap-1"
                        style={{ color: 'var(--rm-text-subtle)' }}
                      >
                        <span className="truncate">{platform}</span>
                        {year && <span className="rm-mono shrink-0">{year}</span>}
                      </div>
                      {genres.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {genres.map((genre) => (
                            <span
                              key={genre}
                              className="text-[10px] px-1.5 py-0.5 rounded truncate max-w-full"
                              style={{
                                backgroundColor: 'var(--rm-surface-muted)',
                                color: 'var(--rm-text-muted)',
                              }}
                            >
                              {genre}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rm-card overflow-hidden">
              {roms.map((rom, idx) => {
                const title = getRomDisplayName(rom);
                const platform = getRomPlatformLabel(rom);
                const year = getRomReleaseYear(rom);
                const coverUrl = client.resolveAssetUrl(getRomCoverPath(rom, false));
                const genres = getRomGenres(rom).slice(0, 3);
                const regions = rom.regions?.slice(0, 2) ?? [];

                return (
                  <button
                    key={rom.id}
                    type="button"
                    onClick={() => void handleOpenRomDetail(rom)}
                    className="w-full flex items-center gap-3.5 px-4 py-3 text-left cursor-pointer border-0 bg-transparent transition-colors hover:bg-[var(--rm-surface-muted)]"
                    style={{
                      borderTop: idx === 0 ? 'none' : '1px solid var(--rm-border)',
                      color: 'var(--rm-text)',
                    }}
                  >
                    <div
                      className="w-10 h-14 rounded-md overflow-hidden shrink-0 flex items-center justify-center"
                      style={{ backgroundColor: 'var(--rm-surface-muted)' }}
                    >
                      {coverUrl ? (
                        <img src={coverUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Gamepad2 className="w-4 h-4" style={{ color: 'var(--rm-text-subtle)' }} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate">{title}</div>
                      <div
                        className="text-xs flex flex-wrap items-center gap-2 mt-0.5"
                        style={{ color: 'var(--rm-text-subtle)' }}
                      >
                        <span>{platform}</span>
                        {year && <span className="rm-mono">· {year}</span>}
                        {genres.length > 0 && <span>· {genres.join(', ')}</span>}
                        {regions.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            · <Globe className="w-3 h-3" /> {regions.join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div
                      className="text-xs rm-mono shrink-0 inline-flex items-center gap-1"
                      style={{ color: 'var(--rm-text-subtle)' }}
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      {formatFileSize(rom.fs_size_bytes)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {section === 'games' && totalPages > 1 && (
            <div className="mt-5 flex items-center justify-between gap-2 text-xs">
              <span style={{ color: 'var(--rm-text-subtle)' }}>
                Page {currentPage} of {totalPages} ({totalRoms} games)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset <= 0 || loadingRoms}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: 'var(--rm-surface)',
                    color: 'var(--rm-text)',
                    border: '1px solid var(--rm-border)',
                  }}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={offset + PAGE_LIMIT >= totalRoms || loadingRoms}
                  onClick={() => setOffset(offset + PAGE_LIMIT)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: 'var(--rm-surface)',
                    color: 'var(--rm-text)',
                    border: '1px solid var(--rm-border)',
                  }}
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      <GameDetailModal
        rom={selectedRom}
        detail={selectedRomDetail}
        loading={loadingRomDetail}
        error={romDetailError}
        client={client}
        onClose={() => {
          setSelectedRom(null);
          setSelectedRomDetail(null);
          setRomDetailError(null);
        }}
        onAskGuide={(romForGuide) => {
          setGuideFocusedRom(romForGuide);
          setGuideInitialMode('tips');
          setGuideOpen(true);
        }}
      />

      <RetroGuideDrawer
        key={`${connection.connectionId}:${guideSessionEpoch}`}
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        platforms={platforms}
        roms={roms}
        collections={collections}
        selectedRom={guideFocusedRom}
        activeFilterLabel={activeFilterLabel}
        initialMode={guideInitialMode}
      />
    </div>
  );
};
