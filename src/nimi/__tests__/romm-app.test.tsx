import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { loadRomMState } from '../../romm/portability';
import { setRequireRuntimeOverride } from '../runtime';

function createStreamingScope(textPayload: string, failCode?: string): NimiAppScope {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    viewKey: 'test-romm-view',
    features: {} as NimiAppScope['features'],
    client: {
      ai: {
        text: {
          streamTurn: vi.fn().mockImplementation(async () => {
            async function* gen() {
              if (textPayload) {
                yield { type: 'delta', text: textPayload };
              }
              if (failCode) {
                yield { type: 'failed', reasonCode: failCode, actionHint: 'Configure model slot' };
              } else {
                yield { type: 'completed' };
              }
            }
            const iter = gen();
            return Object.assign(iter, {
              cancel: vi.fn().mockResolvedValue(undefined),
            });
          }),
        },
      },
    } as unknown as NimiAppScope['client'],
  };
}

describe('RomM Nimi App UI, AI Historian & Lifecycle Contract', () => {
  it('renders guest-preview museum with 16 classic ROMs and mounts nimi-model-pill ONLY inside AI drawer', () => {
    const { container } = render(<App />);

    expect(screen.getByTestId('romm-nav-library')).toBeInTheDocument();
    expect(screen.getByTestId('romm-nav-collections')).toBeInTheDocument();
    expect(screen.getByTestId('romm-nav-stats')).toBeInTheDocument();
    expect(screen.getByTestId('romm-game-count')).toHaveTextContent('16');
    expect(screen.getByTestId('romm-open-ai-btn')).toBeInTheDocument();

    // Non-intrusive rule: zero <nimi-model-pill> outside the on-demand AI drawer
    expect(container.querySelector('nimi-model-pill')).toBeNull();

    // Navigate to Collections and Analytics
    fireEvent.click(screen.getByTestId('romm-nav-collections'));
    expect(screen.getByTestId('romm-collections-view')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: '16-Bit & Golden Era JRPG Classics' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('romm-nav-stats'));
    expect(screen.getByTestId('romm-stats-view')).toBeInTheDocument();
    expect(screen.getByTestId('romm-platform-chart')).toBeInTheDocument();
    expect(screen.getByTestId('romm-status-chart')).toBeInTheDocument();
  });

  it('opens AI Retro Historian drawer, mounts retro_historian pill, curates 3 picks, and adds pick to library in 1 click', async () => {
    const mockRecommendations = JSON.stringify({
      curatorNote: 'A reverence for handcrafted 16-bit and 32-bit epics defines your vault.',
      picks: [
        {
          title: 'Terranigma',
          platform: 'snes',
          releaseYear: 1995,
          developer: 'Quintet',
          genres: ['Action RPG', 'Adventure'],
          region: 'EUR',
          historicalPitch: 'Quintet’s luminous SNES swan song blending combat and world rebirth.',
        },
        {
          title: 'Shining Force III',
          platform: 'saturn',
          releaseYear: 1997,
          developer: 'Camelot',
          genres: ['Tactical RPG'],
          region: 'USA',
          historicalPitch: 'Ambitious Sega Saturn tactical saga with three interwoven perspectives.',
        },
        {
          title: 'Garou: Mark of the Wolves',
          platform: 'arcade',
          releaseYear: 1999,
          developer: 'SNK',
          genres: ['Fighting', 'Arcade'],
          region: 'World',
          historicalPitch: 'Neo Geo pixel-art fighting masterpiece alongside Metal Slug 3.',
        },
      ],
    });

    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: createStreamingScope(mockRecommendations),
    }));

    render(<App />);

    fireEvent.click(screen.getByTestId('romm-open-ai-btn'));
    const drawer = screen.getByTestId('romm-ai-drawer');
    expect(drawer).toBeInTheDocument();

    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('retro_historian');

    fireEvent.click(screen.getByTestId('romm-ai-recommend-btn'));

    const addButtons = await screen.findAllByTestId('romm-ai-add-btn');
    expect(addButtons).toHaveLength(3);

    fireEvent.click(addButtons[0]);

    expect(screen.getByTestId('romm-game-count')).toHaveTextContent('17');
    const persisted = loadRomMState();
    const added = persisted.games.find((g) => g.title === 'Terranigma');
    expect(added).toBeDefined();
    expect(added?.platform).toBe('snes');
    expect(added?.status).toBe('backlog');
  });

  it('displays romm-ai-error cleanly when AI Retro Historian stream fails', async () => {
    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: createStreamingScope('', 'RUNTIME_UNAVAILABLE'),
    }));

    render(<App />);
    fireEvent.click(screen.getByTestId('romm-open-ai-btn'));
    fireEvent.click(screen.getByTestId('romm-ai-recommend-btn'));

    const errBanner = await screen.findByTestId('romm-ai-error');
    expect(errBanner).toHaveTextContent('RUNTIME_UNAVAILABLE');
  });

  it('opens Game Detail vault and computes real SHA-256 & CRC32 for a dropped .rom file', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Chrono Trigger' }));
    expect(screen.getByTestId('romm-game-detail-modal')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('romm-detail-tab-analyzer'));
    const input = screen.getByTestId('romm-checksum-file-input') as HTMLInputElement;

    const fakeRom = new File(['abc'], 'Chrono Trigger (USA).sfc', {
      type: 'application/octet-stream',
    });
    fireEvent.change(input, { target: { files: [fakeRom] } });

    const resultBox = await screen.findByTestId('romm-checksum-result');
    expect(resultBox).toHaveTextContent('352441C2');
    expect(resultBox).toHaveTextContent(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('retains local library, added ROMs, and collections intact on transient nimi:scope-change disconnect', async () => {
    const fakeShell = document.createElement('nimi-shell') as NimiShellElement;
    document.body.appendChild(fakeShell);

    try {
      render(<App />);

      expect(screen.getByTestId('romm-game-count')).toHaveTextContent('16');
      expect(screen.getByRole('button', { name: 'Chrono Trigger' })).toBeInTheDocument();

      // Add a new local ROM before transient disconnect
      fireEvent.click(screen.getByTestId('romm-add-game-btn'));
      fireEvent.change(screen.getByLabelText(/Title \*/i), {
        target: { value: 'Secret of Mana' },
      });
      fireEvent.click(screen.getByTestId('romm-save-game-btn'));
      expect(screen.getByTestId('romm-game-count')).toHaveTextContent('17');

      // Dispatch transient disconnect (`scope: null, retained: true`)
      act(() => {
        fakeShell.dispatchEvent(
          new CustomEvent('nimi:scope-change', {
            detail: {
              scope: null,
              viewKey: 'transient-romm-view',
              retained: true,
              reason: 'transient-disconnect',
            },
          }),
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId('romm-game-count')).toHaveTextContent('17');
      });
      expect(screen.getByRole('button', { name: 'Secret of Mana' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Chrono Trigger' })).toBeInTheDocument();
      expect(loadRomMState().games).toHaveLength(17);
      expect(loadRomMState().collections).toHaveLength(3);
    } finally {
      fakeShell.remove();
    }
  });
});
