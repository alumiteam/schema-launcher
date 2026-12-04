import { widgetVisibility } from './widget-visibility';

const measurements = new Map<Element, () => void>();
let observer: ResizeObserver | undefined;

const SINGLE_LINE_INPUT_EXCLUDED = new Set([
  'checkbox',
  'radio',
  'range',
  'color',
  'file',
  'button',
  'submit',
  'reset',
  'image',
  'hidden',
]);

function isHorizontallyScrollableInput(node: Element): node is HTMLInputElement {
  return (
    typeof HTMLInputElement !== 'undefined' &&
    node instanceof HTMLInputElement &&
    !SINGLE_LINE_INPUT_EXCLUDED.has(node.type)
  );
}

/** Converts WheelEvent delta values from pixel, line, or page units into CSS pixels. */
export function normalizeWheelDelta(
  event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>,
  axis: 'x' | 'y' = 'y'
): number {
  const raw = axis === 'x' ? event.deltaX : event.deltaY;
  if (event.deltaMode === 1) return raw * 32;
  if (event.deltaMode === 2) return raw * 240;
  return raw;
}

function getHorizontalOverflowSpan(node: HTMLElement): number {
  const cached = Number(node.dataset?.scrollDistance ?? '0');
  return Math.max(cached, node.scrollWidth - node.clientWidth);
}

/** Reports whether the target sits inside a horizontally scrollable input, strip, or label before `boundary`. */
export function canScrollHorizontally(
  target: EventTarget | null,
  boundary?: Element | null
): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }
  let current: Element | null = target;
  while (current && current !== boundary) {
    if (isHorizontallyScrollableInput(current)) {
      return current.scrollWidth - current.clientWidth > 1;
    }
    if (
      typeof HTMLTextAreaElement !== 'undefined' &&
      current instanceof HTMLTextAreaElement
    ) {
      return current.scrollWidth - current.clientWidth > 1;
    }
    if (
      typeof HTMLElement !== 'undefined' &&
      current instanceof HTMLElement &&
      current.isContentEditable
    ) {
      return true;
    }
    if (typeof HTMLElement !== 'undefined' && current instanceof HTMLElement) {
      if (current.classList?.contains('overflow-text')) {
        if (getHorizontalOverflowSpan(current) > 1) return true;
      } else if (current.scrollWidth - current.clientWidth > 1) {
        const overflowX =
          typeof getComputedStyle === 'function'
            ? getComputedStyle(current).overflowX
            : '';
        if (
          overflowX === 'auto' ||
          overflowX === 'scroll' ||
          overflowX === 'overlay'
        ) {
          return true;
        }
      }
    }
    current = current.parentElement;
  }
  return false;
}

/** Converts vertical wheel rotation on horizontal tab or filter bars into horizontal scroll. */
export function scrollHorizontalStripOnWheel(
  el: HTMLElement,
  event: WheelEvent,
  stopPropagation = false
): boolean {
  const dx = normalizeWheelDelta(event, 'x');
  const dy = normalizeWheelDelta(event, 'y');
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (maxScroll <= 1) return false;
  if (Math.abs(dy) <= Math.abs(dx) || dy === 0) return false;
  const next = Math.max(0, Math.min(maxScroll, el.scrollLeft + dy));
  if (next === el.scrollLeft) return false;
  event.preventDefault();
  if (stopPropagation) event.stopPropagation();
  el.scrollLeft = next;
  return true;
}

/**
 * Handles horizontal scrolling via trackpad swipe, Shift+Wheel, or focused overflowing
 * single-line `<input>` fields and `<OverflowText>` elements across `.app-shell`.
 */
