export type WelcomeDayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface WelcomeClock {
  phase: WelcomeDayPhase;
  sun: { x: number; y: number };
  moon: { x: number; y: number };
  nightOpacity: number;
}

// This is a local-clock illustration, with sunrise at 06:00 and sunset at 18:00.
// It deliberately needs no location, network request, or animation loop.
export function welcomeClock(now: Date): WelcomeClock {
  const minute = now.getHours() * 60 + now.getMinutes();
  const phase: WelcomeDayPhase =
    minute < 300 || minute >= 1140
      ? 'night'
      : minute < 420
        ? 'dawn'
        : minute < 1020
          ? 'day'
          : 'dusk';
  const nightOpacity =
    phase === 'night'
      ? 1
      : phase === 'dawn'
        ? (420 - minute) / 120
        : phase === 'dusk'
          ? (minute - 1020) / 120
          : 0;
  const angle = ((minute - 360) / 1440) * Math.PI * 2;
  const sun = {
    x: 160 - Math.cos(angle) * 105,
    y: 145 - Math.sin(angle) * 114,
  };
  return {
    phase,
    sun,
    moon: { x: 320 - sun.x, y: 290 - sun.y },
    nightOpacity,
  };
}

export function millisecondsToNextWelcomeMinute(now: Date): number {
  return 60_000 - now.getSeconds() * 1000 - now.getMilliseconds();
}
