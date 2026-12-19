import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeRommProxyBaseUrl,
  handleRommProxyRequest,
  INTERNAL_ROMM_COMPANION_ORIGIN,
  parseRommProxyRequestUrl,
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

  it('rejects non-HTTP(S) schemes, cloud metadata hosts, link-local hosts, embedded credentials, and control chars', () => {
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
    );
    const parsed = parseRommProxyRequestUrl(new URL(`${ipv6Encoded}/api/roms?platform_id=1`));
    expect(parsed.targetOrigin).toBe('http://[::1]:8080');
    expect(parsed.targetUrl.href).toBe('http://[::1]:8080/api/roms?platform_id=1');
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

  it('strips Authorization, Cookie, and x-api-key on bodyless cross-origin redirects', async () => {
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        'x-api-key': req.headers['x-api-key'] as string | undefined,
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `${targetOrigin}/api/heartbeat` });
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
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307 and 308 POST redirects carrying a request body, while stripping credentials on 303 POST->GET', async () => {
    let targetHitCount = 0;
    let targetBytesReceived = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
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
        res.writeHead(303, { Location: `${targetOrigin}/api/heartbeat` });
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
    const proxyBase = encodeRommProxyBaseUrl(sourceOrigin, INTERNAL_ROMM_COMPANION_ORIGIN);

    for (const pathSegment of ['/redirect-307', '/redirect-308']) {
      const res = await handleRommProxyRequest(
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
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('Upstream cross-origin redirect with request body is forbidden.');
    }

    // Zero hits & zero bytes forwarded to target server across both 307 and 308
    expect(targetHitCount).toBe(0);
    expect(targetBytesReceived).toBe(0);

    // Cross-origin 303 converts POST -> bodyless GET and strips authorization, cookie, x-api-key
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
    expect(lastTargetHeaders.authorization).toBeUndefined();
    expect(lastTargetHeaders.cookie).toBeUndefined();
    expect(lastTargetHeaders['x-api-key']).toBeUndefined();
  });
});
