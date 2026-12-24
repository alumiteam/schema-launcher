<script lang="ts">
  import { onMount } from 'svelte';
  import type { PerformanceMode } from './performance';
  import {
    MAX_SNOW_STEP,
    SNOW_CRYSTAL,
    createSnowField,
    resizeSnowField,
    snowFlakeCount,
    snowFlakeX,
    snowFrameInterval,
    stepSnowField,
    type SnowField,
  } from './snow';

  let {
    dark = false,
    paused = false,
    performanceMode = 'balanced',
  }: {
    dark?: boolean;
    paused?: boolean;
    performanceMode?: PerformanceMode;
  } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let hidden = $state(false);
  let reducedMotion = $state(false);
  const animating = $derived(!paused && !hidden);

  // The simulation lives outside the effect so pausing and resuming keep every flake in place.
  let field: SnowField = createSnowField(0, 0, 0);
  let clock = 0;

  onMount(() => {
    const visibility = () => (hidden = document.hidden);
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const motion = () => (reducedMotion = !!query?.matches);
    visibility();
    motion();
    document.addEventListener('visibilitychange', visibility);
    query?.addEventListener?.('change', motion);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      query?.removeEventListener?.('change', motion);
    };
  });

  /**
   * Pre-rendered flakes: a soft dot and a six-armed crystal. White snow vanishes on pale
   * surfaces, so light themes get a frosty blue body instead.
   */
  function createSprites(onDark: boolean): [HTMLCanvasElement, HTMLCanvasElement] {
    const make = (size: number) => {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = size;
      return sprite;
    };
    const dot = make(32);
    const dotContext = dot.getContext('2d');
    if (dotContext) {
      const gradient = dotContext.createRadialGradient(16, 16, 0, 16, 16, 16);
      if (onDark) {
        gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
        gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.92)');
        gradient.addColorStop(0.75, 'rgba(206, 226, 255, 0.42)');
        gradient.addColorStop(1, 'rgba(206, 226, 255, 0)');
      } else {
        gradient.addColorStop(0, 'rgba(238, 246, 255, 1)');
        gradient.addColorStop(0.4, 'rgba(188, 212, 246, 0.95)');
        gradient.addColorStop(0.72, 'rgba(140, 176, 230, 0.5)');
        gradient.addColorStop(1, 'rgba(140, 176, 230, 0)');
      }
      dotContext.fillStyle = gradient;
      dotContext.fillRect(0, 0, 32, 32);
    }

    const crystal = make(64);
    const context = crystal.getContext('2d');
    if (context) {
      context.translate(32, 32);
      context.lineCap = 'round';
      context.lineWidth = 3.4;
      if (onDark) {
        context.strokeStyle = 'rgba(255, 255, 255, 0.98)';
        context.shadowColor = 'rgba(190, 216, 255, 0.9)';
        context.shadowBlur = 6;
      } else {
        context.strokeStyle = 'rgba(112, 156, 218, 0.95)';
        context.shadowColor = 'rgba(255, 255, 255, 0.9)';
        context.shadowBlur = 2;
      }
      for (let arm = 0; arm < 6; arm++) {
        context.save();
        context.rotate((arm * Math.PI) / 3);
        context.beginPath();
        context.moveTo(0, 0);
        context.lineTo(0, -25);
        for (const [at, length] of [[-12, 9], [-19, 5.5]] as const) {
          context.moveTo(0, at);
          context.lineTo(-length * 0.7, at - length * 0.7);
          context.moveTo(0, at);
          context.lineTo(length * 0.7, at - length * 0.7);
        }
        context.stroke();
        context.restore();
      }
    }
    return [dot, crystal];
  }

  $effect(() => {
    const element = canvas;
    if (!element || reducedMotion) return;
    const context = element.getContext('2d');
    if (!context) return;
    const mode = performanceMode;
    const [dotSprite, crystalSprite] = createSprites(dark);
    const scale = Math.min(window.devicePixelRatio || 1, mode === 'economy' ? 1 : 1.5);
    const interval = snowFrameInterval(mode);
    const play = animating;
    let frame = 0;
    let last = 0;

    function draw() {
      if (!context) return;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, field.width, field.height);
      for (let index = 0; index < field.count; index++) {
        const radius = field.radius[index];
        const x = snowFlakeX(field, index, clock);
        const y = field.y[index];
        context.globalAlpha = field.alpha[index];
        if (field.kind[index] === SNOW_CRYSTAL) {
          const cos = Math.cos(field.angle[index]) * scale;
          const sin = Math.sin(field.angle[index]) * scale;
          context.setTransform(cos, sin, -sin, cos, x * scale, y * scale);
          context.drawImage(crystalSprite, -radius, -radius, radius * 2, radius * 2);
          context.setTransform(scale, 0, 0, scale, 0, 0);
        } else {
          context.drawImage(dotSprite, x - radius, y - radius, radius * 2, radius * 2);
        }
      }
      context.globalAlpha = 1;
    }

    function resize() {
      const width = element!.clientWidth;
      const height = element!.clientHeight;
      if (!width || !height) return;
      element!.width = Math.round(width * scale);
      element!.height = Math.round(height * scale);
      field = resizeSnowField(field, width, height, snowFlakeCount(width, height, mode));
      draw();
    }

    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (last && now - last < interval - 2) return;
      const elapsed = last ? (now - last) / 1000 : 0;
      last = now;
      clock += Math.min(elapsed, MAX_SNOW_STEP);
      stepSnowField(field, elapsed, clock);
      draw();
    }

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    if (play) frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });
</script>

{#if !reducedMotion}
  <canvas class="snow-overlay" bind:this={canvas} aria-hidden="true"></canvas>
{/if}

<style>
  .snow-overlay {
    position: fixed;
    inset: 0;
    z-index: 3;
    width: 100%;
    height: 100%;
    pointer-events: none;
    animation: snow-in 1.4s ease-out both;
  }
  @keyframes snow-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
