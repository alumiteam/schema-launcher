interface ImageEntry {
  source: string;
  visible: boolean;
}
type ImageObserver = Pick<
  IntersectionObserver,
  'observe' | 'unobserve' | 'disconnect'
>;
type ImageObserverFactory = (
  callback: (
    entries: readonly Pick<
      IntersectionObserverEntry,
      'target' | 'isIntersecting'
    >[]
  ) => void,
  options: IntersectionObserverInit
) => ImageObserver | undefined;
type Visibility = Pick<
  Document,
  'hidden' | 'addEventListener' | 'removeEventListener'
>;

/** Lazy loading alone never unloads decoded images after scrolling past them. */
export function createImageVisibility(
  factory: ImageObserverFactory = (callback, options) =>
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(callback, options),
  visibility?: Visibility
) {
  const images = new Map<HTMLImageElement, ImageEntry>();
  let observer: ImageObserver | undefined;
  const documentState = () => visibility ?? document;
  function sync(image: HTMLImageElement, entry: ImageEntry) {
    if (entry.visible && !documentState().hidden && entry.source) {
      if (image.getAttribute('src') !== entry.source)
        image.setAttribute('src', entry.source);
    } else image.removeAttribute('src');
  }
  const syncVisibility = () => {
    for (const [image, entry] of images) sync(image, entry);
  };

  return (image: HTMLImageElement, source: string) => {
    if (!images.size)
      documentState().addEventListener('visibilitychange', syncVisibility);
    const entry: ImageEntry = { source, visible: false };
    images.set(image, entry);
    try {
      observer ??= factory(
        (changes) => {
          for (const change of changes) {
            const image = change.target as HTMLImageElement;
            const entry = images.get(image);
            if (!entry) continue;
            entry.visible = change.isIntersecting;
            sync(image, entry);
          }
        },
        { rootMargin: '80px', threshold: 0 }
      );
      if (observer) observer.observe(image);
      else entry.visible = true;
    } catch {
      // Older WebViews still display the gallery without an observer API.
      entry.visible = true;
    }
    sync(image, entry);
    return {
      update(next: string) {
        if (images.get(image) !== entry) return;
        entry.source = next;
        sync(image, entry);
      },
      destroy() {
        if (images.get(image) !== entry) return;
        images.delete(image);
        observer?.unobserve(image);
        image.removeAttribute('src');
        if (!images.size) {
          observer?.disconnect();
          observer = undefined;
          documentState().removeEventListener(
            'visibilitychange',
            syncVisibility
          );
        }
      },
    };
  };
}

export const visibleImage = createImageVisibility();
