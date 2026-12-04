import type { Action } from 'svelte/action';

interface ThemeTransitionOptions {
  variables: string;
  theme: 'light' | 'dark';
  accent: string;
  performanceMode: 'economy' | 'balanced' | 'quality';
  disabled: boolean;
  ready: boolean;
}

/** One pair of snapshots replaces hundreds of individual colour animations. */
export const themeTransition: Action<HTMLElement, ThemeTransitionOptions> = (
  node,
  initial
) => {
  const document = node.ownerDocument;
  const root = document.documentElement;
  const window = document.defaultView!;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let options = { ...initial };
  let active: ViewTransition | undefined;
  let animation: Animation | undefined;
  let destroyed = false;
  let liveInputAt = -Infinity;
  let origin: { x: number; y: number } | HTMLElement | undefined;
  let appliedVariables: string | undefined;
  let appliedTheme: ThemeTransitionOptions['theme'] | undefined;

  function apply() {
    if (destroyed) return;
    if (appliedVariables !== options.variables) {
      node.style.cssText = options.variables;
      appliedVariables = options.variables;
    }
    if (appliedTheme !== options.theme) {
      node.dataset.theme = options.theme;
      appliedTheme = options.theme;
    }
  }

  function clear() {
    if (root.dataset.themeTransition === 'active') {
      delete root.dataset.themeTransition;
    }
    node.classList.remove('theme-transition-snapshot');
  }

  function stop() {
    active?.skipTransition();
    animation?.cancel();
    active = undefined;
    animation = undefined;
    clear();
  }

  function pointerOrigin(event: PointerEvent) {
    origin = { x: event.clientX, y: event.clientY };
  }

  function keyboardOrigin(event: KeyboardEvent) {
    if (!(event.target instanceof window.HTMLElement)) return;
    // Hidden radio inputs use their visible label as the reveal origin.
    // Remember the control without forcing layout on every keystroke.
    origin = event.target.closest('label') ?? event.target;
  }

  function liveInput(event: Event) {
    const target = event.target;
    if (
      target instanceof window.HTMLInputElement &&
      (target.type === 'color' || target.type === 'text')
    ) {
      liveInputAt = window.performance.now();
    }
  }

  function interrupt() {
    if (reducedMotion.matches || document.hidden) {
      stop();
      apply();
    }
  }

  apply();
  node.addEventListener('pointerdown', pointerOrigin, true);
  node.addEventListener('keydown', keyboardOrigin, true);
  node.addEventListener('input', liveInput, true);
  reducedMotion.addEventListener('change', interrupt);
  document.addEventListener('visibilitychange', interrupt);

  return {
    update(next) {
      const previous = options;
      // Copy primitive values: settings drafts themselves are mutable proxies.
      options = { ...next };
      const paletteChanged =
        previous.theme !== next.theme || previous.accent !== next.accent;
      const allowed =
        previous.ready &&
        next.ready &&
        !next.disabled &&
        !reducedMotion.matches &&
        !document.hidden &&
        typeof document.startViewTransition === 'function';

      // Rapid clicks and native colour-picker drags always keep the latest
      // choice, without queueing full-window captures or stale callbacks.
      if (
        !allowed ||
        (active && paletteChanged) ||
        window.performance.now() - liveInputAt < 120
      ) {
        stop();
        apply();
        return;
      }
      if (!paletteChanged) {
        if (!active) apply();
        return;
      }

      const themeChanged = previous.theme !== next.theme;
      const fade = next.performanceMode === 'economy';
      const rect =
        !fade && origin instanceof window.HTMLElement
          ? origin.getBoundingClientRect()
          : undefined;
      const point =
        origin instanceof window.HTMLElement
          ? rect && {
              x: rect.left + rect.width / 2,
              y: rect.top + rect.height / 2,
            }
          : origin;
      const x = Math.max(
        0,
        Math.min(window.innerWidth, point?.x ?? window.innerWidth / 2)
      );
      const y = Math.max(
        0,
        Math.min(window.innerHeight, point?.y ?? window.innerHeight / 2)
      );
      const radius = Math.ceil(
        Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y)
        )
      );

      node.classList.add('theme-transition-snapshot');
      root.dataset.themeTransition = 'active';
      try {
        // Only the palette is deferred; form values, focus and draft saving
        // continue to use the current Svelte state throughout the effect.
        const transition = document.startViewTransition(apply);
        active = transition;
        void transition.ready
          .then(() => {
            if (active !== transition || destroyed) return;
            animation = root.animate(
              fade
                ? [{ opacity: 0 }, { opacity: 1 }]
                : [
                    { clipPath: `circle(0px at ${x}px ${y}px)` },
                    { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
                  ],
              {
                duration: fade ? 140 : themeChanged ? 360 : 340,
                easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
                pseudoElement: '::view-transition-new(root)',
                fill: 'both',
              }
            );
          })
          .catch(() => {
            // Hidden windows and unsupported snapshot animation may skip ready.
            if (active === transition) {
              stop();
              apply();
            }
          });
        void transition.finished
          .then(() => {
            if (active !== transition) return;
            animation?.cancel();
            animation = undefined;
            active = undefined;
            clear();
            apply();
          })
          .catch(() => {
            if (active === transition) {
              stop();
              apply();
            }
          });
      } catch {
        stop();
        apply();
      }
    },
    destroy() {
      destroyed = true;
      stop();
      node.removeEventListener('pointerdown', pointerOrigin, true);
      node.removeEventListener('keydown', keyboardOrigin, true);
      node.removeEventListener('input', liveInput, true);
      reducedMotion.removeEventListener('change', interrupt);
      document.removeEventListener('visibilitychange', interrupt);
    },
  };
};
