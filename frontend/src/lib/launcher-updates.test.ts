import { afterEach, expect, it, vi } from 'vitest';
import { launcherUpdates, updateGrace } from './launcher-updates.svelte';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('starts the grace period when discovered, preserves it across launches, and respects the switch', async () => {
  vi.useFakeTimers();
  const start = new Date('2026-11-01T12:00:00Z').getTime();
  vi.setSystemTime(start);
  const values = new Map<string,string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k), setItem: (k: string,v: string) => values.set(k,v), removeItem: (k: string) => values.delete(k) });
  const app = { CheckLauncherUpdate: vi.fn().mockResolvedValue('1.0.0'), InstallLauncherUpdate: vi.fn().mockResolvedValue(undefined) };
  const first = launcherUpdates(app);
  await first.poll(() => true);
  expect(first.showOffer).toBe(true);
  first.dismiss();
  expect(first.showOffer).toBe(false);
  vi.setSystemTime(start + updateGrace - 1);
  const reopened = launcherUpdates(app);
  await reopened.poll(() => true);
  expect(app.InstallLauncherUpdate).not.toHaveBeenCalled();
  vi.setSystemTime(start + updateGrace + 1);
  await reopened.poll(() => false);
  expect(app.InstallLauncherUpdate).not.toHaveBeenCalled();
  await reopened.poll(() => true);
  await reopened.poll(() => true);
  expect(app.InstallLauncherUpdate).toHaveBeenCalledExactlyOnceWith('1.0.0');
  expect(reopened.status).toBe('updateInstalled');
});

it('allows manual installation immediately and reports an unconfigured repository', async () => {
  const app = { CheckLauncherUpdate: vi.fn().mockRejectedValueOnce('updateUnconfigured').mockResolvedValue('1.2.0'), InstallLauncherUpdate: vi.fn().mockResolvedValue(undefined) };
  const ui = launcherUpdates(app);
  await ui.check();
  expect(ui.status).toBe('updateUnconfigured');
  expect(ui.showOffer).toBe(false);
  await ui.check();
  await ui.install();
  expect(app.InstallLauncherUpdate).toHaveBeenCalledExactlyOnceWith('1.2.0');
});

it('gives a replacement release its own grace period after a restart', async () => {
  vi.useFakeTimers();
  const start = Date.now();
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const app = {
    CheckLauncherUpdate: vi.fn().mockResolvedValueOnce('1.0.1').mockResolvedValue('1.0.2'),
    InstallLauncherUpdate: vi.fn(),
  };
  await launcherUpdates(app).poll(() => true);
  vi.setSystemTime(start + updateGrace);
  const reopened = launcherUpdates(app);
  await reopened.poll(() => true);
  expect(app.InstallLauncherUpdate).not.toHaveBeenCalled();
  vi.setSystemTime(start + 2 * updateGrace);
  await reopened.poll(() => true);
  expect(app.InstallLauncherUpdate).toHaveBeenCalledExactlyOnceWith('1.0.2');
});
