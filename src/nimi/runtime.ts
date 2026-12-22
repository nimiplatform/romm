import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeBlockedResult,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiScopeChangeReason,
  type NimiShellElement,
} from '@nimiplatform/app-shell';

export {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
};
export type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeBlockedResult,
  NimiRequireRuntimeOptions,
  NimiRequireRuntimeResult,
  NimiScopeChangeReason,
  NimiShellElement,
};

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

const activeCancelHandlers = new Set<() => void>();

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort during disconnect or teardown.
    }
  }
  return handlers.length;
}

export interface PassiveNimiLifecycleState {
  readonly viewKey: string | null;
  readonly revoked: boolean;
  readonly connected: boolean;
}

export interface PassiveNimiLifecycleCallbacks {
  readonly onAbortInFlightWork?: () => void;
  readonly onTransientDisconnect?: () => void;
  readonly onAccountSessionCleared?: () => void;
  readonly onRevoked?: (reasonCode?: string) => void;
  readonly onSignedOut?: () => void;
  readonly onStateChange?: (state: PassiveNimiLifecycleState) => void;
  readonly shell?: NimiShellElement | null;
}

/** Subscribe without opening Nimi Center or replaying work on reconnect. */
export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let previous: NimiAppSessionSnapshot | undefined;

  const update = (snapshot: NimiAppSessionSnapshot) => {
    const { identity, revoked, view, runtime } = snapshot;
    const scope = revoked ? null : view?.scope ?? null;
    const viewKey = revoked ? null : view?.viewKey ?? null;
    const beforeScope = previous?.view?.scope ?? null;
    const beforeKey = previous?.view?.viewKey ?? null;
    const signedOut = identity.status === 'signed-out';
    const changedIdentity = previous?.identity.status === 'signed-in'
      && identity.status === 'signed-in' && previous.identity.viewKey !== identity.viewKey;
    const manual = runtime.status === 'disconnected' && runtime.reason === 'manual-disconnect';
    const wasManual = previous?.runtime.status === 'disconnected' && previous.runtime.reason === 'manual-disconnect';
    if (previous && previous.revoked === revoked && previous.identity.status === identity.status
        && !changedIdentity && beforeScope === scope && beforeKey === viewKey && manual === wasManual) return;

    const newlyRevoked = revoked && !previous?.revoked;
    const signedOutNow = !revoked && signedOut && previous
      && (previous.identity.status !== 'signed-out' || previous.revoked);
    const replacedView = beforeKey !== null && viewKey !== null && beforeKey !== viewKey;
    const clear = newlyRevoked || signedOutNow || changedIdentity || replacedView || (manual && !wasManual && previous);
    const dropped = beforeScope !== null && scope !== beforeScope;
    previous = snapshot;
    if (dropped || clear) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
    }
    if (clear) {
      callbacks.onAccountSessionCleared?.();
    } else if (dropped && !scope) {
      callbacks.onTransientDisconnect?.();
    }
    if (newlyRevoked) callbacks.onRevoked?.(snapshot.issue?.reasonCode);
    if (signedOutNow) callbacks.onSignedOut?.();
    callbacks.onStateChange?.({ viewKey, revoked, connected: Boolean(scope) });
  };

  const bind = (shell: NimiShellElement) => {
    if (signal.aborted) return;
    const sync = () => update(shell.snapshot);
    shell.addEventListener('nimi:ready', sync, { signal });
    shell.addEventListener('nimi:state-change', sync, { signal });
    if (shell.snapshot) sync();
  };
  const shell = callbacks.shell ?? getNimiShell();
  if (shell) bind(shell);
  else if (typeof document !== 'undefined') {
    void waitForNimiShell({ signal, timeoutMs: 8_000 }).then(bind, () => undefined);
  }
  return () => controller.abort();
}
