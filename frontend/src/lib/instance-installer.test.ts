import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compileModule } from 'svelte/compiler';
import { transform } from 'esbuild';
import { beforeAll, expect, it, vi } from 'vitest';
import * as catalog from './catalog';

let runtime: {
  createHarness(
    input: object,
    api: typeof catalog
  ): {
    mount(): void;
    submit(): void;
    refresh(): Promise<void>;
    dispose(): void;
  };
  flush(): void;
};

beforeAll(async () => {
  const component = await readFile(
    new URL('./InstanceInstaller.svelte', import.meta.url),
    'utf8'
  );
  const source = component.match(/<script lang="ts">([\s\S]*?)<\/script>/)![1];
  const javascript = await transform(source, { loader: 'ts' });
  // Run the component's actual request effects with the client rune runtime;
  // rendering and DOM controls are irrelevant to the network request ordering.
  const script = javascript.code
    .replace(/^import[\s\S]*?;\s*/gm, '')
    .replace('$bindable()', 'undefined')
    .replace('$props()', '$state(input)');
  const compiled = compileModule(
    `export function createHarness(input, api) {
      const { fetchMinecraftCatalog, fetchLoaderVersions, fetchSupportedMinecraftVersions } = api;
      const mounts = [], cleanups = [];
      const onMount = callback => mounts.push(callback);
      let harness;
      const dispose = $effect.root(() => {
        ${script}
        harness = {
          mount() { mounts.forEach(callback => cleanups.push(callback())); },
          submit() { create(canDownload); },
          refresh() { return loadCatalog(true); },
        };
      });
      harness.dispose = () => { cleanups.forEach(cleanup => cleanup?.()); dispose(); };
      return harness;
    }
    export { flush } from 'svelte/internal/client';`,
    { filename: 'instance-installer.svelte.js', generate: 'client', dev: false }
  );
  const code = compiled.js.code.replace(
    /(['"])svelte\/internal\/client\1/g,
    JSON.stringify(
      pathToFileURL(
        createRequire(import.meta.url).resolve('svelte/internal/client')
      ).href
    )
  );
  runtime = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
});

it('saves an existing instance without a download when its version is missing from the catalog', async () => {
  const original = {
    version: '1.21.1',
    loader: 'Fabric',
    loaderVersion: '0.16.0',
  };
  const native = {
    FetchMinecraftVersions: vi.fn().mockResolvedValue({
      latestRelease: '1.21.11',
      latestSnapshot: '1.21.11',
      versions: [{ id: '1.21.11', type: 'release', releaseTime: '' }],
      cached: true,
    }),
    GetLoaderMinecraftVersions: vi.fn().mockResolvedValue(['1.21.11']),
  };
  const oncreate = vi.fn();
  const harness = runtime.createHarness(
    {
      draft: { ...original, name: 'Renamed' },
      existing: original,
      native,
      oncreate,
    },
    catalog
  );
  try {
    harness.mount();
    for (let index = 0; index < 5; index++) {
      await Promise.resolve();
      runtime.flush();
    }
    harness.submit();
    expect(oncreate).toHaveBeenCalledExactlyOnceWith(
      { ...original, name: 'Renamed' },
      false
    );
  } finally {
    harness.dispose();
  }
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => (resolve = finish));
  return { promise, resolve };
}

it('waits for the refreshed manifest before fetching compatible loader builds once', async () => {
  const manifest = {
    latestRelease: '1.21.1',
    latestSnapshot: '1.21.1',
    versions: [{ id: '1.21.1', type: 'release', releaseTime: '' }],
    cached: false,
  };
  const refreshedManifest = deferred<typeof manifest>();
  const refreshedSupport = deferred<string[]>();
  const native = {
    FetchMinecraftVersions: vi
      .fn()
      .mockResolvedValueOnce(manifest)
      .mockReturnValueOnce(refreshedManifest.promise),
    GetLoaderMinecraftVersions: vi
      .fn()
      .mockResolvedValueOnce(['1.21.1'])
      .mockReturnValueOnce(refreshedSupport.promise),
    GetLoaderVersions: vi
      .fn()
      .mockResolvedValue([{ version: '0.16.0', stable: true }]),
  };
  const harness = runtime.createHarness(
    {
      draft: { version: '1.21.1', loader: 'Fabric', loaderVersion: '' },
      native,
    },
    catalog
  );
  const settle = async () => {
    for (let index = 0; index < 5; index++) {
      await Promise.resolve();
      runtime.flush();
    }
  };
  try {
    harness.mount();
    await settle();
    expect(native.GetLoaderVersions).toHaveBeenCalledExactlyOnceWith(
      '1.21.1',
      'Fabric'
    );

    const refresh = harness.refresh();
    refreshedSupport.resolve(['1.21.1']);
    await settle();
    expect(native.GetLoaderVersions).toHaveBeenCalledTimes(1);

    refreshedManifest.resolve({ ...manifest });
    await refresh;
    await settle();
    expect(native.GetLoaderVersions).toHaveBeenCalledTimes(2);
    expect(native.FetchMinecraftVersions.mock.calls).toEqual([[false], [true]]);
    expect(native.GetLoaderMinecraftVersions).toHaveBeenCalledTimes(2);
  } finally {
    harness.dispose();
  }
});
