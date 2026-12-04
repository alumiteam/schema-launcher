import { describe, expect, it } from 'vitest';
import {
  createDefaultState,
  parseConfig,
  serializeConfig,
  type Instance,
} from './model';
import type { DeveloperDiagnostics, DeveloperLaunchPreview } from './native';
import {
  developerLaunchRequest,
  developerRequest,
  DeveloperRequestGuard,
  sanitizeDeveloperLaunch,
  serializeDeveloperReport,
} from './developer';

const instance: Instance = {
  id: 'dev-instance',
  name: 'Test',
  version: '1.21',
  loader: 'Fabric',
  description: '',
  installation: {
    instanceId: 'dev-instance',
    version: '1.21',
    loader: 'Fabric',
    loaderVersion: '0.16',
    directory: 'C:\\Minecraft\\instances\\dev-instance',
    rootDirectory: 'C:\\Minecraft',
    versionId: 'fabric-1.21',
    javaMajor: 21,
    installedAt: '2026-10-12T10:00:00Z',
  },
};
const diagnostics: DeveloperDiagnostics = {
  launcherVersion: '0.1.0',
  runtimeVersion: 'tauri/rustc',
  platform: 'windows',
  arch: 'amd64',
  configPath: 'C:\\Schema\\schema.json',
  rootDirectory: 'C:\\Minecraft',
  java: {
    available: true,
    path: 'C:\\Java\\java.exe',
    major: 21,
    requiredMajor: 21,
  },
  instance: instance.installation!,
  classPathCount: 100,
  trackedFiles: 2000,
  consoleSessions: 2,
};
const preview: DeveloperLaunchPreview = {
  javaPath: 'C:\\Java\\java.exe',
  workingDirectory: instance.installation!.directory,
  mainClass: 'net.minecraft.Main',
  memoryMB: 4096,
  javaArgs: ['-Dnormal=true'],
  gameArgs: ['--username', 'Developer', '--accessToken', '[REDACTED]'],
  classPath: ['C:\\Minecraft\\libraries\\game.jar'],
  command:
    'java -Dnormal=true -Xmx4096M net.minecraft.Main --username Developer --accessToken [REDACTED]',
  autoTuneApplied: false,
};

describe('developer tools context and preview', () => {
  it('uses the installed game root despite an edited global game directory', () => {
    const settings = createDefaultState().settings;
    settings.gameDirectory = ' C:\\OtherGame ';
    settings.javaPath = ' C:\\Java\\java.exe ';
    expect(developerRequest(settings, instance)).toEqual({
      instanceId: instance.id,
      gameDirectory: 'C:\\Minecraft',
      javaPath: 'C:\\Java\\java.exe',
    });
    expect(developerRequest(settings)).toEqual({
      instanceId: '',
      gameDirectory: 'C:\\OtherGame',
      javaPath: 'C:\\Java\\java.exe',
    });
  });

  it('previews custom arguments using a neutral identity and no auto tune or account', () => {
    const settings = createDefaultState().settings;
    settings.username = 'PersonalAccount';
    settings.autoTune = true;
    settings.memoryMB = 6144;
    settings.javaArgs = '-Dpath=C:\\Some folder\r\n-Xss2M';
    settings.gameArgs = '--demo\n--width=1200';
    expect(developerLaunchRequest(settings, instance)).toEqual({
      instanceId: instance.id,
      gameDirectory: 'C:\\Minecraft',
      javaPath: '',
      username: 'Developer',
      memoryMB: 6144,
      autoTune: false,
      javaArgs: ['-Dpath=C:\\Some folder', '-Xss2M'],
      gameArgs: ['--demo', '--width=1200'],
    });
  });

  it('rejects delayed responses after a context change, disabling or disposal', async () => {
    const guard = new DeveloperRequestGuard();
    const first = guard.begin('instance-a:enabled');
    const reply = Promise.resolve({ count: 10 });
    guard.setContext('instance-b:enabled');
    await reply;
    expect(guard.current(first, 'instance-a:enabled')).toBe(false);
    const second = guard.begin('instance-b:enabled');
    expect(guard.current(second, 'instance-b:enabled')).toBe(true);
    guard.setContext('instance-b:disabled');
    expect(guard.current(second, 'instance-b:enabled')).toBe(false);
    const third = guard.begin('instance-b:enabled');
    guard.invalidate();
    expect(guard.current(third, 'instance-b:enabled')).toBe(false);
  });

  it('only accepts the latest diagnostic operation within one context', () => {
    const guard = new DeveloperRequestGuard();
    const first = guard.begin('a');
    const second = guard.begin('a');
    expect(guard.current(first, 'a')).toBe(false);
    expect(guard.current(second, 'a')).toBe(true);
    guard.setContext('a');
    expect(guard.current(second, 'a')).toBe(true);
  });
});

