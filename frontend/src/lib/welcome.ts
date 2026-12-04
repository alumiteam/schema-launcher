import type { Settings } from './model';

export function shouldShowWelcomeOnLaunch(
  firstRun: boolean,
  settings: Pick<Settings, 'developerMode' | 'developer'>
): boolean {
  return (
    firstRun ||
    (settings.developerMode && settings.developer.showWelcomeOnLaunch)
  );
}

export function validateWelcomeGame(
  settings: Pick<Settings, 'username' | 'memoryMB'>,
  nicknameEditable = true
): 'nickname' | 'memory' | null {
  if (
    nicknameEditable &&
    !/^[A-Za-z0-9_]{1,16}$/.test(settings.username.trim())
  )
    return 'nickname';
  if (
    !Number.isInteger(settings.memoryMB) ||
    settings.memoryMB < 512 ||
    settings.memoryMB > 65536
  )
    return 'memory';
  return null;
}

/** Keep the usual setup range without clamping an existing valid allocation. */
export function welcomeMemoryBounds(memoryMB: number) {
  const valid =
    Number.isInteger(memoryMB) && memoryMB >= 512 && memoryMB <= 65536;
  return {
    min: valid && memoryMB < 1024 ? 512 : 1024,
    max: valid && memoryMB > 16384 ? Math.ceil(memoryMB / 512) * 512 : 16384,
  };
}
