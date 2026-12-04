import { describe, expect, it, vi } from 'vitest';
import {
  beginProfileAppearanceMutation,
  cacheProfileAppearance,
  loadProfileAppearance,
  subscribeProfileAppearance,
} from './profile-appearance';
import { skinPreviewTexture, type ProfileAppearance } from './skins';

function appearance(
  accountId: string,
  skinDataUrl = 'data:image/png;base64,YQ=='
): ProfileAppearance {
  return {
    accountId,
    provider: 'elyby',
    skinDataUrl,
    skinModel: 'classic',
    canUploadSkin: true,
    canManageCapes: false,
    capes: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('account avatar appearance', () => {
  it('loads the profile texture once for multiple avatars of one account', async () => {
    const request = deferred<ProfileAppearance>();
    const bridge = { GetProfileAppearance: vi.fn(() => request.promise) };
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = subscribeProfileAppearance(bridge, 'one', first);
    const stopSecond = subscribeProfileAppearance(bridge, 'one', second);
    const loaded = loadProfileAppearance(bridge, 'one');
    expect(bridge.GetProfileAppearance).toHaveBeenCalledExactlyOnceWith('one');
    expect(first).toHaveBeenLastCalledWith(undefined);
    const profile = appearance('one');
    request.resolve(profile);
    await loaded;
    expect(first).toHaveBeenLastCalledWith(profile);
    expect(second).toHaveBeenLastCalledWith(profile);
    expect(
      skinPreviewTexture(first.mock.lastCall![0].skinDataUrl, 'classic')
    ).toBe(profile.skinDataUrl);
    expect(await loadProfileAppearance(bridge, 'one')).toBe(profile);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(1);
    stopFirst();
    stopSecond();
  });

  it('does not display an old account response after switching accounts', async () => {
    const first = deferred<ProfileAppearance>();
    const second = deferred<ProfileAppearance>();
    const bridge = {
      GetProfileAppearance: vi.fn((id: string) =>
        id === 'one' ? first.promise : second.promise
      ),
    };
    const visible = vi.fn();
    const stopFirst = subscribeProfileAppearance(bridge, 'one', visible);
    const firstLoaded = loadProfileAppearance(bridge, 'one');
    stopFirst();
    const stopSecond = subscribeProfileAppearance(bridge, 'two', visible);
    const secondLoaded = loadProfileAppearance(bridge, 'two');
    const current = appearance('two', 'data:image/png;base64,Yg==');
    second.resolve(current);
    await secondLoaded;
    const calls = visible.mock.calls.length;
    first.resolve(appearance('one'));
    await firstLoaded;
    expect(visible).toHaveBeenCalledTimes(calls);
    expect(visible).toHaveBeenLastCalledWith(current);
    stopSecond();
  });

  it('keeps the default texture on failure and allows the next mount to retry', async () => {
    const bridge = {
      GetProfileAppearance: vi
        .fn()
        .mockRejectedValueOnce(new Error('skins.network'))
        .mockResolvedValueOnce(appearance('one')),
    };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    await expect(loadProfileAppearance(bridge, 'one')).rejects.toThrow(
      'skins.network'
    );
    expect(visible).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(
      skinPreviewTexture(
        visible.mock.lastCall![0]?.skinDataUrl ?? '',
        'classic'
      )
    ).toBe('/game/mojang/skin/steve.png');
    stop();
    const retry = subscribeProfileAppearance(bridge, 'one', visible);
    await loadProfileAppearance(bridge, 'one');
    expect(visible.mock.lastCall![0]?.accountId).toBe('one');
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(2);
    retry();
  });

  it('updates all avatars on apply/reset and prevents an older fetch from restoring the old skin', async () => {
    const request = deferred<ProfileAppearance>();
    const bridge = { GetProfileAppearance: vi.fn(() => request.promise) };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    const loaded = loadProfileAppearance(bridge, 'one');
    const applied = appearance('one', 'data:image/png;base64,Yg==');
    const apply = beginProfileAppearanceMutation(bridge, 'one');
    cacheProfileAppearance(bridge, applied, apply);
    expect(visible).toHaveBeenLastCalledWith(applied);
    const calls = visible.mock.calls.length;
    request.resolve(appearance('one'));
    expect(await loaded).toBe(applied);
    expect(visible).toHaveBeenCalledTimes(calls);
    const reset = { ...applied, skinDataUrl: undefined };
    const resetMutation = beginProfileAppearanceMutation(bridge, 'one');
    cacheProfileAppearance(bridge, reset, resetMutation);
    expect(visible).toHaveBeenLastCalledWith(reset);
    expect(skinPreviewTexture(reset.skinDataUrl ?? '', reset.skinModel)).toBe(
      '/game/mojang/skin/steve.png'
    );
    stop();
  });

  it('keeps the newer mutation when an earlier closed manager finishes later', async () => {
    const original = appearance('one');
    const bridge = {
      GetProfileAppearance: vi.fn(async () => original),
    };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    await loadProfileAppearance(bridge, 'one');
    const firstRequest = deferred<ProfileAppearance>();
    const secondRequest = deferred<ProfileAppearance>();
    const first = beginProfileAppearanceMutation(bridge, 'one');
    const firstFinished = firstRequest.promise.then((result) =>
      cacheProfileAppearance(bridge, result, first)
    );
    const second = beginProfileAppearanceMutation(bridge, 'one');
    // Reopening the manager can read the profile without invalidating its
    // current mutation token, unlike beginning another mutation.
    await loadProfileAppearance(bridge, 'one', true);
    const secondFinished = secondRequest.promise.then((result) =>
      cacheProfileAppearance(bridge, result, second)
    );
    const newer = appearance('one', 'data:image/png;base64,Yg==');
    secondRequest.resolve(newer);
    expect(await secondFinished).toBe(true);
    const calls = visible.mock.calls.length;
    firstRequest.resolve(appearance('one', 'data:image/png;base64,Yw=='));
    expect(await firstFinished).toBe(false);
    expect(visible).toHaveBeenCalledTimes(calls);
    expect(visible).toHaveBeenLastCalledWith(newer);
    expect(await loadProfileAppearance(bridge, 'one')).toBe(newer);
    stop();
  });

  it('invalidates a pre-mutation fetch before the changed profile is available', async () => {
    const request = deferred<ProfileAppearance>();
    const bridge = { GetProfileAppearance: vi.fn(() => request.promise) };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    const loaded = loadProfileAppearance(bridge, 'one');
    const mutation = beginProfileAppearanceMutation(bridge, 'one');
    const rejected = expect(loaded).rejects.toThrow('skins.stale');
    request.resolve(appearance('one'));
    await rejected;
    expect(visible).toHaveBeenCalledExactlyOnceWith(undefined);
    const changed = appearance('one', 'data:image/png;base64,Yg==');
    expect(cacheProfileAppearance(bridge, changed, mutation)).toBe(true);
    expect(visible).toHaveBeenLastCalledWith(changed);
    stop();
  });

  it('rejects another profile and keeps bridge caches separate', async () => {
    const wrong = {
      GetProfileAppearance: vi.fn(async () => appearance('two')),
    };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(wrong, 'one', visible);
    await expect(loadProfileAppearance(wrong, 'one')).rejects.toThrow(
      'skins.response'
    );
    expect(visible).toHaveBeenCalledExactlyOnceWith(undefined);
    const other = {
      GetProfileAppearance: vi.fn(async () => appearance('one')),
    };
    expect((await loadProfileAppearance(other, 'one')).accountId).toBe('one');
    expect(other.GetProfileAppearance).toHaveBeenCalledExactlyOnceWith('one');
    stop();
  });

  it('publishes an explicit refresh to already visible avatars', async () => {
    const original = appearance('one');
    const changed = appearance('one', 'data:image/png;base64,Yg==');
    const bridge = {
      GetProfileAppearance: vi
        .fn()
        .mockResolvedValueOnce(original)
        .mockResolvedValueOnce(changed),
    };
    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    await loadProfileAppearance(bridge, 'one');
    expect(visible).toHaveBeenLastCalledWith(original);
    await loadProfileAppearance(bridge, 'one', true);
    expect(visible).toHaveBeenLastCalledWith(changed);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(2);
    stop();
  });

  it('retains cached appearance across avatar unmounts until an explicit refresh or mutation', async () => {
    const original = appearance('one');
    const changed = appearance('one', 'data:image/png;base64,Yg==');
    const bridge = {
      GetProfileAppearance: vi
        .fn()
        .mockResolvedValueOnce(original)
        .mockResolvedValueOnce(changed),
    };
    const stopFirst = subscribeProfileAppearance(bridge, 'one', vi.fn());
    const stopSecond = subscribeProfileAppearance(bridge, 'one', vi.fn());
    await loadProfileAppearance(bridge, 'one');
    stopFirst();
    expect(await loadProfileAppearance(bridge, 'one')).toBe(original);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(1);
    stopSecond();

    const visible = vi.fn();
    const stop = subscribeProfileAppearance(bridge, 'one', visible);
    expect(visible).toHaveBeenLastCalledWith(original);
    expect(await loadProfileAppearance(bridge, 'one')).toBe(original);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(1);
    expect(await loadProfileAppearance(bridge, 'one', true)).toBe(changed);
    expect(visible).toHaveBeenLastCalledWith(changed);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(2);
    stop();
  });

  it('caches an in-flight request even if the initial subscriber unmounts before it settles', async () => {
    const request = deferred<ProfileAppearance>();
    const settled = appearance('one');
    const bridge = {
      GetProfileAppearance: vi
        .fn()
        .mockReturnValueOnce(request.promise)
        .mockResolvedValue(appearance('one', 'data:image/png;base64,Yg==')),
    };
    const stop = subscribeProfileAppearance(bridge, 'one', vi.fn());
    const loaded = loadProfileAppearance(bridge, 'one');
    stop();
    request.resolve(settled);
    await loaded;
    expect(await loadProfileAppearance(bridge, 'one')).toBe(settled);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(1);
  });

  it('preserves mutation ordering and caches mutations across unmounted avatars', async () => {
    const bridge = {
      GetProfileAppearance: vi.fn(async () => appearance('one')),
    };
    const stop = subscribeProfileAppearance(bridge, 'one', vi.fn());
    await loadProfileAppearance(bridge, 'one');
    const earlier = beginProfileAppearanceMutation(bridge, 'one');
    stop();
    const newer = beginProfileAppearanceMutation(bridge, 'one');
    const changed = appearance('one', 'data:image/png;base64,Yg==');
    expect(cacheProfileAppearance(bridge, changed, newer)).toBe(true);
    expect(cacheProfileAppearance(bridge, appearance('one'), earlier)).toBe(
      false
    );
    const visible = vi.fn();
    const stopNext = subscribeProfileAppearance(bridge, 'one', visible);
    expect(visible).toHaveBeenLastCalledWith(changed);
    expect(await loadProfileAppearance(bridge, 'one')).toBe(changed);
    expect(bridge.GetProfileAppearance).toHaveBeenCalledTimes(1);
    stopNext();
  });
});
