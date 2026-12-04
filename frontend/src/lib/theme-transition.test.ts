import { describe, expect, it, vi } from 'vitest';
import { themeTransition } from './theme-transition';

type Options = Parameters<typeof themeTransition>[1];
type Listener = (event: Event) => void;

class Events {
  listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener) {
    const listeners = this.listeners.get(type) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: object = {}) {
    this.listeners.get(type)?.forEach((listener) => listener(event as Event));
  }

  get listenerCount() {
    return [...this.listeners.values()].reduce(
      (total, set) => total + set.size,
      0
    );
  }
}

class Element extends Events {
  style = { cssText: '' };
  dataset: Record<string, string> = {};
  classes = new Set<string>();
  classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
  };
  label: Element | null = null;
  rect = { left: 10, top: 20, width: 80, height: 40 };

  closest() {
    return this.label;
  }

  getBoundingClientRect() {
    return this.rect;
  }
}

class Input extends Element {
  constructor(public type: string) {
    super();
  }
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(initial: Partial<Options> = {}) {
  const options: Options = {
    variables: '--background: #111;',
    theme: 'dark',
    accent: 'purple',
    performanceMode: 'balanced',
    disabled: false,
    ready: true,
    ...initial,
  };
  const root = new Element();
  const animations: Array<{ cancel: ReturnType<typeof vi.fn> }> = [];
  const animate = vi.fn(
    (_frames: Keyframe[], _options: KeyframeAnimationOptions) => {
      const animation = { cancel: vi.fn() };
      animations.push(animation);
      return animation;
    }
  );
  const reducedMotion = Object.assign(new Events(), { matches: false });
  let now = 1000;
  const transitions: Array<{
    capture: () => void;
    ready: ReturnType<typeof deferred>;
    finished: ReturnType<typeof deferred>;
    skipTransition: ReturnType<typeof vi.fn>;
  }> = [];
  const startViewTransition = vi.fn((capture: () => void) => {
    const transition = {
      capture,
      ready: deferred(),
      finished: deferred(),
      skipTransition: vi.fn(),
    };
    transitions.push(transition);
    return {
      ready: transition.ready.promise,
      finished: transition.finished.promise,
      skipTransition: transition.skipTransition,
    };
  });
  const document = Object.assign(new Events(), {
    documentElement: Object.assign(root, { animate }),
    hidden: false,
    startViewTransition: startViewTransition as
      typeof startViewTransition | undefined,
    defaultView: {
      matchMedia: () => reducedMotion,
      performance: { now: () => now },
      innerWidth: 800,
      innerHeight: 600,
      HTMLElement: Element,
      HTMLInputElement: Input,
    },
  });
  const node = Object.assign(new Element(), { ownerDocument: document });
  const action = themeTransition(node as unknown as HTMLElement, options) as {
    update(next: Options): void;
    destroy(): void;
  };
  return {
    node,
    root,
    action,
    options,
    document,
    reducedMotion,
    startViewTransition,
    transitions,
    animate,
    animations,
    update: (next: Partial<Options>) => action.update({ ...options, ...next }),
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('theme palette transitions', () => {
  it('applies startup and loaded settings immediately without a snapshot', () => {
    const test = setup({ ready: false });
    expect(test.node.style.cssText).toBe(test.options.variables);
    expect(test.node.dataset.theme).toBe('dark');
    test.update({
      ready: true,
      theme: 'light',
      variables: '--background: white;',
    });
    expect(test.startViewTransition).not.toHaveBeenCalled();
    expect(test.node.style.cssText).toBe('--background: white;');
    expect(test.node.dataset.theme).toBe('light');
  });

  it('remembers the initial palette even when the caller mutates its draft', () => {
    const test = setup();
    test.options.theme = 'light';
    test.options.variables = '--background: white;';
    test.action.update(test.options);
    expect(test.startViewTransition).toHaveBeenCalledOnce();
  });

  it('does not rewrite unchanged palette styles during unrelated updates', () => {
    const test = setup();
    const writeStyle = vi.fn();
    const writeTheme = vi.fn();
    Object.defineProperty(test.node.style, 'cssText', { set: writeStyle });
    Object.defineProperty(test.node.dataset, 'theme', { set: writeTheme });
    test.update({ performanceMode: 'quality' });
    test.update({ disabled: true });
    expect(writeStyle).not.toHaveBeenCalled();
    expect(writeTheme).not.toHaveBeenCalled();
    test.update({ variables: '--background: #222;' });
    expect(writeStyle).toHaveBeenCalledExactlyOnceWith('--background: #222;');
    expect(writeTheme).not.toHaveBeenCalled();
  });

  it.each(['unavailable', 'throws'] as const)(
    'keeps settings usable when the snapshot API %s',
    (failure) => {
      const test = setup();
      if (failure === 'unavailable')
        test.document.startViewTransition = undefined;
      else
        test.startViewTransition.mockImplementation(() => {
          throw new Error('capture failed');
        });
      expect(() =>
        test.update({ theme: 'light', variables: '--background: white;' })
      ).not.toThrow();
      expect(test.node.dataset.theme).toBe('light');
      expect(test.node.style.cssText).toBe('--background: white;');
      expect(test.root.dataset.themeTransition).toBeUndefined();
      expect(test.node.classes.size).toBe(0);
    }
  );

  it.each(['reduced motion', 'disabled effects', 'hidden window'] as const)(
    'applies the palette immediately for %s',
    (setting) => {
      const test = setup();
      test.reducedMotion.matches = setting === 'reduced motion';
      test.document.hidden = setting === 'hidden window';
      test.update({ theme: 'light', disabled: setting === 'disabled effects' });
      expect(test.startViewTransition).not.toHaveBeenCalled();
      expect(test.node.dataset.theme).toBe('light');
    }
  );

  it('uses a short fade in economy mode and releases snapshots on completion', async () => {
    const test = setup();
    test.update({
      theme: 'light',
      performanceMode: 'economy',
      variables: '--background: white;',
    });
    const transition = test.transitions[0];
    expect(test.node.dataset.theme).toBe('dark');
    expect(test.root.dataset.themeTransition).toBe('active');
    transition.capture();
    transition.ready.resolve();
    await flush();
    expect(test.node.dataset.theme).toBe('light');
    expect(test.animate).toHaveBeenCalledWith(
      [{ opacity: 0 }, { opacity: 1 }],
      expect.objectContaining({
        duration: 140,
        pseudoElement: '::view-transition-new(root)',
      })
    );
    transition.finished.resolve();
    await flush();
    expect(test.animations[0].cancel).toHaveBeenCalledOnce();
    expect(test.root.dataset.themeTransition).toBeUndefined();
    expect(test.node.classes.size).toBe(0);
  });

  it('reveals the entire viewport from the clicked point', async () => {
    const test = setup();
    test.node.emit('pointerdown', { clientX: 100, clientY: 50 });
    test.update({ theme: 'light' });
    test.transitions[0].capture();
    test.transitions[0].ready.resolve();
    await flush();
    expect(test.animate.mock.calls[0][0]).toEqual([
      { clipPath: 'circle(0px at 100px 50px)' },
      { clipPath: 'circle(891px at 100px 50px)' },
    ]);
    expect(test.animate.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        duration: 360,
        pseudoElement: '::view-transition-new(root)',
      })
    );
  });

  it('uses the visible label as the origin for keyboard-controlled radio inputs', async () => {
    const test = setup();
    const input = new Input('radio');
    input.label = new Element();
    input.label.rect = { left: 100, top: 200, width: 60, height: 40 };
    test.node.emit('keydown', { target: input });
    test.update({ accent: 'blue' });
    test.transitions[0].ready.resolve();
    await flush();
    expect(test.animate.mock.calls[0][0][0]).toEqual({
      clipPath: 'circle(0px at 130px 220px)',
    });
    expect(test.animate.mock.calls[0][1].duration).toBe(340);
  });

  it('measures the keyboard control only when a reveal actually starts', () => {
    const test = setup();
    const input = new Input('radio');
    const measure = vi.spyOn(input, 'getBoundingClientRect');
    test.node.emit('keydown', { target: input });
    test.node.emit('keydown', { target: input });
    test.update({ performanceMode: 'quality' });
    expect(measure).not.toHaveBeenCalled();
    test.update({ accent: 'green' });
    expect(measure).toHaveBeenCalledOnce();
  });

  it('does not measure keyboard controls for an economy fade', () => {
    const test = setup();
    const input = new Input('radio');
    const measure = vi.spyOn(input, 'getBoundingClientRect');
    test.node.emit('keydown', { target: input });
    test.update({ accent: 'green', performanceMode: 'economy' });
    expect(test.startViewTransition).toHaveBeenCalledOnce();
    expect(measure).not.toHaveBeenCalled();
  });

  it('keeps the latest rapid choice when an abandoned capture arrives late', async () => {
    const test = setup();
    test.update({ theme: 'light', variables: '--background: white;' });
    const abandoned = test.transitions[0];
    test.update({ accent: 'blue', variables: '--background: #123;' });
    expect(abandoned.skipTransition).toHaveBeenCalledOnce();
    expect(test.startViewTransition).toHaveBeenCalledOnce();
    expect(test.node.style.cssText).toBe('--background: #123;');

    // A new transition must survive callbacks from the cancelled one.
    test.update({ accent: 'green', variables: '--background: #234;' });
    const current = test.transitions[1];
    abandoned.capture();
    abandoned.ready.resolve();
    abandoned.finished.resolve();
    await flush();
    expect(test.node.style.cssText).toBe('--background: #234;');
    expect(test.animate).not.toHaveBeenCalled();
    expect(test.root.dataset.themeTransition).toBe('active');
    current.capture();
    current.ready.resolve();
    await flush();
    expect(test.animate).toHaveBeenCalledOnce();
    expect(current.skipTransition).not.toHaveBeenCalled();
  });

  it.each(['ready', 'finished'] as const)(
    'recovers from a rejected %s promise without losing the selected palette',
    async (stage) => {
      const test = setup();
      test.update({ theme: 'light', variables: '--background: white;' });
      const transition = test.transitions[0];
      transition[stage].reject(new Error('snapshot skipped'));
      await flush();
      expect(transition.skipTransition).toHaveBeenCalledOnce();
      expect(test.node.dataset.theme).toBe('light');
      expect(test.node.style.cssText).toBe('--background: white;');
      expect(test.root.dataset.themeTransition).toBeUndefined();
    }
  );

  it('recovers when pseudo-element animation is unsupported', async () => {
    const test = setup();
    test.animate.mockImplementation(() => {
      throw new Error('unsupported pseudo-element');
    });
    test.update({ theme: 'light' });
    test.transitions[0].ready.resolve();
    await flush();
    expect(test.node.dataset.theme).toBe('light');
    expect(test.transitions[0].skipTransition).toHaveBeenCalledOnce();
    expect(test.root.dataset.themeTransition).toBeUndefined();
  });

  it.each(['color', 'text'])(
    'keeps live %s input immediate and permits animation after the edit settles',
    (type) => {
      const test = setup();
      test.node.emit('input', { target: new Input(type) });
      test.update({ accent: 'blue', variables: '--accent: blue;' });
      expect(test.startViewTransition).not.toHaveBeenCalled();
      expect(test.node.style.cssText).toBe('--accent: blue;');
      test.advance(121);
      test.update({ accent: 'green' });
      expect(test.startViewTransition).toHaveBeenCalledOnce();
    }
  );

  it.each(['reduced motion', 'hidden window'] as const)(
    'interrupts an active effect when %s changes',
    async (setting) => {
      const test = setup();
      test.update({ theme: 'light' });
      const transition = test.transitions[0];
      transition.capture();
      transition.ready.resolve();
      await flush();
      if (setting === 'reduced motion') {
        test.reducedMotion.matches = true;
        test.reducedMotion.emit('change');
      } else {
        test.document.hidden = true;
        test.document.emit('visibilitychange');
      }
      expect(transition.skipTransition).toHaveBeenCalledOnce();
      expect(test.animations[0].cancel).toHaveBeenCalledOnce();
      expect(test.node.dataset.theme).toBe('light');
      expect(test.root.dataset.themeTransition).toBeUndefined();
    }
  );

  it('removes listeners and ignores pending captures and promises after cleanup', async () => {
    const test = setup();
    test.update({ theme: 'light' });
    const transition = test.transitions[0];
    test.action.destroy();
    expect(
      test.node.listenerCount +
        test.document.listenerCount +
        test.reducedMotion.listenerCount
    ).toBe(0);
    expect(transition.skipTransition).toHaveBeenCalledOnce();
    transition.capture();
    transition.ready.resolve();
    transition.finished.resolve();
    await flush();
    expect(test.node.dataset.theme).toBe('dark');
    expect(test.animate).not.toHaveBeenCalled();
    expect(test.root.dataset.themeTransition).toBeUndefined();
    expect(test.node.classes.size).toBe(0);
  });
});
