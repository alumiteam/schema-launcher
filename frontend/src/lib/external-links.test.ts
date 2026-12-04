import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  installExternalLinkRouting,
  isSameWebOrigin,
  routeExternalLink,
} from './external-links';

// Node supplies real cancelable events and EventTarget dispatch. The anchor
// fixture supplies only the DOM attributes read by the shared event handler.
class Anchor {
  baseURI = 'http://localhost:5173/launcher';
  constructor(
    private href: string | null,
    private download = false
  ) {}
  getAttribute(name: string) {
    return name === 'href' ? this.href : null;
  }
  hasAttribute(name: string) {
    return name === 'download' && this.download;
  }
}

function linkEvent(
  anchor: Anchor | undefined,
  options: {
    type?: string;
    button?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    detail?: number;
  } = {}
) {
  const event = new Event(options.type ?? 'click', {
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(event, {
    button: { value: options.button ?? 0 },
    ctrlKey: { value: options.ctrlKey ?? false },
    metaKey: { value: options.metaKey ?? false },
    shiftKey: { value: options.shiftKey ?? false },
    altKey: { value: options.altKey ?? false },
    detail: { value: options.detail ?? 1 },
    composedPath: {
      value: () =>
        anchor ? [new EventTarget(), anchor, new EventTarget()] : [],
    },
  });
  return event as MouseEvent;
}

beforeAll(() => vi.stubGlobal('HTMLAnchorElement', Anchor));
afterAll(() => vi.unstubAllGlobals());

describe('desktop external link routing', () => {
  it.each([
    'https://ely.by/skins',
    'http://example.com/project?tab=files#download',
    '//example.com/project',
  ])(
    'opens %s from a nested anchor target once and prevents WebView navigation',
    (href) => {
      const open = vi.fn();
      const target = new EventTarget();
      const dispose = installExternalLinkRouting(target, open);
      const event = linkEvent(new Anchor(href));
      expect(target.dispatchEvent(event)).toBe(false);
      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledExactlyOnceWith(
        new URL(href, 'http://localhost:5173/launcher').href
      );
      dispose();
    }
  );

  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { type: 'auxclick', button: 1 },
    { detail: 0 },
  ])(
    'routes modified, middle and keyboard activation to the system browser: %j',
    (options) => {
      const open = vi.fn();
      const target = new EventTarget();
      const dispose = installExternalLinkRouting(target, open);
      const event = linkEvent(new Anchor('https://ely.by/'), options);
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledExactlyOnceWith('https://ely.by/');
      dispose();
    }
  );

  it.each([
    '/examples/schema-sound.js',
    './local-page',
    '#skins',
    'http://localhost:5173/settings',
    'data:image/png;base64,YQ==',
    'blob:http://localhost:5173/image',
    'mailto:team@ely.by',
    'file:///C:/skin.png',
    'javascript:alert(1)',
    'https://',
    '',
    null,
  ])('leaves local or non-web navigation %s untouched', (href) => {
    const open = vi.fn();
    const event = linkEvent(new Anchor(href));
    expect(routeExternalLink(event, open)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps downloads local even when their href is an absolute HTTP URL', () => {
    const open = vi.fn();
    const event = linkEvent(new Anchor('https://example.com/example.js', true));
    expect(routeExternalLink(event, open)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('preserves browser preview link semantics without a native opener', () => {
    const target = new EventTarget();
    const addListener = vi.spyOn(target, 'addEventListener');
    const dispose = installExternalLinkRouting(target);
    const event = linkEvent(new Anchor('https://ely.by/'));
    expect(target.dispatchEvent(event)).toBe(true);
    expect(routeExternalLink(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(addListener).not.toHaveBeenCalled();
    dispose();
  });

  it.each([
    { type: 'click', button: 1 },
    { type: 'auxclick', button: 0 },
    { type: 'auxclick', button: 2 },
    { type: 'contextmenu', button: 2 },
  ])(
    'preserves right-click menus and does not double-open middle clicks: %j',
    (options) => {
      const open = vi.fn();
      const event = linkEvent(new Anchor('https://ely.by/'), options);
      expect(routeExternalLink(event, open)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
    }
  );

  it('does not intercept prevented events or clicks outside anchors', () => {
    const open = vi.fn();
    const prevented = linkEvent(new Anchor('https://ely.by/'));
    prevented.preventDefault();
    expect(routeExternalLink(prevented, open)).toBe(false);
    const other = linkEvent(undefined);
    expect(routeExternalLink(other, open)).toBe(false);
    expect(other.defaultPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('removes both capture listeners on disposal', () => {
    const target = new EventTarget();
    const open = vi.fn();
    const addListener = vi.spyOn(target, 'addEventListener');
    const removeListener = vi.spyOn(target, 'removeEventListener');
    const dispose = installExternalLinkRouting(target, open);
    expect(addListener).toHaveBeenCalledWith('click', expect.any(Function), {
      capture: true,
    });
    expect(addListener).toHaveBeenCalledWith('auxclick', expect.any(Function), {
      capture: true,
    });
    dispose();
    expect(removeListener).toHaveBeenCalledWith('click', expect.any(Function), {
      capture: true,
    });
    expect(removeListener).toHaveBeenCalledWith(
      'auxclick',
      expect.any(Function),
      { capture: true }
    );
    const click = linkEvent(new Anchor('https://ely.by/'));
    const middle = linkEvent(new Anchor('https://ely.by/'), {
      type: 'auxclick',
      button: 1,
    });
    expect(target.dispatchEvent(click)).toBe(true);
    expect(target.dispatchEvent(middle)).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps local browser-proxy links local while routing third-party /api/browser-proxy externally', () => {
    const open = vi.fn();
    const localProxy = linkEvent(
      new Anchor('http://localhost:5173/api/browser-proxy?url=https%3A%2F%2Fminecraft.wiki')
    );
    expect(routeExternalLink(localProxy, open)).toBe(true);
    expect(localProxy.defaultPrevented).toBe(true);
    expect(open).not.toHaveBeenCalled();

    const evilProxy = linkEvent(
      new Anchor('https://attacker.example/api/browser-proxy?url=test')
    );
    expect(routeExternalLink(evilProxy, open)).toBe(true);
    expect(evilProxy.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://attacker.example/api/browser-proxy?url=test'
    );
  });

  it('rejects opaque "null" origins when comparing web origins', () => {
    expect(isSameWebOrigin('data:text/plain,hi', 'data:text/plain,bye')).toBe(
      false
    );
    expect(isSameWebOrigin('null', 'null')).toBe(false);
    expect(
      isSameWebOrigin(
        'http://schema.localhost:80/api/browser-proxy',
        'http://schema.localhost/'
      )
    ).toBe(true);
  });
});
