import type {
  NimiModelPillIntrinsicProps,
  NimiShellIntrinsicProps,
} from '@nimiplatform/app-shell';

export type RommHostAuthMode = 'password' | 'token' | 'basic';

export interface RommHostAuthRequest {
  readonly serverUrl: string;
  readonly authMode: RommHostAuthMode;
  readonly username?: string;
  readonly password?: string;
  readonly token?: string;
}

export type RommReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface RommReconnectHint {
  readonly serverUrl: string;
  readonly username: string | null;
  readonly reason: RommReconnectReason;
}

export interface RommHostConnectionInfo {
  readonly connectionId: string;
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: 'Bearer' | 'Basic';
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
  readonly proxyBaseUrl: string;
}

export interface RommHostVerifiedInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly authScheme: 'Bearer' | 'Basic';
  readonly serverVersion: string | null;
  readonly userId: number | null;
  readonly username: string | null;
  readonly userEmail: string | null;
  readonly userRole: string | null;
}

export interface RommNimiHostBridge {
  readonly getConnection: () => Promise<RommHostConnectionInfo | null>;
  readonly getReconnectHint?: () => Promise<RommReconnectHint | null>;
  readonly testConnection: (payload: RommHostAuthRequest) => Promise<RommHostVerifiedInfo>;
  readonly connect: (payload: RommHostAuthRequest) => Promise<RommHostConnectionInfo>;
  readonly disconnect: () => Promise<{ readonly ok: boolean }>;
}

declare global {
  const __NIMI_APP_SHELL_BOOTSTRAP__: unknown;

  interface Window {
    readonly rommNimiHost?: RommNimiHostBridge;
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'nimi-shell': NimiShellIntrinsicProps;
      'nimi-model-pill': NimiModelPillIntrinsicProps;
    }
  }
}

export {};
