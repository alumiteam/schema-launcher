import type { Instance, LauncherState } from './model';

type DesktopSelectionState = Pick<
  LauncherState,
  'instances' | 'profiles' | 'activeProfileId'
> & { activeInstanceId?: string };

/** A build is the desktop selection; saved profiles only migrate old selections. */
export function getDesktopInstance(
  state: DesktopSelectionState
): Instance | undefined {
  const selected = state.instances.find(
    (instance) => instance.id === state.activeInstanceId
  );
  if (selected) return selected;
  const legacyProfile =
    state.profiles.find((profile) => profile.id === state.activeProfileId) ??
    state.profiles[0];
  return (
    state.instances.find(
      (instance) => instance.id === legacyProfile?.instanceId
    ) ?? state.instances[0]
  );
}

/** Selecting a desktop tile must not change any saved profile's build. */
export function selectDesktopInstance(
  state: LauncherState,
  id: string
): LauncherState {
  if (!state.instances.some((instance) => instance.id === id)) return state;
  return { ...state, activeInstanceId: id };
}
