import { describe, expect, it } from 'vitest';
import {
  createDefaultState,
  normalizeState,
  parseConfig,
  serializeConfig,
} from './model';
import {
  getDesktopInstance,
  selectDesktopInstance,
} from './instance-selection';
import { removeInstance } from './profile-icons';
import { createLegacyWorkspace } from './test-fixtures';

describe('desktop build selection', () => {
  it('migrates an old profile-selected workspace without an instance selection', () => {
    const { activeInstanceId: _removed, ...legacy } = createLegacyWorkspace();
    legacy.activeProfileId = 'modded-profile';
    expect(getDesktopInstance(legacy)?.id).toBe('fabric-1-20');
    const restored = normalizeState({ ...legacy, versionSelection: undefined });
    expect(restored.activeInstanceId).toBe('fabric-1-20');
    expect(getDesktopInstance(restored)?.id).toBe('fabric-1-20');
    expect(restored.profiles).toEqual(legacy.profiles);
    expect(restored.versionSelection.version).toBe('1.20.1');
    expect(restored.versionSelection.loader).toBe('Fabric');
    expect(parseConfig(serializeConfig(restored)).activeInstanceId).toBe(
      'fabric-1-20'
    );
  });

  it('selects a different build without rebinding any legacy profile and survives export', () => {
    const original = createLegacyWorkspace();
    const selected = selectDesktopInstance(original, 'snapshot-24w14a');
    expect(getDesktopInstance(selected)?.id).toBe('snapshot-24w14a');
    expect(selected.activeProfileId).toBe(original.activeProfileId);
    expect(selected.profiles).toBe(original.profiles);
    expect(original.activeInstanceId).toBe('vanilla-1-21');
    let restored = selected;
    for (let attempt = 0; attempt < 3; attempt++) {
      restored = parseConfig(serializeConfig(restored));
      expect(restored.activeInstanceId).toBe('snapshot-24w14a');
      expect(getDesktopInstance(restored)?.id).toBe('snapshot-24w14a');
      expect(restored.profiles).toEqual(original.profiles);
    }
  });

  it('uses the desktop build for absent installer defaults despite a different saved profile', () => {
    const selected = selectDesktopInstance(
      createLegacyWorkspace(),
      'snapshot-24w14a'
    );
    const restored = normalizeState({
      ...selected,
      versionSelection: undefined,
    });
    expect(restored.activeInstanceId).toBe('snapshot-24w14a');
    expect(restored.versionSelection.version).toBe('24w14a');
    expect(restored.profiles[0].instanceId).toBe('vanilla-1-21');
  });

  it('allows independent build selection with no profiles', () => {
    const state = {
      ...createLegacyWorkspace(),
      profiles: [],
      activeProfileId: '',
    };
    const restored = parseConfig(
      serializeConfig(selectDesktopInstance(state, 'fabric-1-20'))
    );
    expect(getDesktopInstance(restored)?.id).toBe('fabric-1-20');
    expect(restored.profiles).toEqual([]);
  });

  it('uses a saved build even when the only profile is unassigned', () => {
    const state = createLegacyWorkspace();
    state.profiles = [{ ...state.profiles[0], instanceId: '' }];
    state.activeInstanceId = '';
    const { activeInstanceId: _removed, ...legacy } = state;
    const restored = normalizeState(legacy);
    expect(restored.activeInstanceId).toBe(state.instances[0].id);
    expect(getDesktopInstance(restored)?.id).toBe(state.instances[0].id);
    expect(restored.profiles[0].instanceId).toBe('');
    expect(getDesktopInstance(parseConfig(serializeConfig(restored)))?.id).toBe(
      state.instances[0].id
    );
  });

  it('recovers invalid selections through legacy profile and first build fallbacks', () => {
    const state = createLegacyWorkspace();
    state.activeInstanceId = 'removed-build';
    state.activeProfileId = 'modded-profile';
    expect(getDesktopInstance(state)?.id).toBe('fabric-1-20');
    state.profiles = [];
    expect(getDesktopInstance(state)?.id).toBe('vanilla-1-21');
  });

  it('keeps an empty desktop empty and rejects stale selections', () => {
    const state = createDefaultState();
    expect(getDesktopInstance(state)).toBeUndefined();
    expect(selectDesktopInstance(state, 'missing')).toBe(state);
    expect(
      getDesktopInstance(parseConfig(serializeConfig(state)))
    ).toBeUndefined();
  });

  it('falls back after the selected build is removed without retaining a stale selection', () => {
    let state = selectDesktopInstance(
      createLegacyWorkspace(),
      'snapshot-24w14a'
    );
    state = removeInstance(state, 'snapshot-24w14a');
    expect(getDesktopInstance(state)?.id).toBe('vanilla-1-21');
    expect(state.activeInstanceId).toBe('vanilla-1-21');
    state = removeInstance(
      removeInstance(state, 'vanilla-1-21'),
      'fabric-1-20'
    );
    expect(getDesktopInstance(state)).toBeUndefined();
    expect(state.activeInstanceId).toBe('');
  });
});
