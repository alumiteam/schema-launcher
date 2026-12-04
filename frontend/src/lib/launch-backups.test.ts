import { describe, expect, it, vi } from 'vitest';
import { launchWithWorldBackups } from './launch-backups';
import { parseConfig, serializeConfig } from './model';
import { createLegacyWorkspace } from './test-fixtures';

describe('world copies before launch', () => {
  it('saves the opt-in independently for each build and rejects truthy non-booleans', () => {
    const state = createLegacyWorkspace();
    state.instances[0].backupBeforeLaunch = true;
    state.instances[1].backupBeforeLaunch = false;
    const restored = parseConfig(serializeConfig(state));
    expect(restored.instances.map((item) => item.backupBeforeLaunch)).toEqual([
      true,
      false,
      undefined,
    ]);
    const invalid = parseConfig(
      JSON.stringify({
        ...state,
        instances: state.instances.map((item) => ({
          ...item,
          backupBeforeLaunch: 'true',
        })),
      })
    );
    expect(
      invalid.instances.every((item) => item.backupBeforeLaunch === undefined)
    ).toBe(true);
  });

  it('leaves existing builds opt-out and starts immediately', async () => {
    const state = createLegacyWorkspace();
    const backups = vi.fn();
    const start = vi.fn().mockResolvedValue({ pid: 123 });
    const result = await launchWithWorldBackups(
      state.instances[0],
      state.settings,
      { CreateLaunchWorldBackups: backups },
      start
    );
    expect(backups).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledOnce();
    expect(result).toEqual({ pid: 123 });
  });

  it('waits for all copies before starting Java and uses the installed build root', async () => {
    const state = createLegacyWorkspace();
    const instance = {
      ...state.instances[0],
      backupBeforeLaunch: true,
      installation: {
        instanceId: state.instances[0].id,
        rootDirectory: 'D:/games',
        directory: 'D:/games/instances/main',
        version: '1.21',
        loader: 'Vanilla' as const,
        loaderVersion: '',
        versionId: '1.21',
        javaMajor: 21,
        installedAt: '2026-10-13T00:00:00Z',
      },
    };
    let finish!: () => void;
    const copies = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const backups = vi.fn(async () => {
      await copies;
      return [];
    });
    const start = vi.fn().mockResolvedValue('started');
    const preparing = vi.fn();
    const result = launchWithWorldBackups(
      instance,
      state.settings,
      { CreateLaunchWorldBackups: backups },
      start,
      preparing
    );
    expect(backups).toHaveBeenCalledWith(instance.id, 'D:/games');
    expect(start).not.toHaveBeenCalled();
    expect(preparing).toHaveBeenLastCalledWith(true);
    finish();
    expect(await result).toBe('started');
    expect(start).toHaveBeenCalledOnce();
    expect(preparing.mock.calls).toEqual([[true], [false]]);
  });

  it('uses the shared directory for manual setups and blocks Java if a copy fails', async () => {
    const state = createLegacyWorkspace();
    const instance = { ...state.instances[0], backupBeforeLaunch: true };
    const cause = new Error('worldBackups.limit');
    const backups = vi.fn().mockRejectedValue(cause);
    const start = vi.fn();
    const preparing = vi.fn();
    await expect(
      launchWithWorldBackups(
        instance,
        {
          gameDirectory: ' D:/manual ',
          mainClass: 'net.minecraft.client.Main',
        },
        { CreateLaunchWorldBackups: backups },
        start,
        preparing
      )
    ).rejects.toMatchObject({ message: 'launchBackups.failed', cause });
    expect(backups).toHaveBeenCalledWith('', 'D:/manual');
    expect(start).not.toHaveBeenCalled();
    expect(preparing).toHaveBeenLastCalledWith(false);
  });

  it('blocks an opted-in launch when an older backend lacks backup support', async () => {
    const state = createLegacyWorkspace();
    const instance = { ...state.instances[0], backupBeforeLaunch: true };
    const start = vi.fn();
    await expect(
      launchWithWorldBackups(
        instance,
        state.settings,
        { CreateLaunchWorldBackups: undefined! },
        start
      )
    ).rejects.toThrow('launchBackups.failed');
    expect(start).not.toHaveBeenCalled();
  });
});
