import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const ROMM_PROXY_PREFIX = '/_romm_proxy';
export const INTERNAL_ROMM_COMPANION_ORIGIN = 'https://romm.invalid';

const DEFAULT_ROMM_OAUTH_SCOPES =
  'me.read platforms.read roms.read collections.read assets.read roms.user.read';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'instance-data',
  'metadata',
  'metadata.google.internal',
  'romm.invalid',
]);

const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = [
  'authorization',
  'cookie',
  'x-api-key',
] as const;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  ...CREDENTIAL_REQUEST_HEADERS,
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
] as const;

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export type RommAuthScheme = 'Bearer' | 'Basic';

export type RommAuthInput =
  | {
      readonly mode: 'password';
      readonly username: string;
      readonly password: string;
    }
  | {
      readonly mode: 'token';
      readonly token: string;
    }
  | {
      readonly mode: 'basic';
      readonly username: string;
      readonly password: string;
    };

export interface RommSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface RommConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: RommAuthScheme;
  readonly authHeader: string;
  readonly refreshToken: string | null;
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
  readonly connectedAt: string;
}

export interface RommPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: RommAuthScheme;
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
  readonly connectedAt: string;
}

export interface VerifiedRommConnection {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: RommAuthScheme;
  readonly authHeader: string;
  readonly refreshToken: string | null;
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
}

export interface VerifiedRommPublicConnection {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: RommAuthScheme;
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
}

export interface RommProxyHandlerOptions {
  readonly allowlist: RommServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getAuthHeaderForOrigin?: (origin: string) => string | null | undefined;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedRommProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
}

export class RommProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'RommProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function validateRommAuthHeader(rawAuthHeader: string): {
  readonly authScheme: RommAuthScheme;
  readonly authHeader: string;
} {
  if (typeof rawAuthHeader !== 'string') {
    throw new RommProxyValidationError('RomM authorization credential must be a string.');
  }
  const trimmed = rawAuthHeader.trim();
  if (!trimmed || trimmed.length > 4096 || hasControlChars(trimmed)) {
    throw new RommProxyValidationError(
      'RomM authorization credential is empty or contains invalid characters.',
    );
  }
  if (/^Bearer\s+\S+$/u.test(trimmed)) {
    return { authScheme: 'Bearer', authHeader: trimmed };
  }
  if (/^Basic\s+[A-Za-z0-9+/=]+$/u.test(trimmed)) {
    return { authScheme: 'Basic', authHeader: trimmed };
  }
  throw new RommProxyValidationError(
    'RomM authorization header must use Bearer or Basic scheme.',
  );
}

export function normalizeRommTokenInput(rawToken: string): {
  readonly authScheme: RommAuthScheme;
  readonly authHeader: string;
} {
  if (typeof rawToken !== 'string') {
    throw new RommProxyValidationError('RomM API token must be a string.');
  }
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > 4096 || hasControlChars(trimmed)) {
    throw new RommProxyValidationError('RomM API token is empty or contains invalid characters.');
  }
  if (/^Bearer\s+/iu.test(trimmed)) {
    const tokenPart = trimmed.replace(/^Bearer\s+/iu, '').trim();
    if (!tokenPart || /\s/u.test(tokenPart)) {
      throw new RommProxyValidationError('RomM Bearer token is invalid.');
    }
    return { authScheme: 'Bearer', authHeader: `Bearer ${tokenPart}` };
  }
  if (/^Basic\s+/iu.test(trimmed)) {
    const basicPart = trimmed.replace(/^Basic\s+/iu, '').trim();
    if (!basicPart || !/^[A-Za-z0-9+/=]+$/u.test(basicPart)) {
      throw new RommProxyValidationError('RomM Basic credential is invalid.');
    }
    return { authScheme: 'Basic', authHeader: `Basic ${basicPart}` };
  }
  if (/\s/u.test(trimmed)) {
    throw new RommProxyValidationError('RomM API token must not contain whitespace.');
  }
  return { authScheme: 'Bearer', authHeader: `Bearer ${trimmed}` };
}

