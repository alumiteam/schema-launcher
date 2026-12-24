import { isSnowSeason, msUntilNextDay } from './snow';

/**
 * Tracks whether the winter-holiday window is open. The value flips by itself at
 * local midnight, so a launcher left running over Jan 15/16 stops the snow without a restart.
 */
export function snowSeason(now: () => Date = () => new Date()) {
  let active = $state(isSnowSeason(now()));
  const refresh = () => {
    active = isSnowSeason(now());
  };

  /** Starts the midnight timer and a wake-up check; returns the cleanup. */
  function start() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, msUntilNextDay(now()));
    };
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) refresh();
    };
    refresh();
    schedule();
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', onVisible);
    };
  }

  return {
    get active() {
      return active;
    },
    start,
  };
}
