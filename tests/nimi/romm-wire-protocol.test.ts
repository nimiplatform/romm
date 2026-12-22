import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRommClient } from '@/api/romm-client';
import {
  createRommConnectionCoordinator,
  encodeRommProxyBaseUrl,
  handleRommProxyRequest,
  INTERNAL_ROMM_COMPANION_ORIGIN,
  RommConnectionStore,
  RommServerOriginAllowlist,
  verifyRommServerConnection,
  type RommSecretCipher,
  type VerifiedRommConnection,
} from '../../src-electron/romm-proxy';
import { startRommWireTestServer } from './romm-test-server';

function createMockCipher(available = true): RommSecretCipher {
  return {
    isAvailable: () => available,
    encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
    decrypt: (b64) => {
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      if (!decoded.startsWith('enc:')) throw new Error('corrupt');
      return decoded.slice(4);
    },
  };
}

describe('RomM official REST wire protocol & credential storage hardening', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('verifies /api/heartbeat, POST /api/token (OAuth2 password), Bearer token, Basic auth, and /api/users/me while rejecting bad credentials', async () => {
    const server = await startRommWireTestServer();
    cleanups.push(() => server.close());

    // 1. OAuth2 password exchange via POST /api/token -> Bearer token
    const verifiedPassword = await verifyRommServerConnection({
      serverUrl: `${server.origin}/`,
      auth: {
        mode: 'password',
        username: server.username,
        password: server.password,
      },
    });
    expect(verifiedPassword.serverOrigin).toBe(server.origin);
    expect(verifiedPassword.serverUrl).toBe(server.origin);
    expect(verifiedPassword.serverVersion).toBe('4.1.2');
    expect(verifiedPassword.authScheme).toBe('Bearer');
    expect(verifiedPassword.authHeader).toBe(`Bearer ${server.accessToken}`);
    expect(verifiedPassword.refreshToken).toBe(server.refreshToken);
    expect(verifiedPassword.userId).toBe(7);
    expect(verifiedPassword.username).toBe('retro_player');
    expect(verifiedPassword.userEmail).toBe('retro@selfhosted.local');

    // 2. Direct user-supplied API / client token (Bearer)
    const verifiedToken = await verifyRommServerConnection({
      serverUrl: server.origin,
      auth: {
        mode: 'token',
        token: server.clientApiToken,
      },
    });
    expect(verifiedToken.authScheme).toBe('Bearer');
    expect(verifiedToken.username).toBe('retro_player');

    // 3. HTTP Basic auth
    const verifiedBasic = await verifyRommServerConnection({
      serverUrl: server.origin,
      auth: {
        mode: 'basic',
        username: server.username,
        password: server.password,
      },
    });
    expect(verifiedBasic.authScheme).toBe('Basic');
    expect(verifiedBasic.username).toBe('retro_player');

    // 4. Invalid credentials rejected cleanly
    await expect(
      verifyRommServerConnection({
        serverUrl: server.origin,
        auth: {
          mode: 'password',
          username: server.username,
          password: 'wrong-password',
        },
      }),
    ).rejects.toThrow(/Invalid RomM username, password/i);

    await expect(
      verifyRommServerConnection({
        serverUrl: server.origin,
        auth: {
          mode: 'token',
          token: 'invalid-token',
        },
      }),
    ).rejects.toThrow(/authentication rejected/i);
  });

  it('persists safeStorage-encrypted credentials atomically and never exposes tokens publicly', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-store-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'romm-companion', 'proxy-allowlist.json');
    const connPath = path.join(tempDir, 'romm-companion', 'connection.json');
    const mockCipher = createMockCipher(true);

    const allowlist = new RommServerOriginAllowlist(allowlistPath);
    const store = new RommConnectionStore(connPath, allowlist, mockCipher);
    const saved = await store.save({
      serverUrl: 'http://127.0.0.1:8080/',
      authHeader: 'Bearer super-secret-romm-token',
      refreshToken: 'super-secret-refresh-token',
      serverVersion: '4.1.2',
      userId: 7,
      username: 'retro_player',
      userEmail: 'retro@selfhosted.local',
      userRole: 'admin',
    });

    expect(saved.sessionOnly).toBe(false);
    expect(saved.connectionId.length).toBeGreaterThanOrEqual(8);

    const rawOnDisk = await readFile(connPath, 'utf8');
    expect(rawOnDisk).not.toContain('super-secret-romm-token');
    expect(rawOnDisk).not.toContain('super-secret-refresh-token');
    expect(rawOnDisk).toContain('authHeaderEncrypted');
    expect(rawOnDisk).toContain('refreshTokenEncrypted');

    const pub = store.getPublicProfile();
    expect(pub).not.toBeNull();
    expect(pub?.connectionId).toBe(saved.connectionId);
    expect(pub?.sessionOnly).toBe(false);
    expect(JSON.stringify(pub)).not.toContain('super-secret-romm-token');
    expect(JSON.stringify(pub)).not.toContain('super-secret-refresh-token');

    // Reload from disk in fresh store instance
    const reloadedAllowlist = new RommServerOriginAllowlist(allowlistPath);
    await reloadedAllowlist.load();
    const reloadedStore = new RommConnectionStore(connPath, reloadedAllowlist, mockCipher);
    const reloaded = await reloadedStore.load();
    expect(reloaded).not.toBeNull();
    expect(reloaded?.sessionOnly).toBe(false);
    expect(
      reloadedStore.getAuthHeaderForConnection('http://127.0.0.1:8080', reloaded!.connectionId),
    ).toBe('Bearer super-secret-romm-token');
    expect(
      reloadedStore.getAuthHeaderForConnection('http://127.0.0.1:8080', 'stale-connection-id'),
    ).toBeNull();
    expect(
      reloadedStore.getAuthHeaderForConnection('http://127.0.0.1:9999', reloaded!.connectionId),
    ).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:8080')).toBe(true);

    // Clearing removes credentials and empties allowlist
    await reloadedStore.clear();
    expect(reloadedStore.get()).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:8080')).toBe(false);
  });

  it('fails closed to session-only memory when safeStorage is unavailable with zero plaintext disk persistence', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-session-only-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'romm-companion', 'proxy-allowlist.json');
    const connPath = path.join(tempDir, 'romm-companion', 'connection.json');
    const unavailableCipher = createMockCipher(false);

    const allowlist = new RommServerOriginAllowlist(allowlistPath);
    const store = new RommConnectionStore(connPath, allowlist, unavailableCipher);
    const saved = await store.save({
      serverUrl: 'http://127.0.0.1:8080',
      authHeader: 'Bearer session-only-secret-token',
      refreshToken: 'session-only-refresh-token',
      serverVersion: '4.1.2',
      userId: 7,
      username: 'retro_player',
    });

    // Active in-memory session works during this process lifetime.
    expect(saved.sessionOnly).toBe(true);
    expect(allowlist.isAllowed('http://127.0.0.1:8080')).toBe(true);
    expect(
      store.getAuthHeaderForConnection('http://127.0.0.1:8080', saved.connectionId),
    ).toBe('Bearer session-only-secret-token');

    // Disk contains ZERO plaintext secrets and ZERO persisted allowlist origins.
    const rawConnOnDisk = await readFile(connPath, 'utf8');
    expect(rawConnOnDisk).not.toContain('session-only-secret-token');
    expect(rawConnOnDisk).not.toContain('session-only-refresh-token');
    expect(rawConnOnDisk).not.toContain('authHeader');
    expect(rawConnOnDisk).not.toContain('refreshToken');

    const rawAllowlistOnDisk = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(rawAllowlistOnDisk.origins).toEqual([]);

    // Fresh store load fails closed and supplies session-only reconnect hint.
    const freshAllowlist = new RommServerOriginAllowlist(allowlistPath);
    await freshAllowlist.load();
    const freshStore = new RommConnectionStore(connPath, freshAllowlist, unavailableCipher);
    expect(await freshStore.load()).toBeNull();
    expect(freshAllowlist.list()).toEqual([]);
    expect(freshStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:8080',
      username: 'retro_player',
      reason: 'session-only-reconnect',
    });
  });

  it('purges legacy plaintext secrets on load, save, and clear without ever accepting plaintext disk credentials', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-legacy-purge-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'romm-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connPath = path.join(companionDir, 'connection.json');
    await mkdir(companionDir, { recursive: true });

    // Case 1: Legacy plaintext-only file on disk must be rejected & purged on load().
    await writeFile(
      connPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8080',
        authHeader: 'Bearer legacy-plaintext-token-001',
        refreshToken: 'legacy-plaintext-refresh-001',
        username: 'retro_player',
      }),
      'utf8',
    );
    const allowlist1 = new RommServerOriginAllowlist(allowlistPath, ['http://127.0.0.1:8080']);
    const store1 = new RommConnectionStore(connPath, allowlist1, createMockCipher(true));
    expect(await store1.load()).toBeNull();
    expect(allowlist1.list()).toEqual([]);
    expect(store1.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:8080',
      username: 'retro_player',
      reason: 'legacy-plaintext-purged',
    });
    const purgedDisk1 = await readFile(connPath, 'utf8');
    expect(purgedDisk1).not.toContain('legacy-plaintext-token-001');
    expect(purgedDisk1).not.toContain('legacy-plaintext-refresh-001');
    expect(purgedDisk1).not.toContain('"authHeader"');
    expect(purgedDisk1).not.toContain('"refreshToken"');

    // Case 2: Mixed file (valid encrypted + leftover plaintext) restores encrypted session and purges plaintext fields.
    const cipher = createMockCipher(true);
    await writeFile(
      connPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8080',
        authHeader: 'Bearer stale-plaintext-to-purge',
        authHeaderEncrypted: cipher.encrypt('Bearer encrypted-valid-token'),
        refreshToken: 'stale-refresh-to-purge',
        refreshTokenEncrypted: cipher.encrypt('encrypted-valid-refresh'),
        username: 'retro_player',
      }),
      'utf8',
    );
    const allowlist2 = new RommServerOriginAllowlist(allowlistPath);
    const store2 = new RommConnectionStore(connPath, allowlist2, cipher);
    const loaded2 = await store2.load();
    expect(loaded2).not.toBeNull();
    expect(loaded2?.authHeader).toBe('Bearer encrypted-valid-token');
    expect(loaded2?.refreshToken).toBe('encrypted-valid-refresh');
    const purgedDisk2 = await readFile(connPath, 'utf8');
    expect(purgedDisk2).not.toContain('stale-plaintext-to-purge');
    expect(purgedDisk2).not.toContain('stale-refresh-to-purge');
    expect(purgedDisk2).not.toContain('"authHeader":');
    expect(purgedDisk2).toContain('"authHeaderEncrypted"');

    // Case 3: Saving while safeStorage is unavailable overwrites & purges any legacy plaintext on disk.
    await writeFile(
      connPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8080',
        authHeader: 'Bearer legacy-before-save',
      }),
      'utf8',
    );
    const allowlist3 = new RommServerOriginAllowlist(allowlistPath);
    const store3 = new RommConnectionStore(connPath, allowlist3, createMockCipher(false));
    await store3.save({
      serverUrl: 'http://127.0.0.1:8080',
      authHeader: 'Bearer new-session-only-token',
      username: 'retro_player',
    });
    const purgedDisk3 = await readFile(connPath, 'utf8');
    expect(purgedDisk3).not.toContain('legacy-before-save');
    expect(purgedDisk3).not.toContain('new-session-only-token');

    // Case 4: Corrupt file containing plaintext credential is deleted on load().
    await writeFile(connPath, '{"authHeader": "Bearer corrupt-legacy-token"', 'utf8');
    const allowlist4 = new RommServerOriginAllowlist(allowlistPath);
    const store4 = new RommConnectionStore(connPath, allowlist4, cipher);
    expect(await store4.load()).toBeNull();
    await expect(readFile(connPath, 'utf8')).rejects.toThrow();

    // Case 5: clear() deletes legacy plaintext file and empties allowlist.
    await writeFile(
      connPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8080',
        authHeader: 'Bearer legacy-before-clear',
      }),
      'utf8',
    );
    await store4.clear();
    await expect(readFile(connPath, 'utf8')).rejects.toThrow();
    expect(allowlist4.list()).toEqual([]);
  });

  it('serializes concurrent same-ms atomic writes with unique nonce temp files without collisions or leftover temp artifacts', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-concurrent-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'romm-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connPath = path.join(companionDir, 'connection.json');
    const cipher = createMockCipher(true);

    const allowlistA = new RommServerOriginAllowlist(allowlistPath);
    const allowlistB = new RommServerOriginAllowlist(allowlistPath);
    const storeA = new RommConnectionStore(connPath, allowlistA, cipher);
    const storeB = new RommConnectionStore(connPath, allowlistB, cipher);

    const writes = Array.from({ length: 20 }, (_, index) => {
      const targetStore = index % 2 === 0 ? storeA : storeB;
      return targetStore.save({
        serverUrl: `http://127.0.0.1:${8100 + index}`,
        authHeader: `Bearer concurrent-token-${index}`,
        refreshToken: `concurrent-refresh-${index}`,
        username: `player_${index}`,
      });
    });

    const results = await Promise.all(writes);
    expect(results).toHaveLength(20);
    expect(new Set(results.map((r) => r.connectionId)).size).toBe(20);

    // On-disk files must be valid JSON with zero leftover .tmp-* files and zero plaintext tokens.
    const filesInDir = await readdir(companionDir);
    expect(filesInDir.filter((name) => name.includes('.tmp-'))).toEqual([]);

    const rawConn = await readFile(connPath, 'utf8');
    expect(rawConn).not.toContain('concurrent-token-');
    expect(rawConn).not.toContain('concurrent-refresh-');
    const parsedConn = JSON.parse(rawConn) as {
      serverUrl: string;
      authHeaderEncrypted: string;
    };
    expect(parsedConn.serverUrl).toMatch(/^http:\/\/127\.0\.0\.1:81\d\d$/u);
    expect(cipher.decrypt(parsedConn.authHeaderEncrypted)).toMatch(
      /^Bearer concurrent-token-\d+$/u,
    );

    const parsedAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(parsedAllowlist.origins).toHaveLength(1);
  });

  it('prevents save/clear/load/syncOrigins race resurrection via FIFO async mutexes across store and allowlist', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-save-clear-race-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'romm-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connPath = path.join(companionDir, 'connection.json');
    const cipher = createMockCipher(true);

    const allowlist = new RommServerOriginAllowlist(allowlistPath);
    const store = new RommConnectionStore(connPath, allowlist, cipher);

    // Rapidly interleave save(), load(), syncOrigins(), and finish with clear() —
    // FIFO serialization must guarantee the final clear() wins with zero resurrection.
    const ops: Array<Promise<unknown>> = [];
    for (let i = 0; i < 12; i += 1) {
      ops.push(
        store.save({
          serverUrl: `http://127.0.0.1:${8200 + i}`,
          authHeader: `Bearer race-token-${i}`,
          refreshToken: `race-refresh-${i}`,
          username: `race_user_${i}`,
        }),
      );
      if (i % 3 === 0) {
        ops.push(store.load());
      }
      if (i % 4 === 0) {
        ops.push(allowlist.syncOrigins([`http://127.0.0.1:${8200 + i}`]));
      }
    }
    ops.push(store.clear());

    await Promise.all(ops);

    expect(store.get()).toBeNull();
    expect(store.getActiveConnection()).toBeNull();
    expect(allowlist.list()).toEqual([]);
    await expect(readFile(connPath, 'utf8')).rejects.toThrow();

    const parsedAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(parsedAllowlist.origins).toEqual([]);

    const filesInDir = await readdir(companionDir);
    expect(filesInDir.filter((name) => name.includes('.tmp-'))).toEqual([]);
  });

  it('guards concurrent/stale connection switches with connectionMutationEpoch so stale connects cannot resurrect cleared state or bind wrong credentials', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-epoch-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'romm-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connPath = path.join(companionDir, 'connection.json');
    const cipher = createMockCipher(true);

    const allowlist = new RommServerOriginAllowlist(allowlistPath);
    const store = new RommConnectionStore(connPath, allowlist, cipher);

    let resolveSlowVerifyA!: (value: VerifiedRommConnection) => void;
    let resolveSlowVerifyC!: (value: VerifiedRommConnection) => void;

    let epochCounter = 0;
    const coordinator = createRommConnectionCoordinator({
      store,
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      epoch: {
        current: () => epochCounter,
        advance: () => {
          epochCounter += 1;
          return epochCounter;
        },
      },
      verifyConnection: async ({ serverUrl }) => {
        if (serverUrl === 'http://127.0.0.1:9001') {
          return new Promise<VerifiedRommConnection>((resolve) => {
            resolveSlowVerifyA = resolve;
          });
        }
        if (serverUrl === 'http://127.0.0.1:9003') {
          return new Promise<VerifiedRommConnection>((resolve) => {
            resolveSlowVerifyC = resolve;
          });
        }
        return {
          serverUrl: 'http://127.0.0.1:9002',
          serverOrigin: 'http://127.0.0.1:9002',
          authScheme: 'Bearer',
          authHeader: 'Bearer token-server-B',
          refreshToken: null,
          serverVersion: '4.1.2',
          userId: 2,
          username: 'player_b',
          userEmail: null,
          userRole: 'user',
        };
      },
    });

    // Scenario 1: Slow connect(A) is superseded by disconnect() -> must reject 409 & NOT resurrect state.
    const slowConnectA = coordinator.connect({
      serverUrl: 'http://127.0.0.1:9001',
      auth: { mode: 'token', token: 'token-server-A' },
    });
    await coordinator.disconnect();
    resolveSlowVerifyA({
      serverUrl: 'http://127.0.0.1:9001',
      serverOrigin: 'http://127.0.0.1:9001',
      authScheme: 'Bearer',
      authHeader: 'Bearer token-server-A',
      refreshToken: null,
      serverVersion: '4.1.2',
      userId: 1,
      username: 'player_a',
      userEmail: null,
      userRole: 'admin',
    });

    await expect(slowConnectA).rejects.toThrow(/superseded/i);
    expect(store.get()).toBeNull();
    expect(allowlist.list()).toEqual([]);
    await expect(readFile(connPath, 'utf8')).rejects.toThrow();

    // Scenario 2: Slow connect(C) is superseded by fast connect(B) -> B stays bound & C cannot overwrite credentials.
    const slowConnectC = coordinator.connect({
      serverUrl: 'http://127.0.0.1:9003',
      auth: { mode: 'token', token: 'token-server-C' },
    });
    const connectedB = await coordinator.connect({
      serverUrl: 'http://127.0.0.1:9002',
      auth: { mode: 'token', token: 'token-server-B' },
    });
    resolveSlowVerifyC({
      serverUrl: 'http://127.0.0.1:9003',
      serverOrigin: 'http://127.0.0.1:9003',
      authScheme: 'Bearer',
      authHeader: 'Bearer token-server-C',
      refreshToken: null,
      serverVersion: '4.1.2',
      userId: 3,
      username: 'player_c',
      userEmail: null,
      userRole: 'user',
    });

    await expect(slowConnectC).rejects.toThrow(/superseded/i);
    expect(connectedB.serverOrigin).toBe('http://127.0.0.1:9002');
    expect(store.get()?.serverOrigin).toBe('http://127.0.0.1:9002');
    expect(store.get()?.authHeader).toBe('Bearer token-server-B');
    expect(allowlist.list()).toEqual(['http://127.0.0.1:9002']);

    const rawOnDisk = await readFile(connPath, 'utf8');
    expect(rawOnDisk).toContain('http://127.0.0.1:9002');
    expect(rawOnDisk).not.toContain('http://127.0.0.1:9003');
    expect(rawOnDisk).not.toContain('token-server-B');
    expect(rawOnDisk).not.toContain('token-server-C');

    // Static check: src-electron/main.ts declares connectionMutationEpoch and wires the coordinator.
    const mainSource = await readFile(
      path.resolve(process.cwd(), 'src-electron', 'main.ts'),
      'utf8',
    );
    expect(mainSource).toContain('connectionMutationEpoch');
    expect(mainSource).toContain('createRommConnectionCoordinator');
  });

  it('executes full RomM REST metadata, cover art lookup, and favorites/collections readback with origin + connectionId main-process auth injection', async () => {
    const server = await startRommWireTestServer();
    cleanups.push(() => server.close());

    const verified = await verifyRommServerConnection({
      serverUrl: server.origin,
      auth: {
        mode: 'password',
        username: server.username,
        password: server.password,
      },
    });

    const allowlist = new RommServerOriginAllowlist(null, [verified.serverOrigin]);
    const store = new RommConnectionStore(null, allowlist);
    const saved = await store.save({
      serverUrl: verified.serverUrl,
      authHeader: verified.authHeader,
      refreshToken: verified.refreshToken,
      serverVersion: verified.serverVersion,
      userId: verified.userId,
      username: verified.username,
    });

    const proxyBase = encodeRommProxyBaseUrl(
      server.origin,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      saved.connectionId,
    );

    // Renderer fetch NEVER sends Authorization header; main-process proxy attaches it via active connectionId + origin.
    const proxiedFetch: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      expect(req.headers.get('authorization')).toBeNull();
      return handleRommProxyRequest(req, {
        allowlist,
        getActiveConnection: () => store.getActiveConnection(),
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        requireActiveConnection: true,
      });
    };

    const client = createRommClient(proxyBase, proxiedFetch);

    // 1. Heartbeat & user profile
    const hb = await client.getHeartbeat();
    expect(hb.SYSTEM?.VERSION).toBe('4.1.2');

    const me = await client.getMe();
    expect(me.username).toBe('retro_player');

    // 2. Platforms metadata
    const platforms = await client.listPlatforms();
    expect(platforms).toHaveLength(2);
    expect(platforms[0].slug).toBe('snes');
    expect(platforms[0].rom_count).toBe(2);

    // 3. ROMs filtered by platform_id, search_term, limit, offset
    const snesRoms = await client.listRoms({ platformId: 1, limit: 1, offset: 0 });
    expect(snesRoms.total).toBe(2);
    expect(snesRoms.items).toHaveLength(1);
    expect(snesRoms.items[0].name).toBe('Chrono Trigger');

    const snesPage2 = await client.listRoms({ platformId: 1, limit: 1, offset: 1 });
    expect(snesPage2.total).toBe(2);
    expect(snesPage2.items).toHaveLength(1);
    expect(snesPage2.items[0].name).toBe('Super Metroid');

    const searchRes = await client.listRoms({ searchTerm: 'advance' });
    expect(searchRes.total).toBe(1);
    expect(searchRes.items[0].id).toBe(201);

    // 4. Full game metadata via GET /api/roms/{id}
    const detail = await client.getRom(101);
    expect(detail.name).toBe('Chrono Trigger');
    expect(detail.summary).toContain('time-traveling JRPG');
    expect(detail.metadatum?.genres).toContain('Role-playing (RPG)');
    expect(detail.metadatum?.developers).toEqual(['Square']);
    expect(detail.regions).toEqual(['USA']);
    expect(detail.languages).toEqual(['English']);
    expect(detail.fs_size_bytes).toBe(4_194_304);
    expect(detail.has_manual).toBe(true);
    expect(detail.user_collections).toEqual([{ id: 10, name: '16-Bit RPG Essentials' }]);

    // 5. Favorites & collections readback (both public and favorite collections)
    const collections = await client.listCollections();
    expect(collections).toHaveLength(2);
    expect(collections[0].name).toBe('16-Bit RPG Essentials');
    expect(collections[0].is_favorite).toBe(false);

    const favoriteCollection = collections.find((c) => c.is_favorite === true);
    expect(favoriteCollection).toBeDefined();
    expect(favoriteCollection?.id).toBe(11);
    expect(favoriteCollection?.name).toBe('Metroidvania Favorites');

    const favoriteRoms = await client.listRoms({ collectionId: favoriteCollection!.id });
    expect(favoriteRoms.total).toBe(1);
    expect(favoriteRoms.items[0].id).toBe(102);
    expect(favoriteRoms.items[0].name).toBe('Super Metroid');
    expect(favoriteRoms.items[0].rom_user?.now_playing).toBe(true);

    const favoriteRomDetail = await client.getRom(102);
    expect(favoriteRomDetail.user_collections).toEqual([
      { id: 11, name: 'Metroidvania Favorites' },
    ]);

    // 6. Stats
    const stats = await client.getStats();
    expect(stats.PLATFORMS).toBe(2);
    expect(stats.ROMS).toBe(3);

    // 7. Proxied cover art lookup (small ROM cover, large ROM cover, and favorite collection cover)
    const smallCoverUrl = client.resolveAssetUrl(detail.path_cover_small);
    const largeCoverUrl = client.resolveAssetUrl(detail.path_cover_large);
    const collectionCoverUrl = client.resolveAssetUrl(favoriteCollection!.path_cover_large);
    expect(smallCoverUrl).not.toBeNull();
    expect(largeCoverUrl).not.toBeNull();
    expect(collectionCoverUrl).not.toBeNull();
    // External URLs must NOT be resolved through the proxy
    expect(client.resolveAssetUrl('https://images.igdb.com/cover.jpg')).toBeNull();
    expect(client.resolveAssetUrl('//evil.example/cover.png')).toBeNull();

    for (const coverUrl of [smallCoverUrl!, largeCoverUrl!, collectionCoverUrl!]) {
      const coverRes = await proxiedFetch(coverUrl);
      expect(coverRes.status).toBe(200);
      expect(coverRes.headers.get('content-type')).toBe('image/png');
      expect(coverRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(coverRes.headers.get('set-cookie')).toBeNull();
      expect(Buffer.from(await coverRes.arrayBuffer()).equals(server.coverBytes)).toBe(true);
    }

    // Verify all protected calls received main-process Bearer token
    const authedCalls = server.requestLog.filter(
      (entry) => entry.url !== '/api/heartbeat' && entry.url !== '/api/token',
    );
    expect(authedCalls.length).toBeGreaterThanOrEqual(11);
    expect(
      authedCalls.every((entry) => entry.authorization === `Bearer ${server.accessToken}`),
    ).toBe(true);
  });
});
