interface VisibilityEntry {
  target: Element;
  isIntersecting: boolean;
}

type VisibilityObserver = Pick<
  IntersectionObserver,
  'observe' | 'unobserve' | 'disconnect'
>;
type ObserverFactory = (
  callback: (entries: readonly VisibilityEntry[]) => void,
  options: IntersectionObserverInit
) => VisibilityObserver | undefined;

/** One observer for the desktop, with no icon/artwork work until it is visible. */
export function createIconVisibilityObserver(
  createObserver: ObserverFactory = (callback, options) =>
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(callback, options)
) {
  const waiting = new Map<Element, () => void>();
  let observer: VisibilityObserver | undefined;

  function release(element: Element) {
    waiting.delete(element);
    observer?.unobserve(element);
    if (!waiting.size) {
      observer?.disconnect();
      observer = undefined;
    }
  }

  return (element: Element, reveal: () => void): (() => void) => {
    try {
      observer ??= createObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const ready = waiting.get(entry.target);
            if (!ready) continue;
            release(entry.target);
            ready();
          }
        },
        { rootMargin: '160px 0px', threshold: 0 }
      );
      if (!observer) {
        reveal();
        return () => {};
      }
      waiting.set(element, reveal);
      observer.observe(element);
    } catch {
      release(element);
      // Older WebViews still render every icon without an observer API.
      reveal();
      return () => {};
    }
    return () => {
      if (waiting.get(element) === reveal) release(element);
    };
  };
}

export const observeIconVisibility = createIconVisibilityObserver();
