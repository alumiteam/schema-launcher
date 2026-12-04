<script lang="ts">
  import { BLOCK_ICONS } from './block-icons';
  let { type = 'grass', size = 38 }: { type?: string; size?: number } =
    $props();
  const icon = $derived(
    BLOCK_ICONS.find((icon) => icon.id === type) ?? BLOCK_ICONS[0]
  );
</script>

<svg
  class="block-icon"
  data-instance-symbol={icon.id}
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 48 48"
  aria-hidden="true"
  focusable="false"
>
  {@html icon.path}
</svg>

<style>
  .block-icon {
    display: block;
    flex-shrink: 0;
  }
</style>
