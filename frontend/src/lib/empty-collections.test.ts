import { describe, expect, it } from 'vitest';
import {
  createDefaultState,
  parseConfig,
  serializeConfig,
  type Instance,
} from './model';
import { removeInstance, saveInstanceWithIcon } from './profile-icons';
import {
  getDesktopInstance,
  selectDesktopInstance,
} from './instance-selection';

const build = (id = 'first-build'): Instance => ({
  id,
  name: id,
  version: '1.21.1',
  loader: 'Fabric',
  description: '',
  icon: 'craft',
});
const profile = {
  id: 'first-profile',
  name: 'My profile',
  description: '',
  instanceId: '',
  icon: 'grass' as const,
};
const reload = (state: ReturnType<typeof createDefaultState>) =>
  parseConfig(serializeConfig(state));

describe('empty profiles and builds', () => {
  it('starts empty and never creates sample items while saving and reopening', () => {
    let state = createDefaultState();
    state.settings.locale = 'uk';
    state.notes = 'Keep my workspace settings';
    for (let attempt = 0; attempt < 3; attempt++) state = reload(state);
    expect(state.profiles).toEqual([]);
    expect(state.instances).toEqual([]);
    expect(state.activeProfileId).toBe('');
    expect(state.activeInstanceId).toBe('');
    expect(getDesktopInstance(state)).toBeUndefined();
    expect(state.settings.locale).toBe('uk');
    expect(state.notes).toBe('Keep my workspace settings');
  });

  it('preserves a legacy unassigned profile before any build exists', () => {
    const state = reload({
      ...createDefaultState(),
      profiles: [profile],
      activeProfileId: profile.id,
    });
    expect(state.profiles).toEqual([profile]);
    expect(state.instances).toEqual([]);
    expect(state.activeProfileId).toBe(profile.id);
    expect(getDesktopInstance(state)).toBeUndefined();
  });

  it('allows a standalone build and preserves its selection without inventing a profile', () => {
    let state = saveInstanceWithIcon(createDefaultState(), build());
    state = saveInstanceWithIcon(state, build('second-build'));
    state = reload(selectDesktopInstance(state, 'second-build'));
    expect(state.profiles).toEqual([]);
    expect(state.instances).toHaveLength(2);
    expect(state.activeProfileId).toBe('');
    expect(getDesktopInstance(state)?.id).toBe('second-build');
  });

  it('keeps legacy profiles unassigned while selecting standalone builds', () => {
    let state = saveInstanceWithIcon(createDefaultState(), build());
    state = saveInstanceWithIcon(state, build('second-build'));
    state = reload({
      ...state,
      profiles: [profile],
      activeProfileId: profile.id,
    });
    expect(state.profiles[0].instanceId).toBe('');
    expect(getDesktopInstance(state)?.id).toBe('first-build');
    state = reload(selectDesktopInstance(state, 'second-build'));
    expect(getDesktopInstance(state)?.id).toBe('second-build');
    expect(state.profiles).toEqual([profile]);
  });

  it('removes the last build and retains its profile without a phantom replacement', () => {
    let state = saveInstanceWithIcon(createDefaultState(), build());
    state = {
      ...state,
      profiles: [{ ...profile, instanceId: 'first-build' }],
      activeProfileId: profile.id,
    };
    const accounts = state.accounts;
    state = reload(removeInstance(state, 'first-build'));
    expect(state.instances).toEqual([]);
    expect(state.activeInstanceId).toBe('');
    expect(state.profiles).toEqual([{ ...profile, icon: 'grass' }]);
    expect(state.activeProfileId).toBe(profile.id);
    expect(state.accounts).toEqual(accounts);
    expect(getDesktopInstance(state)).toBeUndefined();
  });
});
