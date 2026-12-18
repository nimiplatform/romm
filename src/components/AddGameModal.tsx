import { Plus, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { analyzeRomFile } from '../romm/checksum';
import { PLATFORM_META, PLAY_STATUS_META } from '../romm/config';
import { createGameEntry } from '../romm/library';
import {
  PLATFORMS,
  PLAY_STATUSES,
  ROM_REGIONS,
  type PlatformId,
  type PlayStatus,
  type RomGame,
  type RomRegion,
} from '../romm/types';

export interface AddGameModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSaveGame: (game: RomGame) => void;
}

export function AddGameModal({ open, onClose, onSaveGame }: AddGameModalProps) {
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<PlatformId>('snes');
  const [releaseYear, setReleaseYear] = useState('1995');
  const [developer, setDeveloper] = useState('');
  const [genresText, setGenresText] = useState('');
  const [region, setRegion] = useState<RomRegion>('USA');
  const [revision, setRevision] = useState('Rev 1.0');
  const [status, setStatus] = useState<PlayStatus>('backlog');
  const [fileName, setFileName] = useState('');
  const [fileSizeMb, setFileSizeMb] = useState('4.0');
  const [crc32, setCrc32] = useState('');
  const [sha256, setSha256] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileInspect = async (file: File) => {
    const result = await analyzeRomFile(file);
    setFileName(result.fileName);
    setFileSizeMb(Math.max(0.01, result.sizeBytes / (1024 * 1024)).toFixed(2));
    setCrc32(result.crc32);
    setSha256(result.sha256);
    if (result.inferredPlatform) {
      setPlatform(result.inferredPlatform);
    }
    if (!title.trim()) {
      const cleaned = result.fileName
        .replace(/\.[^.]+$/, '')
        .replace(/\([^)]*\)/g, '')
        .trim();
      if (cleaned) setTitle(cleaned);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const entry = createGameEntry({
      title,
      platform,
      releaseYear: Number.parseInt(releaseYear, 10) || undefined,
      developer,
      genres: genresText
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean),
      region,
      revision,
      status,
      fileName,
      fileSizeMb: Number.parseFloat(fileSizeMb) || 4.0,
      crc32,
      sha256,
      notes,
    });
    onSaveGame(entry);
    setTitle('');
    setDeveloper('');
    setGenresText('');
    setFileName('');
    setCrc32('');
    setSha256('');
    setNotes('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Catalog new retro ROM"
      data-testid="romm-add-game-modal"
      onClick={onClose}
    >
      <div
        className="romm-glass-panel max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--romm-border)] pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--romm-fg)]">Catalog Retro ROM</h2>
            <p className="text-xs text-[var(--romm-fg-muted)]">
              Enter details manually or inspect a local ROM file to pre-fill Web Crypto hashes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--romm-border)] bg-[var(--romm-surface)] text-[var(--romm-fg-secondary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-dashed border-[var(--romm-border-strong)] bg-[var(--romm-surface)] px-4 py-3 text-xs hover:bg-[var(--romm-surface-hover)]">
            <div className="flex items-center gap-2.5">
              <Upload className="h-4 w-4 text-[var(--romm-primary)]" />
              <span className="font-semibold text-[var(--romm-fg)]">
                Optional: Drop or select .rom file to hash CRC32 + SHA-256 locally
              </span>
            </div>
            <input
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileInspect(file);
                e.currentTarget.value = '';
              }}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="romm-add-title"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Title *
              </label>
              <input
                id="romm-add-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Terranigma"
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div>
              <label
                htmlFor="romm-add-platform"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Platform
              </label>
              <select
                id="romm-add-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PlatformId)}
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_META[p].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="romm-add-year"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Release Year
              </label>
              <input
                id="romm-add-year"
                type="number"
                min={1972}
                max={2030}
                value={releaseYear}
                onChange={(e) => setReleaseYear(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div>
              <label
                htmlFor="romm-add-developer"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Developer
              </label>
              <input
                id="romm-add-developer"
                type="text"
                value={developer}
                onChange={(e) => setDeveloper(e.target.value)}
                placeholder="e.g. Quintet"
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div>
              <label
                htmlFor="romm-add-genres"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Genres (comma-separated)
              </label>
              <input
                id="romm-add-genres"
                type="text"
                value={genresText}
                onChange={(e) => setGenresText(e.target.value)}
                placeholder="Action RPG, Adventure"
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div>
              <label
                htmlFor="romm-add-region"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Region
              </label>
              <select
                id="romm-add-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as RomRegion)}
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              >
                {ROM_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="romm-add-status"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Play Status
              </label>
              <select
                id="romm-add-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PlayStatus)}
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-panel-solid)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              >
                {PLAY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {PLAY_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="romm-add-revision"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Revision
              </label>
              <input
                id="romm-add-revision"
                type="text"
                value={revision}
                onChange={(e) => setRevision(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div>
              <label
                htmlFor="romm-add-crc"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                CRC32 (optional)
              </label>
              <input
                id="romm-add-crc"
                type="text"
                value={crc32}
                onChange={(e) => setCrc32(e.target.value)}
                placeholder="e.g. A1B2C3D4"
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 font-mono text-sm text-[var(--romm-fg)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="romm-add-notes"
                className="text-xs font-bold text-[var(--romm-fg-secondary)]"
              >
                Notes
              </label>
              <textarea
                id="romm-add-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional preservation or backlog notes…"
                className="mt-1 w-full rounded-xl border border-[var(--romm-border)] bg-[var(--romm-surface)] px-3 py-2 text-sm text-[var(--romm-fg)]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--romm-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--romm-border)] px-4 py-2 text-xs font-bold text-[var(--romm-fg-secondary)] hover:bg-[var(--romm-surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="romm-save-game-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--romm-primary-solid)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--romm-primary-hover)]"
            >
              <Plus className="h-4 w-4" />
              <span>Add to Vault</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
