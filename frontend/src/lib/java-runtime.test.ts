import { describe, expect, it } from 'vitest';
import {
  availableJavaProviders,
  downloadableJavaMajor,
  javaRuntimeRequest,
  javaRecoveryTarget,
  requiredJavaMajor,
} from './java-runtime';
import type { Instance } from './model';

const instance = (version: string): Instance => ({
  id: 'test',
  name: 'Test',
  description: '',
  version,
  loader: 'Vanilla',
});

describe('Java version offered for Minecraft', () => {
  it.each([
    ['1.16.5', 8],
    ['1.17.1', 17],
    ['1.18', 17],
    ['1.20.4', 17],
    ['1.20.5', 21],
    ['1.21.1', 21],
  ])('selects Java for %s', (version, major) => {
    expect(requiredJavaMajor(instance(version))).toBe(major);
  });
  it('uses installed metadata ahead of the version-name fallback', () => {
    const installed = {
      ...instance('1.21.1'),
      installation: {
        instanceId: 'test',
        version: '1.21.1',
        loader: 'Vanilla' as const,
        loaderVersion: '',
        directory: 'games/test',
        rootDirectory: 'games',
        versionId: 'custom',
        installedAt: '2026-10-11',
        javaMajor: 17,
      },
    };
    expect(javaRuntimeRequest(' java ', 'other', installed)).toEqual({
      javaPath: 'java',
      gameDirectory: 'games',
      instanceId: 'test',
      requiredMajor: 17,
    });
  });
  it('offers a supported runtime for Java 16 and preserves newer requirements', () => {
    expect(downloadableJavaMajor(16)).toBe(17);
    expect(downloadableJavaMajor(23)).toBe(25);
    expect(downloadableJavaMajor(25)).toBe(25);
    expect(requiredJavaMajor()).toBe(21);
  });
  it('offers Java for the requested replacement instead of the previous installation', () => {
    const previous = {
      ...instance('1.21.1'),
      installation: {
        instanceId: 'test',
        version: '1.16.5',
        loader: 'Vanilla' as const,
        loaderVersion: '',
        directory: 'games/test',
        rootDirectory: 'games',
        versionId: '1.16.5',
        installedAt: '2026-10-11',
        javaMajor: 8,
      },
    };
    expect(requiredJavaMajor(javaRecoveryTarget(previous, true))).toBe(21);
    expect(requiredJavaMajor(javaRecoveryTarget(previous))).toBe(8);
    expect(previous.installation.javaMajor).toBe(8);
  });

  it('offers cross-platform Mojang downloads on Linux and macOS', () => {
    expect(availableJavaProviders('windows')).toEqual([
      'temurin',
      'zulu',
      'mojang',
    ]);
    expect(availableJavaProviders('linux')).toEqual(['mojang']);
    expect(availableJavaProviders('darwin')).toEqual(['mojang']);
  });
});
