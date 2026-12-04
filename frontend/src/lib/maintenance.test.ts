import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import MaintenancePanel from './MaintenancePanel.svelte';
import { maintenanceText } from './maintenance.i18n';
import { locales } from './i18n';
import { createDefaultState, type Instance } from './model';
import { summarizeInstances } from './instance-library';

describe('launcher maintenance', () => {
  it('provides both settings features in every language without native work during rendering', () => {
    for (const locale of locales) {
      const text = maintenanceText(locale);
      const html = render(MaintenancePanel, {
        props: { locale, getconfig: () => '{}', onrestore: async () => {} },
      }).body;
      expect(html).toContain(text('snapshots'));
      expect(html).toContain(text('cache'));
      expect(html).toContain(text('desktop'));
      expect(html).toContain('disabled');
    }
  });
  it('summarizes large libraries without modifying instances or allocating filtered lists', () => {
    const instances: Instance[] = Array.from({ length: 1000 }, (_, index) => ({
      id: String(index),
      name: 'Test',
      description: '',
      version: '1.21',
      loader: index % 2 ? 'Fabric' : 'Vanilla',
      ...(index % 3 === 0
        ? {
            installation: {
              instanceId: String(index),
            } as Instance['installation'],
          }
        : {}),
      ...(index % 5 === 0
        ? {
            playtime: {
              totalSeconds: index,
              sessions: [],
              lastPlayedAt: '',
            } as unknown as Instance['playtime'],
          }
        : {}),
    }));
    const before = JSON.stringify(instances);
    expect(summarizeInstances(instances)).toEqual({
      installed: 334,
      modded: 500,
      playtimeSeconds: 99500,
    });
    expect(JSON.stringify(instances)).toBe(before);
    expect(summarizeInstances(createDefaultState().instances)).toEqual({
      installed: 0,
      modded: 0,
      playtimeSeconds: 0,
    });
  });
});
