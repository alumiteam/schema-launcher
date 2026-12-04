import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { startVisiblePolling } from './performance';

let fixture: (native: unknown, servers: unknown[], saved?: string[]) => any;
beforeAll(async () => {
  const component = await readFile(
    new URL('./TopServersWidget.svelte', import.meta.url),
    'utf8'
  );
  const ping = component.slice(
    component.indexOf('  async function pingServer'),
    component.indexOf('  function matchesCategory')
  );
  const effectStart = component.indexOf(
    '  $effect(() => {',
    component.indexOf('// High-concurrency')
  );
  const effect = component.slice(
    effectStart,
    component.indexOf('  async function copyAddress', effectStart)
  );
  const { code } = await transform(
    `export function fixture(native, activeServers, saved, startVisiblePolling) {
    const savedByAddress = new Set(saved);
    let paused = false, pingEpoch = 0, pinging = false;
    let serverStatuses = {}, cachedIcons = {}, memoryStatuses = {}, memoryIcons = {};
    let cleanup;
    const $effect = (run) => { cleanup = run(); };
    ${ping}
    function start() { ${effect} }
    start();
    return { stop: () => cleanup?.(), start, get state() { return { pinging, serverStatuses, cachedIcons }; } };
  }`,
    { loader: 'ts', format: 'esm' }
  );
  const { fixture: mount } = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
  fixture = (native, servers, saved = []) => {
    const visibility = Object.assign(new EventTarget(), { hidden: false });
    return mount(native, servers, saved, (task: () => Promise<void>, interval: number | null) =>
      startVisiblePolling(task, interval, visibility)
    );
  };
});
afterEach(() => vi.useRealTimers());

it('keeps buffered statuses and clears the busy indicator when paused', async () => {
  vi.useFakeTimers();
  let finish!: (value: unknown) => void;
  const native = {
    PingMinecraftServer: vi
      .fn()
      .mockResolvedValueOnce({ online: true, iconDataURL: 'icon' })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      ),
  };
  const widget = fixture(native, [
    { id: 'a', address: 'a' },
    { id: 'b', address: 'b' },
  ]);
  await vi.advanceTimersByTimeAsync(0);
  expect(widget.state.pinging).toBe(true);
  expect(widget.state.serverStatuses).toEqual({});
  widget.stop();
  expect(widget.state.pinging).toBe(false);
  expect(widget.state.serverStatuses.a.online).toBe(true);
  expect(widget.state.cachedIcons.a).toBe('icon');
  expect(vi.getTimerCount()).toBe(0);
  finish({ online: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(widget.state.serverStatuses.b).toBeUndefined();
  native.PingMinecraftServer.mockResolvedValue({ online: true });
  widget.start();
  await vi.advanceTimersByTimeAsync(100);
  expect(widget.state.serverStatuses.b.online).toBe(true);
  expect(widget.state.pinging).toBe(false);
  widget.stop();
});

it('waits for the bounded native request instead of misreporting slow servers', async () => {
  vi.useFakeTimers();
  let finish!: (value: unknown) => void;
  const native = {
    PingMinecraftServer: vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    ),
  };
  const widget = fixture(native, [{ id: 'a', address: 'a' }]);
  await vi.advanceTimersByTimeAsync(3100);
  expect(widget.state.pinging).toBe(true);
  expect(widget.state.serverStatuses).toEqual({});
  finish({ online: true });
  await vi.advanceTimersByTimeAsync(100);
  expect(widget.state.serverStatuses.a.online).toBe(true);
  widget.stop();
});

it('refreshes an offline saved server without repinging the public catalog', async () => {
  vi.useFakeTimers();
  let online = false;
  const native = {
    PingMinecraftServer: vi.fn(async (address: string) => ({
      online: address !== 'lan' || online,
    })),
  };
  const widget = fixture(native, [
    { id: 'saved', address: 'lan' },
    { id: 'public', address: 'public' },
  ], ['lan']);
  await vi.advanceTimersByTimeAsync(0);
  expect(widget.state.serverStatuses.saved.online).toBe(false);
  online = true;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(widget.state.serverStatuses.saved.online).toBe(true);
  expect(native.PingMinecraftServer.mock.calls).toEqual([['lan'], ['public'], ['lan']]);
  widget.stop();
  expect(vi.getTimerCount()).toBe(0);
});
