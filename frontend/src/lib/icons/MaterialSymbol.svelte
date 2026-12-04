<script lang="ts">
  import { materialSymbols, type MaterialSymbolName } from './material-symbols';

  let { name, size = 24 }: { name: MaterialSymbolName; size?: number } = $props();
</script>

<svg viewBox="0 -960 960 960" width={size} height={size} fill="currentColor"
  aria-hidden="true" focusable="false" data-material-symbol={name}>
  <path d={materialSymbols[name]} />
</svg>
