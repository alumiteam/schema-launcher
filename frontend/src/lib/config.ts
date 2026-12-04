import {
  createSnapshotConfigSerializer,
  loadState,
  normalizeConfig,
  parseConfig,
  serializeConfig,
  STORAGE_KEY,
} from './model';
import type { LauncherState, StateStorage } from './model';
import type { NativeApp } from './native';

export const CONFIG_STORAGE_KEY = 'schema-launcher-config-v2';
export const ONBOARDING_STORAGE_KEY = 'hasSeenOnboarding';
export type ConfigStatus = 'loading' | 'saving' | 'saved' | 'error';
export interface ConfigPersistenceOptions {
  /** Inputs retain branch identities and are never mutated after scheduling. */
  immutableSnapshots?: boolean;
}
export interface ConfigLoad {
  state: LauncherState;
  path: string;
  recovered: boolean;
  firstRun: boolean;
  backupPath?: string;
}

function localStorageAdapter(): StateStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The desktop file is authoritative. Browser storage is only a preview/migration source. */
export class ConfigPersistence {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: LauncherState | string | null = null;
  private writing: Promise<void> | null = null;
  private ready = false;
  private lastSaved: string | null = null;
  private onboardingPending = false;
  private serialize = serializeConfig;

  constructor(
    private native: Pick<NativeApp, 'LoadConfig' | 'SaveConfig'> | undefined,
    private storage: StateStorage | null = localStorageAdapter(),
    private onStatus: (
      status: ConfigStatus,
      error?: unknown
    ) => void = () => {},
    private delay = 300,
    private options: ConfigPersistenceOptions = {}
  ) {}

  private loadPreview(): LauncherState {
    try {
      const stored = this.storage?.getItem(CONFIG_STORAGE_KEY);
      if (stored) return parseConfig(stored);
    } catch {
      /* A broken preview cache must not prevent native first-run migration. */
    }
    return loadState(this.storage);
  }

  private previewNeedsOnboarding(): boolean {
    try {
      if (this.storage?.getItem(ONBOARDING_STORAGE_KEY) === 'true')
        return false;
      // Existing preview configurations predate the wizard. Keep those users'
      // setup, including valid legacy configurations, without onboarding again.
      for (const key of [CONFIG_STORAGE_KEY, STORAGE_KEY]) {
        const saved = this.storage?.getItem(key);
        if (!saved) continue;
        try {
          parseConfig(saved);
          return false;
        } catch {
          /* Ignore corrupt caches. */
        }
      }
    } catch {
      /* Unavailable storage still permits the first-run UI. */
    }
    return true;
  }

  async load(): Promise<ConfigLoad> {
    this.serialize = this.options.immutableSnapshots
      ? createSnapshotConfigSerializer()
      : serializeConfig;
    this.onStatus('loading');
    try {
      if (this.native) {
        const loaded = await this.native.LoadConfig();
        const document: unknown = loaded.json ? JSON.parse(loaded.json) : null;
        const state = loaded.json
          ? normalizeConfig(document)
          : this.loadPreview();
        this.ready = true;
        // Desktop configuration presence is authoritative, even if a browser
        // WebView has an onboarding flag or a cached workspace from earlier.
        this.onboardingPending = !loaded.exists;
        // Compare against the source on disk so new account/loader fields from
        // configuration migration are saved even without a preference change.
        this.lastSaved = loaded.json
          ? JSON.stringify(document, null, 2)
          : null;
        this.onStatus(this.onboardingPending ? 'loading' : 'saved');
        return {
          state,
          path: loaded.path,
          recovered: !!loaded.errorCode,
          firstRun: this.onboardingPending,
          backupPath: loaded.backupPath,
        };
      }
      let state: LauncherState;
      try {
        state = this.loadPreview();
      } catch {
        state = loadState(null);
      }
      this.ready = true;
      this.onboardingPending = this.previewNeedsOnboarding();
      this.onStatus(this.onboardingPending ? 'loading' : 'saved');
      return {
        state,
        path: 'schema.json',
        recovered: false,
        firstRun: this.onboardingPending,
      };
    } catch (error) {
      this.ready = false;
      this.onStatus('error', error);
      throw error;
    }
  }

  schedule(state: LauncherState): void {
    if (!this.ready || this.onboardingPending) return;
    // The caller supplies an immutable snapshot. Encode large media only once,
    // after the user has stopped editing, rather than for every slider event.
    this.pending = state;
    this.onStatus('saving');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush().catch(() => {});
    }, this.delay);
  }

  /** Persist all setup choices before hiding the wizard. */
  async completeOnboarding(state: LauncherState): Promise<void> {
    if (!this.ready) throw new Error('config.unavailable');
    this.pending = state;
    this.onStatus('saving');
    await this.flush();
    // A full persisted preview config is also a completion marker if local
    // storage allows writing the config but rejects this convenience flag.
    try {
      this.storage?.setItem(ONBOARDING_STORAGE_KEY, 'true');
    } catch {
      /* Native schema.json remains authoritative. */
    }
    this.onboardingPending = false;
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    // Another caller may start the queued write before this waiter resumes.
    // Recheck the active promise as well as pending snapshots before returning.
    while (this.writing) {
      await this.writing;
    }
    if (!this.ready || this.pending === null) return;
    let json: string;
    try {
      json =
        typeof this.pending === 'string'
          ? this.pending
          : this.serialize(this.pending);
    } catch (error) {
      this.onStatus('error', error);
      throw error;
    }
    this.pending = null;
    if (json === this.lastSaved) {
      this.onStatus('saved');
      return;
    }
    const write = async () => {
      try {
        if (this.native) await this.native.SaveConfig(json);
        else {
          if (!this.storage) throw new Error('config.unavailable');
          this.storage.setItem(CONFIG_STORAGE_KEY, json);
        }
        this.lastSaved = json;
        this.onStatus(this.pending === null ? 'saved' : 'saving');
      } catch (error) {
        // Keep the latest unsaved snapshot so an explicit retry can save it.
        if (this.pending === null) this.pending = json;
        this.onStatus('error', error);
        throw error;
      }
    };
    this.writing = write();
    try {
      await this.writing;
    } finally {
      this.writing = null;
    }
    if (this.pending !== null) await this.flush();
  }

  dispose(): void {
    clearTimeout(this.timer);
    if (!this.onboardingPending) void this.flush().catch(() => {});
  }
}