export function validateRommServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new RommProxyValidationError('RomM server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new RommProxyValidationError(
      'RomM server URL is empty or contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RommProxyValidationError(
      'RomM server URL must be a valid absolute HTTP(S) URL.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RommProxyValidationError(
      'Only http:// and https:// RomM server URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new RommProxyValidationError('RomM server URL must not embed credentials.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new RommProxyValidationError(
      `RomM server host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }

  if (isRommProxyPathname(parsed.pathname)) {
    throw new RommProxyValidationError(
      'RomM server URL cannot target the local proxy path.',
    );
  }

  return parsed.origin;
}

export function normalizeRommServerUrl(rawUrl: string): string {
  const origin = validateRommServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '').replace(/\/api$/iu, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
  return `${origin}${subpath}`;
}

export function toPublicConnectionProfile(
  profile: RommConnectionProfile,
): RommPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    authScheme: profile.authScheme,
    serverVersion: profile.serverVersion,
    userId: profile.userId,
    username: profile.username,
    userEmail: profile.userEmail,
    userRole: profile.userRole,
    connectedAt: profile.connectedAt,
  };
}

export function toPublicVerifiedConnection(
  verified: VerifiedRommConnection,
): VerifiedRommPublicConnection {
  return {
    serverUrl: verified.serverUrl,
    serverOrigin: verified.serverOrigin,
    authScheme: verified.authScheme,
    serverVersion: verified.serverVersion,
    userId: verified.userId,
    username: verified.username,
    userEmail: verified.userEmail,
    userRole: verified.userRole,
  };
}

export class RommServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;

  constructor(storageFilePath: null | string = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateRommServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateRommServerOrigin(rawUrl);
    if (!this.origins.has(canonical)) {
      this.origins.add(canonical);
      await this.persist();
    }
    return canonical;
  }

  isAllowed(origin: string): boolean {
    try {
      const canonical = validateRommServerOrigin(origin);
      return this.origins.has(canonical);
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (!Array.isArray(parsed?.origins)) {
        return;
      }
      for (const item of parsed.origins) {
        if (typeof item !== 'string') {
          continue;
        }
        try {
          this.origins.add(validateRommServerOrigin(item));
        } catch {
          // Skip invalid or retired origins.
        }
      }
    } catch {
      // Allowlist file does not exist yet on fresh install.
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item !== 'string' || !item.trim()) {
        continue;
      }
      try {
        next.add(validateRommServerOrigin(item));
      } catch {
        // Ignore invalid URL drafts.
      }
    }
    this.origins.clear();
    for (const origin of next) {
      this.origins.add(origin);
    }
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const dir = path.dirname(this.storageFilePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    await writeFile(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly authHeader?: unknown;
  readonly authHeaderEncrypted?: unknown;
  readonly refreshToken?: unknown;
  readonly refreshTokenEncrypted?: unknown;
  readonly serverVersion?: unknown;
  readonly userId?: unknown;
  readonly username?: unknown;
  readonly userEmail?: unknown;
  readonly userRole?: unknown;
  readonly connectedAt?: unknown;
}

export class RommConnectionStore {
  private profile: RommConnectionProfile | null = null;

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: RommServerOriginAllowlist,
    private readonly cipher?: RommSecretCipher,
  ) {}

  get(): RommConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): RommPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getAuthHeaderForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateRommServerOrigin(origin);
      return canonical === this.profile.serverOrigin ? this.profile.authHeader : null;
    } catch {
      return null;
    }
  }

  async load(): Promise<RommConnectionProfile | null> {
    if (!this.storageFilePath) {
      return this.profile;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
      const serverUrl = normalizeRommServerUrl(
        typeof parsed?.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;

      let rawAuthHeader = '';
      if (
        typeof parsed?.authHeaderEncrypted === 'string' &&
        parsed.authHeaderEncrypted.trim() &&
        this.cipher?.isAvailable()
      ) {
        rawAuthHeader = this.cipher.decrypt(parsed.authHeaderEncrypted);
      } else if (typeof parsed?.authHeader === 'string' && parsed.authHeader.trim()) {
        rawAuthHeader = parsed.authHeader;
      } else {
        this.profile = null;
        return null;
      }

      const validatedAuth = validateRommAuthHeader(rawAuthHeader);

      let refreshToken: string | null = null;
      if (
        typeof parsed?.refreshTokenEncrypted === 'string' &&
        parsed.refreshTokenEncrypted.trim() &&
        this.cipher?.isAvailable()
      ) {
        const decrypted = this.cipher.decrypt(parsed.refreshTokenEncrypted).trim();
        refreshToken = decrypted && !hasControlChars(decrypted) ? decrypted : null;
      } else if (typeof parsed?.refreshToken === 'string' && parsed.refreshToken.trim()) {
        const plain = parsed.refreshToken.trim();
        refreshToken = !hasControlChars(plain) ? plain : null;
      }

      this.profile = {
        serverUrl,
        serverOrigin,
        authScheme: validatedAuth.authScheme,
        authHeader: validatedAuth.authHeader,
        refreshToken,
        serverVersion:
          typeof parsed.serverVersion === 'string' && parsed.serverVersion.trim()
            ? parsed.serverVersion.trim()
            : null,
        userId:
          typeof parsed.userId === 'number' && Number.isSafeInteger(parsed.userId)
            ? parsed.userId
            : null,
        username:
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim()
            : null,
        userEmail:
          typeof parsed.userEmail === 'string' && parsed.userEmail.trim()
            ? parsed.userEmail.trim()
            : null,
        userRole:
          typeof parsed.userRole === 'string' && parsed.userRole.trim()
            ? parsed.userRole.trim()
            : null,
        connectedAt:
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString(),
      };
      await this.allowlist.syncOrigins([serverOrigin]);
      return this.profile;
    } catch {
      this.profile = null;
      return null;
    }
  }

  async save(input: {
    readonly serverUrl: string;
    readonly authHeader: string;
    readonly refreshToken?: string | null;
    readonly serverVersion?: string | null;
    readonly userId?: number | null;
    readonly username?: string | null;
    readonly userEmail?: string | null;
    readonly userRole?: string | null;
    readonly connectedAt?: string;
  }): Promise<RommConnectionProfile> {
    const serverUrl = normalizeRommServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const validatedAuth = validateRommAuthHeader(input.authHeader);
    const refreshToken =
      typeof input.refreshToken === 'string' &&
      input.refreshToken.trim() &&
      !hasControlChars(input.refreshToken.trim())
        ? input.refreshToken.trim()
        : null;

    const next: RommConnectionProfile = {
      serverUrl,
      serverOrigin,
      authScheme: validatedAuth.authScheme,
      authHeader: validatedAuth.authHeader,
      refreshToken,
      serverVersion:
        typeof input.serverVersion === 'string' && input.serverVersion.trim()
          ? input.serverVersion.trim()
          : null,
      userId:
        typeof input.userId === 'number' && Number.isSafeInteger(input.userId)
          ? input.userId
          : null,
      username:
        typeof input.username === 'string' && input.username.trim()
          ? input.username.trim()
          : null,
      userEmail:
        typeof input.userEmail === 'string' && input.userEmail.trim()
          ? input.userEmail.trim()
          : null,
      userRole:
        typeof input.userRole === 'string' && input.userRole.trim()
          ? input.userRole.trim()
          : null,
      connectedAt: input.connectedAt ?? new Date().toISOString(),
    };

    this.profile = next;
    await this.allowlist.syncOrigins([serverOrigin]);

    if (this.storageFilePath) {
      const dir = path.dirname(this.storageFilePath);
      await mkdir(dir, { mode: 0o700, recursive: true });
      const canEncrypt = Boolean(this.cipher?.isAvailable());
      const encryptedAuth = canEncrypt ? this.cipher!.encrypt(next.authHeader) : null;
      const encryptedRefresh =
        canEncrypt && next.refreshToken ? this.cipher!.encrypt(next.refreshToken) : null;

      const diskPayload: Record<string, unknown> = {
        serverUrl: next.serverUrl,
        ...(encryptedAuth
          ? { authHeaderEncrypted: encryptedAuth }
          : { authHeader: next.authHeader }),
        ...(next.refreshToken
          ? encryptedRefresh
            ? { refreshTokenEncrypted: encryptedRefresh }
            : { refreshToken: next.refreshToken }
          : {}),
        serverVersion: next.serverVersion,
        userId: next.userId,
        username: next.username,
        userEmail: next.userEmail,
        userRole: next.userRole,
        connectedAt: next.connectedAt,
      };
      await writeFile(
        this.storageFilePath,
        `${JSON.stringify(diskPayload, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600 },
      );
    }

    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true });
    }
  }
}

