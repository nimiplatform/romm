import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeRommProxyBaseUrl,
  handleRommProxyRequest,
  INTERNAL_ROMM_COMPANION_ORIGIN,
  parseCanonicalPathSegments,
  parseRommProxyRequestUrl,
  RommConnectionStore,
  RommServerOriginAllowlist,
  validateRommServerOrigin,
} from '../../src-electron/romm-proxy';

describe('RomM scoped main-process proxy security boundaries', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('rejects non-HTTP(S) schemes, cloud metadata hosts, link-local hosts, embedded credentials, control chars, and traversal paths', () => {
    expect(validateRommServerOrigin('http://127.0.0.1:8080/api')).toBe('http://127.0.0.1:8080');
    expect(validateRommServerOrigin('http://192.168.1.50:8080')).toBe('http://192.168.1.50:8080');
    expect(validateRommServerOrigin('https://romm.example.com:8443')).toBe(
      'https://romm.example.com:8443',
    );
    expect(validateRommServerOrigin('http://[::1]:8080')).toBe('http://[::1]:8080');

    expect(() => validateRommServerOrigin('file:///C:/Windows/win.ini')).toThrow();
    expect(() => validateRommServerOrigin('ftp://127.0.0.1:21')).toThrow();
    expect(() => validateRommServerOrigin('http://169.254.169.254/latest/meta-data')).toThrow(
      /blocked/i,
    );
    expect(() => validateRommServerOrigin('http://[fd00:ec2::254]/latest')).toThrow(/blocked/i);
    expect(() =>
      validateRommServerOrigin('http://metadata.google.internal/computeMetadata/v1/'),
    ).toThrow(/blocked/i);
    expect(() => validateRommServerOrigin('http://[fe80::1]:8080')).toThrow(/blocked/i);
    expect(() => validateRommServerOrigin('http://user:pass@127.0.0.1:8080')).toThrow(
      /credentials/i,
    );
    expect(() => validateRommServerOrigin('http://127.0.0.1:8080/\u0000evil')).toThrow();
    expect(() => validateRommServerOrigin('https://romm.invalid/')).toThrow(/blocked/i);

    const ipv6Encoded = encodeRommProxyBaseUrl(
      'http://[::1]:8080',
      INTERNAL_ROMM_COMPANION_ORIGIN,
      'conn-ipv6-12345678',
    );
    const parsed = parseRommProxyRequestUrl(new URL(`${ipv6Encoded}/api/roms?platform_id=1`));
    expect(parsed.connectionId).toBe('conn-ipv6-12345678');
    expect(parsed.targetOrigin).toBe('http://[::1]:8080');
    expect(parsed.targetUrl.href).toBe('http://[::1]:8080/api/roms?platform_id=1');

    // Encoded path traversal (raw single-encoded, double-encoded URL, and path parser)
    // and encoded path separators must fail closed.
    expect(() =>
      parseRommProxyRequestUrl(
        `${INTERNAL_ROMM_COMPANION_ORIGIN}/_romm_proxy/http/127.0.0.1:8080/api/%2e%2e/secret`,
      ),
    ).toThrow(/dot traversal/i);
    expect(() =>
      parseRommProxyRequestUrl(
        new URL(
          `${INTERNAL_ROMM_COMPANION_ORIGIN}/_romm_proxy/http/127.0.0.1:8080/api/%252e%252e/secret`,
        ),
      ),
    ).toThrow(/dot traversal/i);
    expect(() => parseCanonicalPathSegments('/api/%2e%2e/secret')).toThrow(/dot traversal/i);
    expect(() =>
      parseRommProxyRequestUrl(
        new URL(`${INTERNAL_ROMM_COMPANION_ORIGIN}/_romm_proxy/http/127.0.0.1:8080/api/a%2fb`),
      ),
    ).toThrow(/encoded path separators/i);
  });

  it('rejects arbitrary unconfigured hosts and cross-site requests with 403 (0 requests forwarded)', async () => {
    let unconfiguredHits = 0;
    const unconfiguredServer = http.createServer((_req, res) => {
      unconfiguredHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });
    await new Promise<void>((resolve) =>
      unconfiguredServer.listen(0, '127.0.0.1', () => resolve()),
    );
    cleanups.push(
      () => new Promise<void>((resolve) => unconfiguredServer.close(() => resolve())),
    );
    const unconfiguredPort = (unconfiguredServer.address() as { port: number }).port;
    const unconfiguredOrigin = `http://127.0.0.1:${unconfiguredPort}`;

    // Allowlist contains a completely different RomM origin
    const allowlist = new RommServerOriginAllowlist(null, ['http://127.0.0.1:8080']);
    const unconfiguredProxyUrl = `${encodeRommProxyBaseUrl(
      unconfiguredOrigin,
      INTERNAL_ROMM_COMPANION_ORIGIN,
    )}/api/platforms`;

    const unconfiguredRes = await handleRommProxyRequest(new Request(unconfiguredProxyUrl), {
      allowlist,
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
    });
    expect(unconfiguredRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);

    // Cross-site request to an allowlisted origin must also return 403
    const crossSiteRes = await handleRommProxyRequest(
      new Request(`${INTERNAL_ROMM_COMPANION_ORIGIN}/_romm_proxy/http/127.0.0.1:8080/api/roms`, {
        headers: {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }),
      {
        allowlist,
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      },
    );
    expect(crossSiteRes.status).toBe(403);
  });

  it('binds main-process auth injection strictly to selected origin + session connectionId and invalidates stale sessions on switch/disconnect', async () => {
    const serverAHits: Array<{
      url: string;
      authorization: string | undefined;
      cookie: string | undefined;
      apiKey: string | undefined;
    }> = [];
    const serverA = http.createServer((req, res) => {
      serverAHits.push({
        url: req.url || '/',
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        apiKey: req.headers['x-api-key'] as string | undefined,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ server: 'A', url: req.url }));
    });
    await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => serverA.close(() => resolve())));
    const originA = `http://127.0.0.1:${(serverA.address() as { port: number }).port}`;

    let serverBHits = 0;
    const serverB = http.createServer((req, res) => {
      serverBHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ server: 'B', auth: req.headers.authorization }));
    });
    await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => serverB.close(() => resolve())));
    const originB = `http://127.0.0.1:${(serverB.address() as { port: number }).port}`;

    const allowlist = new RommServerOriginAllowlist(null);
    const store = new RommConnectionStore(null, allowlist);
    const connA1 = await store.save({
      serverUrl: `${originA}/romm`,
      authHeader: 'Bearer main-process-token-A1',
      username: 'player_a1',
    });

    const invokeActiveProxy = (req: Request) =>
      handleRommProxyRequest(req, {
        allowlist,
        getActiveConnection: () => store.getActiveConnection(),
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        requireActiveConnection: true,
      });

    // 1. Valid origin + matching connectionId succeeds, injects ONLY main-process auth,
    //    and strips renderer-supplied credential headers & query params.
    const baseA1 = encodeRommProxyBaseUrl(
      connA1.serverUrl,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      connA1.connectionId,
    );
    const okRes = await invokeActiveProxy(
      new Request(`${baseA1}/api/roms?limit=10&token=renderer-leaked&api_key=bad`, {
        headers: {
          authorization: 'Bearer forged-renderer-token',
          cookie: 'forged=1',
          'x-api-key': 'forged-key',
        },
      }),
    );
    expect(okRes.status).toBe(200);
    expect(serverAHits).toHaveLength(1);
    expect(serverAHits[0].authorization).toBe('Bearer main-process-token-A1');
    expect(serverAHits[0].cookie).toBeUndefined();
    expect(serverAHits[0].apiKey).toBeUndefined();
    expect(serverAHits[0].url).toBe('/romm/api/roms?limit=10');

    // 2. Missing connectionId segment fails closed (403, 0 upstream hits).
    const baseWithoutId = encodeRommProxyBaseUrl(connA1.serverUrl, INTERNAL_ROMM_COMPANION_ORIGIN);
    const missingIdRes = await invokeActiveProxy(new Request(`${baseWithoutId}/api/roms`));
    expect(missingIdRes.status).toBe(403);
    expect(serverAHits).toHaveLength(1);

    // 3. Wrong connectionId fails closed (403, 0 upstream hits).
    const wrongIdBase = encodeRommProxyBaseUrl(
      connA1.serverUrl,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      'wrong-connection-id-999999',
    );
    const wrongIdRes = await invokeActiveProxy(new Request(`${wrongIdBase}/api/roms`));
    expect(wrongIdRes.status).toBe(403);
    expect(serverAHits).toHaveLength(1);

    // 4. Request escaping configured server base path (/romm -> /admin) fails closed (403).
    const rootBaseWithId = encodeRommProxyBaseUrl(
      originA,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      connA1.connectionId,
    );
    const baseEscapeRes = await invokeActiveProxy(new Request(`${rootBaseWithId}/admin/secret`));
    expect(baseEscapeRes.status).toBe(403);
    expect(serverAHits).toHaveLength(1);

    // 5. Reconnecting to the SAME origin rotates connectionId; old connectionIdA1 immediately fails closed (403).
    const connA2 = await store.save({
      serverUrl: `${originA}/romm`,
      authHeader: 'Bearer main-process-token-A2',
      username: 'player_a2',
    });
    expect(connA2.connectionId).not.toBe(connA1.connectionId);

    const staleRes = await invokeActiveProxy(new Request(`${baseA1}/api/roms`));
    expect(staleRes.status).toBe(403);
    expect(serverAHits).toHaveLength(1);

    const baseA2 = encodeRommProxyBaseUrl(
      connA2.serverUrl,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      connA2.connectionId,
    );
    const freshRes = await invokeActiveProxy(new Request(`${baseA2}/api/roms`));
    expect(freshRes.status).toBe(200);
    expect(serverAHits).toHaveLength(2);
    expect(serverAHits[1].authorization).toBe('Bearer main-process-token-A2');

    // 6. Switching to Server B evicts Server A from allowlist immediately.
    const connB = await store.save({
      serverUrl: originB,
      authHeader: 'Bearer main-process-token-B',
      username: 'player_b',
    });
    expect(allowlist.isAllowed(originA)).toBe(false);
    expect(allowlist.isAllowed(originB)).toBe(true);

    const oldServerARes = await invokeActiveProxy(new Request(`${baseA2}/api/roms`));
    expect(oldServerARes.status).toBe(403);
    expect(serverAHits).toHaveLength(2);

    const baseB = encodeRommProxyBaseUrl(
      connB.serverUrl,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      connB.connectionId,
    );
    const serverBRes = await invokeActiveProxy(new Request(`${baseB}/api/platforms`));
    expect(serverBRes.status).toBe(200);
    expect(serverBHits).toBe(1);

    // 7. Disconnect clears allowlist and rejects subsequent requests with 0 hits.
    await store.clear();
    expect(allowlist.list()).toEqual([]);
    const afterDisconnectRes = await invokeActiveProxy(new Request(`${baseB}/api/platforms`));
    expect(afterDisconnectRes.status).toBe(403);
    expect(serverBHits).toBe(1);
  });

  it('blocks SSRF redirects to cloud metadata or unconfigured origins with 403', async () => {
    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-metadata') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      if (req.url === '/redirect-unconfigured') {
        res.writeHead(302, { Location: 'http://127.0.0.1:65432/secret' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new RommServerOriginAllowlist(null, [sourceOrigin]);
    const proxyBase = encodeRommProxyBaseUrl(sourceOrigin, INTERNAL_ROMM_COMPANION_ORIGIN);

    const metaRes = await handleRommProxyRequest(new Request(`${proxyBase}/redirect-metadata`), {
      allowlist,
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfiguredRedirectRes = await handleRommProxyRequest(
      new Request(`${proxyBase}/redirect-unconfigured`),
      {
        allowlist,
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      },
    );
    expect(unconfiguredRedirectRes.status).toBe(403);
  });

  it('strips Authorization, Cookie, token headers, and credential query params on bodyless cross-origin redirects', async () => {
    let seenHeaders: Record<string, string | undefined> = {};
    let seenUrl = '';

    const targetServer = http.createServer((req, res) => {
      seenUrl = req.url || '';
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        'x-api-key': req.headers['x-api-key'] as string | undefined,
        'x-auth-token': req.headers['x-auth-token'] as string | undefined,
        'x-romm-token': req.headers['x-romm-token'] as string | undefined,
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((_req, res) => {
      res.writeHead(302, {
        Location: `${targetOrigin}/api/heartbeat?ts=42&token=leaked-token&access_token=leaked-at&api_key=leaked-key&password=secret`,
      });
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new RommServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeRommProxyBaseUrl(sourceOrigin, INTERNAL_ROMM_COMPANION_ORIGIN);

    const res = await handleRommProxyRequest(
      new Request(`${proxyBase}/api/redirect-get`, {
        method: 'GET',
        headers: {
          cookie: 'romm_session=sensitive-cookie',
          'x-api-key': 'sensitive-key',
          'x-auth-token': 'sensitive-auth-token',
          'x-romm-token': 'sensitive-romm-token',
        },
      }),
      {
        allowlist,
        getAuthHeaderForOrigin: (origin) =>
          origin === sourceOrigin ? 'Bearer secret-romm-bearer' : null,
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      },
    );

    expect(res.status).toBe(200);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenHeaders['x-api-key']).toBeUndefined();
    expect(seenHeaders['x-auth-token']).toBeUndefined();
    expect(seenHeaders['x-romm-token']).toBeUndefined();
    expect(seenUrl).toBe('/api/heartbeat?ts=42');
  });

  it('rejects all cross-origin 307 and 308 redirects (both POST with body and GET) with 403 and 0 bytes forwarded, while stripping credentials on 303 POST->GET', async () => {
    let targetHitCount = 0;
    let targetBytesReceived = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetUrl = '';
    let lastTargetHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      lastTargetUrl = req.url || '';
      lastTargetHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        'x-api-key': req.headers['x-api-key'] as string | undefined,
      };
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        targetBytesReceived += Buffer.concat(chunks).length;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/redirect-307') {
        res.writeHead(307, { Location: `${targetOrigin}/api/token` });
        res.end();
        return;
      }
      if (req.url === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/api/token` });
        res.end();
        return;
      }
      if (req.url === '/redirect-303') {
        res.writeHead(303, { Location: `${targetOrigin}/api/heartbeat?token=strip-me&ok=1` });
        res.end();
        return;
      }
      if (req.url === '/redirect-hop-to-307') {
        res.writeHead(302, { Location: `${targetOrigin}/hop-307` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new RommServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeRommProxyBaseUrl(
      sourceOrigin,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      'conn-redirect-guard-001',
    );

    // Cross-origin 307/308 MUST be rejected for both POST (with body) and GET (bodyless).
    for (const [pathSegment, expectedStatus] of [
      ['/redirect-307', 307],
      ['/redirect-308', 308],
    ] as const) {
      const postRes = await handleRommProxyRequest(
        new Request(`${proxyBase}${pathSegment}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            cookie: 'romm_session=secret',
            origin: INTERNAL_ROMM_COMPANION_ORIGIN,
          },
          body: 'grant_type=password&username=retro_player&password=top-secret-password',
        }),
        {
          allowlist,
          getAuthHeaderForOrigin: (origin) =>
            origin === sourceOrigin ? 'Bearer secret-romm-token' : null,
          rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        },
      );
      expect(postRes.status).toBe(403);
      const postBody = (await postRes.json()) as { error: string };
      expect(postBody.error).toBe(
        `Upstream cross-origin ${expectedStatus} redirect is forbidden.`,
      );

      const getRes = await handleRommProxyRequest(
        new Request(`${proxyBase}${pathSegment}`, {
          method: 'GET',
          headers: {
            origin: INTERNAL_ROMM_COMPANION_ORIGIN,
          },
        }),
        {
          allowlist,
          getAuthHeaderForOrigin: (origin) =>
            origin === sourceOrigin ? 'Bearer secret-romm-token' : null,
          rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        },
      );
      expect(getRes.status).toBe(403);
      const getBody = (await getRes.json()) as { error: string };
      expect(getBody.error).toBe(
        `Upstream cross-origin ${expectedStatus} redirect is forbidden.`,
      );
    }

    // Zero hits & zero bytes forwarded to target server across all 307 and 308 requests.
    expect(targetHitCount).toBe(0);
    expect(targetBytesReceived).toBe(0);

    // Cross-origin 303 converts POST -> bodyless GET and strips headers + credential query params.
    const seeOtherRes = await handleRommProxyRequest(
      new Request(`${proxyBase}/redirect-303`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'romm_session=secret',
          origin: INTERNAL_ROMM_COMPANION_ORIGIN,
        },
        body: JSON.stringify({ test: 'converted-to-get' }),
      }),
      {
        allowlist,
        getAuthHeaderForOrigin: (origin) =>
          origin === sourceOrigin ? 'Bearer secret-romm-token' : null,
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      },
    );
    expect(seeOtherRes.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(targetBytesReceived).toBe(0);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetUrl).toBe('/api/heartbeat?ok=1');
    expect(lastTargetHeaders.authorization).toBeUndefined();
    expect(lastTargetHeaders.cookie).toBeUndefined();
    expect(lastTargetHeaders['x-api-key']).toBeUndefined();
  });

  it('enforces mutating request connectionId guard across POST/PUT/PATCH/DELETE and aborts mid-flight on connection switch or disconnect', async () => {
    let upstreamHits = 0;
    const upstreamServer = http.createServer((_req, res) => {
      upstreamHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => upstreamServer.close(() => resolve())));
    const origin = `http://127.0.0.1:${(upstreamServer.address() as { port: number }).port}`;

    const allowlist = new RommServerOriginAllowlist(null);
    const store = new RommConnectionStore(null, allowlist);
    const conn1 = await store.save({
      serverUrl: origin,
      authHeader: 'Bearer token-conn-1',
      username: 'player1',
    });

    const baseWithoutId = encodeRommProxyBaseUrl(origin, INTERNAL_ROMM_COMPANION_ORIGIN);
    const baseWithConn1 = encodeRommProxyBaseUrl(
      origin,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      conn1.connectionId,
    );

    // 1. Every mutating method WITHOUT connectionId fails closed (403, 0 upstream hits),
    //    even when requireActiveConnection is not explicitly set.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const res = await handleRommProxyRequest(
        new Request(`${baseWithoutId}/api/collections`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: method === 'DELETE' ? undefined : JSON.stringify({ name: 'test' }),
        }),
        {
          allowlist,
          rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        },
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toMatch(/connectionId/i);
    }
    expect(upstreamHits).toBe(0);

    // 2. Mutating request whose active connection is cleared mid-flight (while buffering body)
    //    fails closed with 403 and sends ZERO bytes upstream.
    const encoder = new TextEncoder();
    const slowBodyStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode('{"part":1'));
        await store.clear();
        controller.enqueue(encoder.encode(',"part":2}'));
        controller.close();
      },
    });
    const midFlightReq = new Request(`${baseWithConn1}/api/collections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: slowBodyStream,
      duplex: 'half',
    } as RequestInit);

    const midFlightRes = await handleRommProxyRequest(midFlightReq, {
      allowlist,
      getActiveConnection: () => store.getActiveConnection(),
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      requireActiveConnection: true,
    });
    expect(midFlightRes.status).toBe(403);
    expect(upstreamHits).toBe(0);

    // 3. Reconnect with a fresh connectionId allows the bound mutating request cleanly.
    const conn2 = await store.save({
      serverUrl: origin,
      authHeader: 'Bearer token-conn-2',
      username: 'player2',
    });
    const baseWithConn2 = encodeRommProxyBaseUrl(
      origin,
      INTERNAL_ROMM_COMPANION_ORIGIN,
      conn2.connectionId,
    );
    const allowedPost = await handleRommProxyRequest(
      new Request(`${baseWithConn2}/api/collections`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'ok' }),
      }),
      {
        allowlist,
        getActiveConnection: () => store.getActiveConnection(),
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        requireActiveConnection: true,
      },
    );
    expect(allowedPost.status).toBe(200);
    expect(upstreamHits).toBe(1);
  });

  it('rejects multi-hop cross-origin 307/308 redirects after an earlier cross-origin 302 hop', async () => {
    let finalTargetHits = 0;
    const secondaryServer = http.createServer((req, res) => {
      if (req.url === '/hop-307') {
        res.writeHead(307, { Location: '/final-secret' });
        res.end();
        return;
      }
      finalTargetHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });
    await new Promise<void>((resolve) => secondaryServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => secondaryServer.close(() => resolve())));
    const secondaryOrigin = `http://127.0.0.1:${(secondaryServer.address() as { port: number }).port}`;

    const sourceServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `${secondaryOrigin}/hop-307` });
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourceOrigin = `http://127.0.0.1:${(sourceServer.address() as { port: number }).port}`;

    const allowlist = new RommServerOriginAllowlist(null, [sourceOrigin, secondaryOrigin]);
    const proxyBase = encodeRommProxyBaseUrl(sourceOrigin, INTERNAL_ROMM_COMPANION_ORIGIN);

    const res = await handleRommProxyRequest(new Request(`${proxyBase}/start`), {
      allowlist,
      getAuthHeaderForOrigin: (origin) =>
        origin === sourceOrigin ? 'Bearer secret-romm-token' : null,
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
    });
    expect(res.status).toBe(403);
    expect(finalTargetHits).toBe(0);
  });
});
