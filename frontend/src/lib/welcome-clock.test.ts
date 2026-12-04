import { describe, expect, it } from 'vitest';
import { millisecondsToNextWelcomeMinute, welcomeClock } from './welcome-clock';

const localTime = (hour: number, minute = 0, second = 0, millisecond = 0) =>
  new Date(2026, 9, 14, hour, minute, second, millisecond);

describe('Welcome island local clock', () => {
  it('changes its palette at dawn, daytime, dusk, and night boundaries', () => {
    const phases = [
      [4, 59, 'night'],
      [5, 0, 'dawn'],
      [6, 59, 'dawn'],
      [7, 0, 'day'],
      [16, 59, 'day'],
      [17, 0, 'dusk'],
      [18, 59, 'dusk'],
      [19, 0, 'night'],
      [23, 59, 'night'],
      [0, 0, 'night'],
    ] as const;
    for (const [hour, minute, phase] of phases) {
      expect(welcomeClock(localTime(hour, minute)).phase).toBe(phase);
    }
  });

  it('places the sun above the island at noon and beneath it at midnight', () => {
    const noon = welcomeClock(localTime(12));
    const midnight = welcomeClock(localTime(0));
    expect(noon.sun.x).toBeCloseTo(160);
    expect(noon.sun.y).toBeCloseTo(31);
    expect(midnight.sun.x).toBeCloseTo(160);
    expect(midnight.sun.y).toBeCloseTo(259);
    expect(midnight.moon.y).toBeCloseTo(31);
    expect(noon.nightOpacity).toBe(0);
    expect(midnight.nightOpacity).toBe(1);
  });

  it('crosses the horizon at sunrise and sunset with opposite moon positions', () => {
    const sunrise = welcomeClock(localTime(6));
    const sunset = welcomeClock(localTime(18));
    expect(sunrise.sun.x).toBeCloseTo(55);
    expect(sunset.sun.x).toBeCloseTo(265);
    expect(sunrise.sun.y).toBeCloseTo(145);
    expect(sunset.sun.y).toBeCloseTo(145);
    expect(sunrise.moon).toEqual(sunset.sun);
    expect(sunrise.nightOpacity).toBe(0.5);
    expect(sunset.nightOpacity).toBe(0.5);
  });

  it('uses the PC local hour and updates in whole minutes', () => {
    const now = localTime(22, 42, 53, 200);
    const clock = welcomeClock(now);
    expect(now.getHours()).toBe(22);
    expect(clock.phase).toBe('night');
    expect(clock).toEqual(welcomeClock(localTime(22, 42)));
    expect(clock.sun.y).toBeGreaterThan(145);
    expect(clock.moon.y).toBeLessThan(145);
    expect(millisecondsToNextWelcomeMinute(now)).toBe(6800);
    expect(millisecondsToNextWelcomeMinute(localTime(12))).toBe(60_000);
    expect(millisecondsToNextWelcomeMinute(localTime(12, 0, 59, 999))).toBe(1);
  });

  it('keeps sun, moon, and fading stars bounded throughout a full local day', () => {
    for (let minute = 0; minute < 1440; minute += 1) {
      const clock = welcomeClock(
        localTime(Math.floor(minute / 60), minute % 60)
      );
      expect(clock.sun.x).toBeGreaterThanOrEqual(55);
      expect(clock.sun.x).toBeLessThanOrEqual(265);
      expect(clock.sun.y).toBeGreaterThanOrEqual(31);
      expect(clock.sun.y).toBeLessThanOrEqual(259);
      expect(clock.nightOpacity).toBeGreaterThanOrEqual(0);
      expect(clock.nightOpacity).toBeLessThanOrEqual(1);
      expect(clock.sun.x + clock.moon.x).toBeCloseTo(320);
      expect(clock.sun.y + clock.moon.y).toBeCloseTo(290);
    }
  });
});
