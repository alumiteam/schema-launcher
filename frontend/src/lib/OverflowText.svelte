<script lang="ts">
  import { scrollOverflowText } from './overflow-text';
  let { text, tooltip = true }: { text: string; tooltip?: boolean } = $props();
</script>

<span
  class="overflow-text"
  title={tooltip ? text : undefined}
  use:scrollOverflowText={text}><span>{text}</span></span
>

<style>
  .overflow-text {
    display: block;
    width: 100%;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    white-space: nowrap;
  }
  .overflow-text::-webkit-scrollbar {
    display: none;
  }
  .overflow-text > span {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: inherit;
  }
  .overflow-text:global(.manual-scroll) > span {
    width: max-content;
    max-width: none;
    min-width: 100%;
    overflow: visible;
    text-overflow: clip;
  }
  @keyframes scroll-text {
    0%,
    5% {
      transform: translateX(0);
    }
    95%,
    100% {
      transform: translateX(var(--scroll-distance));
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .overflow-text:global(.scrolling):not(:global(.manual-scroll)):hover > span,
    :global(:focus-visible) .overflow-text:global(.scrolling):not(:global(.manual-scroll)) > span {
      width: max-content;
      max-width: none;
      min-width: 100%;
      overflow: visible;
      text-overflow: clip;
      animation: scroll-text var(--scroll-duration) linear infinite alternate;
    }
  }
</style>
