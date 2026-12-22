import { describe, expect, it, vi } from 'vitest';
import {
  attachPassiveNimiLifecycle,
  registerActiveNimiOperation,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
  type PassiveNimiLifecycleState,
} from '@/nimi/runtime';

describe('RomM guide access', () => {
  function connected(connection: string, account = 'identity-1'): NimiAppSessionSnapshot {
    const scope = { viewKey: connection, signal: new AbortController().signal } as NimiAppScope;
    return {
      identity: { status: 'signed-in', user: null, viewKey: account, signal: new AbortController().signal },
      runtime: { status: 'connected', scope }, issue: null, busy: 'none', pendingRevocation: false,
      revoked: false, view: { viewKey: connection, scope }, webView: null,
    };
  }

  it('reads a Desktop snapshot at mount and stops an interrupted RomM guide operation without replay', () => {
    const initial = connected('connection-1');
    const shell = Object.assign(new EventTarget(), { snapshot: initial });
    const clear = vi.fn();
    const interrupted = vi.fn();
    const states: PassiveNimiLifecycleState[] = [];
    const binding = attachPassiveNimiLifecycle({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: clear,
      onTransientDisconnect: interrupted,
      onStateChange: next => states.push(next),
    });
    expect(states[states.length - 1]?.viewKey).toBe('connection-1');
    expect(clear).not.toHaveBeenCalled();
    const cancel = vi.fn();
    const unregister = registerActiveNimiOperation(cancel);
    const publish = (snapshot: NimiAppSessionSnapshot) => {
      shell.snapshot = snapshot;
      shell.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot } }));
    };
    publish({ ...initial, runtime: { status: 'recovering' }, view: null });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(interrupted).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    publish(connected('connection-2'));
    expect(states[states.length - 1]?.viewKey).toBe('connection-2');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
    publish(connected('connection-3', 'other-account'));
    expect(clear).toHaveBeenCalledTimes(1);
    const revoked: NimiAppSessionSnapshot = {
      ...initial, identity: { status: 'signed-out' }, runtime: { status: 'disconnected' },
      view: null, revoked: true, issue: null,
    };
    publish(revoked);
    publish({ ...revoked, runtime: { status: 'disconnected', reason: 'signed-out' }, pendingRevocation: true });
    expect(states[states.length - 1]?.revoked).toBe(true);
    expect(clear).toHaveBeenCalledTimes(2);
    publish({ ...revoked, revoked: false, runtime: { status: 'disconnected', reason: 'signed-out' } });
    expect(states[states.length - 1]?.revoked).toBe(false);
    expect(clear).toHaveBeenCalledTimes(3);
    unregister();
    binding();
    publish(revoked);
    expect(clear).toHaveBeenCalledTimes(3);
  });

  it('handles a revoked first mount and uses the admitted key across a retained connection change', () => {
    const initial = connected('connection-a');
    const shell = Object.assign(new EventTarget(), {
      snapshot: { ...initial, revoked: true, view: null } as NimiAppSessionSnapshot,
    });
    const clear = vi.fn();
    const states: PassiveNimiLifecycleState[] = [];
    const binding = attachPassiveNimiLifecycle({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: clear,
      onStateChange: next => states.push(next),
    });
    expect(states[states.length - 1]?.revoked).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
    for (const candidate of [initial, null, connected('connection-b')]) {
      const view = { viewKey: 'workspace', scope: candidate?.view?.scope ?? null };
      shell.snapshot = {
        ...initial, runtime: candidate?.runtime ?? { status: 'recovering' }, view, webView: view,
      };
      shell.dispatchEvent(new Event('nimi:scope-change'));
      shell.dispatchEvent(new Event('nimi:state-change'));
      expect(states[states.length - 1]?.viewKey).toBe('workspace');
      expect(states[states.length - 1]?.revoked).toBe(false);
    }
    expect(clear).toHaveBeenCalledTimes(1);
    binding();
  });

});
