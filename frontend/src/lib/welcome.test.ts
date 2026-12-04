import { describe, expect, it } from 'vitest';
import {
  shouldShowWelcomeOnLaunch,
  validateWelcomeGame,
  welcomeMemoryBounds,
} from './welcome';
import { createDefaultState, parseConfig, serializeConfig } from './model';

describe('welcome on launch', () => {
  it('persists the developer choice and ignores it outside developer mode', () => {
    const state = createDefaultState();
    expect(shouldShowWelcomeOnLaunch(false, state.settings)).toBe(false);
    state.settings.developerMode = true;
    expect(shouldShowWelcomeOnLaunch(false, state.settings)).toBe(false);
    state.settings.developer.showWelcomeOnLaunch = true;
    const restored = parseConfig(serializeConfig(state)).settings;
    expect(shouldShowWelcomeOnLaunch(false, restored)).toBe(true);
    restored.developerMode = false;
    expect(shouldShowWelcomeOnLaunch(false, restored)).toBe(false);
    expect(restored.developer.showWelcomeOnLaunch).toBe(true);
    expect(shouldShowWelcomeOnLaunch(true, restored)).toBe(true);
    const imported = parseConfig(
      '{"settings":{"developerMode":true,"developer":{"showWelcomeOnLaunch":"true"}}}'
    ).settings;
    expect(shouldShowWelcomeOnLaunch(false, imported)).toBe(false);
  });
});

describe('welcome game settings', () => {
  it('accepts the offline account format used by the launcher', () => {
    expect(
      validateWelcomeGame({ username: ' Alex_1 ', memoryMB: 4096 })
    ).toBeNull();
    expect(validateWelcomeGame({ username: 'A', memoryMB: 1024 })).toBeNull();
    expect(
      validateWelcomeGame({ username: '1234567890123456', memoryMB: 16384 })
    ).toBeNull();
    for (const username of [
      '',
      ' ',
      'Игрок',
      'Alex Smith',
      '12345678901234567',
    ]) {
      expect(validateWelcomeGame({ username, memoryMB: 4096 })).toBe(
        'nickname'
      );
    }
  });

  it('rejects memory values that cannot be selected safely in the wizard', () => {
    for (const memoryMB of [NaN, Infinity, 0, 511, 4096.5, 65537]) {
      expect(validateWelcomeGame({ username: 'Player', memoryMB })).toBe(
        'memory'
      );
    }
  });

  it('preserves supported allocations when repeating setup with an existing configuration', () => {
    for (const memoryMB of [512, 1024, 16384, 16500, 65536]) {
      expect(validateWelcomeGame({ username: 'Player', memoryMB })).toBeNull();
      const bounds = welcomeMemoryBounds(memoryMB);
      expect(bounds.min).toBeLessThanOrEqual(memoryMB);
      expect(bounds.max).toBeGreaterThanOrEqual(memoryMB);
    }
    expect(welcomeMemoryBounds(4096)).toEqual({ min: 1024, max: 16384 });
    expect(welcomeMemoryBounds(NaN)).toEqual({ min: 1024, max: 16384 });
  });

  it('leaves a Microsoft nickname under account management while still validating memory', () => {
    expect(
      validateWelcomeGame({ username: 'Microsoft name', memoryMB: 4096 }, false)
    ).toBeNull();
    expect(
      validateWelcomeGame({ username: 'Microsoft name', memoryMB: 0 }, false)
    ).toBe('memory');
  });
});
