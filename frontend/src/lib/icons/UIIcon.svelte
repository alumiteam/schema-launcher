<script lang="ts">
  import type { IconProps } from './index';
  import { UI_ICONS, type UIIconName } from './ui-icons';

  let {
    name,
    size = 24,
    width = size,
    height = size,
    color = 'currentColor',
    strokeWidth = 2,
    title,
    children,
    ...attributes
  }: IconProps & { name: UIIconName } = $props();
  const labelled = $derived(
    Boolean(
      attributes['aria-label'] ||
      attributes['aria-labelledby'] ||
      title ||
      children
    )
  );
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  data-ui-icon={name}
  {width}
  {height}
  {color}
  fill="none"
  stroke={color}
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  role={labelled ? 'img' : undefined}
  aria-hidden={labelled ? undefined : true}
  focusable="false"
  {...attributes}
>
  {#if title}<title>{title}</title>{/if}
  {#each UI_ICONS[name] as [tag, props]}
    <svelte:element this={tag} {...props} />
  {/each}
  {@render children?.()}
</svg>
