import {
  getInstanceRoot,
  parseArgumentList,
  type Instance,
  type Settings,
} from './model';
import type {
  DeveloperDiagnostics,
  DeveloperLaunchPreview,
  DeveloperRequest,
  DeveloperVerification,
  InstalledLaunchRequest,
} from './native';

export function developerRequest(
  settings: Pick<Settings, 'gameDirectory' | 'javaPath'>,
  instance?: Instance
): DeveloperRequest {
  return {
    instanceId: instance?.id ?? '',
    gameDirectory: getInstanceRoot(instance, settings.gameDirectory.trim()),
    javaPath: settings.javaPath.trim(),
  };
}

/** The preview never authenticates or starts a game, and does not run AutoTune. */
export function developerLaunchRequest(
  settings: Settings,
  instance: Instance
): InstalledLaunchRequest {
  return {
    ...developerRequest(settings, instance),
    username: 'Developer',
    memoryMB: settings.memoryMB,
    autoTune: false,
    javaArgs: parseArgumentList(settings.javaArgs),
    gameArgs: parseArgumentList(settings.gameArgs),
  };
}

/** Invalidates asynchronous results whenever the selected context changes. */
export class DeveloperRequestGuard {
  private revision = 0;
  private key = '';

  setContext(key: string): void {
    if (key !== this.key) {
      this.key = key;
      this.revision++;
    }
  }

  begin(key: string): number {
    this.setContext(key);
    return ++this.revision;
  }

  current(attempt: number, key: string): boolean {
    return attempt === this.revision && key === this.key;
  }

  invalidate(): void {
    this.revision++;
  }
}

const sensitiveKey =
  /(?:token|password|passwd|secret|authorization|api[-_]?key|credential|session(?:id)?|client[-_]?id|access[-_]?key|private[-_]?key|username|uuid|userproperties|profileproperties)/i;

function redactArguments(args: string[]): { args: string[]; values: string[] } {
  const values: string[] = [];
  let nextPrivate = false;
  const safe = args.map((arg) => {
    if (nextPrivate) {
      nextPrivate = false;
      values.push(arg);
      return '[REDACTED]';
    }
    const equal = arg.indexOf('=');
    const key = equal === -1 ? arg : arg.slice(0, equal);
    if (!sensitiveKey.test(key) || !/^--?/.test(key)) return arg;
    if (equal >= 0) {
      values.push(arg.slice(equal + 1));
      return `${key}=[REDACTED]`;
    }
    nextPrivate = true;
    return arg;
  });
  return { args: safe, values };
}

/** Native preview already redacts secrets; retain a second boundary before export. */
export function sanitizeDeveloperLaunch(
  preview: DeveloperLaunchPreview
): DeveloperLaunchPreview {
  const java = redactArguments(preview.javaArgs ?? []);
  const game = redactArguments(preview.gameArgs ?? []);
  const values = [...java.values, ...game.values].filter(
    (value) => value.length >= 4 && value !== '[REDACTED]'
  );
  const scrub = (text: string) => {
    let safe = text;
    for (const value of values) safe = safe.split(value).join('[REDACTED]');
    return safe;
  };
  const command = scrub(preview.command).replace(
    /("?(?:--[\w.-]*(?:token|password|secret|authorization|key|session|username|uuid|properties)[\w.-]*|-[Dd][\w.-]*(?:token|password|secret|authorization|key|credential)[\w.-]*)"?)(=|\s+)("(?:\\.|[^"\\])*"|'[^']*'|[^\s]+)/gi,
    '$1$2[REDACTED]'
  );
  return {
    javaPath: scrub(preview.javaPath),
    workingDirectory: scrub(preview.workingDirectory),
    mainClass: scrub(preview.mainClass),
    memoryMB: preview.memoryMB,
    javaArgs: java.args.map(scrub),
    gameArgs: game.args.map(scrub),
    classPath: (preview.classPath ?? []).map(scrub),
    command,
    autoTuneApplied: false,
  };
}

/** Export only diagnostic fields. Never serialize settings or account objects. */
export function serializeDeveloperReport(
  diagnostics: DeveloperDiagnostics,
  verification: DeveloperVerification | null = null,
  preview: DeveloperLaunchPreview | null = null,
  generatedAt = new Date().toISOString()
): string {
  const instance = diagnostics.instance;
  return JSON.stringify(
    {
      schemaVersion: 1,
      generatedAt,
      diagnostics: {
        launcherVersion: diagnostics.launcherVersion,
        runtimeVersion: diagnostics.runtimeVersion,
        platform: diagnostics.platform,
        arch: diagnostics.arch,
        configPath: diagnostics.configPath,
        rootDirectory: diagnostics.rootDirectory,
        java: {
          available: diagnostics.java.available,
          path: diagnostics.java.path,
          major: diagnostics.java.major,
          requiredMajor: diagnostics.java.requiredMajor,
        },
        instance: instance
          ? {
              instanceId: instance.instanceId,
              version: instance.version,
              loader: instance.loader,
              loaderVersion: instance.loaderVersion,
              directory: instance.directory,
              rootDirectory: instance.rootDirectory,
              versionId: instance.versionId,
              javaMajor: instance.javaMajor,
              installedAt: instance.installedAt,
            }
          : null,
        classPathCount: diagnostics.classPathCount,
        trackedFiles: diagnostics.trackedFiles,
        consoleSessions: diagnostics.consoleSessions,
      },
      verification: verification
        ? {
            checkedFiles: verification.checkedFiles,
            totalFiles: verification.totalFiles,
            complete: verification.complete,
            issues: verification.issues.map(({ path, code }) => ({
              path,
              code,
            })),
          }
        : null,
      launchPreview: preview ? sanitizeDeveloperLaunch(preview) : null,
    },
    null,
    2
  );
}
