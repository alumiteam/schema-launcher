import { createDefaultState, type LauncherState } from './model';

/** Existing saved workspaces still migrate; new installations start empty. */
export function createLegacyWorkspace(): LauncherState {
  return {
    ...createDefaultState(),
    profiles: [
      {
        id: 'main-profile',
        name: 'Main Profile',
        description: 'Your everyday adventure',
        instanceId: 'vanilla-1-21',
        icon: 'grass',
      },
      {
        id: 'modded-profile',
        name: 'Modded 1.20',
        description: 'A little more possibility',
        instanceId: 'fabric-1-20',
        icon: 'craft',
      },
      {
        id: 'snapshot-profile',
        name: 'Snapshot Test',
        description: 'A look at what is next',
        instanceId: 'snapshot-24w14a',
        icon: 'experiment',
      },
    ],
    instances: [
      {
        id: 'vanilla-1-21',
        name: 'Vanilla 1.21',
        version: '1.21',
        loader: 'Vanilla',
        description: 'Minecraft, just as you know it.',
        icon: 'grass',
      },
      {
        id: 'fabric-1-20',
        name: 'Fabric 1.20.1',
        version: '1.20.1',
        loader: 'Fabric',
        description: 'A lightweight foundation for your favorite mods.',
        icon: 'craft',
      },
      {
        id: 'snapshot-24w14a',
        name: 'Snapshot 24w14a',
        version: '24w14a',
        loader: 'Vanilla',
        description: 'Try the next chapter of Minecraft.',
        icon: 'experiment',
      },
    ],
    activeProfileId: 'main-profile',
    activeInstanceId: 'vanilla-1-21',
  };
}