export function encodeRommProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${ROMM_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) {
    return trimmed.replace(/\/+$/u, '');
  }

  const normalizedServerUrl = normalizeRommServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;

  return `${normalizedProxyOrigin}${ROMM_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function isRommProxyPathname(pathname: string): boolean {
  return pathname === ROMM_PROXY_PREFIX || pathname.startsWith(`${ROMM_PROXY_PREFIX}/`);
}

export function parseRommProxyRequestUrl(requestUrl: URL): ParsedRommProxyTarget {
  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new RommProxyValidationError('Proxy request URL contains control characters.');
  }

  const prefixWithSlash = `${ROMM_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new RommProxyValidationError('Invalid RomM proxy path prefix.');
  }

  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';

  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new RommProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new RommProxyValidationError('Proxy target host segment is missing.');
  }

  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new RommProxyValidationError(
      'Proxy target host segment has invalid percent-encoding.',
    );
  }

  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new RommProxyValidationError(
      'Proxy target host segment contains forbidden characters.',
    );
  }

  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new RommProxyValidationError('Proxy target host is not a valid origin.');
  }

  if (
    candidateBase.host.toLowerCase() !== decodedHost.toLowerCase() ||
    candidateBase.pathname !== '/'
  ) {
    throw new RommProxyValidationError(
      'Proxy target host failed canonical host verification.',
    );
  }

  const targetOrigin = validateRommServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const restPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = restPath;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new RommProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl };
}

