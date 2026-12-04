import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultHorizonPreferences,
  createHorizonReleaseCache,
  formatHorizonBytes,
  formatHorizonDate,
  normalizeHorizonPreferences,
} from './horizon';
import { createHorizonTranslator } from './horizon.i18n';
import { locales } from './i18n';

describe('horizon helpers', () => {
  it('normalizes invalid or untrimmed preferences cleanly', () => {
    expect(normalizeHorizonPreferences(null)).toEqual(
      createDefaultHorizonPreferences()
    );
    expect(
      normalizeHorizonPreferences({
        selectedBuildId: '  nightly-2026-11-10-4000f30  ',
        gameDir: ' D:\\HorizonGame ',
        mcDir: ' C:\\Users\\u\\AppData\\Roaming\\.minecraft ',
        quickPlay: ' Survival ',
        fullscreen: true,
      })
    ).toEqual({
      selectedBuildId: 'nightly-2026-11-10-4000f30',
      gameDir: 'D:\\HorizonGame',
      mcDir: 'C:\\Users\\u\\AppData\\Roaming\\.minecraft',
      quickPlay: 'Survival',
      fullscreen: true,
    });
  });

  it('migrates legacy v1 launcher preference fields gracefully', () => {
    expect(
      normalizeHorizonPreferences({
        version: ' nightly ',
        homeDir: ' D:\\OldHome ',
        server: ' play.example.com:25565 ',
      })
    ).toEqual({
      selectedBuildId: 'nightly',
      gameDir: 'D:\\OldHome',
      mcDir: '',
      quickPlay: 'play.example.com:25565',
      fullscreen: false,
    });
  });

  it('formats asset sizes and release dates compactly', () => {
    expect(formatHorizonBytes(0)).toBe('—');
    expect(formatHorizonBytes(512_000)).toBe('500 KB');
    expect(formatHorizonBytes(18.5 * 1024 * 1024)).toBe('18.5 MB');
    expect(formatHorizonDate('2026-11-10T18:22:10Z')).toBe('2026-11-10');
  });

  it('shares release requests and retries a failed manual refresh', async () => {
    const load = createHorizonReleaseCache();
    const fetch = vi.fn().mockResolvedValue([]);
    expect(load(fetch)).toBe(load(fetch));
    await load(fetch);
    await load(fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockRejectedValueOnce(new Error('offline'));
    await expect(load(fetch, true)).rejects.toThrow('offline');
    await load(fetch, true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('provides calm translations across all supported locales without hype punctuation', () => {
    for (const locale of locales) {
      const t = createHorizonTranslator(locale);
      expect(t('switchToHorizon')).toBeTruthy();
      expect(t('play').length).toBeGreaterThan(2);
      expect(t('licenseTitle')).toContain('Minecraft: Java Edition');
      expect(t('licenseHint')).toContain('Microsoft');
      expect(t('playSummaryReady')).not.toContain('!');
      expect(t('playSummaryReady')).not.toContain('horizon-launcher');
      expect(t('downloadingProgress', { file: 'win.zip', percent: 42 })).toContain(
        '42%'
      );
    }
  });
});
