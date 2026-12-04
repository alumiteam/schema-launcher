import { describe, expect, it, vi } from 'vitest';
import { createImageVisibility } from './image-visibility';

function image() {
  const attributes = new Map<string, string>();
  return {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
  } as unknown as HTMLImageElement;
}
function fixture() {
  const visibility = Object.assign(new EventTarget(), { hidden: false });
  const add = vi.spyOn(visibility, 'addEventListener');
  const remove = vi.spyOn(visibility, 'removeEventListener');
  let callback!: (
    entries: { target: Element; isIntersecting: boolean }[]
  ) => void;
  const observer = {
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  const factory = vi.fn((deliver: typeof callback) => {
    callback = deliver;
    return observer;
  });
  return {
    visibility,
    add,
    remove,
    factory,
    observer,
    action: createImageVisibility(factory, visibility),
    show(target: Element, isIntersecting: boolean) {
      callback([{ target, isIntersecting }]);
    },
  };
}

describe('gallery image lifetime', () => {
  it('keeps only nearby images sourced while preserving offscreen navigation targets', () => {
    const env = fixture();
    const images = Array.from({ length: 100 }, image);
    const actions = images.map((target, index) =>
      env.action(target, `${index}.png`)
    );
    expect(env.factory).toHaveBeenCalledOnce();
    expect(env.add).toHaveBeenCalledOnce();
    expect(images.every((target) => target.getAttribute('src') === null)).toBe(
      true
    );
    env.show(images[0], true);
    expect(images[0].getAttribute('src')).toBe('0.png');
    env.show(images[0], false);
    env.show(images[60], true);
    expect(images[0].getAttribute('src')).toBeNull();
    expect(images[60].getAttribute('src')).toBe('60.png');
    actions.forEach((action) => action.destroy());
    env.show(images[60], true);
    expect(images.every((target) => target.getAttribute('src') === null)).toBe(
      true
    );
    expect(env.observer.disconnect).toHaveBeenCalledOnce();
    expect(env.remove).toHaveBeenCalledOnce();
  });

  it('releases all sources when hidden and restores only visible, current images', () => {
    const env = fixture();
    const first = image(),
      second = image();
    const firstAction = env.action(first, 'first.png');
    const secondAction = env.action(second, 'second.png');
    env.show(first, true);
    env.visibility.hidden = true;
    env.visibility.dispatchEvent(new Event('visibilitychange'));
    expect(first.getAttribute('src')).toBeNull();
    firstAction.update('updated.png');
    secondAction.update('other.png');
    env.show(second, true);
    expect(second.getAttribute('src')).toBeNull();
    env.show(second, false);
    env.visibility.hidden = false;
    env.visibility.dispatchEvent(new Event('visibilitychange'));
    expect(first.getAttribute('src')).toBe('updated.png');
    expect(second.getAttribute('src')).toBeNull();
    firstAction.destroy();
    firstAction.destroy();
    firstAction.update('stale.png');
    secondAction.destroy();
    expect(env.observer.unobserve).toHaveBeenCalledTimes(2);
    expect(first.getAttribute('src')).toBeNull();
  });

  it('displays images in older WebViews while still releasing hidden and destroyed sources', () => {
    const visibility = Object.assign(new EventTarget(), { hidden: false });
    for (const factory of [
      () => undefined,
      () => {
        throw new Error('unsupported');
      },
    ]) {
      const target = image();
      const action = createImageVisibility(factory, visibility)(
        target,
        'image.png'
      );
      expect(target.getAttribute('src')).toBe('image.png');
      visibility.hidden = true;
      visibility.dispatchEvent(new Event('visibilitychange'));
      expect(target.getAttribute('src')).toBeNull();
      visibility.hidden = false;
      visibility.dispatchEvent(new Event('visibilitychange'));
      expect(target.getAttribute('src')).toBe('image.png');
      action.destroy();
      expect(target.getAttribute('src')).toBeNull();
    }
  });
});
