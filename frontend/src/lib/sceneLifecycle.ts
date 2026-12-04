export interface SceneClock {
  now(): number;
  setTimer(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  clearTimer(timer: ReturnType<typeof setTimeout>): void;
  requestFrame(callback: (timestamp: number) => void): number;
  cancelFrame(frame: number): void;
}

const browserClock: SceneClock = {
  now: () => performance.now(),
  setTimer: (callback, delay) => setTimeout(callback, delay),
  clearTimer: (timer) => clearTimeout(timer),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (frame) => cancelAnimationFrame(frame),
};

/** Balanced mode sleeps after interaction; economy never schedules animation. */
export function createSceneScheduler({
  fps,
  continuous,
  canAnimate,
  onFrame,
  idleMs = 3000,
  clock = browserClock,
}: {
  fps: number;
  continuous: boolean;
  canAnimate: () => boolean;
  onFrame: (timestamp: number, elapsedMs: number) => void;
  idleMs?: number;
  clock?: SceneClock;
}) {
  let disposed = false;
  let activeUntil = 0;
  const interval = fps > 0 ? 1000 / fps : Infinity;
  let nextFrameAt = clock.now() + interval;
  let previousFrameAt = clock.now();
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;
  const active = () =>
    !disposed &&
    fps > 0 &&
    canAnimate() &&
    (continuous || clock.now() < activeUntil);
  function cancel() {
    revision += 1;
    if (timer !== undefined) clock.clearTimer(timer);
    if (frame !== undefined) clock.cancelFrame(frame);
    timer = frame = undefined;
  }
  function schedule() {
    if (!active() || timer !== undefined || frame !== undefined) return;
    const scheduledRevision = revision;
    const runFrame = (timestamp: number) => {
      if (scheduledRevision !== revision) return;
      frame = undefined;
      if (!active()) return;
      // Keep the cadence anchored to its deadline. Starting each interval at
      // the last paint adds a display refresh to every timer and drifts.
      // After a stalled frame, skip missed deadlines without catch-up work.
      nextFrameAt +=
        Math.max(1, Math.floor((timestamp - nextFrameAt) / interval) + 1) *
        interval;
      const elapsed = Math.max(0, timestamp - previousFrameAt);
      previousFrameAt = timestamp;
      onFrame(timestamp, elapsed);
      schedule();
    };
    if (clock === browserClock && fps >= 60) {
      frame = clock.requestFrame(runFrame);
      return;
    }
    timer = clock.setTimer(
      () => {
        if (scheduledRevision !== revision) return;
        timer = undefined;
        if (!active()) return;
        frame = clock.requestFrame(runFrame);
      },
      // Wake just before fractional deadlines so integer timer rounding does
      // not miss a display refresh that lands on the intended frame.
      Math.max(0, Math.floor(nextFrameAt - clock.now()))
    );
  }
  return {
    activity() {
      if (disposed || fps <= 0 || !canAnimate()) return;
      const now = clock.now();
      activeUntil = now + idleMs;
      if (timer === undefined && frame === undefined) {
        // A new animation run starts at the current time; idle time must not
        // become movement in its first frame.
        previousFrameAt = now;
        if (nextFrameAt < now) nextFrameAt = now + interval;
        schedule();
      }
    },
    sync() {
      cancel();
      previousFrameAt = clock.now();
      nextFrameAt = previousFrameAt + interval;
      schedule();
    },
    dispose() {
      disposed = true;
      cancel();
    },
  };
}
