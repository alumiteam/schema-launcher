import { describe, expect, it, vi } from 'vitest';
import { createIconVisibilityObserver } from './icon-visibility';

const element = () => ({}) as Element;

function fixture() {
  let deliver!: (
    entries: { target: Element; isIntersecting: boolean }[]
  ) => void;
  const observer = {
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  const factory = vi.fn((callback: typeof deliver) => {
    deliver = callback;
    return observer;
  });
  const observe = createIconVisibilityObserver(factory);
  return {
    observer,
    factory,
    observe,
    deliver: (...entries: Parameters<typeof deliver>[0]) => deliver(entries),
  };
}

describe('desktop icon visibility', () => {
  it('shares one observer and starts only the icons entering the viewport once', () => {
    const { observe, factory, observer, deliver } = fixture();
    const icons = Array.from({ length: 150 }, element);
    const reveal = icons.map(() => vi.fn());
    const stops = icons.map((icon, index) => observe(icon, reveal[index]));
    expect(factory).toHaveBeenCalledOnce();
    expect(observer.observe).toHaveBeenCalledTimes(150);
    reveal.forEach((callback) => expect(callback).not.toHaveBeenCalled());
    deliver(
      { target: icons[0], isIntersecting: true },
      { target: icons[1], isIntersecting: false }
    );
    expect(reveal[0]).toHaveBeenCalledOnce();
    expect(reveal[1]).not.toHaveBeenCalled();
    deliver({ target: icons[0], isIntersecting: true });
    expect(reveal[0]).toHaveBeenCalledOnce();
    stops.forEach((stop) => stop());
    expect(observer.unobserve).toHaveBeenCalledTimes(150);
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it('releases removed or filtered tiles before any delayed visibility entries', () => {
    const { observe, observer, deliver } = fixture();
    const icon = element();
    const reveal = vi.fn();
    const stop = observe(icon, reveal);
    stop();
    stop();
    deliver({ target: icon, isIntersecting: true });
    expect(reveal).not.toHaveBeenCalled();
    expect(observer.unobserve).toHaveBeenCalledOnce();
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it('restarts observing when a new page of icons mounts after the previous page is visible', () => {
    const { observe, factory, observer, deliver } = fixture();
    const first = element();
    const second = element();
    const reveal = vi.fn();
    observe(first, reveal);
    deliver({ target: first, isIntersecting: true });
    expect(observer.disconnect).toHaveBeenCalledOnce();
    observe(second, reveal);
    expect(factory).toHaveBeenCalledTimes(2);
    deliver({ target: second, isIntersecting: true });
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it('renders immediately when IntersectionObserver is unavailable or cannot observe', () => {
    const reveal = vi.fn();
    const unavailable = createIconVisibilityObserver(() => undefined);
    unavailable(element(), reveal)();
    const failed = createIconVisibilityObserver(() => {
      throw new Error('unsupported');
    });
    failed(element(), reveal)();
    const observer = {
      observe: () => {
        throw new Error('disconnected');
      },
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };
    createIconVisibilityObserver(() => observer)(element(), reveal)();
    expect(reveal).toHaveBeenCalledTimes(3);
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });
});
