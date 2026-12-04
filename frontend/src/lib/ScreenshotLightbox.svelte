<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import {
    ChevronLeft,
    ChevronRight,
    ImageOff,
    LoaderCircle,
    RotateCcw,
    X,
  } from './icons';
  import type { Translator } from './i18n';
  import { visibleImage } from './image-visibility';

  let {
    images,
    initialIndex = 0,
    title,
    t,
    onclose,
  }: {
    images: string[];
    initialIndex?: number;
    title: string;
    t: Translator;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();
  let closeButton = $state<HTMLButtonElement>();
  let retryButton = $state<HTMLButtonElement>();
  let mainImage = $state<HTMLImageElement>();
  let thumbnails = $state<HTMLDivElement>();
  let index = $state(0);
  let retryVersion = $state(0);
  let imageState = $state<'loading' | 'loaded' | 'error'>('loading');
  let trigger: HTMLElement | undefined;
  let closed = false;
  let backdropPressed = false;
  const currentImage = $derived(images[index]);
  const imageLabel = $derived(
    t('screenshotViewerImage', { index: index + 1, count: images.length })
  );

  function restoreFocus() {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = undefined;
  }

  function closeViewer() {
    if (closed) return;
    closed = true;
    dialog?.close();
    restoreFocus();
    onclose();
  }

  function preserveRetryFocus() {
    if (retryButton && document.activeElement === retryButton)
      closeButton?.focus({ preventScroll: true });
  }

  function retryImage() {
    preserveRetryFocus();
    retryVersion++;
  }

  function move(direction: -1 | 1) {
    if (images.length < 2) return;
    preserveRetryFocus();
    index = (index + direction + images.length) % images.length;
  }

  function outsideDialog(event: MouseEvent | PointerEvent) {
    if (!dialog || event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    );
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeViewer();
      return;
    }
    if (
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      event.stopPropagation();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  function finishImage(event: Event, state: 'loaded' | 'error') {
    // A previous screenshot may finish after the user has already navigated.
    if (event.currentTarget === mainImage) imageState = state;
  }

  onMount(() => {
    index = Number.isFinite(initialIndex)
      ? Math.min(
          Math.max(0, Math.trunc(initialIndex)),
          Math.max(0, images.length - 1)
        )
      : 0;
    trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    dialog?.showModal();
    closeButton?.focus({ preventScroll: true });
  });

  onDestroy(() => {
    closed = true;
    if (dialog?.open) dialog.close();
    restoreFocus();
  });

  $effect(() => {
    if (index >= images.length) index = Math.max(0, images.length - 1);
  });

  $effect(() => {
    currentImage;
    retryVersion;
    imageState = 'loading';
  });

  $effect(() => {
    const activeIndex = index;
    const strip = thumbnails;
    if (!strip) return;
    void tick().then(() => {
      if (!strip.isConnected || index !== activeIndex) return;
      const selected = strip.querySelector<HTMLButtonElement>(
        `[data-thumbnail-index="${activeIndex}"]`
      );
      if (!selected) return;
      const item = selected.getBoundingClientRect();
      const bounds = strip.getBoundingClientRect();
      if (item.left < bounds.left)
        strip.scrollLeft += item.left - bounds.left - 4;
      else if (item.right > bounds.right)
        strip.scrollLeft += item.right - bounds.right + 4;
    });
  });
</script>

<dialog
  bind:this={dialog}
  class="screenshot-lightbox"
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-hint`}
  onkeydown={handleKeydown}
  oncancel={(event) => {
    event.preventDefault();
    event.stopPropagation();
    closeViewer();
  }}
  onclose={closeViewer}
  onmousedown={(event) => {
    // Repeated mouse presses can start a browser selection across changing images.
    // Cancel selection without dropping clicks or changing first-click focus.
    if (event.button === 0 && event.detail > 1) event.preventDefault();
  }}
  onpointerdown={(event) => {
    backdropPressed = outsideDialog(event);
  }}
  onpointercancel={() => {
    backdropPressed = false;
  }}
  onclick={(event) => {
    if (backdropPressed && outsideDialog(event)) closeViewer();
    backdropPressed = false;
  }}
>
  <header class="viewer-header">
    <div class="viewer-heading">
      <p>{t('contentScreenshots')}</p>
      <h2 id={`${id}-title`} {title}>{title || t('contentScreenshots')}</h2>
    </div>
    {#if images.length}
      <span class="viewer-count" aria-live="polite" aria-atomic="true">
        <span class="sr-only">{imageLabel}</span>
        <span aria-hidden="true">{index + 1} / {images.length}</span>
      </span>
    {/if}
    <button
      bind:this={closeButton}
      type="button"
      class="viewer-close"
      aria-label={t('screenshotViewerClose')}
      title={t('screenshotViewerClose')}
      onclick={closeViewer}><X size={20} aria-hidden="true" /></button
    >
  </header>

  <div class="viewer-stage">
    {#if currentImage}
      <div class="image-frame">
        {#key `${currentImage}:${retryVersion}`}
          <img
            bind:this={mainImage}
            class:loaded={imageState === 'loaded'}
            src={currentImage}
            alt={`${title} · ${imageLabel}`}
            draggable="false"
            referrerpolicy="no-referrer"
            onload={(event) => finishImage(event, 'loaded')}
            onerror={(event) => finishImage(event, 'error')}
          />
        {/key}
      </div>
      {#if imageState === 'loading'}
        <div class="image-message" role="status">
          <LoaderCircle size={25} class="loading-spinner" aria-hidden="true" />
          <p>{t('screenshotViewerLoading')}</p>
        </div>
      {:else if imageState === 'error'}
        <div class="image-message" role="alert">
          <span class="error-symbol"
            ><ImageOff size={27} aria-hidden="true" /></span
          >
          <p>{t('screenshotViewerError')}</p>
          <button
            bind:this={retryButton}
            type="button"
            class="retry-button"
            onclick={retryImage}
            ><RotateCcw size={14} aria-hidden="true" />{t(
              'screenshotViewerRetry'
            )}</button
          >
        </div>
      {/if}
    {:else}
      <div class="image-message">
        <ImageOff size={27} aria-hidden="true" />
        <p>{t('screenshotViewerEmpty')}</p>
      </div>
    {/if}

    {#if images.length > 1}
      <button
        type="button"
        class="viewer-nav previous"
        aria-label={t('screenshotViewerPrevious')}
        title={t('screenshotViewerPrevious')}
        onclick={() => move(-1)}
        ><ChevronLeft size={23} aria-hidden="true" /></button
      >
      <button
        type="button"
        class="viewer-nav next"
        aria-label={t('screenshotViewerNext')}
        title={t('screenshotViewerNext')}
        onclick={() => move(1)}
        ><ChevronRight size={23} aria-hidden="true" /></button
      >
    {/if}
  </div>

  <footer class="viewer-footer">
    {#if images.length > 1}
      <div
        bind:this={thumbnails}
        class="viewer-thumbnails"
        aria-label={t('contentScreenshots')}
      >
        {#each images as url, thumbnailIndex}
          <button
            type="button"
            class="viewer-thumbnail"
            class:selected={index === thumbnailIndex}
            aria-label={t('screenshotViewerImage', {
              index: thumbnailIndex + 1,
              count: images.length,
            })}
            aria-pressed={index === thumbnailIndex}
            data-thumbnail-index={thumbnailIndex}
            onclick={() => {
              index = thumbnailIndex;
            }}
            ><img
              use:visibleImage={url}
              alt=""
              loading="lazy"
              draggable="false"
              referrerpolicy="no-referrer"
            /></button
          >
        {/each}
      </div>
    {/if}
    <p id={`${id}-hint`} class="viewer-hint">{t('screenshotViewerHint')}</p>
  </footer>
</dialog>

<style>
  .screenshot-lightbox {
    -webkit-user-select: none;
    user-select: none;
    width: min(1080px, calc(100vw - 40px));
    height: min(760px, calc(100dvh - 40px));
    max-width: none;
    max-height: none;
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: 16px;
    color: var(--text);
    background: var(--surface-floating, var(--surface));
    box-shadow: 0 24px 100px rgba(var(--shadow, 0, 0, 0), 0.4);
  }
  .screenshot-lightbox[open] {
    display: flex;
    flex-direction: column;
  }
  .screenshot-lightbox:modal {
    overscroll-behavior: contain;
  }
  .screenshot-lightbox::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
    background: rgba(var(--overlay, 0, 0, 0), 0.75);
    backdrop-filter: var(--overlay-filter, none);
    -webkit-backdrop-filter: var(--overlay-filter, none);
  }
  .viewer-header {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: 14px;
    padding: 17px 20px;
    border-bottom: 1px solid var(--border);
  }
  .viewer-heading {
    flex: 1;
    min-width: 0;
  }
  .viewer-heading p {
    margin: 0 0 4px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.01em;
  }
  .viewer-heading h2 {
    margin: 0;
    overflow: hidden;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .viewer-count {
    flex-shrink: 0;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 7px;
    color: var(--text-soft);
    background: var(--surface-soft);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .viewer-close,
  .viewer-nav {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 9px;
    color: var(--text-soft);
    background: var(--surface-floating, var(--surface));
    cursor: pointer;
  }
  .viewer-close:hover,
  .viewer-nav:hover {
    border-color: var(--accent-border);
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .viewer-stage {
    position: relative;
    display: grid;
    place-items: center;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--surface-soft);
    background-image: radial-gradient(
      ellipse at center,
      var(--accent-light),
      transparent 75%
    );
  }
  .image-frame {
    position: absolute;
    inset: 20px 64px;
    min-width: 0;
    min-height: 0;
  }
  .image-frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0;
  }
  .image-frame img.loaded {
    opacity: 1;
  }
  .viewer-nav {
    position: absolute;
    top: 50%;
    z-index: 1;
    width: 38px;
    height: 44px;
    transform: translateY(-50%);
    box-shadow: 0 3px 14px rgba(var(--shadow, 0, 0, 0), 0.1);
  }
  .previous {
    left: 14px;
  }
  .next {
    right: 14px;
  }
  .image-message {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    max-width: calc(100% - 128px);
    color: var(--text-soft);
    text-align: center;
  }
  .image-message p {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .error-symbol {
    display: grid;
    place-items: center;
    width: 55px;
    height: 55px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: var(--surface);
  }
  .retry-button {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 12px;
    border: 1px solid var(--accent-border);
    border-radius: 7px;
    color: var(--accent-dark);
    background: var(--accent-light);
    font-size: 11px;
    cursor: pointer;
  }
  .viewer-footer {
    flex-shrink: 0;
    min-width: 0;
    padding: 12px 20px;
    border-top: 1px solid var(--border);
  }
  .viewer-thumbnails {
    display: flex;
    gap: 9px;
    width: 100%;
    overflow-x: auto;
    padding: 3px 2px 7px;
    scrollbar-width: thin;
  }
  .viewer-thumbnail {
    position: relative;
    flex-shrink: 0;
    width: 76px;
    height: 48px;
    padding: 2px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface-soft);
    opacity: 0.65;
    cursor: pointer;
  }
  .viewer-thumbnail.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
    opacity: 1;
  }
  .viewer-thumbnail:hover {
    opacity: 1;
  }
  .viewer-thumbnail img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 4px;
  }
  .viewer-hint {
    margin: 3px 0 0;
    color: var(--muted);
    font-size: 10px;
    line-height: 1.5;
    text-align: center;
  }
  button:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  :global(.loading-spinner) {
    animation: viewer-spin 1s linear infinite;
  }
  @keyframes viewer-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.loading-spinner) {
      animation: none;
    }
  }
  @media (max-width: 600px) {
    .screenshot-lightbox {
      width: calc(100vw - 20px);
      height: calc(100dvh - 20px);
      border-radius: 12px;
    }
    .viewer-header {
      padding: 13px;
      gap: 9px;
    }
    .viewer-heading h2 {
      font-size: 14px;
    }
    .viewer-count {
      padding: 5px 7px;
    }
    .image-frame {
      inset: 12px 44px;
    }
    .viewer-nav {
      width: 30px;
      height: 38px;
    }
    .previous {
      left: 6px;
    }
    .next {
      right: 6px;
    }
    .image-message {
      max-width: calc(100% - 90px);
    }
    .viewer-footer {
      padding: 10px 13px;
    }
  }
</style>
