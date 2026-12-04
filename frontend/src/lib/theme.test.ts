import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCENT,
  LAUNCHER_FONTS,
  contrastRatio,
  contrastText,
  resolveLauncherFontStack,
  sanitizeColor,
  themeVariables,
} from './theme';

function variables(
  settings: Parameters<typeof themeVariables>[0] = {},
  horizon = false
) {
  return Object.fromEntries(
    themeVariables(settings, horizon)
      .split(';')
      .map((entry) => {
        const divider = entry.indexOf(':');
        return [entry.slice(0, divider), entry.slice(divider + 1)];
      })
  );
}

describe('appearance tokens', () => {
  it('isolates every Horizon token from Schema accents, glass and layout preferences', () => {
    const horizon = variables({}, true);
    const customized = variables(
      {
        theme: 'light',
        accentColor: '#b55342',
        glassEnabled: true,
        interfaceAppearance: {
          textSize: 17,
          cornerScale: 0,
          surfaceTint: 150,
          navigationSide: 'right',
          navigationLabels: false,
          windowControlStyle: 'macos',
        },
      },
      true
    );
    expect(customized).toEqual(horizon);
    expect(horizon['--color-scheme']).toBe('dark');
    expect(horizon['--m3-primary-container']).toBe(horizon['--accent-light']);
    expect(horizon['--m3-primary-container']).not.toBe(
      variables({ theme: 'dark', accentColor: '#b55342' })[
        '--m3-primary-container'
      ]
    );
  });

  it('updates cached layout and panel tokens when the appearance draft changes', () => {
    const settings = {
      accentColor: '#b55342',
      interfaceAppearance: {
        textSize: 16,
        cornerScale: 0,
        surfaceTint: 0,
        navigationSide: 'left' as const,
        navigationLabels: true,
        windowControlStyle: 'material' as const,
      },
    };
    const neutral = variables(settings);
    expect(neutral['--ui-text-offset']).toBe('2px');
    expect(neutral['--m3-shape-large']).toBe('0px');
    settings.interfaceAppearance.surfaceTint = 150;
    const tinted = variables(settings);
    expect(tinted['--m3-surface-container-high']).not.toBe(
      neutral['--m3-surface-container-high']
    );
    expect(
      contrastRatio(tinted['--text'], tinted['--m3-surface-container-high'])
    ).toBeGreaterThan(4.5);
  });

  it('uses the logo gradient by default and follows the selected accent', () => {
    expect(variables()['--gradient-accent']).toBe('#e77a59');
    expect(variables({ accentColor: '#28F' })['--gradient-accent']).toBe(
      '#2288ff'
    );
    expect(variables({ accentColor: '#2e9471' })['--gradient-accent']).toBe(
      '#2e9471'
    );
  });

  it('uses one tonal palette with readable text for all Material containers', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const accentColor of [
        '#6750a4',
        '#ffffff',
        '#000000',
        '#00ff00',
        '#ff0000',
        '#0000ff',
      ]) {
        const tokens = variables({ theme, accentColor });
        expect(tokens['--surface']).toBe(tokens['--m3-surface-container-low']);
        expect(tokens['--accent-light']).toBe(tokens['--m3-primary-container']);
        for (const name of ['low', '', 'high', 'highest']) {
          const surface =
            tokens['--m3-surface-container' + (name ? '-' + name : '')];
          expect(
            contrastRatio(tokens['--text'], surface)
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(tokens['--accent-dark'], surface)
          ).toBeGreaterThanOrEqual(4.5);
        }
        expect(
          contrastRatio(
            tokens['--m3-on-primary-container'],
            tokens['--m3-primary-container']
          )
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('keeps panels opaque with both glass effects disabled and dialogs always opaque', () => {
    for (const theme of ['light', 'dark'] as const) {
      const tokens = variables({
        theme,
        glassEnabled: false,
        glassOpacity: 0.15,
      });
      expect(tokens['--win-surface']).toBe(
        `rgba(${tokens['--surface-rgb']}, 1)`
      );
      expect(tokens['--win-header']).toBe(`rgba(${tokens['--header-rgb']}, 1)`);
      expect(tokens['--win-modal']).toBe(tokens['--surface']);
      expect(tokens['--glass-filter']).toBe('none');
    }
  });

  it('keeps wallpaper panels readable at minimum glass opacity', () => {
    for (const theme of ['light', 'dark'] as const) {
      const settings = {
        theme,
        glassEnabled: true,
        glassOpacity: 0.15,
        experience: { background: { wallpaper: 'data:image/png;base64,YWJj' } },
      };
      const tokens = variables(settings);
      expect(tokens['--win-surface']).toBe(
        `rgba(${tokens['--surface-rgb']}, 0.88)`
      );
      expect(tokens['--win-header']).toBe(
        `rgba(${tokens['--header-rgb']}, 0.9)`
      );
      expect(tokens['--glass-filter']).toBe('blur(6px)');
      expect(
        variables({ ...settings, performanceMode: 'economy' })['--glass-filter']
      ).toBe('none');
    }
  });

  it('only accepts RGB hex colors and normalizes short/custom values', () => {
    expect(sanitizeColor(' #AbC ')).toBe('#aabbcc');
    expect(sanitizeColor('#FF7733')).toBe('#ff7733');
    for (const unsafe of [
      '',
      'red',
      'var(--text)',
      '#123456;display:none',
      '#12345678',
      null,
    ]) {
      expect(sanitizeColor(unsafe)).toBe(DEFAULT_ACCENT);
    }
    const tokens = variables({ accentColor: '#fff;--text:transparent' });
    expect(tokens['--accent']).toBe(DEFAULT_ACCENT);
    expect(tokens['--text']).toBe('#1d1b20');
  });

  it('keeps filled controls and accent text readable for arbitrary hues', () => {
    const colors = [
      '#ffffff',
      '#ffff00',
      '#f6e6ce',
      '#000000',
      '#123456',
      '#ff00ff',
      '#777777',
      DEFAULT_ACCENT,
    ];
    for (const theme of ['light', 'dark'] as const) {
      for (const accentColor of colors) {
        const tokens = variables({ theme, accentColor });
        expect(contrastRatio(tokens['--m3-secondary-container'], tokens['--m3-on-secondary-container'])).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(tokens['--accent'], tokens['--accent-contrast'])
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(tokens['--accent-hover'], tokens['--accent-contrast'])
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(
            tokens['--accent-dark'],
            theme === 'dark' ? tokens['--surface-soft'] : tokens['--page']
          )
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(tokens['--accent-dark'], tokens['--accent-light'])
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastText('#ffffff')).toBe('#000000');
    expect(contrastText('#000000')).toBe('#ffffff');
  });

  it('bounds glass configuration and restores defaults for nonfinite values', () => {
    expect(variables({ glassBlur: -5, glassOpacity: 0 })['--glass-blur']).toBe(
      '0px'
    );
    expect(
      variables({ glassBlur: -5, glassOpacity: 0 })['--glass-opacity']
    ).toBe('0.15');
    expect(
      variables({ glassBlur: 99, glassOpacity: 2, performanceMode: 'quality' })[
        '--glass-blur'
      ]
    ).toBe('60px');
    expect(
      variables({ glassBlur: 99, glassOpacity: 2 })['--glass-opacity']
    ).toBe('1');
    expect(
      variables({
        glassBlur: NaN,
        glassOpacity: Infinity,
        performanceMode: 'quality',
      })['--glass-blur']
    ).toBe('20px');
    expect(
      variables({ glassBlur: NaN, glassOpacity: Infinity })['--glass-opacity']
    ).toBe('0.85');
  });

  it('applies the performance blur budget without changing the saved choice', () => {
    const settings = { glassBlur: 48 };
    expect(variables(settings)['--glass-blur']).toBe('6px');
    expect(
      variables({ ...settings, performanceMode: 'balanced' })['--glass-blur']
    ).toBe('6px');
    expect(
      variables({ ...settings, performanceMode: 'economy' })['--glass-blur']
    ).toBe('0px');
    expect(
      variables({ ...settings, performanceMode: 'quality' })['--glass-blur']
    ).toBe('48px');
    expect(
      variables({ glassBlur: 6, performanceMode: 'balanced' })['--glass-blur']
    ).toBe('6px');
    expect(settings.glassBlur).toBe(48);
  });

  it('reserves full-window overlay blur for quality mode', () => {
    expect(variables()['--overlay-filter']).toBe('none');
    for (const performanceMode of ['economy', 'balanced'] as const)
      expect(variables({ performanceMode })['--overlay-filter']).toBe('none');
    expect(variables({ performanceMode: 'quality' })['--overlay-filter']).toBe(
      'blur(6px)'
    );
  });

  it('supplies separate dark surfaces and valid RGB channels for transparency', () => {
    const light = variables({ theme: 'light' });
    const dark = variables({ theme: 'dark' });
    expect(dark['--surface']).not.toBe(light['--surface']);
    expect(dark['--text']).not.toBe(light['--text']);
    expect(dark['--color-scheme']).toBe('dark');
    expect(dark['--surface-rgb']).toMatch(/^\d+, \d+, \d+$/);
    expect(contrastRatio(dark['--text'], dark['--surface'])).toBeGreaterThan(7);
  });

  it('emits the selected launcher font stack via --font-sans', () => {
    expect(variables()['--font-sans']).toBe(resolveLauncherFontStack('roboto'));
    for (const font of LAUNCHER_FONTS) {
      expect(variables({ fontFamily: font.id })['--font-sans']).toBe(
        font.stack
      );
    }
  });

  it('returns cached variable strings without conflating distinct settings', () => {
    const first = themeVariables({ theme: 'dark', accentColor: '#2e9471' });
    const second = themeVariables({ theme: 'dark', accentColor: '#2e9471' });
    const light = themeVariables({ theme: 'light', accentColor: '#2e9471' });
    expect(second).toBe(first);
    expect(light).not.toBe(first);
  });
});
