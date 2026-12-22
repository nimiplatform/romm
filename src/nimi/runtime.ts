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

/**
 * Canonical revocation reason codes emitted by `@nimiplatform/app-shell@0.27.0`.
 */
export const NIMI_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export function isNimiRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return typeof reasonCode === 'string' && NIMI_REVOCATION_REASON_CODES.has(reasonCode);
}

export function isNimiSnapshotRevoked(
  snapshot: NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  return (
    snapshot.pendingRevocation === true ||
    isNimiRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

/**
 * Unified `viewKey` precedence for `@nimiplatform/app-shell@0.27.0`:
 * `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`.
 * Consistent across `nimi:scope-change` and same-tick `nimi:state-change` when
 * Desktop `snapshot.webView === null`.
 */
export function resolveNimiViewKey(options: {
  readonly detailViewKey?: string | null;
  readonly snapshot?: NimiAppSessionSnapshot | null;
  readonly scope?: Pick<NimiAppScope, 'viewKey'> | null;
}): string | null {
  return (
    options.detailViewKey ??
    options.snapshot?.webView?.viewKey ??
    options.scope?.viewKey ??
    null
  );
}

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

/**
 * Passively attaches `@nimiplatform/app-shell@0.27.0` lifecycle listeners to
 * the sibling `<nimi-shell>`.
 * - NEVER invokes `requireNimiRuntime` on startup.
 * - Uses unified `viewKey` precedence (`ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`).
 * - Enforces revocation-first (`snapshot.pendingRevocation` + all 6 canonical `REVOCATION_REASON_CODES`).
 * - Clears revocation latch and private Nimi state on explicit `signed-out`.
 * - Keeps Desktop (`webView === null`) state consistent across `nimi:scope-change`
 *   and same-tick `nimi:state-change`.
 * - Retains the user's connected RomM server library across transient Nimi disconnects,
 *   only aborting in-flight Retro Guide turns.
 */
export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;
  let currentViewKey: string | null = null;
  let revokedLatch = false;
  let connected = false;
  let accountClearedForSession = true;
  let alreadySignedOut = false;
  let lastNotifiedState: PassiveNimiLifecycleState | null = null;

  const emitStateIfChanged = () => {
    const next: PassiveNimiLifecycleState = {
      viewKey: currentViewKey,
      revoked: revokedLatch,
      connected,
    };
    if (
      lastNotifiedState &&
      lastNotifiedState.viewKey === next.viewKey &&
      lastNotifiedState.revoked === next.revoked &&
      lastNotifiedState.connected === next.connected
    ) {
      return;
    }
    lastNotifiedState = next;
    callbacks.onStateChange?.(next);
  };

  const abortInFlight = () => {
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
  };

  const applyRevocation = (reasonCode?: string) => {
    const wasRevoked = revokedLatch;
    revokedLatch = true;
    alreadySignedOut = false;
    connected = false;
    currentViewKey = null;
    abortInFlight();
    if (!accountClearedForSession || !wasRevoked) {
      accountClearedForSession = true;
      callbacks.onAccountSessionCleared?.();
    }
    if (!wasRevoked) {
      callbacks.onRevoked?.(reasonCode);
    }
    emitStateIfChanged();
  };

  const applyExplicitSignedOut = (options: { readonly initial?: boolean } = {}) => {
    const wasRevoked = revokedLatch;
    const shouldNotify =
      !options.initial &&
      (wasRevoked ||
        connected ||
        currentViewKey !== null ||
        !accountClearedForSession ||
        !alreadySignedOut);
    revokedLatch = false;
    alreadySignedOut = true;
    connected = false;
    currentViewKey = null;
    accountClearedForSession = true;
    if (!options.initial) {
      abortInFlight();
    }
    if (shouldNotify) {
      callbacks.onAccountSessionCleared?.();
      callbacks.onSignedOut?.();
    }
    emitStateIfChanged();
  };

  const applyConnected = (nextViewKey: string | null) => {
    if (currentViewKey !== null && nextViewKey !== currentViewKey) {
      abortInFlight();
    }
    revokedLatch = false;
    alreadySignedOut = false;
    connected = true;
    accountClearedForSession = false;
    currentViewKey = nextViewKey;
    emitStateIfChanged();
  };

  const isExplicitSignedOutSnapshot = (
    snapshot: NimiAppSessionSnapshot | null | undefined,
  ): boolean =>
    Boolean(
      snapshot &&
        (snapshot.runtime.status === 'disconnected' || snapshot.runtime.status === 'unavailable') &&
        snapshot.runtime.reason === 'signed-out',
    );

  const applySnapshot = (
    snapshot: NimiAppSessionSnapshot | null | undefined,
    options: { readonly initial?: boolean } = {},
  ) => {
    if (!snapshot) {
      return;
    }

    // Revocation-first: pendingRevocation or any canonical revocation reasonCode
    // overrides signed-out, recovering, or stale connected fields.
    if (isNimiSnapshotRevoked(snapshot)) {
      applyRevocation(snapshot.issue?.reasonCode);
      return;
    }

    // Explicit signed-out (`runtime.reason === 'signed-out'`) clears revocation latch and private account state.
    if (isExplicitSignedOutSnapshot(snapshot)) {
      applyExplicitSignedOut(options);
      return;
    }

    // Non-explicit `identity: signed-out` (e.g. same-tick unexpected sign-out after `nimi:revoked`)
    // MUST preserve an active `revokedLatch` while ensuring private state stays torn down.
    if (snapshot.identity.status === 'signed-out') {
      if (revokedLatch) {
        if (!options.initial && connected) {
          abortInFlight();
        }
        connected = false;
        currentViewKey = null;
        emitStateIfChanged();
        return;
      }
      applyExplicitSignedOut(options);
      return;
    }

    const snapshotScope =
      snapshot.runtime.status === 'connected'
        ? snapshot.runtime.scope
        : (snapshot.webView?.scope ?? null);
    const nextViewKey = resolveNimiViewKey({
      snapshot,
      scope: snapshotScope,
    });

    if (snapshot.identity.status === 'signed-in' && snapshot.runtime.status === 'connected') {
      applyConnected(nextViewKey);
      return;
    }

    if (revokedLatch) {
      connected = false;
      currentViewKey = null;
      emitStateIfChanged();
      return;
    }

    if (
      snapshot.runtime.status === 'disconnected' &&
      snapshot.runtime.reason === 'manual-disconnect'
    ) {
      const wasConnected = connected;
      connected = false;
      alreadySignedOut = false;
      currentViewKey = nextViewKey;
      if (wasConnected && !options.initial) {
        abortInFlight();
      }
      if (!options.initial && !accountClearedForSession) {
        accountClearedForSession = true;
        callbacks.onAccountSessionCleared?.();
      }
      emitStateIfChanged();
      return;
    }

    const wasConnected = connected;
    connected = false;
    alreadySignedOut = false;
    currentViewKey = nextViewKey;
    if (wasConnected && !options.initial) {
      abortInFlight();
      callbacks.onTransientDisconnect?.();
    }
    emitStateIfChanged();
  };

  const onScopeChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        readonly scope?: NimiAppScope | null;
        readonly viewKey?: string | null;
        readonly retained?: boolean;
        readonly reason?: NimiScopeChangeReason;
      }>
    ).detail;
    const snapshot = boundShell?.snapshot ?? null;

    // Revocation-first
    if (detail?.reason === 'revoked' || isNimiSnapshotRevoked(snapshot)) {
      applyRevocation(snapshot?.issue?.reasonCode);
      return;
    }

    // Explicit signed-out clears latch and private state (guarding against clearing active latch
    // when snapshot does not confirm `runtime.reason === 'signed-out'`).
    if (
      isExplicitSignedOutSnapshot(snapshot) ||
      (detail?.reason === 'signed-out' && (!snapshot || !revokedLatch))
    ) {
      applyExplicitSignedOut();
      return;
    }

    const scope = detail?.scope ?? null;
    const nextViewKey = resolveNimiViewKey({
      detailViewKey: detail?.viewKey,
      snapshot,
      scope,
    });

    if (scope !== null) {
      applyConnected(nextViewKey);
      return;
    }

    const wasConnected = connected;
    const previousViewKey = currentViewKey;
    connected = false;
    currentViewKey = nextViewKey;
    abortInFlight();

    if (revokedLatch) {
      currentViewKey = null;
      emitStateIfChanged();
      return;
    }

    if (detail?.reason === 'manual-disconnect' && detail.retained === false) {
      if (!accountClearedForSession) {
        accountClearedForSession = true;
        callbacks.onAccountSessionCleared?.();
      }
    } else if (wasConnected || previousViewKey !== nextViewKey) {
      callbacks.onTransientDisconnect?.();
    }
    emitStateIfChanged();
  };

  const onStateChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        readonly snapshot?: NimiAppSessionSnapshot;
      }>
    ).detail;
    applySnapshot(detail?.snapshot ?? boundShell?.snapshot ?? null);
  };

  const onDisconnected = (event: Event) => {
    const detail = (
      event as CustomEvent<{ readonly retained?: boolean; readonly manual?: boolean }>
    ).detail;
    const snapshot = boundShell?.snapshot ?? null;

    if (isNimiSnapshotRevoked(snapshot)) {
      applyRevocation(snapshot?.issue?.reasonCode);
      return;
    }

    const wasConnected = connected;
    connected = false;
    abortInFlight();

    if (revokedLatch) {
      currentViewKey = null;
      emitStateIfChanged();
      return;
    }

    if (detail?.retained === false && detail?.manual === true) {
      currentViewKey = null;
      if (!accountClearedForSession) {
        accountClearedForSession = true;
        callbacks.onAccountSessionCleared?.();
      }
    } else {
      currentViewKey = resolveNimiViewKey({
        snapshot,
        scope: null,
      });
      if (wasConnected || detail?.manual === false) {
        callbacks.onTransientDisconnect?.();
      }
    }
    emitStateIfChanged();
  };

  const onRevoked = (event: Event) => {
    const detail = (
      event as CustomEvent<{ readonly reasonCode?: string }>
    ).detail;
    applyRevocation(detail?.reasonCode ?? boundShell?.snapshot?.issue?.reasonCode);
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    // Passively sync initial snapshot state without invoking requireNimiRuntime.
    if (shell.snapshot) {
      applySnapshot(shell.snapshot, { initial: true });
    } else if (shell.scope) {
      applyConnected(resolveNimiViewKey({ scope: shell.scope }));
    }
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:state-change', onStateChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
  };

  const immediate = callbacks.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 8_000 })
      .then((shell) => bind(shell))
      .catch(() => {
        // Standalone offline or unit-test environment without custom element upgrade.
      });
  }

  return () => {
    disposed = true;
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:state-change', onStateChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
