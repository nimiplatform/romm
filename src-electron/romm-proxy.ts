import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

function timingSafeEqualsUtf8(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, 'utf8');
  const rightBuf = Buffer.from(right, 'utf8');
  if (leftBuf.length === 0 || leftBuf.length !== rightBuf.length) {
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

const fileWriteQueues = new Map<string, Promise<void>>();

function canonicalFileQueueKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function runSerializedFileOp<T>(filePath: string, op: () => Promise<T>): Promise<T> {
  const key = canonicalFileQueueKey(filePath);
  const previous = fileWriteQueues.get(key) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => currentGate);
  fileWriteQueues.set(key, chained);

  await previous.catch(() => undefined);
  try {
    return await op();
  } finally {
    releaseCurrent();
    if (fileWriteQueues.get(key) === chained) {
      fileWriteQueues.delete(key);
    }
  }
}

async function renameWithWindowsRetry(tempPath: string, targetPath: string): Promise<void> {
  const maxAttempts = process.platform === 'win32' ? 5 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await rename(tempPath, targetPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (
        attempt < maxAttempts &&
        process.platform === 'win32' &&
        (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')
      ) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 15));
        continue;
      }
      throw error;
    }
  }
}

async function atomicWriteFile0600(filePath: string, content: string): Promise<void> {
  await runSerializedFileOp(filePath, async () => {
    const dir = path.dirname(filePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
    try {
      await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
      await renameWithWindowsRetry(tempPath, filePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}

async function serializedReadFile(filePath: string): Promise<string> {
  return runSerializedFileOp(filePath, () => readFile(filePath, 'utf8'));
}

async function serializedRemoveFile(filePath: string): Promise<void> {
  await runSerializedFileOp(filePath, async () => {
    await rm(filePath, { force: true });
  });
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
const MUTATING_METHODS = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = [
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-access-token',
  'x-romm-token',
  'x-token',
  'x-csrf-token',
] as const;

export const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'auth',
  'auth_token',
  'authorization',
  'bearer',
  'client_secret',
  'cookie',
  'password',
  'pw',
  'refresh_token',
  'secret',
  'session_id',
  'token',
  'x-api-key',
  'x-auth-token',
  'x-romm-token',
]);

const NON_CREDENTIAL_FORWARDED_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
] as const;

const FORWARDED_REQUEST_HEADERS = [
  ...NON_CREDENTIAL_FORWARDED_HEADERS,
  ...CREDENTIAL_REQUEST_HEADERS,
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

export type RommReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface RommReconnectHint {
  readonly serverUrl: string;
  readonly username: string | null;
  readonly reason: RommReconnectReason;
}

export interface RommSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface RommConnectionProfile {
  readonly connectionId: string;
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
  readonly sessionOnly: boolean;
}

export interface RommPublicConnectionProfile {
  readonly connectionId: string;
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: RommAuthScheme;
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
}

export interface RommActiveConnectionBinding {
  readonly connectionId: string;
  readonly serverOrigin: string;
  readonly basePathname: string;
  readonly authHeader: string;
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
  readonly getActiveConnection?: () => RommActiveConnectionBinding | null;
  readonly getActiveServerBasePath?: (origin: string) => string | null;
  readonly getActiveServerOrigin?: () => string | null;
  readonly getAuthHeaderForOrigin?: (
    origin: string,
    connectionId: string | null,
  ) => string | null | undefined;
  readonly rendererOrigin: string;
  readonly requireActiveConnection?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedRommProxyTarget {
  readonly connectionId: string | null;
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
}

export class RommProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'RommProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function validateConnectionId(rawConnectionId: string): string {
  if (typeof rawConnectionId !== 'string') {
    throw new RommProxyValidationError('RomM session connectionId must be a string.');
  }
  const trimmed = rawConnectionId.trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/u.test(trimmed)) {
    throw new RommProxyValidationError('RomM session connectionId is invalid.');
  }
  return trimmed;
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

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new RommProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new RommProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') {
    return [];
  }

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) {
        continue;
      }
      throw new RommProxyValidationError('Proxy target path contains empty segments.', 400);
    }

    if (/%2f|%5c/iu.test(rawSegment)) {
      throw new RommProxyValidationError(
        'Proxy target path segment contains encoded path separators.',
        400,
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new RommProxyValidationError(
        'Proxy target path segment has invalid percent-encoding.',
        400,
      );
    }

    if (decoded.includes('\0') || hasControlChars(decoded)) {
      throw new RommProxyValidationError(
        'Proxy target path segment contains control characters.',
        400,
      );
    }

    if (decoded.includes('/') || decoded.includes('\\')) {
      throw new RommProxyValidationError(
        'Proxy target path segment contains forbidden path separators.',
        400,
      );
    }

    if (decoded === '.' || decoded === '..') {
      throw new RommProxyValidationError(
        'Proxy target path must not contain dot traversal segments.',
        400,
      );
    }

    if (decoded.includes('%')) {
      if (/%2f|%5c/iu.test(decoded)) {
        throw new RommProxyValidationError(
          'Proxy target path segment contains encoded path separators.',
          400,
        );
      }
      try {
        const doubleDecoded = decodeURIComponent(decoded);
        if (doubleDecoded === '.' || doubleDecoded === '..') {
          throw new RommProxyValidationError(
            'Proxy target path must not contain dot traversal segments.',
            400,
          );
        }
        if (doubleDecoded.includes('/') || doubleDecoded.includes('\\')) {
          throw new RommProxyValidationError(
            'Proxy target path segment contains encoded path separators.',
            400,
          );
        }
      } catch (error) {
        if (error instanceof RommProxyValidationError) {
          throw error;
        }
      }
    }

    canonical.push(decoded);
  }

  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

function isPathnameWithinBase(pathname: string, configuredBasePathname: string): boolean {
  const segments = parseCanonicalPathSegments(pathname);
  const baseSegments = parseCanonicalPathSegments(configuredBasePathname);
  return (
    segments.length >= baseSegments.length &&
    baseSegments.every((seg, idx) => segments[idx] === seg)
  );
}

export function stripQueryCredentials(url: URL): void {
  const keysToDelete: string[] = [];
  for (const key of url.searchParams.keys()) {
    if (CREDENTIAL_QUERY_KEYS.has(key.toLowerCase())) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    url.searchParams.delete(key);
  }
}

function stripCrossOriginCredentialHeaders(headers: Headers): void {
  for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
    headers.delete(headerName);
  }
  const extraToDelete: string[] = [];
  headers.forEach((_value, key) => {
    const lower = key.toLowerCase();
    if (/auth|token|cookie|secret|api[-_]?key|session/u.test(lower)) {
      extraToDelete.push(key);
    }
  });
  for (const key of extraToDelete) {
    headers.delete(key);
  }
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
  if (parsed.search || parsed.hash) {
    throw new RommProxyValidationError(
      'RomM server URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = [...parseCanonicalPathSegments(parsed.pathname)];
  if (
    canonicalSegments.length > 0 &&
    canonicalSegments[canonicalSegments.length - 1]?.toLowerCase() === 'api'
  ) {
    canonicalSegments.pop();
  }
  const subpath = canonicalSegments.length > 0 ? buildCanonicalPathname(canonicalSegments) : '';
  return `${origin}${subpath}`;
}

export function toPublicConnectionProfile(
  profile: RommConnectionProfile,
): RommPublicConnectionProfile {
  return {
    connectionId: profile.connectionId,
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    authScheme: profile.authScheme,
    serverVersion: profile.serverVersion,
    userId: profile.userId,
    username: profile.username,
    userEmail: profile.userEmail,
    userRole: profile.userRole,
    connectedAt: profile.connectedAt,
    sessionOnly: profile.sessionOnly,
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
  private opQueue: Promise<void> = Promise.resolve();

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

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opQueue.catch(() => undefined).then(task);
    this.opQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  allowOrigin(rawUrl: string): Promise<string> {
    return this.enqueue(async () => {
      const canonical = validateRommServerOrigin(rawUrl);
      if (!this.origins.has(canonical)) {
        this.origins.add(canonical);
        await this.persist();
      }
      return canonical;
    });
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

  load(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.storageFilePath) {
        return;
      }
      try {
        const raw = await serializedReadFile(this.storageFilePath);
        const parsed = JSON.parse(raw) as { origins?: unknown };
        if (!Array.isArray(parsed?.origins)) {
          return;
        }
        this.origins.clear();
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
    });
  }

  syncOrigins(
    rawUrls: readonly string[],
    options: { readonly persistEmptyOnDisk?: boolean } = {},
  ): Promise<readonly string[]> {
    return this.enqueue(async () => {
      const next = new Set<string>();
      for (const item of rawUrls) {
        if (typeof item !== 'string' || !item.trim()) {
          continue;
        }
        next.add(validateRommServerOrigin(item));
      }
      this.origins.clear();
      for (const origin of next) {
        this.origins.add(origin);
      }
      await this.persist(options.persistEmptyOnDisk ? [] : undefined);
      return this.list();
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      this.origins.clear();
      await this.persist([]);
    });
  }

  private async persist(overrideOrigins?: readonly string[]): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const originsToPersist = overrideOrigins ?? this.list();
    await atomicWriteFile0600(
      this.storageFilePath,
      `${JSON.stringify({ origins: originsToPersist }, null, 2)}\n`,
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly serverOrigin?: unknown;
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
  private reconnectHint: RommReconnectHint | null = null;
  private opQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: RommServerOriginAllowlist,
    private readonly cipher?: RommSecretCipher,
  ) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opQueue.catch(() => undefined).then(task);
    this.opQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  get(): RommConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): RommPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getReconnectHint(): RommReconnectHint | null {
    return this.reconnectHint;
  }

  getActiveConnection(): RommActiveConnectionBinding | null {
    if (!this.profile) {
      return null;
    }
    return {
      connectionId: this.profile.connectionId,
      serverOrigin: this.profile.serverOrigin,
      basePathname: new URL(this.profile.serverUrl).pathname,
      authHeader: this.profile.authHeader,
    };
  }

  getAuthHeaderForOrigin(origin: string, connectionId?: string | null): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateRommServerOrigin(origin);
      if (canonical !== this.profile.serverOrigin) {
        return null;
      }
      if (connectionId !== undefined) {
        if (
          typeof connectionId !== 'string' ||
          !timingSafeEqualsUtf8(connectionId, this.profile.connectionId)
        ) {
          return null;
        }
      }
      return this.profile.authHeader;
    } catch {
      return null;
    }
  }

  getAuthHeaderForConnection(origin: string, connectionId: string | null): string | null {
    return this.getAuthHeaderForOrigin(origin, connectionId);
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    await atomicWriteFile0600(this.storageFilePath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  load(): Promise<RommConnectionProfile | null> {
    return this.enqueue(async () => {
      if (!this.storageFilePath) {
        await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
        return this.profile;
      }

      let raw: string;
      try {
        raw = await serializedReadFile(this.storageFilePath);
      } catch {
        this.profile = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new RommProxyValidationError('Stored RomM connection payload is invalid.');
        }

        const serverUrl = normalizeRommServerUrl(
          typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
        );
        const serverOrigin = new URL(serverUrl).origin;
        const serverVersion =
          typeof parsed.serverVersion === 'string' && parsed.serverVersion.trim()
            ? parsed.serverVersion.trim()
            : null;
        const userId =
          typeof parsed.userId === 'number' && Number.isSafeInteger(parsed.userId)
            ? parsed.userId
            : null;
        const username =
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim()
            : null;
        const userEmail =
          typeof parsed.userEmail === 'string' && parsed.userEmail.trim()
            ? parsed.userEmail.trim()
            : null;
        const userRole =
          typeof parsed.userRole === 'string' && parsed.userRole.trim()
            ? parsed.userRole.trim()
            : null;
        const connectedAt =
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString();

        const hasLegacyPlaintext =
          'authHeader' in parsed ||
          'refreshToken' in parsed ||
          (typeof parsed.authHeader === 'string' && parsed.authHeader.trim().length > 0) ||
          (typeof parsed.refreshToken === 'string' && parsed.refreshToken.trim().length > 0);
        const hasEncryptedAuth =
          typeof parsed.authHeaderEncrypted === 'string' &&
          parsed.authHeaderEncrypted.trim().length > 0;
        const hasEncryptedRefresh =
          typeof parsed.refreshTokenEncrypted === 'string' &&
          parsed.refreshTokenEncrypted.trim().length > 0;

        let validatedAuth: {
          readonly authScheme: RommAuthScheme;
          readonly authHeader: string;
        } | null = null;
        if (hasEncryptedAuth && this.cipher?.isAvailable()) {
          try {
            const decrypted = this.cipher.decrypt((parsed.authHeaderEncrypted as string).trim());
            validatedAuth = validateRommAuthHeader(decrypted);
          } catch {
            validatedAuth = null;
          }
        }

        if (validatedAuth) {
          let refreshToken: string | null = null;
          if (hasEncryptedRefresh && this.cipher?.isAvailable()) {
            try {
              const decryptedRefresh = this.cipher
                .decrypt((parsed.refreshTokenEncrypted as string).trim())
                .trim();
              refreshToken =
                decryptedRefresh && !hasControlChars(decryptedRefresh) ? decryptedRefresh : null;
            } catch {
              refreshToken = null;
            }
          }

          // Immediately purge any legacy plaintext fields alongside valid encrypted credentials.
          if (hasLegacyPlaintext) {
            await this.writeDiskPayload({
              serverUrl,
              serverOrigin,
              authHeaderEncrypted: (parsed.authHeaderEncrypted as string).trim(),
              ...(hasEncryptedRefresh
                ? { refreshTokenEncrypted: (parsed.refreshTokenEncrypted as string).trim() }
                : {}),
              serverVersion,
              userId,
              username,
              userEmail,
              userRole,
              connectedAt,
            });
          }

          this.profile = {
            connectionId: randomUUID(),
            serverUrl,
            serverOrigin,
            authScheme: validatedAuth.authScheme,
            authHeader: validatedAuth.authHeader,
            refreshToken,
            serverVersion,
            userId,
            username,
            userEmail,
            userRole,
            connectedAt,
            sessionOnly: false,
          };
          this.reconnectHint = null;
          await this.allowlist.syncOrigins([serverOrigin]);
          return this.profile;
        }

        // Fail closed: NEVER accept plaintext authHeader/refreshToken from disk.
        this.profile = null;
        if (hasLegacyPlaintext) {
          await this.writeDiskPayload({
            serverUrl,
            serverOrigin,
            serverVersion,
            userId,
            username,
            userEmail,
            userRole,
            connectedAt,
          });
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'legacy-plaintext-purged',
          };
        } else if (hasEncryptedAuth) {
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'encryption-unavailable',
          };
        } else {
          this.reconnectHint = {
            serverUrl,
            username,
            reason: 'session-only-reconnect',
          };
        }

        await this.allowlist.syncOrigins([]);
        return null;
      } catch {
        if (
          raw.includes('authHeader') ||
          raw.includes('refreshToken') ||
          raw.includes('Bearer ') ||
          raw.includes('Basic ')
        ) {
          await serializedRemoveFile(this.storageFilePath).catch(() => undefined);
        }
        this.profile = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }
    });
  }

  save(
    input: {
      readonly serverUrl: string;
      readonly authHeader: string;
      readonly refreshToken?: string | null;
      readonly serverVersion?: string | null;
      readonly userId?: number | null;
      readonly username?: string | null;
      readonly userEmail?: string | null;
      readonly userRole?: string | null;
      readonly connectedAt?: string;
    },
    options?: {
      readonly isStillCurrent?: () => boolean;
    },
  ): Promise<RommConnectionProfile> {
    return this.enqueue(async () => {
      if (options?.isStillCurrent && !options.isStillCurrent()) {
        throw new RommProxyValidationError(
          'RomM connection request was superseded by a newer connect or disconnect.',
          409,
        );
      }

      const serverUrl = normalizeRommServerUrl(input.serverUrl);
      const serverOrigin = new URL(serverUrl).origin;
      const validatedAuth = validateRommAuthHeader(input.authHeader);
      const refreshToken =
        typeof input.refreshToken === 'string' &&
        input.refreshToken.trim() &&
        !hasControlChars(input.refreshToken.trim())
          ? input.refreshToken.trim()
          : null;

      let encryptedAuth: string | null = null;
      let encryptedRefresh: string | null = null;
      if (this.cipher?.isAvailable()) {
        try {
          const authCiphertext = this.cipher.encrypt(validatedAuth.authHeader);
          if (typeof authCiphertext === 'string' && authCiphertext.trim()) {
            encryptedAuth = authCiphertext.trim();
            if (refreshToken) {
              const refreshCiphertext = this.cipher.encrypt(refreshToken);
              encryptedRefresh =
                typeof refreshCiphertext === 'string' && refreshCiphertext.trim()
                  ? refreshCiphertext.trim()
                  : null;
            }
          }
        } catch {
          encryptedAuth = null;
          encryptedRefresh = null;
        }
      }

      const sessionOnly = encryptedAuth === null;
      const next: RommConnectionProfile = {
        connectionId: randomUUID(),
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
        sessionOnly,
      };

      const previousProfile = this.profile;
      const previousRawOnDisk =
        this.storageFilePath && previousProfile !== null
          ? await serializedReadFile(this.storageFilePath).catch(() => null)
          : null;

      if (this.storageFilePath) {
        // NEVER write plaintext authHeader or refreshToken to disk.
        // When OS safeStorage encryption is unavailable, persist metadata only (purging any stale legacy plaintext secrets)
        // and keep credentials strictly in session-only process memory.
        const diskPayload: Record<string, unknown> = {
          serverUrl: next.serverUrl,
          serverOrigin: next.serverOrigin,
          ...(encryptedAuth ? { authHeaderEncrypted: encryptedAuth } : {}),
          ...(encryptedAuth && encryptedRefresh ? { refreshTokenEncrypted: encryptedRefresh } : {}),
          serverVersion: next.serverVersion,
          userId: next.userId,
          username: next.username,
          userEmail: next.userEmail,
          userRole: next.userRole,
          connectedAt: next.connectedAt,
        };
        await this.writeDiskPayload(diskPayload);
      }

      if (options?.isStillCurrent && !options.isStillCurrent()) {
        if (this.storageFilePath) {
          if (previousRawOnDisk !== null) {
            await atomicWriteFile0600(this.storageFilePath, previousRawOnDisk).catch(() => undefined);
          } else {
            await serializedRemoveFile(this.storageFilePath).catch(() => undefined);
          }
        }
        throw new RommProxyValidationError(
          'RomM connection request was superseded by a newer connect or disconnect.',
          409,
        );
      }

      // Immediately evict prior server origin; in session-only mode keep origin in memory only and clear persisted disk allowlist.
      await this.allowlist.syncOrigins([serverOrigin], { persistEmptyOnDisk: sessionOnly });
      this.profile = next;
      this.reconnectHint = null;

      return next;
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.clear();
      if (this.storageFilePath) {
        await serializedRemoveFile(this.storageFilePath);
      }
    });
  }
}

