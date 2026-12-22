import { describe, expect, it } from 'vitest';
import {
  attachPassiveNimiLifecycle,
  isNimiRevocationReasonCode,
  isNimiSnapshotRevoked,
  NIMI_REVOCATION_REASON_CODES,
  registerActiveNimiOperation,
  resolveNimiViewKey,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
  type PassiveNimiLifecycleState,
} from '@/nimi/runtime';

const CANONICAL_REVOCATION_CODES = [
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
] as const;

function createFakeScope(viewKey: string): NimiAppScope {
  const controller = new AbortController();
  return {
    client: {} as NimiAppScope['client'],
    features: {} as NimiAppScope['features'],
    signal: controller.signal,
    viewKey,
  };
}

function createDesktopSnapshot(options: {
  readonly identityStatus?: 'checking' | 'signed-out' | 'unavailable' | 'signed-in';
  readonly runtimeStatus?: 'disconnected' | 'unavailable' | 'recovering' | 'connecting' | 'connected';
  readonly runtimeReason?: 'manual-disconnect' | 'signed-out';
  readonly scope?: NimiAppScope | null;
  readonly pendingRevocation?: boolean;
  readonly issueReasonCode?: string;
  readonly webView?: NimiAppSessionSnapshot['webView'];
}): NimiAppSessionSnapshot {
  const identityStatus = options.identityStatus ?? 'signed-in';
  const runtimeStatus = options.runtimeStatus ?? 'disconnected';
  const scope = options.scope ?? null;

  const identity: NimiAppSessionSnapshot['identity'] =
    identityStatus === 'signed-in'
      ? {
          status: 'signed-in',
          user: { displayName: 'Retro Player', accountId: 'acct-1' },
          viewKey: 'identity-1',
          signal: new AbortController().signal,
        }
      : { status: identityStatus };

  const runtime: NimiAppSessionSnapshot['runtime'] =
    runtimeStatus === 'connected' && scope
      ? { status: 'connected', scope }
      : runtimeStatus === 'recovering'
        ? { status: 'recovering' }
        : runtimeStatus === 'connecting'
          ? { status: 'connecting' }
          : {
              status: runtimeStatus === 'unavailable' ? 'unavailable' : 'disconnected',
              ...(options.runtimeReason ? { reason: options.runtimeReason } : {}),
            };

  return {
    identity,
    runtime,
    busy: 'none',
    issue: options.issueReasonCode
      ? {
          area: 'runtime',
          message: options.issueReasonCode,
          reasonCode: options.issueReasonCode,
        }
      : null,
    pendingRevocation: options.pendingRevocation ?? false,
    webView: options.webView ?? null,
  };
}

class FakeNimiShell extends EventTarget {
  snapshot: NimiAppSessionSnapshot;
  scope: NimiAppScope | null = null;

  constructor(initialSnapshot: NimiAppSessionSnapshot) {
    super();
    this.snapshot = initialSnapshot;
  }

  emitScopeChange(detail: {
    readonly scope: NimiAppScope | null;
    readonly viewKey: string | null;
    readonly retained: boolean;
    readonly reason:
      | 'connected'
      | 'transient-disconnect'
      | 'manual-disconnect'
      | 'signed-out'
      | 'revoked'
      | 'session-changed';
  }): void {
    this.scope = detail.scope;
    this.dispatchEvent(new CustomEvent('nimi:scope-change', { detail }));
  }

  emitStateChange(snapshot: NimiAppSessionSnapshot): void {
    this.snapshot = snapshot;
    this.scope =
      snapshot.runtime.status === 'connected'
        ? snapshot.runtime.scope
        : (snapshot.webView?.scope ?? null);
    this.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot } }));
  }

  emitDisconnected(detail: { readonly manual: boolean; readonly retained: boolean }): void {
    this.dispatchEvent(new CustomEvent('nimi:disconnected', { detail }));
  }

  emitRevoked(detail: { readonly reasonCode?: string }): void {
    this.dispatchEvent(new CustomEvent('nimi:revoked', { detail }));
  }
}

