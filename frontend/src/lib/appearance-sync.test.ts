import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSync } from './appearance-sync';

const light = { theme: 'light', locale: 'en', accentColor: '#b55342' } as const;
const dark = { ...light, theme: 'dark' } as const;

afterEach(() => vi.useRealTimers());

describe('native appearance preview', () => {
  it('coalesces rapid choices and skips unchanged requests', async () => {
    vi.useFakeTimers();
    const native = { ApplyAppearance: vi.fn().mockResolvedValue(undefined) };
    const sync = new AppearanceSync(native);
    sync.update(light);
    sync.update(dark);
    sync.update(dark);
    await vi.advanceTimersByTimeAsync(80);
    expect(native.ApplyAppearance).toHaveBeenCalledExactlyOnceWith(dark);
    sync.update(dark);
    await vi.advanceTimersByTimeAsync(500);
    expect(native.ApplyAppearance).toHaveBeenCalledOnce();
    const windows = { ...dark, windowControlStyle: 'windows' } as const;
    sync.update(windows);
    await vi.advanceTimersByTimeAsync(80);
    expect(native.ApplyAppearance).toHaveBeenCalledTimes(2);
    expect(native.ApplyAppearance).toHaveBeenLastCalledWith(windows);
    sync.dispose();
  });

  it('serializes previews so the latest choice is applied last', async () => {
    vi.useFakeTimers();
    let finishFirst!: () => void;
    const native = {
      ApplyAppearance: vi
        .fn()
        .mockImplementationOnce(
          () => new Promise<void>((resolve) => (finishFirst = resolve))
        )
        .mockResolvedValue(undefined),
    };
    const sync = new AppearanceSync(native);
    sync.update(light);
    await vi.advanceTimersByTimeAsync(80);
    sync.update(dark);
    await vi.advanceTimersByTimeAsync(80);
    expect(native.ApplyAppearance).toHaveBeenCalledOnce();
    finishFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(native.ApplyAppearance.mock.calls.map((call) => call[0])).toEqual([
      light,
      dark,
    ]);
    sync.dispose();
  });

  it('cancels queued previews after disposal', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const native = {
      ApplyAppearance: vi.fn(
        () => new Promise<void>((resolve) => (finish = resolve))
      ),
    };
    const sync = new AppearanceSync(native);
    sync.update(light);
    await vi.advanceTimersByTimeAsync(80);
    sync.update(dark);
    sync.dispose();
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(native.ApplyAppearance).toHaveBeenCalledOnce();
  });

  it('allows retrying identical appearance request after an error and ignores property order', async () => {
    vi.useFakeTimers();
    const native = {
      ApplyAppearance: vi
        .fn()
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce(undefined),
    };
    const onerror = vi.fn();
    const sync = new AppearanceSync(native, onerror);

    sync.update(dark);
    await vi.advanceTimersByTimeAsync(80);
    expect(onerror).toHaveBeenCalledOnce();

    sync.update({
      accentColor: dark.accentColor,
      locale: dark.locale,
      theme: dark.theme,
    });
    await vi.advanceTimersByTimeAsync(80);
    expect(native.ApplyAppearance).toHaveBeenCalledTimes(2);

    sync.update(dark);
    await vi.advanceTimersByTimeAsync(80);
    expect(native.ApplyAppearance).toHaveBeenCalledTimes(2);
    sync.dispose();
  });

  it('defers native appearance sync while a theme reveal transition is active', async () => {
    vi.useFakeTimers();
    const dataset: { themeTransition?: string } = { themeTransition: 'active' };
    vi.stubGlobal('document', { documentElement: { dataset } });
    try {
      const native = { ApplyAppearance: vi.fn().mockResolvedValue(undefined) };
      const sync = new AppearanceSync(native);
      sync.update(dark);
      await vi.advanceTimersByTimeAsync(160);
      expect(native.ApplyAppearance).not.toHaveBeenCalled();

      delete dataset.themeTransition;
      await vi.advanceTimersByTimeAsync(80);
      expect(native.ApplyAppearance).toHaveBeenCalledExactlyOnceWith(dark);
      sync.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