export async function handleRommProxyRequest(
  request: Request,
  options: RommProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');

  if (
    secFetchSite === 'cross-site' ||
    (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to RomM companion proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  let parsedTarget: ParsedRommProxyTarget;
  try {
    parsedTarget = parseRommProxyRequestUrl(new URL(request.url));
  } catch (error) {
    const status = error instanceof RommProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid RomM proxy URL.';
    return Response.json({ error: message }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target RomM server origin is not authorized.' },
      { status: 403 },
    );
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  // Attach configured RomM auth header strictly in main process for the configured origin.
  const storedAuthHeader = options.getAuthHeaderForOrigin?.(parsedTarget.targetOrigin);
  if (storedAuthHeader && !hasControlChars(storedAuthHeader)) {
    forwardedHeaders.set('authorization', storedAuthHeader);
  }

  // Request unencoded upstream bytes so Content-Length and image/media streams remain exact.
  forwardedHeaders.set('accept-encoding', 'identity');

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) {
    signals.push(options.signal);
  }
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) {
        break;
      }

      const locationHeader = upstream.headers.get('location');
      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Upstream RomM server returned an invalid or excessive redirect.' },
          { status: 502 },
        );
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateRommServerOrigin(nextUrl.origin);
      } catch (error) {
        const status = error instanceof RommProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: 'Upstream redirect target was blocked by security policy.' },
          { status },
        );
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json(
          { error: 'Upstream redirect to an unconfigured server origin is forbidden.' },
          { status: 403 },
        );
      }

      if (
        upstream.status === 303 ||
        ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
      }

      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      {
        error:
          error instanceof Error
            ? `Unable to reach RomM server: ${error.message}`
            : 'Unable to reach RomM server.',
      },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from RomM server.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) {
      return;
    }
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) {
      return;
    }
    responseHeaders.set(key, value);
  });

  responseHeaders.set('x-content-type-options', 'nosniff');
  if (!isMediaContentType(responseHeaders.get('content-type'))) {
    responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");
  }

  const statusWithoutBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function verifyRommServerConnection(options: {
  readonly serverUrl: string;
  readonly auth: RommAuthInput;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<VerifiedRommConnection> {
  const serverUrl = normalizeRommServerUrl(options.serverUrl);
  const serverOrigin = new URL(serverUrl).origin;
  const allowlist = new RommServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeRommProxyBaseUrl(serverUrl, INTERNAL_ROMM_COMPANION_ORIGIN);
  const timeoutMs = options.timeoutMs ?? 15_000;

  // 1. Verify RomM server heartbeat & extract version
  const heartbeatRes = await handleRommProxyRequest(
    new Request(`${proxyBase}/api/heartbeat`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    {
      allowlist,
      fetchImpl: options.fetchImpl,
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      timeoutMs,
    },
  );
  if (!heartbeatRes.ok) {
    const detail = await readErrorSummary(heartbeatRes);
    throw new RommProxyValidationError(
      `RomM server /api/heartbeat failed (HTTP ${heartbeatRes.status})${detail ? `: ${detail}` : ''}.`,
      heartbeatRes.status,
    );
  }
  const heartbeatPayload = (await safeReadJson(heartbeatRes)) as {
    SYSTEM?: { VERSION?: unknown };
    version?: unknown;
  } | null;
  if (!heartbeatPayload || typeof heartbeatPayload !== 'object') {
    throw new RommProxyValidationError(
      'Server did not return a valid JSON payload from /api/heartbeat; verify this is a RomM server.',
      502,
    );
  }
  const rawVersion =
    typeof heartbeatPayload.SYSTEM?.VERSION === 'string'
      ? heartbeatPayload.SYSTEM.VERSION.trim()
      : typeof heartbeatPayload.version === 'string'
        ? heartbeatPayload.version.trim()
        : '';
  const serverVersion = rawVersion || null;

  // 2. Resolve Authorization header (POST /api/token OAuth2 exchange, Bearer token, or Basic)
  let authScheme: RommAuthScheme;
  let authHeader: string;
  let refreshToken: string | null = null;

  if (options.auth.mode === 'password') {
    const username = options.auth.username.trim();
    const password = options.auth.password;
    if (!username || !password || hasControlChars(username) || hasControlChars(password)) {
      throw new RommProxyValidationError('Enter both a valid RomM username and password.');
    }

    const formBody = new URLSearchParams({
      grant_type: 'password',
      username,
      password,
      scope: DEFAULT_ROMM_OAUTH_SCOPES,
    });

    const tokenRes = await handleRommProxyRequest(
      new Request(`${proxyBase}/api/token`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
      }),
      {
        allowlist,
        fetchImpl: options.fetchImpl,
        rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
        timeoutMs,
      },
    );

    if (!tokenRes.ok) {
      const detail = await readErrorSummary(tokenRes);
      const hint =
        tokenRes.status === 401 || tokenRes.status === 403
          ? 'Invalid RomM username, password, or insufficient scopes'
          : `RomM token exchange failed (HTTP ${tokenRes.status})`;
      throw new RommProxyValidationError(
        `${hint}${detail ? `: ${detail}` : ''}.`,
        tokenRes.status,
      );
    }

    const tokenPayload = (await safeReadJson(tokenRes)) as {
      access_token?: unknown;
      refresh_token?: unknown;
    } | null;
    if (
      !tokenPayload ||
      typeof tokenPayload.access_token !== 'string' ||
      !tokenPayload.access_token.trim()
    ) {
      throw new RommProxyValidationError(
        'RomM /api/token response did not contain a valid access_token.',
        502,
      );
    }

    const normalized = normalizeRommTokenInput(tokenPayload.access_token);
    authScheme = normalized.authScheme;
    authHeader = normalized.authHeader;
    if (
      typeof tokenPayload.refresh_token === 'string' &&
      tokenPayload.refresh_token.trim() &&
      !hasControlChars(tokenPayload.refresh_token.trim())
    ) {
      refreshToken = tokenPayload.refresh_token.trim();
    }
  } else if (options.auth.mode === 'basic') {
    const username = options.auth.username.trim();
    const password = options.auth.password;
    if (!username || !password || hasControlChars(username) || hasControlChars(password)) {
      throw new RommProxyValidationError('Enter both a valid RomM username and password.');
    }
    const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    authScheme = 'Basic';
    authHeader = `Basic ${encoded}`;
  } else {
    const normalized = normalizeRommTokenInput(options.auth.token);
    authScheme = normalized.authScheme;
    authHeader = normalized.authHeader;
  }

  // 3. Verify authenticated identity via GET /api/users/me
  const meRes = await handleRommProxyRequest(
    new Request(`${proxyBase}/api/users/me`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    {
      allowlist,
      fetchImpl: options.fetchImpl,
      getAuthHeaderForOrigin: (origin) => (origin === serverOrigin ? authHeader : null),
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      timeoutMs,
    },
  );
  if (!meRes.ok) {
    const detail = await readErrorSummary(meRes);
    const hint =
      meRes.status === 401 || meRes.status === 403
        ? 'RomM authentication rejected or missing me.read permission'
        : `Failed to verify RomM user via /api/users/me (HTTP ${meRes.status})`;
    throw new RommProxyValidationError(`${hint}${detail ? `: ${detail}` : ''}.`, meRes.status);
  }

  const mePayload = (await safeReadJson(meRes)) as {
    id?: unknown;
    username?: unknown;
    email?: unknown;
    role?: unknown;
  } | null;
  if (
    !mePayload ||
    typeof mePayload !== 'object' ||
    typeof mePayload.username !== 'string' ||
    !mePayload.username.trim()
  ) {
    throw new RommProxyValidationError(
      'Server returned an invalid /api/users/me profile.',
      502,
    );
  }

  const userId =
    typeof mePayload.id === 'number' && Number.isSafeInteger(mePayload.id)
      ? mePayload.id
      : null;

  return {
    serverUrl,
    serverOrigin,
    authScheme,
    authHeader,
    refreshToken,
    serverVersion,
    userId,
    username: mePayload.username.trim(),
    userEmail:
      typeof mePayload.email === 'string' && mePayload.email.trim()
        ? mePayload.email.trim()
        : null,
    userRole:
      typeof mePayload.role === 'string' && mePayload.role.trim() ? mePayload.role.trim() : null,
  };
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function readErrorSummary(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as {
        detail?: unknown;
        message?: unknown;
        error?: unknown;
      };
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim().slice(0, 160);
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim().slice(0, 160);
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim().slice(0, 160);
      }
    } catch {
      // Plain text error body
    }
    return text.slice(0, 160);
  } catch {
    return '';
  }
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (BLOCKED_METADATA_HOSTS.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.invalid')) {
    return true;
  }
  if (normalized.startsWith('169.254.')) {
    return true;
  }
  if (
    normalized.startsWith('[fe80:') ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

function isMediaContentType(contentType: null | string): boolean {
  if (!contentType) {
    return false;
  }
  const lower = contentType.trim().toLowerCase();
  return (
    lower.startsWith('image/') ||
    lower.startsWith('audio/') ||
    lower.startsWith('video/') ||
    lower === 'application/pdf'
  );
}
