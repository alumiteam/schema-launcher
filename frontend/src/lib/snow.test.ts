import { afterEach, describe, expect, it, vi } from 'vitest';
import { locales } from './i18n';
import {
  MAX_SNOW_STEP,
  createSnowField,
  isSnowSeason,
  msUntilNextDay,
  resizeSnowField,
  snowCopy,
  snowFlakeCount,
  snowFlakeX,
  snowFrameInterval,
  stepSnowField,
} from './snow';
import { snowSeason } from './snow-season.svelte';
import { createDefaultState, normalizeConfig, serializeConfig } from './model';

/** Small deterministic generator so field tests do not depend on Math.random. */
function sequence(seed = 7) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

describe('snow season', () => {
  const day = (year: number, month: number, date: number, hour = 12) =>
    new Date(year, month - 1, date, hour);

  it('is open from December 1 through January 15', () => {
    expect(isSnowSeason(day(2026, 12, 1, 0))).toBe(true);
    expect(isSnowSeason(day(2026, 12, 24))).toBe(true);
    expect(isSnowSeason(day(2026, 12, 31, 23))).toBe(true);
    expect(isSnowSeason(day(2027, 1, 1, 0))).toBe(true);
    expect(isSnowSeason(day(2027, 1, 15, 23))).toBe(true);
  });

  it('is closed on every other day', () => {
    expect(isSnowSeason(day(2026, 11, 30, 23))).toBe(false);
    expect(isSnowSeason(day(2027, 1, 16, 0))).toBe(false);
    expect(isSnowSeason(day(2027, 1, 31))).toBe(false);
    for (let month = 2; month <= 11; month++) {
      expect(isSnowSeason(day(2027, month, 10))).toBe(false);
    }
  });

  it('waits until just after the next local midnight', () => {
    const evening = new Date(2027, 0, 15, 23, 0, 0);
    expect(msUntilNextDay(evening)).toBe(60 * 60 * 1000 + 1000);
    const midnight = new Date(2027, 0, 16, 0, 0, 0);
    expect(msUntilNextDay(midnight)).toBe(24 * 60 * 60 * 1000 + 1000);
  });

  describe('live tracking', () => {
    afterEach(() => vi.useRealTimers());

    it('turns itself off when January 15 ends and back on in December', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 0, 15, 23, 59, 0));
      const season = snowSeason();
      const stop = season.start();
      expect(season.active).toBe(true);
      vi.advanceTimersByTime(2 * 60 * 1000);
      expect(season.active).toBe(false);
      stop();
    });

    it('opens on its own at midnight on December 1', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 0));
      const season = snowSeason();
      const stop = season.start();
      expect(season.active).toBe(false);
      vi.advanceTimersByTime(2 * 60 * 1000);
      expect(season.active).toBe(true);
      stop();
    });

    it('stops its timer on cleanup', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 11, 20, 12));
      const stop = snowSeason().start();
      expect(vi.getTimerCount()).toBe(1);
      stop();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe('snow settings', () => {
  it('is on by default and survives a save and load', () => {
    const state = createDefaultState();
    expect(state.settings.snowEnabled).toBe(true);
    state.settings.snowEnabled = false;
    const restored = normalizeConfig(JSON.parse(serializeConfig(state)));
    expect(restored.settings.snowEnabled).toBe(false);
  });

  it('keeps snow on for configs saved before the option existed', () => {
    const legacy = JSON.parse(serializeConfig(createDefaultState()));
    delete legacy.settings.snowEnabled;
    expect(normalizeConfig(legacy).settings.snowEnabled).toBe(true);
    legacy.settings.snowEnabled = 'no';
    expect(normalizeConfig(legacy).settings.snowEnabled).toBe(true);
  });

  it('has a title and help text in every language', () => {
    for (const locale of locales) {
      expect(snowCopy[locale].title.length).toBeGreaterThan(3);
      expect(snowCopy[locale].help).toMatch(/\d/);
    }
  });
});

