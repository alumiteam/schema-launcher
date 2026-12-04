import { describe, expect, it } from 'vitest';
import {
  createDefaultDeveloperPreferences,
  normalizeDeveloperPreferences,
  normalizeDeveloperSamplingInterval,
} from './developer-settings';

describe('developer preferences', () => {
  it('keeps diagnostics and performance overrides opt-in', () => {
    expect(normalizeDeveloperPreferences(undefined)).toEqual({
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
    });
    const first = createDefaultDeveloperPreferences();
    first.disableAnimations = true;
    expect(createDefaultDeveloperPreferences().disableAnimations).toBe(false);
  });

  it('accepts saved flags without allowing truthy imported values', () => {
    expect(
      normalizeDeveloperPreferences({
        showWelcomeOnLaunch: true,
        performanceOverlay: true,
        disableAnimations: 'false',
        disableBlur: 1,
        freezeBackground: true,
        pauseWidgets: true,
        pauseBackgroundTasks: true,
        diagnosticsIntervalMS: 5000,
        simulateSlowNetwork: true,
        verboseGameConsole: true,
        showDebugBadges: 'true',
        extra: 'discarded',
      })
    ).toEqual({
      showWelcomeOnLaunch: true,
      performanceOverlay: true,
      disableAnimations: false,
      disableBlur: false,
      freezeBackground: true,
      pauseWidgets: true,
      pauseBackgroundTasks: true,
      diagnosticsIntervalMS: 5000,
      simulateSlowNetwork: true,
      verboseGameConsole: true,
      showDebugBadges: false,
    });
    for (const value of [null, true, 'enabled', [], [true]]) {
      expect(normalizeDeveloperPreferences(value)).toEqual(
        createDefaultDeveloperPreferences()
      );
    }
  });

  it('bounds the sampling frequency for imported settings', () => {
    for (const interval of [1000, 2000, 5000]) {
      expect(normalizeDeveloperSamplingInterval(interval)).toBe(interval);
    }
    for (const interval of [0, -1, 1, 16, 100, 999, 1001, Infinity, '1000']) {
      expect(normalizeDeveloperSamplingInterval(interval)).toBe(2000);
    }
  });
});
