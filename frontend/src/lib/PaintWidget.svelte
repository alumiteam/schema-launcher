<script lang="ts">
  import { onMount } from 'svelte';
  import { Download, Pipette, Trash2 } from './icons';
  import Undo from '@lucide/svelte/icons/undo-2';
  import type { Translator } from './i18n';

  let { t }: { t: Translator } = $props();
  const storageKey = 'schema-paint-canvas';
  const maxHeight = 2400;
  let stage: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  let color = $state('#253344');
  const inks = ['#253344', '#437660', '#356daf', '#bc5546'];
  let width = $state(6);
  let ready = $state(false);
  let saveError = $state(false);
  let previous = $state.raw<ImageData>();
  let pointer: number | null = null;
  let inkHeight = 1;
  let previousInkHeight = 1;

  onMount(() => {
    ctx = canvas.getContext('2d')!;
    fillPaper();
    const observer = new ResizeObserver(fitPaper);
    observer.observe(stage);
    let saved: string | null = null;
    try { saved = localStorage.getItem(storageKey); } catch { saveError = true; }
    let pendingImage: HTMLImageElement | null = null;
    const finishLoading = () => { ready = true; fitPaper(); };
    if (saved?.startsWith('data:image/png;base64,')) {
      const image = new Image();
      pendingImage = image;
      image.onload = () => {
        // Keep the entire sheet when restoring a drawing from an older version.
        inkHeight = canvas.height = Math.min(image.height, maxHeight);
        fillPaper();
        ctx.drawImage(image, 0, 0);
        image.onload = image.onerror = null;
        pendingImage = null;
        finishLoading();
      };
      image.onerror = () => {
        pendingImage = null;
        saveError = true;
        finishLoading();
      };
      image.src = saved;
    } else finishLoading();
    return () => {
      observer.disconnect();
      if (pendingImage) pendingImage.onload = pendingImage.onerror = null;
      previous = undefined;
    };
  });

  function fillPaper() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function fitPaper() {
    if (!ready || pointer !== null || !stage.offsetWidth || !stage.clientHeight) return;
    const fitHeight = Math.floor(stage.clientHeight * canvas.width / stage.offsetWidth);
    const height = Math.min(maxHeight, Math.max(inkHeight, fitHeight));
    if (height === canvas.height) return;
    const drawing = ctx.getImageData(0, 0, canvas.width, Math.min(height, canvas.height, inkHeight));
    canvas.height = height;
    fillPaper();
    ctx.putImageData(drawing, 0, 0);
  }

  function persist() {
    try { localStorage.setItem(storageKey, canvas.toDataURL()); saveError = false; }
    catch { saveError = true; }
  }

  function position(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const y = (event.clientY - rect.top) * canvas.height / rect.height;
    inkHeight = Math.max(inkHeight, Math.min(canvas.height, Math.ceil(y + width / 2 + 1)));
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y };
  }

  function begin(event: PointerEvent) {
    if (!ready || pointer !== null || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    rememberDrawing();
    const { x, y } = position(event);
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function move(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    const { x, y } = position(event);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function finish(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    if (event.type === 'pointerup') move(event);
    pointer = null;
    fitPaper();
    persist();
  }

  function undo() {
    if (!previous || pointer !== null) return;
    inkHeight = previousInkHeight;
    fitPaper();
    fillPaper();
    ctx.putImageData(previous, 0, 0);
    previous = undefined;
    persist();
  }

  function clearAll() {
    if (!ready || pointer !== null) return;
    rememberDrawing();
    inkHeight = 1;
    fillPaper();
    fitPaper();
    try { localStorage.removeItem(storageKey); saveError = false; }
    catch { saveError = true; }
  }

  function rememberDrawing() {
    previousInkHeight = inkHeight;
    previous = ctx.getImageData(0, 0, canvas.width, Math.min(canvas.height, inkHeight));
  }

  function download() {
    const link = document.createElement('a');
    link.href = canvas.toDataURL();
    link.download = 'schema-paint.png';
    link.click();
  }
</script>

<article class="widget paint">
  <div class="paper" bind:this={stage}>
    <canvas bind:this={canvas} width="800" height="1" aria-label={t('paintDescription')}
      onpointerdown={begin} onpointermove={move} onpointerup={finish}
      onpointercancel={finish} onlostpointercapture={finish}></canvas>
  </div>
  <div class="tools">
    <div class="inks" role="group" aria-label={t('paintColor')}>
      {#each inks as ink}
        <button type="button" class="swatch" style:--ink={ink} aria-pressed={color === ink}
          aria-label={`${t('paintColor')} ${ink}`} title={ink} onclick={() => color = ink}></button>
      {/each}
      <label class="picker" title={t('paintColor')}>
        <Pipette size={16} aria-hidden="true" />
        <input type="color" bind:value={color} aria-label={t('paintColor')} />
      </label>
    </div>
    <label class="size">
      <span class="nib" aria-hidden="true" style:--ink={color} style:--diameter={`${width}px`}></span>
      <input type="range" min="1" max="32" bind:value={width}
        style:--range-progress={`calc(${10 - 20 * (width - 1) / 31}px + ${100 * (width - 1) / 31}%)`}
        aria-label={t('paintSize')} title={t('paintSize')} />
      <output>{width} px</output>
    </label>
    <div class="actions">
      <button type="button" disabled={!previous} onclick={undo} title={t('paintUndo')} aria-label={t('paintUndo')}><Undo size={18} /></button>
      <button type="button" class="clear-btn" disabled={!ready} onclick={clearAll} title={t('paintClear')} aria-label={t('paintClear')}><Trash2 size={18} /></button>
      <button type="button" class="export" disabled={!ready} onclick={download} title={t('paintSave')} aria-label={t('paintSave')}><Download size={18} /></button>
    </div>
  </div>
  {#if saveError}<small role="alert">{t('paintStorage')}</small>{/if}
</article>

<style>
  .paint { display: flex; flex-direction: column; gap: 12px; min-width: 0; height: 100%; box-sizing: border-box; container-type: inline-size; }
  .paper { flex: 1 1 0; min-height: 96px; overflow: auto; background: white; border-radius: var(--m3-shape-small); outline: 1px solid var(--m3-outline-variant); outline-offset: -1px; }
  canvas { width: 100%; height: auto; display: block; touch-action: none; cursor: crosshair; }
  .tools { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; padding: 6px; border-radius: var(--m3-shape-medium); background: var(--m3-surface-container); }
  .inks, .actions, .size { display: flex; align-items: center; }
  .actions { margin-inline-start: auto; }
  button, .picker { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: var(--m3-shape-full); background: transparent; color: var(--text-soft); cursor: pointer; }
  .swatch { width: 28px; }
  .swatch::after { content: ''; width: 18px; height: 18px; border-radius: 50%; background: var(--ink); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 28%); }
  .swatch[aria-pressed="true"]::after { outline: 2px solid var(--text); outline-offset: 2px; }
  .picker { position: relative; overflow: hidden; }
  .picker input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .size { flex: 1 1 144px; gap: 8px; min-width: 0; padding-inline: 4px; }
  .nib { display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 50%; background: white; border: 1px solid var(--m3-outline-variant); }
  .nib::after { content: ''; width: var(--diameter); height: var(--diameter); border-radius: 50%; background: var(--ink); }
  .size input { flex: 1; width: 0; min-width: 24px; }
  output { min-width: 4ch; text-align: end; font-size: 12px; color: var(--text-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .export { background: var(--m3-primary-container); color: var(--m3-on-primary-container); }
  button:disabled { opacity: .38; cursor: default; }
  button:hover:enabled, .picker:hover { background: var(--m3-surface-container-highest); }
  .clear-btn:hover:enabled { color: var(--danger); }
  button:focus-visible, .picker:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }
  @container (max-width: 460px) {
    .size { order: 1; flex-basis: 100%; }
  }
  @container (max-width: 275px) {
    .swatch { width: 24px; }
    button, .picker { width: 32px; }
    .tools { column-gap: 2px; }
  }
</style>
