<script lang="ts">
  import offlineArt from '../assets/catalog-offline.png';
  import { RotateCcw } from './icons';
  import { catalogConnectionText } from './catalog-connection.i18n';
  import type { Locale } from './i18n';

  let {
    locale = 'en',
    onretry,
    busy = false,
    compact = false,
  }: {
    locale?: Locale;
    onretry: () => void;
    busy?: boolean;
    compact?: boolean;
  } = $props();

  const uid = $props.id();
  const text = $derived(catalogConnectionText[locale]);
  let offline = $state(
    typeof navigator !== 'undefined' && navigator.onLine === false
  );
</script>

<svelte:window
  ononline={() => (offline = false)}
  onoffline={() => (offline = true)}
/>

<section
  class="connection-error"
  class:compact
  role="alert"
  aria-labelledby={`${uid}-title`}
>
  <div class="connection-layout">
    <img
      class="connection-art"
      src={offlineArt}
      alt=""
      width="512"
      height="512"
      draggable="false"
    />
    <div class="connection-copy">
      <span class="connection-eyebrow">{text.eyebrow}</span>
      <h3 id={`${uid}-title`}>
        {offline ? text.offlineTitle : text.unavailableTitle}
      </h3>
      <p>{offline ? text.offlineBody : text.unavailableBody}</p>
      <button
        type="button"
        class="primary-button"
        onclick={onretry}
        disabled={busy}
      >
        <RotateCcw size={15} aria-hidden="true" />{text.retry}
      </button>
      {#if !compact}<small>{text.hint}</small>{/if}
    </div>
  </div>
</section>

<style>
  .connection-error {
    container-type: inline-size;
    padding: 24px;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--m3-surface-container-low, var(--surface-soft));
    color: var(--text);
  }
  .connection-layout {
    display: grid;
    grid-template-columns: minmax(140px, 220px) minmax(0, 1fr);
    align-items: center;
    gap: 26px;
    min-height: 258px;
  }
  .connection-art {
    display: block;
    width: 100%;
    max-width: 220px;
    margin: auto;
    height: auto;
    user-select: none;
  }
  :global([data-theme='dark']) .connection-art {
    filter: invert(1);
  }
  .connection-eyebrow {
    display: block;
    margin-bottom: 10px;
    color: var(--accent-dark);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.01em;
  }
  h3 {
    max-width: 360px;
    font-size: 24px;
    line-height: 1.25;
    font-weight: 600;
    letter-spacing: -0.65px;
    text-wrap: balance;
  }
  p {
    max-width: 380px;
    margin: 12px 0 18px;
    color: var(--text-soft);
    font-size: 12px;
    line-height: 1.8;
  }
  .primary-button {
    max-width: 100%;
    min-height: 38px;
    white-space: normal;
  }
  small {
    display: block;
    margin-top: 13px;
    color: var(--muted);
    font-size: 10px;
    line-height: 1.7;
  }
  .compact {
    padding: 16px;
    border-radius: 12px;
  }
  .compact .connection-layout {
    grid-template-columns: 88px minmax(0, 1fr);
    min-height: 0;
    gap: 15px;
  }
  .compact .connection-eyebrow {
    display: none;
  }
  .compact h3 {
    font-size: 16px;
    letter-spacing: -0.3px;
  }
  .compact p {
    margin: 8px 0 12px;
    font-size: 11px;
    line-height: 1.6;
  }
  .compact .primary-button {
    min-height: 32px;
    padding: 7px 10px;
    font-size: 11px;
  }
  @container (max-width: 520px) {
    .connection-layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
      text-align: center;
    }
    .connection-art {
      max-width: 180px;
    }
    h3,
    p {
      margin-left: auto;
      margin-right: auto;
    }
    h3 {
      font-size: 21px;
    }
    .compact .connection-layout {
      grid-template-columns: 72px minmax(0, 1fr);
      gap: 12px;
      text-align: left;
    }
  }
  @container (max-width: 280px) {
    .compact .connection-layout {
      grid-template-columns: minmax(0, 1fr);
      text-align: center;
    }
    .compact .connection-art {
      max-width: 100px;
    }
  }
</style>
