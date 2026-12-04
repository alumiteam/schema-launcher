import { createLegacyWorkspace } from './test-fixtures';
import { describe, expect, it } from 'vitest';
import { parseConfig, serializeConfig } from './model';
import { saveInstanceWithIcon } from './profile-icons';
import { recordPlaySession } from './playtime';

describe('shared build icon edits', () => {
  it('keeps the assigned category when an installation replaces a build definition', () => {
    const state = createLegacyWorkspace();
    state.library.categories = [{ id: 'survival', name: 'Survival' }];
    state.instances[0].categoryId = 'survival';
    const { categoryId: _categoryId, ...replacement } = state.instances[0];
    const next = saveInstanceWithIcon(state, {
      ...replacement,
      name: 'Installed update',
    });
    expect(next.instances[0].categoryId).toBe('survival');
    expect(next.library).toBe(state.library);
    expect(parseConfig(serializeConfig(next)).instances[0].categoryId).toBe(
      'survival'
    );
    expect(
      saveInstanceWithIcon(state, { ...replacement, categoryId: 'other' })
        .instances[0].categoryId
    ).toBe('other');
  });

  it('keeps recorded playtime when an installation replaces a build definition', () => {
    const state = createLegacyWorkspace();
    const recorded = recordPlaySession(
      state,
      state.instances[0].id,
      'session-a',
      Date.now(),
      7200
    );
    const updated = saveInstanceWithIcon(recorded, {
      ...state.instances[0],
      name: 'Updated build',
      icon: 'diamond',
    });
    expect(updated.instances[0].playtime).toEqual(
      recorded.instances[0].playtime
    );
    expect(updated.instances[0].name).toBe('Updated build');
  });
  it('updates every view of the edited build and persists through schema.json', () => {
    const state = createLegacyWorkspace();
    state.profiles.push({ ...state.profiles[0], id: 'second-profile' });
    const updated = saveInstanceWithIcon(state, {
      ...state.instances[0],
      icon: 'diamond',
    });

    expect(updated.instances[0].icon).toBe('diamond');
    expect(updated.profiles[0].icon).toBe('diamond');
    expect(updated.profiles[3].icon).toBe('diamond');
    expect(updated.profiles[1]).toEqual(state.profiles[1]);
    expect(updated.instances[1]).toEqual(state.instances[1]);
    expect(state.profiles[0].icon).toBe('grass');
    expect(state.instances[0].icon).toBe('grass');
    expect(parseConfig(serializeConfig(updated))).toEqual(updated);
  });

  it('propagates an icon edited in build management without overwriting other profile details', () => {
    const state = createLegacyWorkspace();
    state.profiles.push({
      ...state.profiles[1],
      id: 'another-modded-profile',
      name: 'Keep this name',
    });
    const updated = saveInstanceWithIcon(state, {
      ...state.instances[1],
      name: 'Renamed build',
      icon: 'furnace',
    });
    expect(updated.instances[1].name).toBe('Renamed build');
    expect(updated.profiles[1].icon).toBe('furnace');
    expect(updated.profiles[3].icon).toBe('furnace');
    expect(updated.profiles[3].name).toBe('Keep this name');
    expect(updated.profiles[0]).toEqual(state.profiles[0]);
    expect(parseConfig(serializeConfig(updated))).toEqual(updated);
  });

  it('preserves old independent profile icons when the build icon did not change', () => {
    const state = createLegacyWorkspace();
    state.profiles[0].icon = 'diamond';
    const updated = saveInstanceWithIcon(state, {
      ...state.instances[0],
      name: 'Renamed build',
    });
    expect(updated.profiles[0].icon).toBe('diamond');
    expect(updated.instances[0].icon).toBe('grass');
  });
});
