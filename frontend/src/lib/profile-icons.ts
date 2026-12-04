import { getInstanceIcon } from './model';
import type { Instance, LauncherState } from './model';
import type { BlockIconId } from './block-icons';

function shareInstanceIcon(
  state: LauncherState,
  instanceId: string,
  icon: BlockIconId
): LauncherState {
  return {
    ...state,
    instances: state.instances.map((instance) =>
      instance.id === instanceId ? { ...instance, icon } : instance
    ),
    profiles: state.profiles.map((profile) =>
      profile.instanceId === instanceId ? { ...profile, icon } : profile
    ),
  };
}

export function removeInstance(
  state: LauncherState,
  id: string
): LauncherState {
  const instances = state.instances.filter((instance) => instance.id !== id);
  const replacement = instances[0];
  return {
    ...state,
    instances,
    activeInstanceId:
      state.activeInstanceId === id
        ? (replacement?.id ?? '')
        : state.activeInstanceId,
    profiles: state.profiles.map((profile) =>
      profile.instanceId === id
        ? {
            ...profile,
            instanceId: replacement?.id ?? '',
            icon: replacement ? getInstanceIcon(replacement) : profile.icon,
          }
        : profile
    ),
  };
}

/** Save a build while propagating its changed icon to its linked profiles. */
export function saveInstanceWithIcon(
  state: LauncherState,
  next: Instance
): LauncherState {
  const previous = state.instances.find((item) => item.id === next.id);
  const saved = {
    ...next,
    ...(previous?.playtime ? { playtime: previous.playtime } : {}),
    ...(previous?.categoryId && next.categoryId === undefined
      ? { categoryId: previous.categoryId }
      : {}),
  };
  const updated = {
    ...state,
    instances: previous
      ? state.instances.map((item) => (item.id === next.id ? saved : item))
      : [...state.instances, saved],
  };
  return !previous || getInstanceIcon(previous) !== getInstanceIcon(next)
    ? shareInstanceIcon(updated, next.id, getInstanceIcon(next))
    : updated;
}
