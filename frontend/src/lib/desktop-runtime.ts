import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type DesktopPlatform = 'windows' | 'darwin' | 'linux' | 'web';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function desktopServiceURL(pathAndQuery: string): string {
  const normalized = pathAndQuery.startsWith('/')
    ? pathAndQuery
    : `/${pathAndQuery}`;
  if (!isTauriRuntime()) return normalized;
  const base = convertFileSrc('', 'schema').replace(/\/+$/, '');
  return `${base}${normalized}`;
}

export async function getDesktopPlatform(): Promise<DesktopPlatform> {
  if (!isTauriRuntime() || typeof navigator === 'undefined') return 'web';
  try {
    const platform = await invoke<string>('get_platform');
    if (platform === 'windows' || platform === 'darwin' || platform === 'linux') {
      return platform;
    }
  } catch {
    // Fallback to user-agent detection before command registration finishes.
  }
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('windows')) return 'windows';
  if (ua.includes('mac os') || ua.includes('darwin')) return 'darwin';
  if (ua.includes('linux')) return 'linux';
  return 'web';
}

function ignoreAsyncError(promise: Promise<unknown>): void {
  void promise.catch(() => {});
}

export function minimizeDesktopWindow(): void {
  if (isTauriRuntime()) {
    ignoreAsyncError(getCurrentWindow().minimize());
  }
}

export function toggleMaximizeDesktopWindow(): void {
  if (isTauriRuntime()) {
    ignoreAsyncError(getCurrentWindow().toggleMaximize());
  }
}

export function closeDesktopWindow(): void {
  if (isTauriRuntime()) {
    ignoreAsyncError(getCurrentWindow().close());
  }
}

export function quitDesktopApp(): void {
  if (isTauriRuntime()) {
    ignoreAsyncError(invoke('quit_launcher'));
  }
}

export function openExternalURL(url: string): void {
  if (isTauriRuntime()) {
    ignoreAsyncError(invoke('open_external_url', { url }));
  }
}

export async function copyDesktopText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to native clipboard command if WebView permission denies it.
    }
  }
  if (isTauriRuntime()) {
    try {
      await invoke('clipboard_set_text', { text });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function listenDesktopEvent<T>(
  name: string,
  callback: (payload: T) => void
): () => void {
  if (isTauriRuntime()) {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<T>(name, (event) => {
      if (active) callback(event.payload);
    })
      .then((fn) => {
        if (!active) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }
  return () => {};
}
