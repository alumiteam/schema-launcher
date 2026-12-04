import { LAUNCHER_VERSION } from './app-meta';
import type { NativeApp } from './native';
import type { TranslationKey } from './i18n';

const checkInterval = 6 * 60 * 60 * 1000;
export const updateGrace = 14 * 24 * 60 * 60 * 1000;
const firstSeenKey = 'schema-update-first-seen-' + LAUNCHER_VERSION;
const errors = ['updateNetworkError', 'updateUnconfigured', 'updateNoRelease', 'updateReleaseChanged', 'updatePortableError', 'updatePackageError'] as const;
function errorKey(reason: unknown) {
  return errors.find(key => key === String(reason)) ?? 'updateNetworkError';
}

export function launcherUpdates(app: Pick<NativeApp, 'CheckLauncherUpdate' | 'InstallLauncherUpdate'> | undefined) {
  let version = $state('');
  let status = $state<TranslationKey | ''>('');
  let dismissed = $state(false);
  let busy = $state(false);
  let checkedAt = 0;
  let attemptedAt = 0;
  let seenAt = 0;

  async function check() {
    if (!app || busy || status === 'updateInstalled') return;
    busy = true;
    checkedAt = Date.now();
    status = 'updateChecking';
    try {
      const next = await app.CheckLauncherUpdate() ?? '';
      if (next !== version) {
        dismissed = false;
        seenAt = next ? checkedAt : 0;
      }
      version = next;
      status = next ? 'updateAvailable' : 'updateCurrent';
      try {
        if (next) {
          const [savedVersion, timestamp] = (localStorage.getItem(firstSeenKey) ?? '').split(':');
          const savedAt = Number(timestamp);
          if (savedVersion === next && savedAt > 0 && savedAt <= checkedAt) {
            seenAt = savedAt;
          }
          localStorage.setItem(firstSeenKey, next + ':' + seenAt);
        } else {
          seenAt = 0;
          localStorage.removeItem(firstSeenKey);
        }
      } catch { /* Keep the discovery time in memory when storage is unavailable. */ }
    } catch (reason) {
      status = errorKey(reason);
    } finally { busy = false; }
  }

  async function install() {
    if (!app || busy || !version || status === 'updateInstalled') return;
    busy = true;
    attemptedAt = Date.now();
    status = 'updateInstalling';
    try {
      await app.InstallLauncherUpdate(version);
      status = 'updateInstalled';
      dismissed = false;
    } catch (reason) {
      status = errorKey(reason);
      if (status === 'updateReleaseChanged') { version = ''; checkedAt = 0; }
    } finally { busy = false; }
  }

  async function poll(canAutoInstall: () => boolean) {
    if (!app || busy || status === 'updateInstalled') return;
    if (!checkedAt || Date.now() - checkedAt >= checkInterval) await check();
    const now = Date.now();
    if (canAutoInstall() && seenAt > 0 && now - seenAt >= updateGrace && now - attemptedAt >= checkInterval) await install();
  }

  return { check, install, poll, dismiss() { dismissed = true; },
    get version() { return version; }, get status() { return status; }, get busy() { return busy; },
    get showOffer() { return !!version && !dismissed; },
  };
}
