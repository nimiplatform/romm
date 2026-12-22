import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

interface RommHostAuthRequest {
  readonly serverUrl: string;
  readonly authMode: 'password' | 'token' | 'basic';
  readonly username?: string;
  readonly password?: string;
  readonly token?: string;
}

contextBridge.exposeInMainWorld('rommNimiHost', {
  connect: (payload: RommHostAuthRequest) => ipcRenderer.invoke('romm:connect', payload),
  disconnect: () => ipcRenderer.invoke('romm:disconnect'),
  getConnection: () => ipcRenderer.invoke('romm:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('romm:get-reconnect-hint'),
  testConnection: (payload: RommHostAuthRequest) =>
    ipcRenderer.invoke('romm:test-connection', payload),
});