export function handleAppHorizontalWheel(event: WheelEvent): void {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
  if (typeof Element === 'undefined' || !(event.target instanceof Element)) {
    return;
  }
  const dx = normalizeWheelDelta(event, 'x');
  const dy = normalizeWheelDelta(event, 'y');
  const preferDeltaX = Math.abs(dx) >= Math.abs(dy) && Math.abs(dx) > 0;
  const shiftVertical =
    event.shiftKey && Math.abs(dy) > Math.abs(dx) && dy !== 0;

  let current: Element | null = event.target;
  while (current) {
    if (isHorizontallyScrollableInput(current)) {
      const maxScroll = current.scrollWidth - current.clientWidth;
      if (maxScroll <= 1) return;
      const focused =
        typeof document !== 'undefined' && document.activeElement === current;
      const delta = preferDeltaX
        ? dx
        : shiftVertical || (focused && dy !== 0)
          ? dy
          : 0;
      if (delta === 0) return;
      const prev = current.scrollLeft;
      const next = Math.max(0, Math.min(maxScroll, prev + delta));
      if (Math.abs(next - prev) > 0.25 || event.shiftKey) {
        event.preventDefault();
        current.scrollLeft = next;
      }
      return;
    }

    if (
      typeof HTMLElement !== 'undefined' &&
      current instanceof HTMLElement &&
      current.classList?.contains('overflow-text')
    ) {
      const delta = preferDeltaX ? dx : shiftVertical ? dy : 0;
      if (delta !== 0 && getHorizontalOverflowSpan(current) > 1) {
        current.classList.add('manual-scroll');
        const maxScroll = current.scrollWidth - current.clientWidth;
        if (maxScroll > 1) {
          const prev = current.scrollLeft;
          const next = Math.max(0, Math.min(maxScroll, prev + delta));
          if (Math.abs(next - prev) > 0.25 || event.shiftKey) {
            event.preventDefault();
            current.scrollLeft = next;
            if (next <= 1) {
              current.classList.remove('manual-scroll');
            }
            return;
          }
        }
      }
    }
    current = current.parentElement;
  }
}

/** Measure natural text width without timers; share observers across visible labels. */
export function scrollOverflowText(node: HTMLSpanElement, _text: string) {
  const text = node.firstElementChild as HTMLElement | null;
  if (
    !text ||
    (typeof HTMLElement !== 'undefined' && !(text instanceof HTMLElement))
  ) {
    return {
      update() {},
      destroy() {},
    };
  }
  let visible = false;
  let alive = true;
  let previousDistance = -1;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const measure = () => {
    if (!visible) return;
    const distance = Math.max(0, text.scrollWidth - node.clientWidth);
    if (distance === previousDistance) return;
    previousDistance = distance;
    node.style.setProperty('--scroll-distance', `${-distance}px`);
    node.style.setProperty(
      '--scroll-duration',
      `${Math.max(4, distance / 28 + 2)}s`
    );
    if (node.dataset) {
      node.dataset.scrollDistance = String(distance);
    }
    node.classList.toggle('scrolling', distance > 1);
  };
  const onScroll = () => {
    const left = node.scrollLeft ?? 0;
    if (left > 1) {
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      node.classList?.add?.('manual-scroll');
    } else {
      if (settleTimer !== undefined) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = undefined;
        if (alive && (node.scrollLeft ?? 0) <= 1) {
          node.classList?.remove?.('manual-scroll');
        }
      }, 350);
    }
  };
  if (typeof node.addEventListener === 'function') {
    node.addEventListener('scroll', onScroll, { passive: true });
  }
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (alive) measure();
    });
  }
  if (!observer && typeof ResizeObserver !== 'undefined')
    observer = new ResizeObserver((entries) => {
      const changed = new Set(entries.map(entry => measurements.get(entry.target)));
      for (const measure of changed) measure?.();
    });
  for (const target of [node, text]) {
    measurements.set(target, measure);
    observer?.observe(target);
  }
  const visibility = widgetVisibility(node, (active) => {
    visible = active;
    if (active) measure();
    else {
      previousDistance = -1;
      node.classList.toggle('scrolling', false);
    }
  });
  return {
    update: measure,
    destroy() {
      alive = false;
      if (settleTimer !== undefined) clearTimeout(settleTimer);
      if (typeof node.removeEventListener === 'function') {
        node.removeEventListener('scroll', onScroll);
      }
      visibility.destroy();
      for (const target of [node, text]) {
        measurements.delete(target);
        observer?.unobserve(target);
      }
      if (!measurements.size) {
        observer?.disconnect();
        observer = undefined;
      }
    },
  };
}
