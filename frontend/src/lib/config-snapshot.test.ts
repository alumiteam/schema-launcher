import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compileModule } from 'svelte/compiler';
import { transform } from 'esbuild';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigPersistence } from './config';
import {
  createDefaultState,
  serializeConfig,
  type LauncherState,
} from './model';
import { createWelcomeState } from './welcome-setup';

interface SnapshotHarness {
  readonly state: LauncherState;
  readonly current: LauncherState;
  withChanges(changes: Partial<LauncherState>): LauncherState;
  commit(changes: Partial<LauncherState>): void;
  replace(next: LauncherState): void;
  dispose(): void;
}
interface CompiledHarness {
  createHarness(state: LauncherState): SnapshotHarness;
  flush(): void;
}
let runtime: CompiledHarness;

beforeAll(async () => {
  // Vitest's SSR transform erases client reactivity. Compile this small module
  // as a browser module and exercise its real rune dependency graph without DOM.
  const source = await readFile(
    new URL('./config-snapshot.svelte.ts', import.meta.url),
    'utf8'
  );
  const javascript = await transform(source, { loader: 'ts' });
  const compiled = compileModule(
    `${javascript.code}
      export function createHarness(initial) {
        let state = $state(initial);
        let current;
        let cache;
        const dispose = $effect.root(() => {
          cache = createConfigSnapshot(() => state);
          $effect.pre(() => { current = cache.current; });
        });
        return {
          get state() { return state; },
          get current() { return current; },
          withChanges(changes) { return cache.withChanges(changes); },
          commit(changes) { Object.assign(state, changes); },
          replace(next) { state = next; },
          dispose,
        };
      }
      export { flush } from 'svelte/internal/client';`,
    { filename: 'config-snapshot.svelte.js', generate: 'client', dev: false }
  );
  const code = compiled.js.code.replace(
    /(['"])svelte\/internal\/client\1/g,
    JSON.stringify(
      pathToFileURL(
        createRequire(import.meta.url).resolve('svelte/internal/client')
      ).href
    )
  );
  const moduleURL = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  runtime = (await import(/* @vite-ignore */ moduleURL)) as CompiledHarness;
});

describe('reactive configuration snapshots', () => {
  it('tracks utility widget edits without changing previous snapshots or cloning media', () => {
    const harness = runtime.createHarness(createDefaultState());
    try {
      const first = harness.current;
      harness.state.widgetData.links.push({
        id: 'wiki',
        label: 'Wiki',
        url: 'https://example.org/',
      });
      harness.state.widgetData.timer.endsAt = 12345;
      runtime.flush();
      expect(first.widgetData.links).toEqual([]);
      expect(harness.current.widgetData.links).toHaveLength(1);
      expect(harness.current.widgetData.timer.endsAt).toBe(12345);
      expect(harness.current.settings).toBe(first.settings);
      const second = harness.current;
      harness.state.widgetData.links[0].label = 'Changed';
      runtime.flush();
      expect(second.widgetData.links[0].label).toBe('Wiki');
      expect(harness.current.widgetData.links[0].label).toBe('Changed');
      expect(structuredClone(harness.current)).toEqual(harness.current);
    } finally {
      harness.dispose();
    }
  });

  it('tracks library edits independently and keeps earlier library snapshots detached', () => {
    const state = createDefaultState();
    state.library.categories.push({ id: 'survival', name: 'Survival' });
    const harness = runtime.createHarness(state);
    try {
      const first = harness.current;
      harness.state.notes = 'A note';
      runtime.flush();
      expect(harness.current.library).toBe(first.library);
      harness.state.library.iconSize = 80;
      harness.state.library.categories[0].name = 'Adventures';
      runtime.flush();
      const next = harness.current;
      expect(next.library).toEqual({
        iconSize: 80,
        categories: [{ id: 'survival', name: 'Adventures' }],
      });
      expect(first.library).toEqual({
        iconSize: 58,
        categories: [{ id: 'survival', name: 'Survival' }],
      });
      expect(next.instances).toBe(first.instances);
      expect(next.settings).toBe(first.settings);
      harness.replace({ ...harness.state, activeInstanceId: 'selected' });
      runtime.flush();
      expect(harness.current.library).toBe(next.library);
      expect(structuredClone(harness.current)).toEqual(harness.current);
    } finally {
      harness.dispose();
    }
  });

  it('snapshots only pending Welcome branches and detaches their reactive drafts', () => {
    const state = {
      ...createDefaultState(),
      futurePlugin: { entries: ['initial'], media: 'A'.repeat(300_000) },
    };
    const harness = runtime.createHarness(state);
    const draft = runtime.createHarness(createDefaultState());
    try {
      const first = harness.current as typeof state;
      const original = serializeConfig(first);
      draft.state.accounts[0].id = 'offline:setup';
      draft.state.accounts[0].username = 'SetupPlayer';
      draft.state.settings.username = 'SetupPlayer';
      draft.state.settings.experience.sound.volume = 0.8;
      draft.state.settings.experience.background.wallpaper = 'setup-wallpaper';
      const staged = harness.withChanges({
        accounts: draft.state.accounts,
        activeAccountId: 'offline:setup',
        settings: draft.state.settings,
      }) as typeof state;

      expect(staged.accounts).not.toBe(first.accounts);
      expect(staged.settings).not.toBe(first.settings);
      expect(staged.activeAccountId).toBe('offline:setup');
      for (const key of [
        'versionSelection',
        'instances',
        'profiles',
        'widgets',
        'servers',
        'layout',
        'futurePlugin',
      ] as const) {
        expect(staged[key]).toBe(first[key]);
      }
      expect(structuredClone(staged)).toEqual(staged);
      expect(serializeConfig(harness.state)).toBe(original);

      draft.state.accounts[0].username = 'LaterEdit';
      draft.state.settings.experience.sound.volume = 0.1;
      draft.state.settings.experience.background.wallpaper = 'later-wallpaper';
      runtime.flush();
      expect(staged.accounts[0].username).toBe('SetupPlayer');
      expect(staged.settings.experience.sound.volume).toBe(0.8);
      expect(staged.settings.experience.background.wallpaper).toBe(
        'setup-wallpaper'
      );
      expect(harness.current).toBe(first);
      expect(serializeConfig(first)).toBe(original);
      expect(serializeConfig(harness.state)).toBe(original);

      harness.commit({
        accounts: staged.accounts,
        activeAccountId: staged.activeAccountId,
        settings: staged.settings,
      });
      runtime.flush();
      const committed = harness.current as typeof state;
      expect(committed).toEqual(staged);
      expect(committed.accounts).not.toBe(first.accounts);
      expect(committed.settings).not.toBe(first.settings);
      expect(committed.instances).toBe(first.instances);
      expect(committed.profiles).toBe(first.profiles);
      expect(committed.layout).toBe(first.layout);
      expect(committed.futurePlugin).toBe(first.futurePlugin);
      expect(serializeConfig(first)).toBe(original);
    } finally {
      harness.dispose();
      draft.dispose();
    }
  });

  it.each(['unchanged', 'desktop', 'extension'] as const)(
    'detects %s state during a pending Welcome save before acknowledging it',
    async (edit) => {
      const state = {
        ...createDefaultState(),
        futurePlugin: { entries: ['initial'] },
      };
      let finishSave!: () => void;
      const pendingSave = new Promise<void>((resolve) => {
        finishSave = resolve;
      });
      const native = {
        LoadConfig: async () => ({
          exists: false,
          json: '',
          path: 'schema.json',
        }),
        SaveConfig: vi.fn(async (_json: string) => {
          await pendingSave;
          return 'schema.json';
        }),
      };
      const persistence = new ConfigPersistence(native, null, () => {}, 10000);
      await persistence.load();
      const harness = runtime.createHarness(state);
      try {
        const before = harness.current;
        const welcome = createWelcomeState(harness.state, {
          settings: { ...state.settings, username: 'SetupPlayer' },
          locale: 'ru',
          accountMode: 'offline',
        });
        const changes = {
          accounts: welcome.accounts,
          activeAccountId: welcome.activeAccountId,
          settings: welcome.settings,
        };
        const staged = harness.withChanges(changes);
        const saving = persistence.completeOnboarding(staged);
        expect(native.SaveConfig).toHaveBeenCalledOnce();
        if (edit === 'desktop') harness.state.notes = 'Edited while saving';
        if (edit === 'extension')
          (harness.state as typeof state).futurePlugin.entries.push('added');
        runtime.flush();

        // App uses this identity check to acknowledge completion. Concurrent
        // edits, including unknown plugin data, must invalidate the saved root.
        const unchangedDuringSave = harness.current === before;
        expect(unchangedDuringSave).toBe(edit === 'unchanged');
        finishSave();
        await saving;
        harness.commit(changes);
        runtime.flush();
        if (!unchangedDuringSave) persistence.schedule(harness.current);
        await persistence.flush();

        expect(native.SaveConfig).toHaveBeenCalledTimes(
          edit === 'unchanged' ? 1 : 2
        );
        const calls = native.SaveConfig.mock.calls;
        const lastSaved = calls[calls.length - 1][0];
        const saved = JSON.parse(lastSaved);
        expect(saved.settings.username).toBe('SetupPlayer');
        expect(saved.settings.locale).toBe('ru');
        expect(saved.notes).toBe(
          edit === 'desktop' ? 'Edited while saving' : ''
        );
        expect(saved.futurePlugin.entries).toEqual(
          edit === 'extension' ? ['initial', 'added'] : ['initial']
        );
        expect(calls[0][0]).toBe(serializeConfig(staged));
        expect(serializeConfig(harness.current)).toBe(lastSaved);
      } finally {
        finishSave();
        persistence.dispose();
        harness.dispose();
      }
    }
  );

  it('reuses workspace and media branches for notes and selection changes', () => {
    const state = createDefaultState();
    state.instances.push({
      id: 'instance',
      name: 'Instance',
      loader: 'Vanilla',
      version: '1.21',
      description: '',
    });
    state.settings.experience.background.wallpaper = 'A'.repeat(300_000);
    const harness = runtime.createHarness(state);
    try {
      const first = harness.current;
      expect(serializeConfig(first)).toBe(serializeConfig(state));
      harness.state.notes = 'A new note';
      harness.state.activeInstanceId = 'instance';
      runtime.flush();
      const next = harness.current;
      expect(next.notes).toBe('A new note');
      expect(next.activeInstanceId).toBe('instance');
      expect(next.settings).toBe(first.settings);
      expect(next.instances).toBe(first.instances);
      expect(next.accounts).toBe(first.accounts);
      expect(next.layout).toBe(first.layout);
      expect(first.notes).toBe('');
      expect(structuredClone(next)).toEqual(next);
    } finally {
      harness.dispose();
    }
  });

  it('refreshes only a changed branch and keeps previous snapshots immutable', () => {
    const state = createDefaultState();
    state.instances.push({
      id: 'instance',
      name: 'Instance',
      loader: 'Vanilla',
      version: '1.21',
      description: '',
    });
    const harness = runtime.createHarness(state);
    try {
      const first = harness.current;
      harness.state.instances[0].name = 'Renamed';
      harness.state.instances[0].rootDirectory = 'D:/Minecraft';
      runtime.flush();
      const next = harness.current;
      expect(next.instances[0].name).toBe('Renamed');
      expect(next.instances[0].rootDirectory).toBe('D:/Minecraft');
      expect(first.instances[0].name).toBe('Instance');
      expect(first.instances[0].rootDirectory).toBeUndefined();
      expect(next.settings).toBe(first.settings);
      expect(next.instances).not.toBe(first.instances);
      harness.state.settings.experience.sound.volume = 0.8;
      runtime.flush();
      expect(harness.current.settings.experience.sound.volume).toBe(0.8);
      expect(next.settings.experience.sound.volume).toBe(0.35);
      expect(harness.current.instances).toBe(next.instances);
    } finally {
      harness.dispose();
    }
  });

  it('retains cached branches when selecting an instance replaces only the root', () => {
    const state = {
      ...createDefaultState(),
      futurePlugin: { entries: ['initial'] },
    };
    const harness = runtime.createHarness(state);
    try {
      const first = harness.current as typeof state;
      expect(serializeConfig(first)).toBe(serializeConfig(state));
      harness.replace({ ...harness.state, activeInstanceId: 'selected' });
      runtime.flush();
      const next = harness.current as typeof state;
      expect(next.activeInstanceId).toBe('selected');
      expect(next.instances).toBe(first.instances);
      expect(next.settings).toBe(first.settings);
      expect(next.accounts).toBe(first.accounts);
      expect(next.futurePlugin).toBe(first.futurePlugin);
      harness.state.settings.memoryMB = 8192;
      runtime.flush();
      expect(harness.current.settings.memoryMB).toBe(8192);
      expect(first.settings.memoryMB).toBe(4096);
    } finally {
      harness.dispose();
    }
  });

  it('preserves unknown extension data and tracks nested edits, removals and replacements', () => {
    const state = {
      ...createDefaultState(),
      futurePlugin: { entries: ['initial'] },
    };
    const harness = runtime.createHarness(state);
    try {
      const first = harness.current as typeof state;
      const live = harness.state as typeof state;
      live.notes = 'A note';
      runtime.flush();
      expect((harness.current as typeof state).futurePlugin).toBe(
        first.futurePlugin
      );
      live.futurePlugin.entries.push('added');
      runtime.flush();
      expect((harness.current as typeof state).futurePlugin.entries).toEqual([
        'initial',
        'added',
      ]);
      expect(first.futurePlugin.entries).toEqual(['initial']);
      expect(harness.current.settings).toBe(first.settings);
      Reflect.deleteProperty(live, 'futurePlugin');
      runtime.flush();
      expect(harness.current).not.toHaveProperty('futurePlugin');
      const replacement = createDefaultState();
      replacement.notes = 'Imported';
      harness.replace(replacement);
      runtime.flush();
      expect(harness.current).toEqual(replacement);
    } finally {
      harness.dispose();
    }
  });
});
