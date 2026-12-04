import type { NativeApp } from './native';

type AppearanceRequest = Parameters<NativeApp['ApplyAppearance']>[0];

/** Coalesce previews and serialize native writes so a stale theme cannot win. */
export class AppearanceSync {
  private desired: AppearanceRequest | null = null;
  private desiredKey = '';
  private appliedKey = '';
  private draining = false;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deferCount = 0;

  constructor(
    private native: Pick<NativeApp, 'ApplyAppearance'> | undefined,
    private onerror: (error: unknown) => void = () => {},
    private delay = 80
  ) {}

  update(request: AppearanceRequest): void {
    if (!this.native || this.disposed) return;
    const key = JSON.stringify([
      request.theme,
      request.locale,
      request.accentColor,
      request.windowControlStyle,
    ]);
    if (key === this.desiredKey) return;
    this.desired = { ...request };
    this.desiredKey = key;
    this.deferCount = 0;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scheduleOrFlush(), this.delay);
  }

  private scheduleOrFlush(): void {
    if (this.disposed) return;
    const transitioning =
      typeof document !== 'undefined' &&
      Boolean(document.documentElement?.dataset?.themeTransition);
    if (transitioning && this.deferCount < 10) {
      this.deferCount += 1;
      this.timer = setTimeout(() => this.scheduleOrFlush(), this.delay);
      return;
    }
    this.deferCount = 0;
    void this.flush();
  }

  private async flush(): Promise<void> {
    if (!this.native || this.draining || this.disposed) return;
    this.draining = true;
    try {
      while (
        !this.disposed &&
        this.desired &&
        this.appliedKey !== this.desiredKey
      ) {
        const request = this.desired;
        const key = this.desiredKey;
        try {
          await this.native.ApplyAppearance(request);
          this.appliedKey = key;
        } catch (error) {
          if (key === this.desiredKey) {
            this.desiredKey = this.appliedKey;
            if (!this.disposed) this.onerror(error);
          }
        }
      }
    } finally {
      this.draining = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
  }
}
