import { getInstanceRoot, type Instance, type Settings } from './model';
import type { InstanceContentItem, NativeApp } from './native';
import { javaRuntimeRequest } from './java-runtime';
import {
  parseModConflictReport,
  type ModConflictReport,
} from './mod-conflicts';

export function resourceStacks(amount: string, stackSize: number) {
  const count = amount.trim() ? Number(amount) : NaN;
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    ![1, 16, 64].includes(stackSize)
  )
    return null;
  const loose = count % stackSize;
  const fullStacks = (count - loose) / stackSize;
  const slots = fullStacks + (loose > 0 ? 1 : 0);
  return { fullStacks, loose, slots, shulkers: Math.ceil(slots / 27) };
}

function blockCoordinates(x: string, z: string) {
  const coordinates = [x, z].map((value) =>
    value.trim() ? Number(value) : NaN
  );
  if (
    coordinates.some(
      (value) => !Number.isInteger(value) || Math.abs(value) > 30_000_000
    )
  )
    return null;
  return { x: coordinates[0], z: coordinates[1] };
}

export function chunkCoordinates(x: string, z: string) {
  const block = blockCoordinates(x, z);
  if (!block) return null;
  const chunkX = Math.floor(block.x / 16),
    chunkZ = Math.floor(block.z / 16);
  const minX = chunkX * 16,
    minZ = chunkZ * 16;
  return {
    x: chunkX,
    z: chunkZ,
    localX: block.x - minX,
    localZ: block.z - minZ,
    minX,
    minZ,
    maxX: minX + 15,
    maxZ: minZ + 15,
  };
}

export function portalCoordinates(x: string, z: string, toNether: boolean) {
  const block = blockCoordinates(x, z);
  if (!block) return null;
  // shortcut: vanilla 1:8 scale; custom dimensions need their own coordinate scale.
  const [targetX, targetZ] = [block.x, block.z].map((value) =>
    toNether ? Math.floor(value / 8) : value * 8
  );
  if (Math.abs(targetX) > 30_000_000 || Math.abs(targetZ) > 30_000_000)
    return null;
  return { x: targetX, z: targetZ };
}

export interface ModDifference {
  key: string;
  kind: 'leftOnly' | 'rightOnly' | 'changed';
  left: InstanceContentItem[];
  right: InstanceContentItem[];
}

export function compareMods(
  left: InstanceContentItem[],
  right: InstanceContentItem[]
) {
  const groups = new Map<
    string,
    { left: InstanceContentItem[]; right: InstanceContentItem[] }
  >();
  for (const [side, items] of [
    ['left', left],
    ['right', right],
  ] as const) {
    for (const item of items) {
      // shortcut: mods without an ID are matched by filename, not by guessed version suffixes.
      const key = item.modId
        ? `id:${item.modId.toLowerCase()}`
        : `file:${item.fileName.replace(/\.disabled$/i, '').toLowerCase()}`;
      const group = groups.get(key) ?? { left: [], right: [] };
      group[side].push(item);
      groups.set(key, group);
    }
  }
  const signature = (items: InstanceContentItem[]) =>
    JSON.stringify(
      items
        .map(({ fileName, version, enabled, size }) =>
          JSON.stringify([fileName, version, enabled, size])
        )
        .sort()
    );
  let same = 0;
  const differences: ModDifference[] = [];
  for (const [key, group] of groups) {
    if (
      group.left.length &&
      group.right.length &&
      signature(group.left) === signature(group.right)
    )
      same++;
    else
      differences.push({
        key,
        ...group,
        kind: !group.left.length
          ? 'rightOnly'
          : !group.right.length
            ? 'leftOnly'
            : 'changed',
      });
  }
  return { same, differences };
}

export interface ReadinessCheck {
  key: 'files' | 'java' | 'mods';
  status: 'pass' | 'warning' | 'fail';
  detail: string;
}
export interface ReadinessReport {
  checks: ReadinessCheck[];
  mods?: ModConflictReport;
  ready: boolean;
}

export async function checkInstanceReadiness(
  native: Pick<
    NativeApp,
    'GetInstalledInstance' | 'GetJavaStatus' | 'AnalyzeModConflicts'
  >,
  instance: Instance,
  settings: Settings
): Promise<ReadinessReport> {
  const root = getInstanceRoot(instance, settings.gameDirectory);
  const checks: ReadinessCheck[] = [];
  let installed;
  try {
    installed = await native.GetInstalledInstance(instance.id, root);
    if (
      !installed ||
      installed.instanceId !== instance.id ||
      installed.version !== instance.version ||
      installed.loader !== instance.loader ||
      (instance.loaderVersion &&
        instance.loaderVersion !== installed.loaderVersion)
    ) {
      checks.push({ key: 'files', status: 'fail', detail: '' });
      installed = null;
    } else
      checks.push({ key: 'files', status: 'pass', detail: installed.version });
  } catch (error) {
    checks.push({ key: 'files', status: 'fail', detail: String(error) });
  }
  try {
    const java = await native.GetJavaStatus(
      javaRuntimeRequest(settings.javaPath, root, {
        ...instance,
        installation: installed ?? undefined,
      })
    );
    checks.push({
      key: 'java',
      status:
        java.available && java.major >= java.requiredMajor ? 'pass' : 'fail',
      detail: `Java ${java.major || '—'} / ${java.requiredMajor}`,
    });
  } catch (error) {
    checks.push({ key: 'java', status: 'fail', detail: String(error) });
  }
  let mods: ModConflictReport | undefined;
  if (installed && instance.loader !== 'Vanilla') {
    try {
      mods = parseModConflictReport(
        await native.AnalyzeModConflicts(instance.id, root),
        instance.id
      );
      checks.push({
        key: 'mods',
        status: mods.blocking
          ? 'fail'
          : !mods.complete || mods.issues.length
            ? 'warning'
            : 'pass',
        detail: String(mods.scannedFiles),
      });
    } catch (error) {
      checks.push({ key: 'mods', status: 'warning', detail: String(error) });
    }
  } else
    checks.push({
      key: 'mods',
      status: installed ? 'pass' : 'warning',
      detail: '',
    });
  return {
    checks,
    mods,
    ready: checks.every((check) => check.status === 'pass'),
  };
}