export interface RommConnectionMutationEpoch {
  readonly current: () => number;
  readonly advance: () => number;
}

export interface RommConnectionCoordinator {
  readonly connect: (input: {
    readonly serverUrl: string;
    readonly auth: RommAuthInput;
  }) => Promise<RommPublicConnectionProfile & { readonly proxyBaseUrl: string }>;
  readonly disconnect: () => Promise<{ readonly ok: true }>;
}

export function createRommConnectionCoordinator(options: {
  readonly store: RommConnectionStore;
  readonly rendererOrigin: string;
  readonly verifyConnection?: typeof verifyRommServerConnection;
  readonly epoch?: RommConnectionMutationEpoch;
}): RommConnectionCoordinator {
  let localEpoch = 0;
  const epoch: RommConnectionMutationEpoch = options.epoch ?? {
    current: () => localEpoch,
    advance: () => {
      localEpoch += 1;
      return localEpoch;
    },
  };
  const verifyConnection = options.verifyConnection ?? verifyRommServerConnection;

  return {
    async connect(input) {
      const attemptEpoch = epoch.advance();
      const verified = await verifyConnection({
        serverUrl: input.serverUrl,
        auth: input.auth,
      });
      if (epoch.current() !== attemptEpoch) {
        throw new RommProxyValidationError(
          'RomM connection request was superseded by a newer connect or disconnect.',
          409,
        );
      }
      const saved = await options.store.save(
        {
          serverUrl: verified.serverUrl,
          authHeader: verified.authHeader,
          refreshToken: verified.refreshToken,
          serverVersion: verified.serverVersion,
          userId: verified.userId,
          username: verified.username,
          userEmail: verified.userEmail,
          userRole: verified.userRole,
        },
        {
          isStillCurrent: () => epoch.current() === attemptEpoch,
        },
      );
      const pub = toPublicConnectionProfile(saved);
      return {
        ...pub,
        proxyBaseUrl: encodeRommProxyBaseUrl(
          pub.serverUrl,
          options.rendererOrigin,
          pub.connectionId,
        ),
      };
    },

    async disconnect() {
      epoch.advance();
      await options.store.clear();
      return { ok: true };
    },
  };
}

