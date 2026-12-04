import { afterEach, describe, expect, it, vi } from 'vitest';
import { draggableMonitor } from './draggable-monitor';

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
  emit(type: string, values: object = {}) {
    const event = { preventDefault: vi.fn(), ...values };
    this.listeners
      .get(type)
      ?.forEach((listener) => listener(event as unknown as Event));
    return event;
  }
  get listenerCount() {
    return [...this.listeners.values()].reduce(
      (total, listeners) => total + listeners.size,
      0
    );
  }
}

function setup(saved: string | null = null, unavailableStorage = false) {
  const storage = {
    getItem: vi.fn(() => {
      if (unavailableStorage) throw new Error('Unavailable storage');
      return saved;
    }),
    setItem: vi.fn((_key: string, value: string) => {
      if (unavailableStorage) throw new Error('Unavailable storage');
      saved = value;
    }),
  };
  const viewport = Object.assign(new Events(), {
    innerWidth: 1000,
    innerHeight: 700,
    localStorage: storage,
  });
  const captured = new Set<number>();
  const handle = Object.assign(new Events(), {
    focus: vi.fn(),
    hasPointerCapture: (pointerId: number) => captured.has(pointerId),
    setPointerCapture: vi.fn((pointerId: number) => captured.add(pointerId)),
    releasePointerCapture: vi.fn((pointerId: number) =>
      captured.delete(pointerId)
    ),
  });
  const classes = new Set<string>();
  const rect = { width: 290, height: 190 };
  const node = {
    querySelector: () => handle,
    getBoundingClientRect: () => rect,
    style: { left: '', top: '', right: '', bottom: '' },
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
    },
  };
  let resized = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal('window', viewport);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    }
  );
  const action = draggableMonitor(node as unknown as HTMLElement)!;
  return {
    action,
    handle,
    node,
    classes,
    viewport,
    storage,
    rect,
    disconnect,
    resized: () => resized(),
    position: () => ({
      x: Number.parseFloat(node.style.left),
      y: Number.parseFloat(node.style.top),
    }),
    pointer(type: string, values: object = {}) {
      return handle.emit(type, {
        pointerId: 1,
        button: 0,
        isPrimary: true,
        clientX: 800,
        clientY: 550,
        ...values,
      });
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('movable performance monitor', () => {
  it('starts at the bottom right and captures mouse or touch movement until released', () => {
    const test = setup();
    expect(test.position()).toEqual({ x: 692, y: 492 });
    test.pointer('pointerdown');
    expect(test.handle.setPointerCapture).toHaveBeenCalledWith(1);
    expect(test.handle.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(test.classes.has('dragging')).toBe(true);
    test.pointer('pointermove', { clientX: 500, clientY: 250 });
    expect(test.position()).toEqual({ x: 392, y: 192 });
    expect(test.storage.setItem).not.toHaveBeenCalled();
    test.pointer('pointermove', { pointerId: 2, clientX: 0, clientY: 0 });
    expect(test.position()).toEqual({ x: 392, y: 192 });
    test.pointer('pointerup');
    expect(test.handle.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(test.classes.has('dragging')).toBe(false);
    expect(test.storage.setItem).toHaveBeenLastCalledWith(
      expect.any(String),
      JSON.stringify({ x: 392, y: 192 })
    );
    test.pointer('pointermove', { clientX: 50 });
    expect(test.position()).toEqual({ x: 392, y: 192 });
    test.action.destroy();
    const reopened = draggableMonitor(test.node as unknown as HTMLElement)!;
    expect(test.position()).toEqual({ x: 392, y: 192 });
    reopened.destroy();
  });

  it('clamps dragging to every edge and keeps the panel visible after window or panel resizing', () => {
    const test = setup();
    test.pointer('pointerdown');
    test.pointer('pointermove', { clientX: -5000, clientY: -5000 });
    expect(test.position()).toEqual({ x: 8, y: 8 });
    test.pointer('pointermove', { clientX: 5000, clientY: 5000 });
    expect(test.position()).toEqual({ x: 702, y: 502 });
    test.pointer('pointerup');
    test.viewport.innerWidth = 600;
    test.viewport.innerHeight = 400;
    test.viewport.emit('resize');
    expect(test.position()).toEqual({ x: 302, y: 202 });
    test.rect.height = 280;
    test.resized();
    expect(test.position()).toEqual({ x: 302, y: 112 });
    test.viewport.innerWidth = 290;
    test.viewport.innerHeight = 280;
    test.viewport.emit('resize');
    expect(test.position()).toEqual({ x: 0, y: 0 });
    test.action.destroy();
  });

  it('supports arrow keys with a faster Shift step and restores a cancelled drag', () => {
    const test = setup(JSON.stringify({ x: 300, y: 200 }));
    const up = test.handle.emit('keydown', { key: 'ArrowUp' });
    expect(up.preventDefault).toHaveBeenCalled();
    test.handle.emit('keydown', { key: 'ArrowLeft', shiftKey: true });
    expect(test.position()).toEqual({ x: 260, y: 190 });
    test.handle.emit('keydown', { key: 'ArrowRight', ctrlKey: true });
    expect(test.position()).toEqual({ x: 260, y: 190 });
    test.pointer('pointerdown');
    test.pointer('pointermove', { clientX: 900, clientY: 600 });
    expect(test.position()).toEqual({ x: 360, y: 240 });
    test.handle.emit('keydown', { key: 'Escape' });
    expect(test.position()).toEqual({ x: 260, y: 190 });
    expect(test.classes.has('dragging')).toBe(false);
    test.action.destroy();
  });

  it.each(['corrupt', '{"x":null,"y":90}', '{"x":"50","y":10}'])(
    'ignores malformed saved positions: %s',
    (saved) => {
      const test = setup(saved);
      expect(test.position()).toEqual({ x: 692, y: 492 });
      test.action.destroy();
    }
  );

  it('clamps a saved position from a larger window and works when storage is blocked', () => {
    const restored = setup(JSON.stringify({ x: 5000, y: -5000 }));
    expect(restored.position()).toEqual({ x: 702, y: 8 });
    restored.action.destroy();
    const test = setup(null, true);
    expect(() =>
      test.handle.emit('keydown', { key: 'ArrowLeft' })
    ).not.toThrow();
    expect(test.position()).toEqual({ x: 682, y: 492 });
    test.action.destroy();
  });

  it('ignores secondary input, ends interrupted drags, and removes all listeners on destruction', () => {
    const test = setup();
    test.pointer('pointerdown', { button: 2 });
    test.pointer('pointerdown', { isPrimary: false });
    expect(test.handle.setPointerCapture).not.toHaveBeenCalled();
    for (const interruption of ['pointercancel', 'lostpointercapture']) {
      test.pointer('pointerdown');
      test.pointer(interruption);
      expect(test.classes.has('dragging')).toBe(false);
    }
    test.pointer('pointerdown');
    test.viewport.emit('blur');
    expect(test.classes.has('dragging')).toBe(false);
    test.pointer('pointerdown');
    test.action.destroy();
    expect(test.classes.has('dragging')).toBe(false);
    expect(test.handle.listenerCount).toBe(0);
    expect(test.viewport.listenerCount).toBe(0);
    expect(test.disconnect).toHaveBeenCalledOnce();
  });
});
