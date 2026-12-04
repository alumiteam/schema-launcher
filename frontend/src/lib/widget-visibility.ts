/** Track all widget panels with one observer; leaving the viewport pauses their work. */
export function createWidgetVisibility() {
  const callbacks = new Map<Element, (visible: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (node: Element, change: (visible: boolean) => void) => {
    if (!observer && typeof IntersectionObserver !== 'undefined')
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries)
          callbacks.get(entry.target)?.(entry.isIntersecting);
      });
    callbacks.set(node, change);
    if (observer) observer.observe(node);
    else change(true);
    return {
      destroy() {
        callbacks.delete(node);
        observer?.unobserve(node);
        if (!callbacks.size) {
          observer?.disconnect();
          observer = undefined;
        }
      },
    };
  };
}

export const widgetVisibility = createWidgetVisibility();
