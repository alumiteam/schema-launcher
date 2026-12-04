const positionStorageKey = 'schema-performance-monitor-position-v1';

interface Position {
  x: number;
  y: number;
}

/** Event-driven positioning only: no animation loop or additional sampling. */
export function draggableMonitor(node: HTMLElement) {
  const handle = node.querySelector<HTMLButtonElement>(
    '[data-monitor-drag-handle]'
  );
  if (!handle) return;

  let position: Position = { x: 0, y: 0 };
  let bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let drag: {
    pointerId: number;
    clientX: number;
    clientY: number;
    origin: Position;
  } | null = null;

  function move(next: Position) {
    position = {
      x: Math.min(bounds.maxX, Math.max(bounds.minX, next.x)),
      y: Math.min(bounds.maxY, Math.max(bounds.minY, next.y)),
    };
    node.style.left = `${position.x}px`;
    node.style.top = `${position.y}px`;
  }

  function measure() {
    const { width, height } = node.getBoundingClientRect();
    const availableX = Math.max(0, window.innerWidth - width);
    const availableY = Math.max(0, window.innerHeight - height);
    const marginX = Math.min(8, availableX / 2);
    const marginY = Math.min(8, availableY / 2);
    bounds = {
      minX: marginX,
      minY: marginY,
      maxX: availableX - marginX,
      maxY: availableY - marginY,
    };
    move(position);
  }

  function save() {
    try {
      window.localStorage.setItem(positionStorageKey, JSON.stringify(position));
    } catch {
      // Storage may be unavailable; moving the monitor still works.
    }
  }

  const initialRect = node.getBoundingClientRect();
  position = {
    x: window.innerWidth - initialRect.width - 18,
    y: window.innerHeight - initialRect.height - 18,
  };
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(positionStorageKey) ?? 'null'
    ) as Position | null;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      position = { x: saved.x, y: saved.y };
    }
  } catch {
    // Corrupt or unavailable storage keeps the default bottom-right position.
  }
  node.style.right = 'auto';
  node.style.bottom = 'auto';
  measure();

  function stopDrag(cancel = false) {
    if (!drag) return;
    const previous = drag;
    drag = null;
    if (cancel) move(previous.origin);
    node.classList.remove('dragging');
    if (handle!.hasPointerCapture(previous.pointerId)) {
      handle!.releasePointerCapture(previous.pointerId);
    }
    save();
  }

  function pointerDown(event: PointerEvent) {
    if (drag || event.button !== 0 || !event.isPrimary) return;
    measure();
    drag = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      origin: { ...position },
    };
    handle!.setPointerCapture(event.pointerId);
    handle!.focus({ preventScroll: true });
    node.classList.add('dragging');
    event.preventDefault();
  }

  function pointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move({
      x: drag.origin.x + event.clientX - drag.clientX,
      y: drag.origin.y + event.clientY - drag.clientY,
    });
  }

  function pointerEnd(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) stopDrag();
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      stopDrag(true);
      return;
    }
    if (drag || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 40 : 10;
    const directions: Record<string, Position> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    move({ x: position.x + direction.x, y: position.y + direction.y });
    save();
  }

  const blur = () => stopDrag();
  const observer = new ResizeObserver(measure);
  observer.observe(node);
  window.addEventListener('resize', measure);
  window.addEventListener('blur', blur);
  handle.addEventListener('pointerdown', pointerDown);
  handle.addEventListener('pointermove', pointerMove);
  handle.addEventListener('pointerup', pointerEnd);
  handle.addEventListener('pointercancel', pointerEnd);
  handle.addEventListener('lostpointercapture', pointerEnd);
  handle.addEventListener('keydown', keyDown);

  return {
    destroy() {
      stopDrag();
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('blur', blur);
      handle.removeEventListener('pointerdown', pointerDown);
      handle.removeEventListener('pointermove', pointerMove);
      handle.removeEventListener('pointerup', pointerEnd);
      handle.removeEventListener('pointercancel', pointerEnd);
      handle.removeEventListener('lostpointercapture', pointerEnd);
      handle.removeEventListener('keydown', keyDown);
    },
  };
}
