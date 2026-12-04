import type {
  NativeApp,
  DiscordPresenceRequest,
  DiscordPresenceStatus,
} from './native';
import type { DiscordSettings } from './widgets';
import type { Instance } from './model';
import type { Locale } from './i18n';
import { createDiscordTranslator } from './discord.i18n';

export interface HorizonPresenceContext {
  phase:
    | 'idle'
    | 'versions'
    | 'settings'
    | 'downloading'
    | 'preparing'
    | 'playing';
  buildLabel?: string;
  mcVersion?: string;
}

export interface PresenceContext {
  phase: 'launcher' | 'launching' | 'playing';
  instance?: Pick<Instance, 'name' | 'version' | 'loader'>;
  horizon?: HorizonPresenceContext | null;
  locale: Locale;
  startedAt: number;
}

export function buildDiscordPresence(
  context: PresenceContext,
  enabled = true
): DiscordSettings {
  const t = createDiscordTranslator(context.locale);
  const text = (value: string) =>
    Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim())
      .slice(0, 128)
      .join('');

  if (context.horizon) {
    const { phase } = context.horizon;
    const mcVersion = text(context.horizon.mcVersion || '26.3') || '26.3';
    const buildLabel = text(context.horizon.buildLabel || '');
    const details =
      phase === 'playing'
        ? t('horizonPlaying')
        : phase === 'preparing'
          ? t('horizonPreparing')
          : phase === 'downloading'
            ? t('horizonDownloading')
            : t('horizonMode');
    const state =
      phase === 'versions'
        ? t('horizonVersions')
        : phase === 'settings'
          ? t('horizonSettings')
          : buildLabel
            ? text(`${buildLabel} · Minecraft ${mcVersion}`)
            : phase === 'idle'
              ? t('horizonVersions')
              : text(`Minecraft ${mcVersion}`);
    return {
      enabled,
      applicationId: '1566075865534701668',
      details,
      state,
      largeImage: 'horizon',
      largeText: text(`Horizon · Minecraft ${mcVersion}`),
      smallImage: 'schema',
      smallText: 'Schema Launcher',
      buttons: [],
    };
  }

  return {
    enabled,
    applicationId: '1566075865534701668',
    details: t(context.phase),
    state: text(
      context.instance
        ? `${context.instance.name} · Minecraft ${context.instance.version} · ${context.instance.loader}`
        : t('library')
    ),
    largeImage: 'schema',
    largeText: 'Schema Launcher',
    smallImage: '',
    smallText: '',
    buttons: [],
  };
}

/** Serialize writes so stopping Minecraft cannot be followed by a stale activity. */
export class PresenceController {
  private desired: DiscordPresenceRequest | null = null;
  private revision = 0;
  private applied = 0;
  private draining = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  constructor(
    private native:
      | Pick<NativeApp, 'SetDiscordPresence' | 'ClearDiscordPresence'>
      | undefined,
    private onstatus: (status: DiscordPresenceStatus) => void
  ) {}
  private cancelHeartbeat(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
  private scheduleHeartbeat(): void {
    this.cancelHeartbeat();
    if (!this.native || !this.desired || this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.revision++;
      void this.flush();
    }, 20000);
  }
  update(settings: DiscordSettings, startedAt: number | null): void {
    if (this.disposed) return;
    const next =
      settings.enabled && settings.applicationId && startedAt !== null
        ? { ...settings, startedAt }
        : null;
    if (JSON.stringify(next) === JSON.stringify(this.desired)) return;
    this.cancelHeartbeat();
    this.desired = next;
    this.revision++;
    void this.flush();
  }
  private async flush(): Promise<void> {
    if (this.draining || !this.native) return;
    this.draining = true;
    try {
      while (this.applied < this.revision) {
        const revision = this.revision;
        const request = this.desired;
        let result: DiscordPresenceStatus = { connected: false };
        try {
          if (request) result = await this.native.SetDiscordPresence(request);
          else await this.native.ClearDiscordPresence();
        } catch {
          result = { connected: false, errorCode: 'discord.unavailable' };
        }
        this.applied = revision;
        if (revision === this.revision && !this.disposed) this.onstatus(result);
      }
    } finally {
      this.draining = false;
      this.scheduleHeartbeat();
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.cancelHeartbeat();
    this.disposed = true;
    if (!this.desired && !this.draining) return;
    this.desired = null;
    this.revision++;
    void this.flush();
  }
}
