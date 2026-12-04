<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 16 }: Props = $props();
</script>

<!-- Authentic Horizon squircle icon: twin pillars split edge-to-edge by the violet horizon line. -->
<svg
  class="horizon-mark"
  width={size}
  height={size}
  viewBox="0 0 32 32"
  fill="none"
  aria-hidden="true"
>
  <rect width="32" height="32" rx="7.5" fill="#17181d" />
  <path fill="#efeff3" d="M8 6h4.2v8.4H8zM19.8 6H24v8.4h-4.2z" />
  <rect x="0" y="14.4" width="32" height="2.4" fill="#9c8dff" />
  <path
    fill="#ffffff"
    fill-opacity="0.34"
    d="M8 16.8h4.2V25H8zM19.8 16.8H24V25h-4.2z"
  />
  <rect
    x="0.5"
    y="0.5"
    width="31"
    height="31"
    rx="7"
    stroke="#ffffff"
    stroke-opacity="0.08"
  />
</svg>

<style>
  .horizon-mark {
    display: block;
    flex-shrink: 0;
  }
</style>
