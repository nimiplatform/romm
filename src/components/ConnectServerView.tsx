import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  Server,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { RomMLogo } from './RomMLogo';
import type {
  RommHostAuthMode,
  RommHostAuthRequest,
  RommHostConnectionInfo,
  RommHostVerifiedInfo,
  RommReconnectHint,
} from '@/nimi-elements';

interface ConnectServerViewProps {
  readonly initialServerUrl?: string;
  readonly reconnectHint?: RommReconnectHint | null;
  readonly onConnected: (connection: RommHostConnectionInfo) => void;
  readonly onCancelSwitch?: () => void;
}

function formatReconnectNotice(hint: RommReconnectHint): string {
  switch (hint.reason) {
    case 'legacy-plaintext-purged':
      return 'A previously stored unencrypted RomM credential was removed for security. Sign in again to reconnect.';
    case 'encryption-unavailable':
      return 'Your saved RomM credential could not be decrypted because OS credential encryption is unavailable. Sign in again to connect for this session.';
    case 'session-only-reconnect':
      return 'Your previous connection was session-only (credentials were not saved to disk). Sign in again to reconnect.';
  }
}

export const ConnectServerView: React.FC<ConnectServerViewProps> = ({
  initialServerUrl = '',
  reconnectHint = null,
  onConnected,
  onCancelSwitch,
}) => {
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [authTab, setAuthTab] = useState<'credentials' | 'token'>('credentials');
  const [useBasicAuth, setUseBasicAuth] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [verified, setVerified] = useState<RommHostVerifiedInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hostBridge = window.rommNimiHost;
  const busy = testing || connecting;

  const extractError = (cause: unknown): string => {
    if (cause instanceof Error) {
      return cause.message.replace(
        /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/u,
        '',
      );
    }
    return String(cause);
  };

  const canSubmit =
    Boolean(serverUrl.trim()) &&
    (authTab === 'token'
      ? Boolean(token.trim())
      : Boolean(username.trim()) && Boolean(password));

  const buildAuthRequest = (): RommHostAuthRequest => {
    const authMode: RommHostAuthMode =
      authTab === 'token' ? 'token' : useBasicAuth ? 'basic' : 'password';
    if (authMode === 'token') {
      return {
        serverUrl: serverUrl.trim(),
        authMode: 'token',
        token: token.trim(),
      };
    }
    return {
      serverUrl: serverUrl.trim(),
      authMode,
      username: username.trim(),
      password,
    };
  };

  const handleTest = async () => {
    setError(null);
    setVerified(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!canSubmit) {
      setError('Enter your RomM server URL and credentials.');
      return;
    }

    setTesting(true);
    try {
      const result = await hostBridge.testConnection(buildAuthRequest());
      setVerified(result);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!hostBridge) {
      setError('Desktop companion bridge is unavailable outside the native Electron runtime.');
      return;
    }
    if (!canSubmit) {
      setError('Enter your RomM server URL and credentials.');
      return;
    }

    setConnecting(true);
    try {
      const connection = await hostBridge.connect(buildAuthRequest());
      setPassword('');
      setToken('');
      onConnected(connection);
    } catch (cause) {
      setError(extractError(cause));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--rm-bg)' }}
    >
      <div className="rm-card w-full max-w-lg p-7 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <RomMLogo compact size={42} />
          <div>
            <h1
              className="text-xl font-semibold tracking-tight m-0"
              style={{ color: 'var(--rm-text)' }}
            >
              Connect to Your RomM Server
            </h1>
            <p className="text-sm m-0 mt-0.5" style={{ color: 'var(--rm-text-muted)' }}>
              Self-hosted retro game library companion over the official RomM REST API
            </p>
          </div>
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          {reconnectHint && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--rm-amber-soft)',
                color: 'var(--rm-amber)',
                border: '1px solid color-mix(in srgb, var(--rm-amber) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formatReconnectNotice(reconnectHint)}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="romm-server-url"
              className="flex items-center gap-1.5 text-sm font-medium mb-1.5"
              style={{ color: 'var(--rm-text)' }}
            >
              <Server className="w-4 h-4" style={{ color: 'var(--rm-accent)' }} />
              Server URL
            </label>
            <input
              id="romm-server-url"
              type="url"
              required
              autoFocus
              value={serverUrl}
              onChange={(e) => {
                setServerUrl(e.target.value);
                setVerified(null);
              }}
              placeholder="http://192.168.1.50:8080 or https://romm.example.com"
              className="rm-input w-full px-3.5 py-2.5 text-sm"
              disabled={busy}
            />
            <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--rm-text-subtle)' }}>
              Connects to local/LAN <code className="rm-mono">http://</code> or remote{' '}
              <code className="rm-mono">https://</code> RomM instances.
            </p>
          </div>

          <div
            className="grid grid-cols-2 gap-1.5 p-1 rounded-lg"
            style={{
              backgroundColor: 'var(--rm-surface-muted)',
              border: '1px solid var(--rm-border)',
            }}
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setAuthTab('credentials');
                setVerified(null);
                setError(null);
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-medium cursor-pointer border-0 transition-colors"
              style={{
                backgroundColor:
                  authTab === 'credentials' ? 'var(--rm-surface)' : 'transparent',
                color: authTab === 'credentials' ? 'var(--rm-text)' : 'var(--rm-text-muted)',
              }}
            >
              <UserRound className="w-3.5 h-3.5" />
              Username & Password
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setAuthTab('token');
                setVerified(null);
                setError(null);
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-medium cursor-pointer border-0 transition-colors"
              style={{
                backgroundColor: authTab === 'token' ? 'var(--rm-surface)' : 'transparent',
                color: authTab === 'token' ? 'var(--rm-text)' : 'var(--rm-text-muted)',
              }}
            >
              <KeyRound className="w-3.5 h-3.5" />
              API / Client Token
            </button>
          </div>

          {authTab === 'credentials' ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="romm-username"
                  className="block text-sm font-medium mb-1.5"
                  style={{ color: 'var(--rm-text)' }}
                >
                  Username
                </label>
                <input
                  id="romm-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setVerified(null);
                  }}
                  placeholder="Your RomM username"
                  className="rm-input w-full px-3.5 py-2.5 text-sm"
                  autoComplete="username"
                  disabled={busy}
                />
              </div>

              <div>
                <label
                  htmlFor="romm-password"
                  className="block text-sm font-medium mb-1.5"
                  style={{ color: 'var(--rm-text)' }}
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="romm-password"
                    type={showSecret ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setVerified(null);
                    }}
                    placeholder="Your RomM password"
                    className="rm-input w-full pl-3.5 pr-10 py-2.5 text-sm"
                    autoComplete="current-password"
                    disabled={busy}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((prev) => !prev)}
                    aria-label={showSecret ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer border-0 bg-transparent"
                    style={{ color: 'var(--rm-text-subtle)' }}
                  >
                    {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label
                className="flex items-center gap-2 text-xs cursor-pointer select-none"
                style={{ color: 'var(--rm-text-muted)' }}
              >
                <input
                  type="checkbox"
                  checked={useBasicAuth}
                  onChange={(e) => {
                    setUseBasicAuth(e.target.checked);
                    setVerified(null);
                  }}
                  disabled={busy}
                />
                <span>
                  Use HTTP Basic Auth instead of OAuth2 token exchange (<code className="rm-mono">POST /api/token</code>)
                </span>
              </label>
            </div>
          ) : (
            <div>
              <label
                htmlFor="romm-token"
                className="block text-sm font-medium mb-1.5"
                style={{ color: 'var(--rm-text)' }}
              >
                API / Client Token
              </label>
              <div className="relative">
                <input
                  id="romm-token"
                  type={showSecret ? 'text' : 'password'}
                  required
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value);
                    setVerified(null);
                  }}
                  placeholder="Paste your RomM Bearer or client token (e.g. rmm_...)"
                  className="rm-input w-full pl-3.5 pr-10 py-2.5 text-sm rm-mono"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((prev) => !prev)}
                  aria-label={showSecret ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer border-0 bg-transparent"
                  style={{ color: 'var(--rm-text-subtle)' }}
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-xs mt-1.5 m-0" style={{ color: 'var(--rm-text-subtle)' }}>
                Sent as <code className="rm-mono">Authorization: Bearer &lt;token&gt;</code> strictly from the desktop main process.
              </p>
            </div>
          )}

          {verified && (
            <div
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--rm-green-soft)',
                color: 'var(--rm-green)',
                border: '1px solid color-mix(in srgb, var(--rm-green) 35%, transparent)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">
                  RomM server verified
                  {verified.serverVersion ? ` (v${verified.serverVersion.replace(/^v/iu, '')})` : ''}
                </div>
                <div className="text-xs opacity-90 truncate">
                  Signed in as <strong>{verified.username || 'verified user'}</strong> ({verified.authScheme}) at{' '}
                  <span className="rm-mono">{verified.serverOrigin}</span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg text-sm"
              style={{
                backgroundColor: 'var(--rm-rose-soft)',
                color: 'var(--rm-rose)',
                border: '1px solid color-mix(in srgb, var(--rm-rose) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="break-words">{error}</div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={busy || !canSubmit}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--rm-surface-muted)',
                color: 'var(--rm-text)',
                border: '1px solid var(--rm-border-strong)',
              }}
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlugZap className="w-4 h-4" />
              )}
              Test Connection
            </button>

            <button
              type="submit"
              disabled={busy || !canSubmit}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: 'var(--rm-accent)' }}
            >
              {connecting && <Loader2 className="w-4 h-4 animate-spin" />}
              {connecting ? 'Connecting…' : 'Connect'}
            </button>

            {onCancelSwitch && (
              <button
                type="button"
                onClick={onCancelSwitch}
                disabled={busy}
                className="px-3.5 py-2.5 rounded-lg text-sm cursor-pointer bg-transparent"
                style={{
                  color: 'var(--rm-text-muted)',
                  border: '1px solid var(--rm-border)',
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div
          className="mt-6 pt-4 flex items-start gap-2.5 text-xs"
          style={{
            borderTop: '1px solid var(--rm-border)',
            color: 'var(--rm-text-subtle)',
          }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--rm-accent)' }} />
          <p className="m-0 leading-relaxed">
            Credentials are encrypted with OS safeStorage inside the desktop host profile and
            attached exclusively by the scoped main-process proxy for this RomM origin and active
            session. When OS encryption is unavailable, credentials stay strictly in session-only
            memory and are never written to disk. This companion does not bundle a RomM server,
            emulator, or demo ROMs.
          </p>
        </div>
      </div>
    </div>
  );
};
