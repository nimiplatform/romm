import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Gamepad2,
  Layers,
  Loader2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  getRomDisplayName,
  type RommCollection,
  type RommDetailedRom,
  type RommPlatform,
  type RommRom,
} from '@/api/romm-client';
import {
  DEFAULT_RETRO_GUIDE_PROMPTS,
  runRetroGuide,
  type RetroGuideMode,
} from '@/nimi/retro-guide';

interface RetroGuideDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly platforms: readonly RommPlatform[];
  readonly roms: readonly RommRom[];
  readonly collections: readonly RommCollection[];
  readonly selectedRom: RommRom | RommDetailedRom | null;
  readonly activeFilterLabel: string;
  readonly initialMode?: RetroGuideMode;
}

const MODE_TABS: readonly {
  readonly id: RetroGuideMode;
  readonly label: string;
  readonly icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'backlog', label: 'What to Play', icon: Compass },
  { id: 'tips', label: 'Tips & Controls', icon: Gamepad2 },
  { id: 'curation', label: 'Collections', icon: Layers },
];

export const RetroGuideDrawer: React.FC<RetroGuideDrawerProps> = ({
  open,
  onClose,
  platforms,
  roms,
  collections,
  selectedRom,
  activeFilterLabel,
  initialMode,
}) => {
  const [mode, setMode] = useState<RetroGuideMode>(initialMode ?? 'backlog');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && initialMode) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (outputRef.current && running) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output, running]);

  if (!open) {
    return null;
  }

  const hasLibraryData = platforms.length > 0 || roms.length > 0 || Boolean(selectedRom);

  const handleGenerate = async () => {
    if (running) return;
    setError(null);
    setOutput('');
    setCopied(false);

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);

    try {
      const outcome = await runRetroGuide({
        mode,
        platforms,
        roms,
        collections,
        selectedRom,
        activeFilterLabel,
        userPrompt: prompt,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          setOutput(accumulated);
        },
      });

      if (outcome.status === 'completed') {
        setOutput(outcome.text);
      } else if (outcome.status === 'failed') {
        setError(outcome.message);
      } else if (outcome.status === 'cancelled' && outcome.partialText) {
        setOutput(outcome.partialText);
      }
      // On 'connection-required', <nimi-shell> opens contextual Nimi Center guidance.
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleCopy = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write unavailable.
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'rgba(10, 8, 20, 0.45)' }}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label="Retro Guide Copilot"
        className="w-full max-w-md h-full flex flex-col p-5 shadow-2xl overflow-y-auto rm-scrollbar"
        style={{
          backgroundColor: 'var(--rm-surface)',
          borderLeft: '1px solid var(--rm-border)',
          color: 'var(--rm-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5" style={{ color: 'var(--rm-accent)' }} />
            <div>
              <h2 className="text-base font-semibold m-0">Retro Guide Copilot</h2>
              <p className="text-xs m-0" style={{ color: 'var(--rm-text-subtle)' }}>
                Grounded in your live RomM library · Alt+R
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Retro Guide Copilot"
            className="p-1.5 rounded-lg cursor-pointer border-0 bg-transparent"
            style={{ color: 'var(--rm-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex items-start gap-2 px-3 py-2 rounded-lg text-xs mb-4"
          style={{
            backgroundColor: 'var(--rm-surface-muted)',
            color: 'var(--rm-text-muted)',
            border: '1px solid var(--rm-border)',
          }}
        >
          <Gamepad2 className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--rm-accent)' }} />
          <span>
            {selectedRom ? (
              <>
                Focused on <strong>{getRomDisplayName(selectedRom)}</strong> ·{' '}
              </>
            ) : null}
            <strong>{Math.min(roms.length, 24)}</strong> loaded ROM{roms.length === 1 ? '' : 's'} ·{' '}
            <strong>{platforms.length}</strong> platform{platforms.length === 1 ? '' : 's'} ·{' '}
            <strong>{collections.length}</strong> collection{collections.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                disabled={running}
                className="flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--rm-accent-soft)' : 'var(--rm-surface-muted)',
                  color: active ? 'var(--rm-accent)' : 'var(--rm-text-muted)',
                  border: active
                    ? '1px solid var(--rm-accent-border)'
                    : '1px solid var(--rm-border)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <label
          htmlFor="retro-guide-prompt"
          className="text-xs font-medium mb-1.5"
          style={{ color: 'var(--rm-text-muted)' }}
        >
          Question (optional — leave blank for default {MODE_TABS.find((t) => t.id === mode)?.label})
        </label>
        <textarea
          id="retro-guide-prompt"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={DEFAULT_RETRO_GUIDE_PROMPTS[mode]}
          disabled={running}
          className="rm-input w-full p-3 text-sm resize-none mb-3"
        />

        <div className="flex items-center gap-2 mb-4">
          {!running ? (
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!hasLibraryData}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--rm-accent)' }}
            >
              <Sparkles className="w-4 h-4" />
              Ask Retro Guide
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCancel}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--rm-rose-soft)',
                color: 'var(--rm-rose)',
                border: '1px solid color-mix(in srgb, var(--rm-rose) 35%, transparent)',
              }}
            >
              <Square className="w-3.5 h-3.5" />
              Stop Generation
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 p-3 rounded-lg text-xs"
            style={{
              backgroundColor: 'var(--rm-rose-soft)',
              color: 'var(--rm-rose)',
              border: '1px solid color-mix(in srgb, var(--rm-rose) 35%, transparent)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-medium" style={{ color: 'var(--rm-text-muted)' }}>
            {running ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Consulting Retro Guide…
              </span>
            ) : (
              'Retro Guide Output (AI-generated text)'
            )}
          </span>
          {output.trim() && !running && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded cursor-pointer bg-transparent"
              style={{
                color: 'var(--rm-text-muted)',
                border: '1px solid var(--rm-border)',
              }}
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        <div
          ref={outputRef}
          className="rounded-lg p-3.5 text-sm leading-relaxed whitespace-pre-wrap rm-scrollbar"
          style={{
            flexShrink: 0,
            maxHeight: '280px',
            overflowY: 'auto',
            backgroundColor: 'var(--rm-surface-muted)',
            border: '1px solid var(--rm-border)',
            color: output ? 'var(--rm-text)' : 'var(--rm-text-subtle)',
            minHeight: '140px',
          }}
        >
          {output ||
            (!hasLibraryData
              ? 'Load platforms or ROMs from your connected RomM server first, then ask Retro Guide Copilot.'
              : 'Click "Ask Retro Guide" for grounded backlog picks, spoiler-free gameplay tips & control reminders, or collection curation advice.')}
        </div>
      </aside>
    </div>
  );
};
