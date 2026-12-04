import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PresenceController,
  buildDiscordPresence,
  type PresenceContext,
} from './presence';
import { normalizeDiscord } from './widgets';
import type { DiscordPresenceStatus } from './native';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const settings = normalizeDiscord({
  enabled: true,
  applicationId: '123456789012345678',
  details: 'Minecraft',
});
const tick = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

afterEach(() => vi.useRealTimers());

describe('Discord session lifecycle ordering', () => {
  it('publishes launcher, launch and game activity with stable session times, then returns to launcher', async () => {
    vi.useFakeTimers();
    const native = {
      SetDiscordPresence: vi.fn(
        async (_request: import('./native').DiscordPresenceRequest) => ({
          connected: true,
        })
      ),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const controller = new PresenceController(native, vi.fn());
    const context: PresenceContext = {
      phase: 'launcher',
      locale: 'ru',
      startedAt: 100,
      instance: { name: 'Survival', version: '1.21.1', loader: 'Fabric' },
    };
    try {
      for (const [phase, startedAt] of [
        ['launcher', 100],
        ['launching', 200],
        ['playing', 210],
        ['launcher', 100],
      ] as const) {
        const next = { ...context, phase, startedAt };
        controller.update(buildDiscordPresence(next), next.startedAt);
        await tick();
      }
      expect(
        native.SetDiscordPresence.mock.calls.map(([r]) => [
          r.details,
          r.startedAt,
        ])
      ).toEqual([
        ['В лаунчере', 100],
        ['Запускает Minecraft', 200],
        ['Играет в Minecraft', 210],
        ['В лаунчере', 100],
      ]);
      expect(native.SetDiscordPresence.mock.calls[2][0].state).toBe(
        'Survival · Minecraft 1.21.1 · Fabric'
      );
      await vi.advanceTimersByTimeAsync(20000);
      expect(native.SetDiscordPresence.mock.lastCall?.[0].startedAt).toBe(100);
      controller.update({ ...settings, enabled: false }, 100);
      await tick();
      expect(native.ClearDiscordPresence).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      controller.dispose();
    }
  });

  it('uses the built-in Schema application and artwork with bounded automatic text', () => {
    const context: PresenceContext = {
      phase: 'playing',
      locale: 'ru',
      startedAt: 100,
      instance: { name: 'я'.repeat(150), version: '1.21.1', loader: 'Fabric' },
    };
    expect(buildDiscordPresence(context).details).toBe('Играет в Minecraft');
    expect(
      buildDiscordPresence({
        ...context,
        phase: 'launching',
      }).details
    ).toBe('Запускает Minecraft');
    expect(
      buildDiscordPresence({
        ...context,
        phase: 'launcher',
        instance: undefined,
      }).state
    ).toBe('Выбирает сборку');
    const activity = buildDiscordPresence(context);
    expect(activity).toMatchObject({
      enabled: true,
      applicationId: '1566075865534701668',
      largeImage: 'schema',
      largeText: 'Schema Launcher',
      smallImage: '',
      buttons: [],
    });
    expect(Array.from(activity.state)).toHaveLength(128);
    expect(
      buildDiscordPresence({
        ...context,
        instance: { ...context.instance!, name: 'Test\u0000\nBuild' },
      }).state
    ).toBe('TestBuild · Minecraft 1.21.1 · Fabric');
  });

  it('clears RPC when disabled in settings and reconnects when enabled again', async () => {
    vi.useFakeTimers();
    const native = {
      SetDiscordPresence: vi.fn(async () => ({ connected: true })),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const context: PresenceContext = {
      phase: 'launcher',
      locale: 'ru',
      startedAt: 100,
    };
    const controller = new PresenceController(native, vi.fn());
    controller.update(buildDiscordPresence(context), 100);
    await tick();
    controller.update(buildDiscordPresence(context, false), 100);
    await tick();
    expect(native.ClearDiscordPresence).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(60000);
    expect(native.SetDiscordPresence).toHaveBeenCalledOnce();
    controller.update(buildDiscordPresence(context, true), 100);
    await tick();
    expect(native.SetDiscordPresence).toHaveBeenCalledTimes(2);
    controller.dispose();
    await tick();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps invalid IDs from opening IPC or scheduling retry timers', async () => {
    vi.useFakeTimers();
    const native = {
      SetDiscordPresence: vi.fn(),
      ClearDiscordPresence: vi.fn(),
    };
    const controller = new PresenceController(native, vi.fn());
    controller.update({ ...settings, applicationId: '' }, 123);
    await tick();
    expect(native.SetDiscordPresence).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('creates no idle or browser-preview heartbeat timers', async () => {
    vi.useFakeTimers();
    const native = {
      SetDiscordPresence: vi.fn(async () => ({ connected: true })),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const controller = new PresenceController(native, vi.fn());
    const preview = new PresenceController(undefined, vi.fn());
    controller.update(settings, null);
    preview.update(settings, 123);
    await tick();
    expect(vi.getTimerCount()).toBe(0);
    expect(native.ClearDiscordPresence).not.toHaveBeenCalled();
    controller.update(settings, 123);
    await tick();
    expect(vi.getTimerCount()).toBe(1);
    controller.update(settings, null);
    await tick();
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
    preview.dispose();
  });

  it('does not queue heartbeats behind an unresolved IPC request', async () => {
    vi.useFakeTimers();
    const pending = deferred<DiscordPresenceStatus>();
    const native = {
      SetDiscordPresence: vi.fn(() => pending.promise),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const controller = new PresenceController(native, vi.fn());
    controller.update(settings, 123);
    await vi.advanceTimersByTimeAsync(120000);
    expect(vi.getTimerCount()).toBe(0);
    expect(native.SetDiscordPresence).toHaveBeenCalledOnce();
    pending.resolve({ connected: true });
    await tick();
    expect(native.SetDiscordPresence).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    controller.dispose();
    controller.dispose();
    await tick();
    expect(vi.getTimerCount()).toBe(0);
    expect(native.ClearDiscordPresence).toHaveBeenCalledOnce();
  });

  it('clears a stopped session after its delayed Set operation without showing stale connection status', async () => {
    const set = deferred<DiscordPresenceStatus>();
    const native = {
      SetDiscordPresence: vi.fn(() => set.promise),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const status = vi.fn();
    const controller = new PresenceController(native, status);
    try {
      controller.update(settings, 123);
      controller.update(settings, null);
      expect(native.ClearDiscordPresence).not.toHaveBeenCalled();
      set.resolve({ connected: true });
      await tick();
      expect(native.SetDiscordPresence).toHaveBeenCalledOnce();
      expect(native.ClearDiscordPresence).toHaveBeenCalledOnce();
      expect(status).toHaveBeenCalledExactlyOnceWith({ connected: false });
    } finally {
      controller.dispose();
      await tick();
    }
  });

  it('coalesces edits during a pending write and serializes only the latest profile text', async () => {
    const first = deferred<DiscordPresenceStatus>();
    const native = {
      SetDiscordPresence: vi
        .fn()
        .mockImplementationOnce(() => first.promise)
        .mockResolvedValue({ connected: true }),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const controller = new PresenceController(native, vi.fn());
    try {
      controller.update({ ...settings, state: 'Old profile' }, 123);
      controller.update({ ...settings, state: 'Intermediate profile' }, 123);
      controller.update({ ...settings, state: 'Current profile' }, 123);
      first.resolve({ connected: true });
      await tick();
      expect(
        native.SetDiscordPresence.mock.calls.map(([request]) => request.state)
      ).toEqual(['Old profile', 'Current profile']);
      controller.update({ ...settings, state: 'Current profile' }, 123);
      await tick();
      expect(native.SetDiscordPresence).toHaveBeenCalledTimes(2);
    } finally {
      controller.dispose();
      await tick();
    }
  });

  it('clears in-flight presence on disposal and never publishes callbacks afterward', async () => {
    const first = deferred<DiscordPresenceStatus>();
    const native = {
      SetDiscordPresence: vi.fn(() => first.promise),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const status = vi.fn();
    const controller = new PresenceController(native, status);
    controller.update(settings, 123);
    controller.dispose();
    first.resolve({ connected: true });
    await tick();
    controller.update(settings, 456);
    await tick();
    expect(native.ClearDiscordPresence).toHaveBeenCalledOnce();
    expect(native.SetDiscordPresence).toHaveBeenCalledOnce();
    expect(status).not.toHaveBeenCalled();
  });

  it('retries a disconnected running session and stops heartbeat calls after disposal', async () => {
    vi.useFakeTimers();
    const native = {
      SetDiscordPresence: vi
        .fn()
        .mockRejectedValueOnce(new Error('Disconnected'))
        .mockResolvedValue({ connected: true }),
      ClearDiscordPresence: vi.fn(async () => {}),
    };
    const status = vi.fn();
    const controller = new PresenceController(native, status);
    try {
      controller.update(settings, 123);
      await tick();
      expect(status).toHaveBeenLastCalledWith({
        connected: false,
        errorCode: 'discord.unavailable',
      });
      await vi.advanceTimersByTimeAsync(20000);
      expect(native.SetDiscordPresence).toHaveBeenCalledTimes(2);
      expect(status).toHaveBeenLastCalledWith({ connected: true });
      controller.dispose();
      await tick();
      await vi.advanceTimersByTimeAsync(60000);
      expect(native.SetDiscordPresence).toHaveBeenCalledTimes(2);
    } finally {
      controller.dispose();
      await tick();
    }
  });

  it('uses Horizon artwork and distinct activity lines for Horizon Mode and gameplay', () => {
    const baseHorizon: PresenceContext = {
      phase: 'launcher',
      locale: 'ru',
      startedAt: 100,
      instance: { name: 'Ignored', version: '1.21.1', loader: 'Fabric' },
      horizon: {
        phase: 'idle',
        buildLabel: 'Nightly · 9f42064',
        mcVersion: '26.3',
      },
    };

    expect(buildDiscordPresence(baseHorizon)).toMatchObject({
      enabled: true,
      applicationId: '1566075865534701668',
      details: 'В режиме Horizon',
      state: 'Nightly · 9f42064 · Minecraft 26.3',
      largeImage: 'horizon',
      largeText: 'Horizon · Minecraft 26.3',
      smallImage: 'schema',
      smallText: 'Schema Launcher',
    });

    expect(
      buildDiscordPresence({
        ...baseHorizon,
        horizon: { phase: 'versions' },
      })
    ).toMatchObject({
      details: 'В режиме Horizon',
      state: 'Выбирает сборку Horizon',
      largeImage: 'horizon',
    });

    expect(
      buildDiscordPresence({
        ...baseHorizon,
        horizon: { phase: 'settings' },
      })
    ).toMatchObject({
      details: 'В режиме Horizon',
      state: 'Настраивает Horizon',
    });

    expect(
      buildDiscordPresence({
        ...baseHorizon,
        horizon: { phase: 'downloading', buildLabel: 'Nightly · 9f42064' },
      })
    ).toMatchObject({
      details: 'Скачивает Horizon',
      state: 'Nightly · 9f42064 · Minecraft 26.3',
    });

    expect(
      buildDiscordPresence({
        ...baseHorizon,
        horizon: { phase: 'preparing', buildLabel: 'Nightly · 9f42064' },
      })
    ).toMatchObject({
      details: 'Готовит ресурсы Horizon',
      state: 'Nightly · 9f42064 · Minecraft 26.3',
    });

    expect(
      buildDiscordPresence({
        ...baseHorizon,
        locale: 'en',
        horizon: {
          phase: 'playing',
          buildLabel: 'Nightly · 9f42064',
          mcVersion: '26.3',
        },
      })
    ).toMatchObject({
      details: 'Playing Horizon',
      state: 'Nightly · 9f42064 · Minecraft 26.3',
      largeImage: 'horizon',
      smallImage: 'schema',
    });
  });
});
