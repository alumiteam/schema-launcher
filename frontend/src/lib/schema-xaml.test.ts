import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SchemaWidgetView from './SchemaWidgetView.svelte';
import WidgetStudio from './WidgetStudio.svelte';
import {
  SCHEMA_XAML_EXAMPLES,
  applySchemaButtonAction,
  compileSchemaWidget,
  createInitialSchemaState,
  evaluateSchemaExpression,
  interpolateSchemaText,
  type SchemaNode,
} from './schema-xaml';

describe('Schema XAML declarative widget engine', () => {
  it('compiles all starter examples without errors', () => {
    for (const example of SCHEMA_XAML_EXAMPLES) {
      const compiled = compileSchemaWidget(example.code);
      expect(compiled.ok).toBe(true);
      if (compiled.ok) {
        expect(compiled.widget.title.length).toBeGreaterThan(0);
        expect(compiled.widget.nodeCount).toBeGreaterThan(2);
      }
    }
  });

  it('rejects scripts, event handlers, DOCTYPE, and prototype pollution attempts', () => {
    const blocked = [
      '<Widget><script>alert(1)</script></Widget>',
      '<Widget><Button label="x" onclick="alert(1)" /></Widget>',
      '<!DOCTYPE foo [<!ENTITY xxe "bad">]><Widget />',
      '<Widget><Widget.State><Var name="__proto__" type="string" value="bad" /></Widget.State></Widget>',
      '<Widget><Text text="{constructor}" /></Widget>',
      '<Widget><iframe src="https://evil.test" /></Widget>',
    ];
    for (const source of blocked) {
      const result = compileSchemaWidget(source);
      if (source.includes('{constructor}')) {
        const parsed = compileSchemaWidget(source);
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
          const state = createInitialSchemaState(parsed.widget);
          expect(() => evaluateSchemaExpression('constructor', state)).toThrow();
        }
      } else {
        expect(result.ok).toBe(false);
      }
    }
  });

  it('reports line and column on mismatched XML tags', () => {
    const result = compileSchemaWidget(
      '<Widget title="Broken">\n  <Stack>\n    <Text text="Hi" />\n  </Row>\n</Widget>'
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.line).toBe(4);
      expect(result.error.message).toContain('Mismatched closing tag');
    }
  });

  it('reports invalid set expressions on the button line before preview', () => {
    const source = [
      '<Widget>',
      '  <State><Var name="count" type="number" value="0" /></State>',
      '  <Button label="Set" action="set" target="count" expr="count +" />',
      '</Widget>',
    ].join('\n');
    expect(compileSchemaWidget(source)).toMatchObject({
      ok: false,
      error: { line: 3, message: 'Unexpected end of expression' },
    });
  });

  it('evaluates safe expressions, interpolation, and typed state actions', () => {
    const compiled = compileSchemaWidget(SCHEMA_XAML_EXAMPLES[0].code);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    let state = createInitialSchemaState(compiled.widget);
    expect(interpolateSchemaText('Online: {players}/{maxPlayers}', state)).toBe('Online: 7/20');
    expect(
      interpolateSchemaText('{round((players * 100) / maxPlayers)}%', state)
    ).toBe('35%');

    const button: Extract<SchemaNode, { kind: 'Button' }> = {
      kind: 'Button',
      label: '+1',
      variant: 'primary',
      action: 'set',
      target: 'players',
      expr: 'min(maxPlayers, players + 1)',
      step: 1,
      disabledExpr: '',
    };
    state = applySchemaButtonAction(button, state, compiled.widget);
    expect(state.players).toBe(8);

    state = applySchemaButtonAction(
      {
        kind: 'Button',
        label: 'Reset',
        variant: 'ghost',
        action: 'reset',
        target: '',
        expr: '',
        step: 1,
        disabledExpr: '',
      },
      state,
      compiled.widget
    );
    expect(state.players).toBe(7);
  });

  it('renders native launcher markup without iframes or scripts and respects paused state', () => {
    const { body } = render(SchemaWidgetView, {
      props: {
        source: SCHEMA_XAML_EXAMPLES[0].code,
        paused: false,
      },
    });
    expect(body).toContain('Survival SMP 1.21.4');
    expect(body).toContain('role="progressbar"');
    expect(body).not.toContain('<iframe');
    expect(body).not.toContain('<script');

    const { body: pausedBody } = render(SchemaWidgetView, {
      props: {
        source: SCHEMA_XAML_EXAMPLES[0].code,
        paused: true,
        pausedLabel: 'Widget paused',
      },
    });
    expect(pausedBody).toContain('Widget paused');
    expect(pausedBody).not.toContain('role="progressbar"');
  });

  it('renders WidgetStudio with preloaded example and docs switcher across locales', () => {
    const { body } = render(WidgetStudio, {
      props: {
        locale: 'ru',
        theme: 'light',
      },
    });
    expect(body).toContain('Окно тестирования виджетов');
    expect(body).toContain('Справка');
    expect(body).toContain('Survival SMP 1.21.4');
  });
});
