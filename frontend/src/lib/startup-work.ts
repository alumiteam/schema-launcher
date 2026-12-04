/** Let the first screen render, then serialize optional work while it is idle. */
export class StartupWorkQueue {
  private jobs = new Map<string, () => Promise<void>>();
  private timer?: ReturnType<typeof setTimeout>;
  private paused = true;
  private running = false;
  private disposed = false;

  constructor(private readonly initialDelay = 750) {}

  enqueue(
    key: string,
    task: () => Promise<void>,
    { priority = false }: { priority?: boolean } = {}
  ): void {
    if (this.disposed) return;
    if (priority) {
      this.jobs.delete(key);
      this.jobs = new Map([[key, task], ...this.jobs]);
    } else this.jobs.set(key, task);
    this.schedule(this.initialDelay);
  }

  cancel(key: string): void {
    this.jobs.delete(key);
    if (!this.jobs.size) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!paused) this.schedule(this.initialDelay);
  }

  private schedule(delay: number): void {
    if (
      this.disposed ||
      this.paused ||
      this.running ||
      this.timer !== undefined ||
      !this.jobs.size
    )
      return;
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run(): Promise<void> {
    this.timer = undefined;
    if (this.disposed || this.paused || this.running) return;
    const entry = this.jobs.entries().next().value;
    if (!entry) return;
    const [key, task] = entry;
    this.jobs.delete(key);
    this.running = true;
    try {
      await task();
    } catch {
      // Optional background inspection must not block the rest of the queue.
    } finally {
      this.running = false;
      this.schedule(50);
    }
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.jobs.clear();
  }
}
