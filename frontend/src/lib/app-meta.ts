import pkg from '../../package.json';

export function displayVersion(version: string) {
  return version.replace(/^(\d+\.\d+)\.0$/, '$1');
}

export const LAUNCHER_VERSION = displayVersion(pkg.version);
