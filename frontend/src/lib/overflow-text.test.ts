import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import OverflowText from './OverflowText.svelte';
import {
  canScrollHorizontally,
  handleAppHorizontalWheel,
  normalizeWheelDelta,
  scrollHorizontalStripOnWheel,
  scrollOverflowText,
} from './overflow-text';

afterEach(() => vi.unstubAllGlobals());

it('scrolls overflowing labels only while visible and remeasures after resizing or changing text', () => {
  let resize!: (entries: unknown[]) => void;
  let intersect!: (entries: unknown[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: typeof resize) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    }
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof intersect) {
        intersect = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  const properties = new Map<string, string>();
  let scrolling = false;
  let width = 300;
  const readWidth = vi.fn(() => width);
  const text = { get scrollWidth() { return readWidth(); } };
  const node = {
    firstElementChild: text,
    clientWidth: 100,
    style: {
      setProperty: (key: string, value: string) => properties.set(key, value),
    },
    classList: {
      toggle: (_key: string, active: boolean) => {
        scrolling = active;
      },
    },
  };
  const action = scrollOverflowText(
    node as unknown as HTMLSpanElement,
    'Long title'
  );
  resize([{ target: node }, { target: text }]);
  expect(readWidth).not.toHaveBeenCalled();
  intersect([{ target: node, isIntersecting: true }]);
  expect(scrolling).toBe(true);
  expect(properties.get('--scroll-distance')).toBe('-200px');
  node.clientWidth = 400;
  readWidth.mockClear();
  resize([{ target: node }, { target: text }]);
  expect(readWidth).toHaveBeenCalledOnce();
  expect(scrolling).toBe(false);
  width = 500;
  action.update();
  expect(scrolling).toBe(true);
  intersect([{ target: node, isIntersecting: false }]);
  expect(scrolling).toBe(false);
  action.destroy();
  expect(disconnect).toHaveBeenCalledOnce();
});

it('keeps the full name accessible before interaction', () => {
  const text = 'Fabulously Optimized — a long instance name';
  const { body } = render(OverflowText, { props: { text } });
  expect(body).toContain('title="' + text + '"');
  expect(body).toContain('>' + text + '</span>');
});

it('handles missing child element safely without throwing', () => {
  const action = scrollOverflowText(
    { firstElementChild: null } as unknown as HTMLSpanElement,
    'Empty'
  );
  expect(() => {
    action.update();
    action.destroy();
  }).not.toThrow();
});

it('normalizes wheel deltas across pixel, line, and page modes', () => {
  expect(normalizeWheelDelta({ deltaX: 12, deltaY: 24, deltaMode: 0 }, 'y')).toBe(
    24
  );
  expect(normalizeWheelDelta({ deltaX: 3, deltaY: -2, deltaMode: 1 }, 'x')).toBe(
    96
  );
  expect(normalizeWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 'y')).toBe(
    240
  );
});

it('converts vertical wheel rotation into horizontal scroll on strips only when overflowing', () => {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  const strip = { scrollWidth: 320, clientWidth: 120, scrollLeft: 40 };
  const event = {
    deltaX: 0,
    deltaY: 60,
    deltaMode: 0,
    preventDefault,
    stopPropagation,
  } as unknown as WheelEvent;

  expect(
    scrollHorizontalStripOnWheel(strip as unknown as HTMLElement, event, true)
  ).toBe(true);
  expect(strip.scrollLeft).toBe(100);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(stopPropagation).toHaveBeenCalledOnce();

  strip.scrollLeft = strip.scrollWidth - strip.clientWidth;
  expect(scrollHorizontalStripOnWheel(strip as unknown as HTMLElement, event, true)).toBe(false);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(stopPropagation).toHaveBeenCalledOnce();

  const fits = { scrollWidth: 120, clientWidth: 120, scrollLeft: 0 };
  expect(
    scrollHorizontalStripOnWheel(fits as unknown as HTMLElement, event)
  ).toBe(false);
});

it('handles horizontal wheel and Shift+Wheel on overflowing inputs and overflow labels', () => {
  class MockElement {
    parentElement: MockElement | null = null;
    scrollWidth = 0;
    clientWidth = 0;
    scrollLeft = 0;
    dataset: Record<string, string> = {};
    private classes = new Set<string>();
    classList = {
      contains: (name: string) => this.classes.has(name),
      add: (name: string) => {
        this.classes.add(name);
      },
      remove: (name: string) => {
        this.classes.delete(name);
      },
    };
  }
  class MockInput extends MockElement {
    type = 'search';
  }
  vi.stubGlobal('Element', MockElement);
  vi.stubGlobal('HTMLElement', MockElement);
  vi.stubGlobal('HTMLInputElement', MockInput);
  vi.stubGlobal('document', { activeElement: null });

  const input = new MockInput();
  input.scrollWidth = 360;
  input.clientWidth = 160;
  expect(canScrollHorizontally(input as unknown as EventTarget)).toBe(true);

  const preventInput = vi.fn();
  handleAppHorizontalWheel({
    target: input,
    defaultPrevented: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: true,
    deltaX: 0,
    deltaY: 90,
    deltaMode: 0,
    preventDefault: preventInput,
  } as unknown as WheelEvent);
  expect(input.scrollLeft).toBe(90);
  expect(preventInput).toHaveBeenCalledOnce();

  const label = new MockElement();
  label.classList.add('overflow-text');
  label.dataset.scrollDistance = '140';
  label.clientWidth = 100;
  label.scrollWidth = 100;
  const origAdd = label.classList.add;
  label.classList.add = (name: string) => {
    origAdd(name);
    if (name === 'manual-scroll') label.scrollWidth = 240;
  };
  const origRemove = label.classList.remove;
  label.classList.remove = (name: string) => {
    origRemove(name);
    if (name === 'manual-scroll') label.scrollWidth = 100;
  };
  const innerSpan = new MockElement();
  innerSpan.parentElement = label;

  expect(canScrollHorizontally(innerSpan as unknown as EventTarget)).toBe(true);
  const preventLabel = vi.fn();
  handleAppHorizontalWheel({
    target: innerSpan,
    defaultPrevented: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    deltaX: 55,
    deltaY: 0,
    deltaMode: 0,
    preventDefault: preventLabel,
  } as unknown as WheelEvent);
  expect(label.classList.contains('manual-scroll')).toBe(true);
  expect(label.scrollLeft).toBe(55);
  expect(preventLabel).toHaveBeenCalledOnce();
});
