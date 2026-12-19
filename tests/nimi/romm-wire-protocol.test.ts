import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRommClient } from '@/api/romm-client';
import {
  encodeRommProxyBaseUrl,
  handleRommProxyRequest,
  INTERNAL_ROMM_COMPANION_ORIGIN,
  RommConnectionStore,
  RommServerOriginAllowlist,
  verifyRommServerConnection,
  type RommSecretCipher,
} from '../../src-electron/romm-proxy';
import { startRommWireTestServer } from './romm-test-server';

describe('RomM official REST wire protocol through scoped main-process proxy', () => {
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

  it('persists encrypted credentials in userData/romm-companion/ and never exposes tokens publicly', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'romm-companion-store-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'romm-companion', 'proxy-allowlist.json');
    const connPath = path.join(tempDir, 'romm-companion', 'connection.json');

    const mockCipher: RommSecretCipher = {
      isAvailable: () => true,
      encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
      decrypt: (b64) => {
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (!decoded.startsWith('enc:')) throw new Error('corrupt');
        return decoded.slice(4);
      },
    };

    const allowlist = new RommServerOriginAllowlist(allowlistPath);
    const store = new RommConnectionStore(connPath, allowlist, mockCipher);
    await store.save({
      serverUrl: 'http://127.0.0.1:8080/',
      authHeader: 'Bearer super-secret-romm-token',
      refreshToken: 'super-secret-refresh-token',
      serverVersion: '4.1.2',
      userId: 7,
      username: 'retro_player',
      userEmail: 'retro@selfhosted.local',
      userRole: 'admin',
    });

    const rawOnDisk = await readFile(connPath, 'utf8');
    expect(rawOnDisk).not.toContain('super-secret-romm-token');
    expect(rawOnDisk).not.toContain('super-secret-refresh-token');
    expect(rawOnDisk).toContain('authHeaderEncrypted');
    expect(rawOnDisk).toContain('refreshTokenEncrypted');

    const pub = store.getPublicProfile();
    expect(pub).not.toBeNull();
    expect(JSON.stringify(pub)).not.toContain('super-secret-romm-token');
    expect(JSON.stringify(pub)).not.toContain('super-secret-refresh-token');

    // Reload from disk in fresh store instance
    const reloadedAllowlist = new RommServerOriginAllowlist(allowlistPath);
    await reloadedAllowlist.load();
    const reloadedStore = new RommConnectionStore(connPath, reloadedAllowlist, mockCipher);
    await reloadedStore.load();
    expect(reloadedStore.getAuthHeaderForOrigin('http://127.0.0.1:8080')).toBe(
      'Bearer super-secret-romm-token',
    );
    expect(reloadedStore.getAuthHeaderForOrigin('http://127.0.0.1:9999')).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:8080')).toBe(true);

    // Clearing removes credentials and empties allowlist
    await reloadedStore.clear();
    expect(reloadedStore.get()).toBeNull();
    expect(reloadedAllowlist.isAllowed('http://127.0.0.1:8080')).toBe(false);
  });

  it('executes full RomM REST lifecycle (/api/heartbeat, /api/users/me, /api/platforms, /api/roms filter/search/paging, /api/roms/{id}, /api/collections, /api/stats, proxied cover art) with main-process auth injection', async () => {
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
    await store.save({
      serverUrl: verified.serverUrl,
      authHeader: verified.authHeader,
      refreshToken: verified.refreshToken,
      serverVersion: verified.serverVersion,
      userId: verified.userId,
      username: verified.username,
    });

    const proxyBase = encodeRommProxyBaseUrl(server.origin, INTERNAL_ROMM_COMPANION_ORIGIN);

    // Renderer fetch NEVER sends Authorization header; main-process proxy attaches it.
    const proxiedFetch: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      expect(req.headers.get('authorization')).toBeNull();
      return handleRommProxyRequest(req, {
        allowlist,
        getAuthHeaderForOrigin: (origin) => store.getAuthHeaderForOrigin(origin),
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      });
    };

    const client = createRommClient(proxyBase, proxiedFetch);

    // 1. Heartbeat & user profile
    const hb = await client.getHeartbeat();
    expect(hb.SYSTEM?.VERSION).toBe('4.1.2');

    const me = await client.getMe();
    expect(me.username).toBe('retro_player');

    // 2. Platforms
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

    // 4. Full game detail via GET /api/roms/{id}
    const detail = await client.getRom(101);
    expect(detail.name).toBe('Chrono Trigger');
    expect(detail.summary).toContain('time-traveling JRPG');
    expect(detail.metadatum?.genres).toContain('Role-playing (RPG)');
    expect(detail.regions).toEqual(['USA']);
    expect(detail.fs_size_bytes).toBe(4_194_304);

    // 5. Collections & collection filtering
    const collections = await client.listCollections();
    expect(collections).toHaveLength(2);
    expect(collections[0].name).toBe('16-Bit RPG Essentials');

    const collectionRoms = await client.listRoms({ collectionId: 10 });
    expect(collectionRoms.total).toBe(1);
    expect(collectionRoms.items[0].id).toBe(101);

    // 6. Stats
    const stats = await client.getStats();
    expect(stats.PLATFORMS).toBe(2);
    expect(stats.ROMS).toBe(3);

    // 7. Proxied cover image on configured RomM origin (with Set-Cookie stripped + nosniff)
    const coverUrl = client.resolveAssetUrl(detail.path_cover_small);
    expect(coverUrl).not.toBeNull();
    // External URLs must NOT be resolved through the proxy
    expect(client.resolveAssetUrl('https://images.igdb.com/cover.jpg')).toBeNull();

    const coverRes = await proxiedFetch(coverUrl!);
    expect(coverRes.status).toBe(200);
    expect(coverRes.headers.get('content-type')).toBe('image/png');
    expect(coverRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(coverRes.headers.get('set-cookie')).toBeNull();
    expect(Buffer.from(await coverRes.arrayBuffer()).equals(server.coverBytes)).toBe(true);

    // Verify all protected calls received main-process Bearer token
    const authedCalls = server.requestLog.filter(
      (entry) => entry.url !== '/api/heartbeat' && entry.url !== '/api/token',
    );
    expect(authedCalls.length).toBeGreaterThanOrEqual(8);
    expect(
      authedCalls.every((entry) => entry.authorization === `Bearer ${server.accessToken}`),
    ).toBe(true);
  });
});
