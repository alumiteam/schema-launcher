import { desktopServiceURL } from './desktop-runtime';

export type ExternalLinkOpener = (url: string) => void;
type LinkEventTarget = Pick<
  Document,
  'addEventListener' | 'removeEventListener'
>;

interface WebOriginInstance {
  isSameOrigin(other: WebOriginInstance): boolean;
}
interface WebOriginGlobal {
  from(value: unknown): WebOriginInstance;
}

export function isSameWebOrigin(candidate: string, reference: string): boolean {
  try {
    if ('Origin' in globalThis) {
      const originApi = (globalThis as { Origin?: WebOriginGlobal }).Origin;
      if (originApi) {
        return originApi
          .from(candidate)
          .isSameOrigin(originApi.from(reference));
      }
    }
    const candidateUrl = new URL(candidate);
    const referenceUrl = new URL(reference);
    return (
      candidateUrl.origin !== 'null' &&
      referenceUrl.origin !== 'null' &&
      candidateUrl.origin === referenceUrl.origin
    );
  } catch {
    return false;
  }
}

/** Route desktop web links before component handlers or WebView navigation. */
export function routeExternalLink(
  event: MouseEvent,
  openURL?: ExternalLinkOpener
): boolean {
  if (
    !openURL ||
    event.defaultPrevented ||
    (event.type === 'click'
      ? event.button !== 0
      : event.type !== 'auxclick' || event.button !== 1)
  )
    return false;
  const anchor = event
    .composedPath()
    .find(
      (node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement
    );
  if (!anchor || anchor.hasAttribute('download')) return false;
  const href = anchor.getAttribute('href')?.trim();
  // Relative/hash links belong to the app even though anchor.href resolves them
  // into an absolute HTTP URL in the browser preview.
  if (!href || !/^(?:https?:|\/\/)/i.test(href)) return false;
  let url: URL;
  try {
    url = new URL(href, anchor.baseURI);
    const serviceOriginUrl = new URL(
      desktopServiceURL('/'),
      anchor.baseURI
    ).href;
    const isProxyTarget =
      url.pathname.startsWith('/api/browser-proxy') &&
      (isSameWebOrigin(url.href, anchor.baseURI) ||
        isSameWebOrigin(url.href, serviceOriginUrl));
    if (isProxyTarget) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      isSameWebOrigin(url.href, anchor.baseURI)
    )
      return false;
  } catch {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  openURL(url.href);
  return true;
}

/** One capture listener covers ordinary, modified and middle-clicked anchors. */
export function installExternalLinkRouting(
  target: LinkEventTarget,
  openURL?: ExternalLinkOpener
): () => void {
  if (!openURL) return () => {};
  const route = (event: Event) => {
    routeExternalLink(event as MouseEvent, openURL);
  };
  const options = { capture: true };
  target.addEventListener('click', route, options);
  target.addEventListener('auxclick', route, options);
  return () => {
    target.removeEventListener('click', route, options);
    target.removeEventListener('auxclick', route, options);
  };
}
