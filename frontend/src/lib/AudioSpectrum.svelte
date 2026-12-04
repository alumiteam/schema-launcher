<script lang="ts">
  import { untrack } from 'svelte';
  import { createSceneScheduler } from './sceneLifecycle';

  let {
    bands,
    paused = false,
    animate = true,
    mode = 'bars',
  }: {
    bands: readonly number[];
    paused?: boolean;
    animate?: boolean;
    mode?: 'bars' | 'wave' | 'mirror';
  } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let update:
    | ((
        values: ArrayLike<number>,
        stopped: boolean,
        motion: boolean,
        style: 'bars' | 'wave' | 'mirror'
      ) => void)
    | undefined;

  $effect(() => {
    const node = canvas;
    if (!node) return;
    const context = node.getContext('2d');
    if (!context) return;
    const count = 32;
    const shown = new Float32Array(count);
    const target = new Float32Array(count);
    const peaks = new Float32Array(count);
    let smooth = true;
    let activeMode: 'bars' | 'wave' | 'mirror' = untrack(() => mode);
    let width = 0,
      height = 0,
      stopped = true;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    function getColors() {
      const computed = getComputedStyle(node!);
      const accent = computed.getPropertyValue('--accent').trim() || '#b55342';
      const accentHover =
        computed.getPropertyValue('--accent-hover').trim() || '#c76856';
      const channels =
        computed.getPropertyValue('--accent-rgb').trim() || '181, 83, 66';
      const track =
        computed.getPropertyValue('--m3-outline-variant').trim() ||
        `rgba(${channels}, 0.2)`;
      return {
        accent,
        accentHover,
        track,
        soft: `rgba(${channels}, 0.72)`,
        waveFill: `rgba(${channels}, 0.24)`,
        waveFade: `rgba(${channels}, 0.02)`,
      };
    }
    let colors = getColors();
    let barGradient: CanvasGradient;
    let waveGradient: CanvasGradient;
    let mirrorGradient: CanvasGradient;

    function refreshPalette() {
      colors = getColors();
      barGradient = context!.createLinearGradient(0, 0, 0, height || 1);
      barGradient.addColorStop(0, colors.accentHover);
      barGradient.addColorStop(0.65, colors.accent);
      barGradient.addColorStop(1, colors.soft);
      waveGradient = context!.createLinearGradient(0, 0, 0, height || 1);
      waveGradient.addColorStop(0, colors.waveFill);
      waveGradient.addColorStop(1, colors.waveFade);
      mirrorGradient = context!.createLinearGradient(0, 0, 0, height || 1);
      mirrorGradient.addColorStop(0, colors.soft);
      mirrorGradient.addColorStop(0.5, colors.accent);
      mirrorGradient.addColorStop(1, colors.soft);
    }

    function paint() {
      if (width <= 0 || height <= 0) return;
      context!.clearRect(0, 0, width, height);
      const { accent, track } = colors;
      let hasEnergy = false;
      for (let i = 0; i < count; i++) {
        if (shown[i] > 0.008 || peaks[i] > 0.01) {
          hasEnergy = true;
          break;
        }
      }

      if (activeMode === 'wave') {
        context!.save();
        const step = width / (count - 1);
        const baseLine = height - 4;
        if (!hasEnergy) {
          context!.beginPath();
          context!.moveTo(0, height / 2);
          context!.lineTo(width, height / 2);
          context!.strokeStyle = track;
          context!.lineWidth = 2;
          context!.lineCap = 'round';
          context!.stroke();
          context!.restore();
          return;
        }
        const yAt = (i: number) =>
          baseLine - Math.max(0, shown[i] * (height - 10));

        context!.beginPath();
        context!.moveTo(0, baseLine);
        context!.lineTo(0, yAt(0));
        for (let i = 1; i < count; i++) {
          const prevX = (i - 1) * step;
          const prevY = yAt(i - 1);
          const x = i * step;
          const y = yAt(i);
          context!.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
        }
        context!.lineTo(width, yAt(count - 1));
        context!.lineTo(width, baseLine);
        context!.closePath();

        context!.fillStyle = waveGradient;
        context!.fill();

        context!.beginPath();
        context!.moveTo(0, yAt(0));
        for (let i = 1; i < count; i++) {
          const prevX = (i - 1) * step;
          const prevY = yAt(i - 1);
          const x = i * step;
          const y = yAt(i);
          context!.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2);
        }
        context!.lineTo(width, yAt(count - 1));
        context!.strokeStyle = accent;
        context!.lineWidth = 2.5;
        context!.lineCap = 'round';
        context!.stroke();
        context!.restore();
        return;
      }

      if (activeMode === 'mirror') {
        context!.save();
        const gap = 3;
        const barWidth = Math.max(2, (width - gap * (count - 1)) / count);
        const midY = height / 2;

        for (let i = 0; i < count; i++) {
          const active = shown[i] > 0.008;
          const halfHeight = active
            ? Math.max(2, (shown[i] * (midY - 3)) / 1.05)
            : 1;
          const x = i * (barWidth + gap);
          const top = midY - halfHeight;
          const h = halfHeight * 2;
          const r = Math.min(barWidth / 2, 4);

          context!.fillStyle = active ? mirrorGradient : track;
          context!.globalAlpha = active ? 0.94 : 0.75;
          context!.beginPath();
          if (typeof context!.roundRect === 'function') {
            context!.roundRect(x, top, barWidth, h, r);
          } else {
            context!.rect(x, top, barWidth, h);
          }
          context!.fill();
        }
        context!.restore();
        return;
      }

      // Default: Material 3 Equalizer Bars with subtle slot tracks and peak caps
      context!.save();
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (count - 1)) / count);

      for (let i = 0; i < count; i++) {
        const x = i * (barWidth + gap);
        const r = Math.min(barWidth / 2, 4);
        const active = shown[i] > 0.008;

        // Quiet background slot / baseline
        context!.fillStyle = track;
        context!.globalAlpha = hasEnergy ? 0.32 : 0.75;
        context!.beginPath();
        const slotY = hasEnergy ? 2 : height - 2;
        const slotH = hasEnergy ? height - 4 : 2;
        if (typeof context!.roundRect === 'function') {
          context!.roundRect(x, slotY, barWidth, slotH, r);
        } else {
          context!.rect(x, slotY, barWidth, slotH);
        }
        context!.fill();

        if (active) {
          const barHeight = Math.max(4, shown[i] * (height - 4));
          const y = height - barHeight;
          context!.fillStyle = barGradient;
          context!.globalAlpha = 0.96;
          context!.beginPath();
          if (typeof context!.roundRect === 'function') {
            context!.roundRect(x, y, barWidth, barHeight, r);
          } else {
            context!.rect(x, y, barWidth, barHeight);
          }
          context!.fill();
        }

        // Peak cap
        if (peaks[i] > shown[i] + 0.02 && peaks[i] > 0.05) {
          const peakY = height - Math.min(height - 2, peaks[i] * (height - 4));
          context!.fillStyle = accent;
          context!.globalAlpha = 0.9;
          context!.beginPath();
          if (typeof context!.roundRect === 'function') {
            context!.roundRect(x, peakY, barWidth, 2, 1);
          } else {
            context!.fillRect(x, peakY, barWidth, 2);
          }
          context!.fill();
        }
      }
      context!.restore();
    }

    const scheduler = createSceneScheduler({
      fps: 30,
      continuous: false,
      idleMs: 2400,
      canAnimate: () =>
        !stopped && smooth && !document.hidden && !reduced.matches,
      onFrame: (_time, elapsed) => {
        const blend = 1 - Math.exp(-elapsed / 45);
        const peakDrop = (elapsed / 1000) * 0.45;

        for (let i = 0; i < count; i++) {
          shown[i] += (target[i] - shown[i]) * blend;
          if (shown[i] > peaks[i]) {
            peaks[i] = shown[i];
          } else {
            peaks[i] = Math.max(shown[i], peaks[i] - peakDrop);
          }
        }
        paint();
      },
    });

    function resize() {
      width = node!.clientWidth;
      height = node!.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2.0);
      node!.width = Math.max(1, Math.round(width * ratio));
      node!.height = Math.max(1, Math.round(height * ratio));
      context!.setTransform(ratio, 0, 0, ratio, 0, 0);
      refreshPalette();
      paint();
    }

    const accept = (
      values: ArrayLike<number>,
      halt: boolean,
      motion: boolean,
      style: 'bars' | 'wave' | 'mirror'
    ) => {
      const modeChanged = activeMode !== style;
      activeMode = style;
      stopped = halt;
      smooth = motion;
      let moving = false;
      for (let i = 0; i < count; i++) {
        const value =
          !halt && Number.isFinite(values[i])
            ? Math.max(0, Math.min(1, values[i]))
            : 0;
        target[i] = value;
        moving ||= value > 0.001 || shown[i] > 0.001 || peaks[i] > 0.001;
      }
      if (halt || !smooth || reduced.matches || !moving) {
        shown.set(target);
        peaks.set(target);
        scheduler.sync();
        paint();
      } else {
        if (modeChanged) paint();
        scheduler.activity();
      }
    };

    update = accept;
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    let paletteRaf = 0;
    const theme = new MutationObserver(() => {
      if (paletteRaf) return;
      paletteRaf = requestAnimationFrame(() => {
        paletteRaf = 0;
        refreshPalette();
        paint();
      });
    });
    theme.observe(node.closest('.app-shell') ?? document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'data-theme', 'data-accent'],
    });
    const motion = () => accept(target, stopped, smooth, activeMode);
    reduced.addEventListener('change', motion);
    resize();
    untrack(() => accept(bands, paused, animate, mode));

    return () => {
      if (paletteRaf) cancelAnimationFrame(paletteRaf);
      observer.disconnect();
      theme.disconnect();
      scheduler.dispose();
      reduced.removeEventListener('change', motion);
      if (update === accept) update = undefined;
    };
  });

  $effect(() => {
    const values = bands,
      stopped = paused,
      motion = animate,
      style = mode;
    update?.(values, stopped, motion, style);
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas {
    contain: layout style paint;
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    color: inherit;
    pointer-events: none;
  }
</style>