export function encodeRommProxyBaseUrl(
  rawServerUrl: string,
  proxyOrigin: string,
  connectionId?: string,
): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${ROMM_PROXY_PREFIX}/`;
  if (!connectionId && trimmed.startsWith(existingPrefix)) {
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

  if (connectionId !== undefined) {
    const validId = validateConnectionId(connectionId);
    return `${normalizedProxyOrigin}${ROMM_PROXY_PREFIX}/s/${validId}/${scheme}/${hostSegment}${subpath}`;
  }

  return `${normalizedProxyOrigin}${ROMM_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function isRommProxyPathname(pathname: string): boolean {
  return pathname === ROMM_PROXY_PREFIX || pathname.startsWith(`${ROMM_PROXY_PREFIX}/`);
}

function extractRawPathnameFromUrlString(rawUrl: string): string | null {
  const schemeEnd = rawUrl.indexOf('://');
  if (schemeEnd < 0) {
    return null;
  }
  const pathStart = rawUrl.indexOf('/', schemeEnd + 3);
  if (pathStart < 0) {
    return '/';
  }
  let pathEnd = rawUrl.length;
  const queryIdx = rawUrl.indexOf('?', pathStart);
  if (queryIdx >= 0 && queryIdx < pathEnd) {
    pathEnd = queryIdx;
  }
  const hashIdx = rawUrl.indexOf('#', pathStart);
  if (hashIdx >= 0 && hashIdx < pathEnd) {
    pathEnd = hashIdx;
  }
  return rawUrl.slice(pathStart, pathEnd);
}

export function parseRommProxyRequestUrl(requestUrlInput: URL | string): ParsedRommProxyTarget {
  const rawInputString = typeof requestUrlInput === 'string' ? requestUrlInput : null;
  if (rawInputString !== null && hasControlChars(rawInputString)) {
    throw new RommProxyValidationError('Proxy request URL contains control characters.');
  }

  let requestUrl: URL;
  try {
    requestUrl = typeof requestUrlInput === 'string' ? new URL(requestUrlInput) : requestUrlInput;
  } catch {
    throw new RommProxyValidationError('Proxy request URL is invalid.');
  }

  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new RommProxyValidationError('Proxy request URL contains control characters.');
  }

  const rawPathname = rawInputString ? extractRawPathnameFromUrlString(rawInputString) : null;
  const effectivePathname = rawPathname ?? requestUrl.pathname;

  const prefixWithSlash = `${ROMM_PROXY_PREFIX}/`;
  if (!effectivePathname.startsWith(prefixWithSlash)) {
    throw new RommProxyValidationError('Invalid RomM proxy path prefix.');
  }

  const remainder = effectivePathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');

  let connectionId: string | null = null;
  let offset = 0;
  if (segments[0] === 's') {
    const rawConnId = segments[1] ?? '';
    connectionId = validateConnectionId(rawConnId);
    offset = 2;
  }

  const schemeSegment = segments[offset] ?? '';
  const rawHostSegment = segments[offset + 1] ?? '';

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
  const restSegments = segments.slice(offset + 2);
  const rawRestPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPath);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new RommProxyValidationError('Resolved target URL escaped target origin.');
  }

  return {
    connectionId,
    targetOrigin,
    targetUrl,
    canonicalPathSegments,
    canonicalPathname,
  };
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
    parsedTarget = parseRommProxyRequestUrl(request.url);
  } catch (error) {
    const status = error instanceof RommProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid RomM proxy URL.';
    return Response.json({ error: message }, { status });
  }

  const isMutatingMethod = MUTATING_METHODS.has(method);
  if (isMutatingMethod && !parsedTarget.connectionId) {
    return Response.json(
      { error: 'Mutating RomM proxy requests require an active session connectionId.' },
      { status: 403 },
    );
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target RomM server origin is not authorized.' },
      { status: 403 },
    );
  }

  let activeBasePathname: string | null = null;
  let boundActiveOrigin: string | null = null;
  let boundConnectionId: string | null = null;
  const forwardedHeaders = new Headers();
  const enforceActiveConnection = Boolean(
    options.requireActiveConnection || options.getActiveConnection,
  );

  if (enforceActiveConnection) {
    const active = options.getActiveConnection?.() ?? null;
    if (!active) {
      return Response.json(
        { error: 'No active RomM server connection. Connect to your RomM server first.' },
        { status: 401 },
      );
    }

    let canonicalActiveOrigin: string;
    try {
      canonicalActiveOrigin = validateRommServerOrigin(active.serverOrigin);
    } catch {
      return Response.json(
        { error: 'Active RomM server origin is invalid.' },
        { status: 403 },
      );
    }

    if (canonicalActiveOrigin !== parsedTarget.targetOrigin) {
      return Response.json(
        { error: 'Target RomM server origin does not match the selected RomM server.' },
        { status: 403 },
      );
    }

    if (
      !parsedTarget.connectionId ||
      !timingSafeEqualsUtf8(parsedTarget.connectionId, active.connectionId)
    ) {
      return Response.json(
        { error: 'RomM proxy request session connectionId is missing or stale.' },
        { status: 403 },
      );
    }

    boundActiveOrigin = canonicalActiveOrigin;
    boundConnectionId = parsedTarget.connectionId;
    activeBasePathname = active.basePathname;
    if (!isPathnameWithinBase(parsedTarget.canonicalPathname, activeBasePathname)) {
      return Response.json(
        { error: 'Target RomM request path is outside the selected server base path.' },
        { status: 403 },
      );
    }

    // Never forward renderer-supplied credential headers or credential query parameters.
    for (const headerName of NON_CREDENTIAL_FORWARDED_HEADERS) {
      const value = request.headers.get(headerName);
      if (value && !hasControlChars(value)) {
        forwardedHeaders.set(headerName, value);
      }
    }
    stripQueryCredentials(parsedTarget.targetUrl);

    if (!active.authHeader || hasControlChars(active.authHeader)) {
      return Response.json(
        { error: 'Active RomM credentials are missing or invalid. Reconnect to your server.' },
        { status: 401 },
      );
    }
    forwardedHeaders.set('authorization', active.authHeader);
  } else {
    if (options.getActiveServerOrigin) {
      const activeOriginRaw = options.getActiveServerOrigin();
      let canonicalActiveOrigin: string | null = null;
      if (activeOriginRaw) {
        try {
          canonicalActiveOrigin = validateRommServerOrigin(activeOriginRaw);
        } catch {
          canonicalActiveOrigin = null;
        }
      }
      if (!canonicalActiveOrigin || canonicalActiveOrigin !== parsedTarget.targetOrigin) {
        return Response.json(
          { error: 'Target RomM server origin does not match the selected RomM server.' },
          { status: 403 },
        );
      }
    }

    if (options.getActiveServerBasePath) {
      activeBasePathname = options.getActiveServerBasePath(parsedTarget.targetOrigin);
      if (
        activeBasePathname === null ||
        !isPathnameWithinBase(parsedTarget.canonicalPathname, activeBasePathname)
      ) {
        return Response.json(
          { error: 'Target RomM request path is outside the selected server base path.' },
          { status: 403 },
        );
      }
    }

    for (const headerName of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(headerName);
      if (value && !hasControlChars(value)) {
        forwardedHeaders.set(headerName, value);
      }
    }

    const storedAuthHeader = options.getAuthHeaderForOrigin?.(
      parsedTarget.targetOrigin,
      parsedTarget.connectionId,
    );
    if (storedAuthHeader && !hasControlChars(storedAuthHeader)) {
      forwardedHeaders.set('authorization', storedAuthHeader);
    }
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

  const isActiveConnectionStillBound = (): boolean => {
    if (!enforceActiveConnection || !boundActiveOrigin || !boundConnectionId) {
      return true;
    }
    const latest = options.getActiveConnection?.() ?? null;
    if (!latest) {
      return false;
    }
    try {
      return (
        validateRommServerOrigin(latest.serverOrigin) === boundActiveOrigin &&
        timingSafeEqualsUtf8(boundConnectionId, latest.connectionId)
      );
    } catch {
      return false;
    }
  };

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let crossedOrigin = false;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      if (!isActiveConnectionStillBound()) {
        return Response.json(
          { error: 'RomM proxy request session connectionId is missing or stale.' },
          { status: 403 },
        );
      }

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
      void upstream.body?.cancel().catch(() => undefined);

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
        const canonicalNextSegments = parseCanonicalPathSegments(nextUrl.pathname);
        nextUrl.pathname = buildCanonicalPathname(canonicalNextSegments);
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

      const isCrossOrigin =
        crossedOrigin ||
        nextUrl.origin !== currentUrl.origin ||
        nextUrl.origin !== parsedTarget.targetOrigin;
      if (isCrossOrigin && (upstream.status === 307 || upstream.status === 308)) {
        return Response.json(
          { error: `Upstream cross-origin ${upstream.status} redirect is forbidden.` },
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

      if (isCrossOrigin) {
        crossedOrigin = true;
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        stripCrossOriginCredentialHeaders(forwardedHeaders);
        stripQueryCredentials(nextUrl);
      } else if (
        activeBasePathname !== null &&
        nextUrl.origin === parsedTarget.targetOrigin &&
        !isPathnameWithinBase(nextUrl.pathname, activeBasePathname)
      ) {
        return Response.json(
          { error: 'Upstream redirect escaped the selected RomM server base path.' },
          { status: 403 },
        );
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
  const serverBasePathname = new URL(serverUrl).pathname;
  const ephemeralConnectionId = randomUUID();
  const allowlist = new RommServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeRommProxyBaseUrl(
    serverUrl,
    INTERNAL_ROMM_COMPANION_ORIGIN,
    ephemeralConnectionId,
  );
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
      getActiveServerBasePath: (origin) => (origin === serverOrigin ? serverBasePathname : null),
      getActiveServerOrigin: () => serverOrigin,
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
        getActiveServerBasePath: (origin) => (origin === serverOrigin ? serverBasePathname : null),
        getActiveServerOrigin: () => serverOrigin,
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

  // 3. Verify authenticated identity via GET /api/users/me with origin + connectionId binding
  const meRes = await handleRommProxyRequest(
    new Request(`${proxyBase}/api/users/me`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    {
      allowlist,
      fetchImpl: options.fetchImpl,
      getActiveConnection: () => ({
        connectionId: ephemeralConnectionId,
        serverOrigin,
        basePathname: serverBasePathname,
        authHeader,
      }),
      rendererOrigin: INTERNAL_ROMM_COMPANION_ORIGIN,
      requireActiveConnection: true,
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