describe('developer diagnostic export', () => {
  it('allowlists report fields and excludes account and configuration data', () => {
    const unsafe = {
      ...diagnostics,
      accessToken: 'account-token',
      accounts: [{ username: 'PersonalPlayer', password: 'account-password' }],
      settings: { microsoftClientId: 'client-id' },
      java: { ...diagnostics.java, token: 'java-token' },
      instance: { ...instance.installation!, secret: 'instance-secret' },
    };
    const json = serializeDeveloperReport(
      unsafe,
      {
        checkedFiles: 5,
        totalFiles: 7,
        complete: false,
        issues: [
          {
            path: 'libraries/example.jar',
            code: 'hashMismatch',
            token: 'issue-token',
          } as { path: string; code: 'hashMismatch' },
        ],
      },
      preview,
      '2026-10-12T12:00:00Z'
    );
    for (const privateText of [
      'account-token',
      'PersonalPlayer',
      'account-password',
      'client-id',
      'java-token',
      'instance-secret',
      'issue-token',
    ]) {
      expect(json).not.toContain(privateText);
    }
    const result = JSON.parse(json);
    expect(result.diagnostics.trackedFiles).toBe(2000);
    expect(result.diagnostics.instance.loader).toBe('Fabric');
    expect(result.verification.complete).toBe(false);
    expect(result.verification.issues).toEqual([
      { path: 'libraries/example.jar', code: 'hashMismatch' },
    ]);
    expect(result.generatedAt).toBe('2026-10-12T12:00:00Z');
  });

  it('redacts custom argument secrets, authentication flags and their repeated values', () => {
    const unsafe: DeveloperLaunchPreview = {
      ...preview,
      javaArgs: [
        '-Dcustom.password=private-pass',
        '-Dcustom.secret=private-key',
        '-Dduplicate=private-pass',
        '-Dnormal=true',
      ],
      gameArgs: [
        '--accessToken',
        'private-token',
        '--username=PrivatePlayer',
        '--uuid',
        '0123456789abcdef',
        '--echo',
        'private-token',
      ],
      command:
        'java -Dcustom.password=private-pass -Dduplicate=private-pass --accessToken private-token --username=PrivatePlayer --uuid 0123456789abcdef --echo private-token',
    };
    const safe = sanitizeDeveloperLaunch(unsafe);
    const json = serializeDeveloperReport(diagnostics, null, unsafe);
    for (const privateText of [
      'private-pass',
      'private-key',
      'private-token',
      'PrivatePlayer',
      '0123456789abcdef',
    ]) {
      expect(JSON.stringify(safe)).not.toContain(privateText);
      expect(json).not.toContain(privateText);
    }
    expect(safe.javaArgs).toContain('-Dnormal=true');
    expect(safe.memoryMB).toBe(4096);
    expect(unsafe.javaArgs).toContain('-Dcustom.password=private-pass');
  });

  it('keeps layout outlines disabled by default and strictly normalizes saved booleans', () => {
    expect(createDefaultState().settings.developerOutlines).toBe(false);
    for (const value of ['true', 1, {}, null]) {
      expect(
        parseConfig(JSON.stringify({ settings: { developerOutlines: value } }))
          .settings.developerOutlines
      ).toBe(false);
    }
    const state = createDefaultState();
    state.settings.developerMode = true;
    state.settings.developerOutlines = true;
    expect(parseConfig(serializeConfig(state)).settings.developerOutlines).toBe(
      true
    );
  });
});
