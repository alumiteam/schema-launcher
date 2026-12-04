export type DeveloperSamplingInterval = 1000 | 2000 | 5000;

export interface DeveloperPreferences {
  showWelcomeOnLaunch: boolean;
  performanceOverlay: boolean;
  disableAnimations: boolean;
  disableBlur: boolean;
  freezeBackground: boolean;
  pauseWidgets: boolean;
  pauseBackgroundTasks: boolean;
  diagnosticsIntervalMS: DeveloperSamplingInterval;
  simulateSlowNetwork: boolean;
  verboseGameConsole: boolean;
  showDebugBadges: boolean;
}

export function createDefaultDeveloperPreferences(): DeveloperPreferences {
  return {
    showWelcomeOnLaunch: false,
    performanceOverlay: false,
    disableAnimations: false,
    disableBlur: false,
    freezeBackground: false,
    pauseWidgets: false,
    pauseBackgroundTasks: false,
    diagnosticsIntervalMS: 2000,
    simulateSlowNetwork: false,
    verboseGameConsole: false,
    showDebugBadges: false,
  };
}

export function normalizeDeveloperSamplingInterval(
  value: unknown
): DeveloperSamplingInterval {
  return value === 1000 || value === 5000 ? value : 2000;
}

export function normalizeDeveloperPreferences(
  value: unknown
): DeveloperPreferences {
  const source =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    showWelcomeOnLaunch: source.showWelcomeOnLaunch === true,
    performanceOverlay: source.performanceOverlay === true,
    disableAnimations: source.disableAnimations === true,
    disableBlur: source.disableBlur === true,
    freezeBackground: source.freezeBackground === true,
    pauseWidgets: source.pauseWidgets === true,
    pauseBackgroundTasks: source.pauseBackgroundTasks === true,
    diagnosticsIntervalMS: normalizeDeveloperSamplingInterval(
      source.diagnosticsIntervalMS
    ),
    simulateSlowNetwork: source.simulateSlowNetwork === true,
    verboseGameConsole: source.verboseGameConsole === true,
    showDebugBadges: source.showDebugBadges === true,
  };
}
