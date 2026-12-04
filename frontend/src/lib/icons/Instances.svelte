<script lang="ts">
  import UIIcon from './UIIcon.svelte';
  import type { IconProps } from './index';
  let props: IconProps = $props();
</script>

<UIIcon {...props} name="instances" />
