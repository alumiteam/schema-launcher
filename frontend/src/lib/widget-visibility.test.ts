import { afterEach, expect, it, vi } from 'vitest';
import { createWidgetVisibility } from './widget-visibility';
import { audioSampleInterval } from './performance';

afterEach(() => vi.unstubAllGlobals());

it('shares one observer, reports entry and exit, and releases callbacks and observers', () => {
  let notify!: (
    entries: { target: Element; isIntersecting: boolean }[]
  ) => void;
  const observer = {
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  const create = vi.fn(function (callback) {
    notify = callback;
    return observer;
  });
  vi.stubGlobal('IntersectionObserver', create);
  const action = createWidgetVisibility();
  const nodes = Array.from({ length: 100 }, () => ({
    node: {} as Element,
    change: vi.fn(),
  }));
  const handles = nodes.map(({ node, change }) => action(node, change));
  expect(create).toHaveBeenCalledOnce();
  expect(nodes.every(({ change }) => !change.mock.calls.length)).toBe(true);
  notify([
    { target: nodes[0].node, isIntersecting: true },
    { target: nodes[1].node, isIntersecting: false },
  ]);
  expect(nodes[0].change).toHaveBeenLastCalledWith(true);
  expect(nodes[1].change).toHaveBeenLastCalledWith(false);
  handles.forEach((handle) => handle.destroy());
  expect(observer.disconnect).toHaveBeenCalledOnce();
  notify([{ target: nodes[0].node, isIntersecting: true }]);
  expect(nodes[0].change).toHaveBeenCalledOnce();
});

it('keeps widgets available in older WebViews without IntersectionObserver', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const change = vi.fn();
  const handle = createWidgetVisibility()({} as Element, change);
  expect(change).toHaveBeenCalledWith(true);
  handle.destroy();
});

it('backs off silent spectrum requests and immediately restores the active cadence after a signal', () => {
  expect(audioSampleInterval(true, 0)).toBe(50);
  expect(audioSampleInterval(true, 9)).toBe(50);
  expect(audioSampleInterval(true, 10)).toBe(500);
  expect(audioSampleInterval(true, 100)).toBe(500);
  expect(audioSampleInterval(false, 0)).toBe(250);
  expect(audioSampleInterval(false, 10)).toBe(500);
  expect(audioSampleInterval(true, 0)).toBe(50);
});
