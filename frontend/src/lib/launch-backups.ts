import { getInstanceRoot, type Instance, type Settings } from './model';
import type { NativeApp } from './native';

/** Start Java only after the opted-in instance's world snapshots have completed. */
export async function launchWithWorldBackups<T>(
  instance: Instance,
  settings: Pick<Settings, 'gameDirectory' | 'mainClass'>,
  native: Pick<NativeApp, 'CreateLaunchWorldBackups'>,
  start: () => Promise<T>,
  onpreparing: (active: boolean) => void = () => {}
): Promise<T> {
  if (instance.backupBeforeLaunch === true) {
    onpreparing(true);
    try {
      if (!native.CreateLaunchWorldBackups)
        throw new Error('worldBackups.unavailable');
      await native.CreateLaunchWorldBackups(
        instance.installation || instance.rootDirectory || !settings.mainClass
          ? instance.id
          : '',
        getInstanceRoot(instance, settings.gameDirectory.trim())
      );
    } catch (cause) {
      throw Object.assign(new Error('launchBackups.failed'), { cause });
    } finally {
      onpreparing(false);
    }
  }
  return start();
}