describe('RomM passive Nimi shell lifecycle (@nimiplatform/app-shell@0.27.0)', () => {
  it('enforces unified viewKey precedence (ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null)', () => {
    const scope = createFakeScope('connection-1');
    const webSnapshot = createDesktopSnapshot({
      runtimeStatus: 'connected',
      scope,
      webView: { viewKey: 'web-1-1', scope },
    });
    const desktopSnapshot = createDesktopSnapshot({
      runtimeStatus: 'connected',
      scope,
      webView: null,
    });

    expect(
      resolveNimiViewKey({
        detailViewKey: 'detail-key',
        snapshot: webSnapshot,
        scope,
      }),
    ).toBe('detail-key');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        snapshot: webSnapshot,
        scope,
      }),
    ).toBe('web-1-1');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        snapshot: desktopSnapshot,
        scope,
      }),
    ).toBe('connection-1');

    expect(
      resolveNimiViewKey({
        detailViewKey: null,
        snapshot: createDesktopSnapshot({ runtimeStatus: 'disconnected', webView: null }),
        scope: null,
      }),
    ).toBeNull();
  });

  it('recognizes snapshot.pendingRevocation and all 6 canonical app-shell@0.27.0 REVOCATION_REASON_CODES with revocation-first precedence', () => {
    expect(NIMI_REVOCATION_REASON_CODES.size).toBe(6);
    for (const code of CANONICAL_REVOCATION_CODES) {
      expect(isNimiRevocationReasonCode(code)).toBe(true);
      expect(
        isNimiSnapshotRevoked(
          createDesktopSnapshot({
            identityStatus: 'signed-in',
            runtimeStatus: 'connected',
            scope: createFakeScope('connection-1'),
            issueReasonCode: code,
          }),
        ),
      ).toBe(true);
    }

    expect(isNimiRevocationReasonCode('SOME_OTHER_ERROR')).toBe(false);
    expect(
      isNimiSnapshotRevoked(
        createDesktopSnapshot({
          identityStatus: 'signed-out',
          runtimeStatus: 'disconnected',
          pendingRevocation: true,
        }),
      ),
    ).toBe(true);

    // Every canonical code latches revocation and clears private account state,
    // even when snapshot reports signed-out or connected simultaneously.
    for (const code of CANONICAL_REVOCATION_CODES) {
      const states: PassiveNimiLifecycleState[] = [];
      let cleared = 0;
      let revoked = 0;
      const scope = createFakeScope('connection-1');
      const shell = new FakeNimiShell(
        createDesktopSnapshot({
          identityStatus: 'signed-in',
          runtimeStatus: 'connected',
          scope,
          webView: null,
        }),
      );

      const detach = attachPassiveNimiLifecycle({
        shell: shell as unknown as NimiShellElement,
        onAccountSessionCleared: () => {
          cleared += 1;
        },
        onRevoked: () => {
          revoked += 1;
        },
        onStateChange: (state) => states.push(state),
      });

      const revokedSnapshot = createDesktopSnapshot({
        identityStatus: 'signed-in',
        runtimeStatus: 'connected',
        scope,
        issueReasonCode: code,
        webView: null,
      });
      shell.emitStateChange(revokedSnapshot);

      expect(cleared).toBe(1);
      expect(revoked).toBe(1);
      expect(states.at(-1)).toEqual({ viewKey: null, revoked: true, connected: false });
      detach();
    }
  });

  it('keeps revocation latched on pendingRevocation=true and clears latch + private state on explicit signed-out', () => {
    const states: PassiveNimiLifecycleState[] = [];
    let clearedCount = 0;
    let signedOutCount = 0;
    let abortedOps = 0;

    const scope1 = createFakeScope('connection-1');
    const shell = new FakeNimiShell(
      createDesktopSnapshot({
        identityStatus: 'signed-in',
        runtimeStatus: 'connected',
        scope: scope1,
        webView: null,
      }),
    );

    const detach = attachPassiveNimiLifecycle({
      shell: shell as unknown as NimiShellElement,
      onAccountSessionCleared: () => {
        clearedCount += 1;
      },
      onSignedOut: () => {
        signedOutCount += 1;
      },
      onStateChange: (state) => states.push(state),
    });

    registerActiveNimiOperation(() => {
      abortedOps += 1;
    });

    // 1. Revocation with pendingRevocation=true (even when identity is signed-out) stays latched as revoked.
    const pendingRevokedSnap = createDesktopSnapshot({
      identityStatus: 'signed-out',
      runtimeStatus: 'disconnected',
      pendingRevocation: true,
      issueReasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED',
      webView: null,
    });
    shell.snapshot = pendingRevokedSnap;
    shell.emitRevoked({ reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' });
    shell.emitScopeChange({
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'revoked',
    });
    shell.emitStateChange(pendingRevokedSnap);

    expect(abortedOps).toBe(1);
    expect(clearedCount).toBe(1);
    expect(signedOutCount).toBe(0);
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: true, connected: false });

    // Non-connected snapshot while still signed-in must NOT clear the revocation latch.
    shell.emitStateChange(
      createDesktopSnapshot({
        identityStatus: 'signed-in',
        runtimeStatus: 'recovering',
        pendingRevocation: false,
        webView: null,
      }),
    );
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: true, connected: false });

    // Non-explicit identity: signed-out (same-tick unexpected sign-out without runtime.reason='signed-out')
    // MUST preserve the active revocation latch and NOT emit onSignedOut.
    const nonExplicitSignedOutSnap = createDesktopSnapshot({
      identityStatus: 'signed-out',
      runtimeStatus: 'disconnected',
      pendingRevocation: false,
      webView: null,
    });
    shell.snapshot = nonExplicitSignedOutSnap;
    shell.emitStateChange(nonExplicitSignedOutSnap);
    expect(signedOutCount).toBe(0);
    expect(clearedCount).toBe(1);
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: true, connected: false });

    // Same-tick unexpected sign-out sequence (nimi:revoked -> nimi:scope-change(revoked) -> nimi:state-change(non-explicit signed-out))
    shell.emitRevoked({ reasonCode: undefined });
    shell.emitScopeChange({ scope: null, viewKey: null, retained: false, reason: 'revoked' });
    shell.emitStateChange(nonExplicitSignedOutSnap);
    expect(signedOutCount).toBe(0);
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: true, connected: false });

    // 2. Explicit signed-out (pendingRevocation=false, no revocation reasonCode) clears latch & private state once
    //    across same-tick nimi:scope-change + nimi:state-change.
    const signedOutSnap = createDesktopSnapshot({
      identityStatus: 'signed-out',
      runtimeStatus: 'disconnected',
      runtimeReason: 'signed-out',
      pendingRevocation: false,
      webView: null,
    });
    shell.snapshot = signedOutSnap;
    shell.emitScopeChange({
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'signed-out',
    });
    shell.emitStateChange(signedOutSnap);

    expect(clearedCount).toBe(2);
    expect(signedOutCount).toBe(1);
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: false, connected: false });

    detach();
  });

  it('keeps Desktop webView===null consistent across nimi:scope-change and same-tick nimi:state-change', () => {
    const states: PassiveNimiLifecycleState[] = [];
    let transientDisconnectCount = 0;
    let accountClearedCount = 0;
    let abortedOps = 0;

    const coldBootSnap = createDesktopSnapshot({
      identityStatus: 'signed-out',
      runtimeStatus: 'disconnected',
      webView: null,
    });
    const shell = new FakeNimiShell(coldBootSnap);

    const detach = attachPassiveNimiLifecycle({
      shell: shell as unknown as NimiShellElement,
      onTransientDisconnect: () => {
        transientDisconnectCount += 1;
      },
      onAccountSessionCleared: () => {
        accountClearedCount += 1;
      },
      onStateChange: (state) => states.push(state),
    });

    // Cold boot signed-out must NOT spuriously clear or prompt.
    expect(accountClearedCount).toBe(0);
    expect(states).toEqual([{ viewKey: null, revoked: false, connected: false }]);

    // 1. Desktop connect (webView === null): scope-change + same-tick state-change agree on 'connection-1'.
    const scope1 = createFakeScope('connection-1');
    const connectedSnap1 = createDesktopSnapshot({
      identityStatus: 'signed-in',
      runtimeStatus: 'connected',
      scope: scope1,
      webView: null,
    });
    shell.snapshot = connectedSnap1;
    shell.emitScopeChange({
      scope: scope1,
      viewKey: 'connection-1',
      retained: false,
      reason: 'connected',
    });
    shell.emitStateChange(connectedSnap1);

    expect(states).toEqual([
      { viewKey: null, revoked: false, connected: false },
      { viewKey: 'connection-1', revoked: false, connected: true },
    ]);

    // 2. Desktop unexpected disconnect (webView === null): disconnected + scope-change + same-tick state-change
    //    aborts active Nimi ops, emits transient disconnect ONCE, and keeps RomM/account session intact.
    registerActiveNimiOperation(() => {
      abortedOps += 1;
    });
    const recoveringSnap = createDesktopSnapshot({
      identityStatus: 'signed-in',
      runtimeStatus: 'recovering',
      webView: null,
    });
    shell.snapshot = recoveringSnap;
    shell.emitDisconnected({ manual: false, retained: false });
    shell.emitScopeChange({
      scope: null,
      viewKey: null,
      retained: false,
      reason: 'session-changed',
    });
    shell.emitStateChange(recoveringSnap);

    expect(abortedOps).toBe(1);
    expect(transientDisconnectCount).toBe(1);
    expect(accountClearedCount).toBe(0);
    expect(states.at(-1)).toEqual({ viewKey: null, revoked: false, connected: false });

    // 3. Reconnect with a new Desktop connection viewKey ('connection-2'), then direct viewKey swap ('connection-3').
    const scope2 = createFakeScope('connection-2');
    const connectedSnap2 = createDesktopSnapshot({
      identityStatus: 'signed-in',
      runtimeStatus: 'connected',
      scope: scope2,
      webView: null,
    });
    shell.snapshot = connectedSnap2;
    shell.emitScopeChange({
      scope: scope2,
      viewKey: 'connection-2',
      retained: false,
      reason: 'connected',
    });
    shell.emitStateChange(connectedSnap2);
    expect(states.at(-1)).toEqual({ viewKey: 'connection-2', revoked: false, connected: true });

    registerActiveNimiOperation(() => {
      abortedOps += 1;
    });
    const scope3 = createFakeScope('connection-3');
    const connectedSnap3 = createDesktopSnapshot({
      identityStatus: 'signed-in',
      runtimeStatus: 'connected',
      scope: scope3,
      webView: null,
    });
    shell.snapshot = connectedSnap3;
    shell.emitScopeChange({
      scope: scope3,
      viewKey: 'connection-3',
      retained: false,
      reason: 'connected',
    });
    shell.emitStateChange(connectedSnap3);

    expect(abortedOps).toBe(2);
    expect(states.at(-1)).toEqual({ viewKey: 'connection-3', revoked: false, connected: true });

    detach();
  });
});
