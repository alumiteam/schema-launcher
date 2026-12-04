import type { DesktopPlatform } from './desktop-runtime';
import { getInstanceRoot, type Instance } from './model';
import type { JavaRuntimeProvider, JavaRuntimeRequest } from './native';

export function availableJavaProviders(
  platform: DesktopPlatform
): JavaRuntimeProvider[] {
  return platform === 'linux' || platform === 'darwin'
    ? ['mojang']
    : ['temurin', 'zulu', 'mojang'];
}

export function requiredJavaMajor(instance?: Instance): number {
  const declared = instance?.installation?.javaMajor;
  if (declared && Number.isInteger(declared) && declared > 0) return declared;
  const release = /^1\.(\d+)(?:\.(\d+))?(?:$|[- ])/.exec(
    instance?.version ?? ''
  );
  if (!release) return 21;
  const minor = Number(release[1]);
  const patch = Number(release[2] ?? 0);
  if (minor > 20 || (minor === 20 && patch >= 5)) return 21;
  if (minor >= 17) return 17;
  return 8;
}

export function javaRuntimeRequest(
  javaPath: string,
  gameDirectory: string,
  instance?: Instance
): JavaRuntimeRequest {
  return {
    javaPath: javaPath.trim(),
    gameDirectory: getInstanceRoot(instance, gameDirectory),
    instanceId: instance?.installation ? instance.id : '',
    requiredMajor: requiredJavaMajor(instance),
  };
}

export function downloadableJavaMajor(required: number): number {
  return [8, 17, 21, 25].find((major) => major >= required) ?? required;
}

export function javaRecoveryTarget(
  instance: Instance,
  replacing = false
): Instance {
  return replacing
    ? {
        ...instance,
        rootDirectory: getInstanceRoot(instance, '') || undefined,
        installation: undefined,
      }
    : instance;
}