describe('snow field', () => {
  it('scales the flake count with the window and the performance mode', () => {
    const small = snowFlakeCount(960, 680, 'balanced');
    const large = snowFlakeCount(2560, 1440, 'balanced');
    expect(small).toBeGreaterThanOrEqual(12);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(140);
    expect(snowFlakeCount(1920, 1080, 'economy')).toBeLessThan(
      snowFlakeCount(1920, 1080, 'balanced')
    );
    expect(snowFlakeCount(1920, 1080, 'balanced')).toBeLessThan(
      snowFlakeCount(1920, 1080, 'quality')
    );
    expect(snowFlakeCount(0, 700, 'quality')).toBe(0);
  });

  it('caps the frame rate lower in economy mode', () => {
    expect(snowFrameInterval('economy')).toBeGreaterThan(snowFrameInterval('quality'));
  });

  it('starts with every flake on screen and never leaves the screen for long', () => {
    const random = sequence();
    const field = createSnowField(1000, 600, 80, random);
    expect(field.count).toBe(80);
    for (let i = 0; i < field.count; i++) {
      expect(field.x[i]).toBeGreaterThanOrEqual(0);
      expect(field.x[i]).toBeLessThanOrEqual(1000);
      expect(field.y[i]).toBeGreaterThanOrEqual(0);
      expect(field.y[i]).toBeLessThanOrEqual(600);
    }
    let seconds = 0;
    let maxOverflow = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let step = 0; step < 4000; step++) {
      seconds += 1 / 60;
      stepSnowField(field, 1 / 60, seconds, random);
      for (let i = 0; i < field.count; i++) {
        maxOverflow = Math.max(maxOverflow, field.y[i] - (600 + field.radius[i]));
        const x = snowFlakeX(field, i, seconds);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
    }
    expect(maxOverflow).toBeLessThanOrEqual(1);
    expect(minX).toBeGreaterThanOrEqual(-12);
    expect(maxX).toBeLessThan(1012);
  });

  it('recycles a flake above the screen once it has fallen out of view', () => {
    const random = sequence(3);
    const field = createSnowField(400, 300, 1, random);
    field.y[0] = 300 + field.radius[0] + 5;
    stepSnowField(field, 0.016, 1, random);
    expect(field.y[0]).toBeLessThan(0);
  });

  it('does not jump after a stalled frame', () => {
    const random = sequence(5);
    // Tall enough that nothing is recycled, so the distance moved is the capped step.
    const field = createSnowField(400, 5000, 5, random);
    field.y.fill(0);
    const before = Array.from(field.y);
    stepSnowField(field, 30, 30, random);
    for (let i = 0; i < field.count; i++) {
      expect(field.y[i] - before[i]).toBeCloseTo(field.speed[i] * MAX_SNOW_STEP, 4);
    }
    const settled = Array.from(field.y);
    stepSnowField(field, -1, 31, random);
    stepSnowField(field, 0, 31, random);
    expect(Array.from(field.y)).toEqual(settled);
  });

  it('keeps the flakes where they were when the window is resized', () => {
    const random = sequence(11);
    const field = createSnowField(1000, 600, 40, random);
    const resized = resizeSnowField(field, 500, 300, 30, random);
    expect(resized.width).toBe(500);
    expect(resized.count).toBe(30);
    for (let i = 0; i < resized.count; i++) {
      expect(resized.x[i]).toBeCloseTo(field.x[i] / 2, 3);
      expect(resized.y[i]).toBeCloseTo(field.y[i] / 2, 3);
      expect(resized.radius[i]).toBe(field.radius[i]);
    }
    const grown = resizeSnowField(resized, 1000, 600, 60, random);
    expect(grown.count).toBe(60);
    expect(resizeSnowField(grown, 0, 0, 10, random).count).toBe(0);
  });
});
