export type PerformanceMode = 'economy' | 'balanced' | 'quality';

export function audioPollIntervals(animate: boolean) {
  return { spectrum: animate ? 50 : 250, media: 1000 };
}

export function audioSampleInterval(animate: boolean, silentFrames: number) {
  return silentFrames >= 10 ? 500 : audioPollIntervals(animate).spectrum;
}


export function widgetPollInterval(
  widget: 'resources' | 'screenshots' | 'discord',
  mode: PerformanceMode,
  running: boolean
): number | null {
  if (widget === 'discord') return null;
  if (widget === 'resources')
    return running ? (mode === 'economy' ? 4000 : 2000) : 6000;
  if (!running) return null;
  return mode === 'economy' ? 90000 : mode === 'quality' ? 30000 : 60000;
}

/** No hidden/overlapping work; defer optional startup and visibility refreshes. */
export function startVisiblePolling(
  task: () => Promise<void>,
  interval: number | null,
  visibility: Pick<
    Document,
    'hidden' | 'addEventListener' | 'removeEventListener'
  > = document,
  initialDelay = 0
): () => void {
  let disposed = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  async function run() {
    cancel();
    if (disposed || pending || visibility.hidden) return;
    pending = true;
    try {
      await task();
    } catch {
      // The widget owns error presentation; a failed refresh must not kill polling.
    } finally {
      pending = false;
      if (!disposed && !visibility.hidden && interval !== null)
        timer = setTimeout(() => void run(), interval);
    }
  }
  const start = () => {
    cancel();
    if (disposed || pending || visibility.hidden) return;
    if (initialDelay > 0) timer = setTimeout(() => void run(), initialDelay);
    else void run();
  };
  const onVisibility = () => start();
  visibility.addEventListener('visibilitychange', onVisibility);
  start();
  return () => {
    disposed = true;
    cancel();
    visibility.removeEventListener('visibilitychange', onVisibility);
  };
}
