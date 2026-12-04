import type { LauncherState } from './model';

const knownFields = new Set<keyof LauncherState>([
  'versionSelection',
  'accounts',
  'activeAccountId',
  'schemaVersion',
  'profiles',
  'instances',
  'library',
  'activeProfileId',
  'activeInstanceId',
  'settings',
  'widgets',
  'servers',
  'notes',
  'widgetData',
  'layout',
]);

/** Cache immutable branches so typing a note cannot clone the entire workspace. */
export function createConfigSnapshot(getState: () => LauncherState) {
  // Desktop selection replaces the root while retaining its branch proxies.
  // These identity derivations stop that replacement invalidating every clone.
  const selectedVersion = $derived(getState().versionSelection);
  const stateAccounts = $derived(getState().accounts);
  const stateProfiles = $derived(getState().profiles);
  const stateInstances = $derived(getState().instances);
  const stateLibrary = $derived(getState().library);
  const stateSettings = $derived(getState().settings);
  const stateWidgets = $derived(getState().widgets);
  const stateServers = $derived(getState().servers);
  const stateLayout = $derived(getState().layout);
  const stateWidgetData = $derived(getState().widgetData);
  const versionSelection = $derived($state.snapshot(selectedVersion));
  const accounts = $derived($state.snapshot(stateAccounts));
  const profiles = $derived($state.snapshot(stateProfiles));
  const instances = $derived($state.snapshot(stateInstances));
  const library = $derived($state.snapshot(stateLibrary));
  const settings = $derived($state.snapshot(stateSettings));
  const widgets = $derived($state.snapshot(stateWidgets));
  const servers = $derived($state.snapshot(stateServers));
  const layout = $derived($state.snapshot(stateLayout));
  const widgetData = $derived($state.snapshot(stateWidgetData));
  let previousExtensions: Record<string, unknown> = {};
  const extensionValues = $derived.by(() => {
    const state = getState() as LauncherState & Record<string, unknown>;
    const additional: [string, unknown][] = [];
    // Read only extension values. Destructuring the rest would subscribe this
    // branch to known scalars and clone plugin data for every note keystroke.
    for (const key of Reflect.ownKeys(state)) {
      if (
        typeof key === 'string' &&
        !knownFields.has(key as keyof LauncherState) &&
        Object.prototype.propertyIsEnumerable.call(state, key)
      )
        additional.push([key, state[key]]);
    }
    if (
      additional.length === Object.keys(previousExtensions).length &&
      additional.every(
        ([key, value]) =>
          Object.prototype.hasOwnProperty.call(previousExtensions, key) &&
          Object.is(previousExtensions[key], value)
      )
    )
      return previousExtensions;
    return (previousExtensions = Object.fromEntries(additional));
  });
  const extensions = $derived($state.snapshot(extensionValues));
  const snapshot = $derived({
    // Retain source key order so persistence's serialized equality check can
    // recognize an unchanged configuration immediately after loading it.
    ...getState(),
    ...extensions,
    versionSelection,
    accounts,
    activeAccountId: getState().activeAccountId,
    schemaVersion: getState().schemaVersion,
    profiles,
    instances,
    library,
    activeProfileId: getState().activeProfileId,
    activeInstanceId: getState().activeInstanceId,
    settings,
    widgets,
    servers,
    notes: getState().notes,
    widgetData,
    layout,
  });
  return {
    get current(): LauncherState {
      return snapshot;
    },
    /** Snapshot an uncommitted edit without walking unchanged workspace branches. */
    withChanges(changes: Partial<LauncherState>): LauncherState {
      return { ...snapshot, ...$state.snapshot(changes) };
    },
  };
}
