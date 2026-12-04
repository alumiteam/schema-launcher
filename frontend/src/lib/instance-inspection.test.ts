import { describe, expect, it } from 'vitest';
import type { Instance } from './model';
import type { InstalledInstance } from './native';
import {
  applyCompletedInstallation,
  applyInstallationInspection,
} from './instance-inspection';

const build: Instance = {
  id: 'test',
  name: 'Test',
  version: '1.21',
  loader: 'Vanilla',
  description: '',
};
const installed: InstalledInstance = {
  instanceId: build.id,
  version: build.version,
  loader: 'Vanilla',
  loaderVersion: '',
  rootDirectory: 'games',
  directory: 'games/instances/test',
  versionId: '1.21',
  javaMajor: 21,
  installedAt: '2026-10-14T12:00:00Z',
};

describe('completed installation updates', () => {
  const captured: Instance = {
    ...build,
    name: 'Updated build',
    version: '1.21.1',
    categoryId: 'old-category',
    icon: 'grass',
  };
  const result = {
    ...installed,
    version: captured.version,
    versionId: captured.version,
  };

  it('applies a replacement version while retaining a category and icon changed during download', () => {
    const current: Instance = {
      ...build,
      categoryId: 'new-category',
      icon: 'diamond',
    };
    const next = applyCompletedInstallation(current, captured, result, true);
    expect(next).toMatchObject({
      id: current.id,
      name: captured.name,
      version: captured.version,
      categoryId: 'new-category',
      icon: 'diamond',
      loaderVersion: result.loaderVersion,
    });
    expect(next.installation).toBe(result);
    expect(current.version).toBe(build.version);
    expect(captured.categoryId).toBe('old-category');
  });

  it('keeps a category removed during download unassigned after replacement', () => {
    for (const current of [
      build,
      { ...build, categoryId: undefined },
      { ...build, categoryId: '' },
    ]) {
      const next = applyCompletedInstallation(current, captured, result, true);
      expect(next.version).toBe(captured.version);
      expect(next.installation).toBe(result);
      expect(next).not.toHaveProperty('categoryId');
    }
  });

  it('updates an unchanged definition without overwriting newer metadata or category edits', () => {
    const current: Instance = {
      ...build,
      name: 'Renamed while downloading',
      description: 'Current description',
      categoryId: 'new-category',
    };
    const next = applyCompletedInstallation(
      current,
      { ...build, categoryId: 'old-category' },
      installed
    );
    expect(next).toMatchObject({
      name: current.name,
      description: current.description,
      categoryId: current.categoryId,
      installation: installed,
    });
  });

  it('ignores other builds and stale ordinary downloads after version or loader edits', () => {
    const current: Instance = { ...build, loaderVersion: 'old' };
    for (const outdated of [
      { ...current, id: 'other-build' },
      { ...current, version: '1.20.1' },
      { ...current, loader: 'Fabric' as const },
      { ...current, loaderVersion: 'different' },
    ]) {
      expect(applyCompletedInstallation(current, outdated, installed)).toBe(
        current
      );
    }
    expect(
      applyCompletedInstallation(
        current,
        { ...captured, id: 'other-build' },
        result,
        true
      )
    ).toBe(current);
  });
});

describe('background installation inspection', () => {
  it('preserves a completed download when an older missing-record response arrives', () => {
    const current = { ...build, installation: installed };
    expect(
      applyInstallationInspection(current, build, 'games', 'games', null)
    ).toBe(current);
    const previous = {
      ...build,
      installation: { ...installed, installedAt: '2026-10-13T12:00:00Z' },
    };
    expect(
      applyInstallationInspection(current, previous, 'games', 'games', null)
    ).toBe(current);
  });

  it('ignores an inspection after editing the version or shared directory', () => {
    const current = { ...build, version: '1.20.1' };
    expect(
      applyInstallationInspection(current, build, 'games', 'games', installed)
    ).toBe(current);
    expect(
      applyInstallationInspection(build, build, 'games', 'new-games', installed)
    ).toBe(build);
  });

  it('keeps unchanged installation objects to avoid repeated rendering and saves', () => {
    const current = {
      ...build,
      rootDirectory: installed.rootDirectory,
      installation: installed,
    };
    expect(
      applyInstallationInspection(current, current, 'games', 'games', {
        ...installed,
      })
    ).toBe(current);
    expect(
      applyInstallationInspection(build, build, 'games', 'games', null)
    ).toBe(build);
  });

  it('recovers installed records and clears genuinely removed or incompatible installations', () => {
    expect(
      applyInstallationInspection(build, build, 'games', 'games', installed)
        .installation
    ).toEqual(installed);
    const current = { ...build, installation: installed };
    expect(
      applyInstallationInspection(current, current, 'games', 'games', null)
        .installation
    ).toBeUndefined();
    expect(
      applyInstallationInspection(current, current, 'games', 'games', {
        ...installed,
        version: '1.20.1',
      }).installation
    ).toBeUndefined();
  });
});
