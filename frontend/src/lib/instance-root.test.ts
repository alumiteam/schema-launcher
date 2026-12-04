import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultState,
  getInstanceRoot,
  parseConfig,
  serializeConfig,
  type Instance,
} from './model';
import type { InstalledInstance } from './native';
import {
  applyCompletedInstallation,
  applyInstallationInspection,
  updateInstanceDefinition,
} from './instance-inspection';
import { javaRecoveryTarget, javaRuntimeRequest } from './java-runtime';
import { developerRequest } from './developer';
import { launchWithWorldBackups } from './launch-backups';
import { saveInstanceWithIcon } from './profile-icons';

const build: Instance = {
  id: 'test',
  name: 'Test',
  version: '1.21',
  loader: 'Vanilla',
  loaderVersion: '',
  description: '',
  icon: 'grass',
};
const installed: InstalledInstance = {
  instanceId: build.id,
  version: build.version,
  loader: 'Vanilla',
  loaderVersion: '',
  rootDirectory: 'D:/Minecraft',
  directory: 'D:/Minecraft/instances/test',
  versionId: build.version,
  javaMajor: 21,
  installedAt: '2026-10-18T12:00:00Z',
};

function restore(instance: Instance) {
  const state = createDefaultState();
  state.settings.gameDirectory = 'E:/Games';
  state.instances = [instance];
  return parseConfig(serializeConfig(state)).instances[0];
}

describe('build roots independent of installation readiness', () => {
  it('keeps a ready Vanilla install when saving a legacy instance with no loader version', () => {
    const current = {
      ...build,
      loaderVersion: undefined,
      installation: installed,
    };
    const renamed = updateInstanceDefinition(current, {
      name: 'Renamed',
      version: build.version,
      loader: build.loader,
      loaderVersion: '',
    });
    expect(renamed.installation).toBe(installed);
    expect(restore(renamed).installation).toEqual(installed);
  });
  it('migrates existing install roots, including incompatible metadata, without moving files', () => {
    for (const version of [build.version, '1.21.1']) {
      const original = { ...build, version, installation: installed };
      const saved = restore(original);
      expect(saved.rootDirectory).toBe(installed.rootDirectory);
      expect(getInstanceRoot(saved, 'E:/Games')).toBe(installed.rootDirectory);
      expect(!!saved.installation).toBe(version === build.version);
      expect(original).not.toHaveProperty('rootDirectory');
    }
  });

  it('keeps a saved version edit at its old root across persistence and missing-record inspection', () => {
    const updated = updateInstanceDefinition(
      { ...build, installation: installed },
      {
        name: build.name,
        icon: build.icon,
        version: '1.21.1',
        loader: 'Vanilla',
        loaderVersion: '',
      }
    );
    expect(updated.installation).toBeUndefined();
    const saved = restore(updated);
    const inspected = applyInstallationInspection(
      saved,
      saved,
      'D:/Minecraft',
      'E:/Games',
      null
    );
    expect(inspected).toBe(saved);
    expect(getInstanceRoot(inspected, 'E:/Games')).toBe('D:/Minecraft');
    expect(restore(inspected).rootDirectory).toBe('D:/Minecraft');
  });

  it('retains the root when inspection removes missing or incompatible readiness', () => {
    const current = { ...build, installation: installed };
    for (const result of [null, { ...installed, version: '1.20.1' }]) {
      const inspected = applyInstallationInspection(
        current,
        current,
        'D:/Minecraft',
        'E:/Games',
        result
      );
      expect(inspected.installation).toBeUndefined();
      expect(restore(inspected).rootDirectory).toBe('D:/Minecraft');
    }
  });

  it('ignores old-root inspection results after the saved root changes', () => {
    const captured = { ...build, rootDirectory: 'D:/Minecraft' };
    const current = { ...captured, rootDirectory: 'F:/New' };
    expect(
      applyInstallationInspection(
        current,
        captured,
        'D:/Minecraft',
        'E:/Games',
        installed
      )
    ).toBe(current);
  });

  it('does not trust another build record or keep readiness for a conflicting explicit root', () => {
    expect(
      restore({ ...build, installation: { ...installed, instanceId: 'other' } })
    ).not.toHaveProperty('rootDirectory');
    const saved = restore({
      ...build,
      rootDirectory: 'F:/Chosen',
      installation: installed,
    });
    expect(saved.rootDirectory).toBe('F:/Chosen');
    expect(saved.installation).toBeUndefined();
  });

  it('uses the retained root for Java discovery, replacement recovery and developer tools', () => {
    const target = javaRecoveryTarget(
      { ...build, installation: installed },
      true
    );
    expect(target.installation).toBeUndefined();
    expect(javaRuntimeRequest('', 'E:/Games', target).gameDirectory).toBe(
      'D:/Minecraft'
    );
    expect(
      developerRequest({ gameDirectory: 'E:/Games', javaPath: '' }, target)
    ).toMatchObject({
      instanceId: build.id,
      gameDirectory: 'D:/Minecraft',
    });
  });

  it('backs up the managed build at its retained root even with manual launch settings present', async () => {
    const backups = vi.fn().mockResolvedValue([]);
    const start = vi.fn().mockResolvedValue('started');
    await launchWithWorldBackups(
      { ...build, rootDirectory: 'D:/Minecraft', backupBeforeLaunch: true },
      {
        gameDirectory: 'E:/Games',
        mainClass: 'net.minecraft.Main',
      },
      { CreateLaunchWorldBackups: backups },
      start
    );
    expect(backups).toHaveBeenCalledWith(build.id, 'D:/Minecraft');
    expect(start).toHaveBeenCalledOnce();
  });

  it('sets the root when installing a new build or recovering its record', () => {
    expect(
      applyCompletedInstallation(build, build, installed).rootDirectory
    ).toBe('D:/Minecraft');
    expect(
      applyInstallationInspection(
        build,
        build,
        'D:/Minecraft',
        'D:/Minecraft',
        installed
      ).rootDirectory
    ).toBe('D:/Minecraft');
  });
});

describe('submitted build icons during installation', () => {
  it('updates linked legacy profile icons when the submitted download completes', () => {
    const state = createDefaultState();
    state.instances = [build];
    state.profiles = [
      {
        id: 'legacy',
        name: 'Legacy',
        description: '',
        instanceId: build.id,
        icon: 'grass',
      },
    ];
    const requested = { ...build, icon: 'diamond' as const };
    const updated = saveInstanceWithIcon(
      state,
      applyCompletedInstallation(build, requested, installed, true, build.icon)
    );
    expect(updated.instances[0].icon).toBe('diamond');
    expect(updated.profiles[0].icon).toBe('diamond');
  });

  it.each(['grass', undefined] as const)(
    'saves the requested icon when the original icon is %s',
    (icon) => {
      const current = { ...build, icon };
      const requested = {
        ...build,
        version: '1.21.1',
        icon: 'diamond' as const,
      };
      const result = applyCompletedInstallation(
        current,
        requested,
        { ...installed, version: requested.version },
        true,
        icon
      );
      expect(result.icon).toBe('diamond');
      expect(result.version).toBe(requested.version);
    }
  );

  it('preserves a newer live icon instead of the earlier submitted icon', () => {
    const requested = { ...build, icon: 'diamond' as const };
    const current = { ...build, icon: 'furnace' as const };
    expect(
      applyCompletedInstallation(
        current,
        requested,
        installed,
        true,
        build.icon
      ).icon
    ).toBe('furnace');
  });
});
