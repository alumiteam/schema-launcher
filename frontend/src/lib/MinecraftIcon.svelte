<script lang="ts">
  import { BLOCK_ICONS } from './block-icons';
  import { MINECRAFT_ITEMS } from './minecraft-assets';

  let { id, size = 32 }: { id: string; size?: number } = $props();

  const iconIds: Record<string, string> = {
    grass_block: 'grass',
    crafting_table: 'craft',
    oak_log: 'oak',
    oak_planks: 'planks',
    emerald_ore: 'emerald',
    gold_ore: 'gold',
    gold_ingot: 'gold',
    diamond_ore: 'diamond',
    redstone_ore: 'redstone',
    end_stone: 'endstone',
  };
  const icon = $derived(BLOCK_ICONS.find(({ id: key }) => key === (iconIds[id] ?? id)));
  const label = $derived((MINECRAFT_ITEMS[id]?.name ?? id)
    .split(' ')
    .slice(0, 3)
    .map((word) => word.length > 1 ? word[0] : word)
    .join(''));
</script>

{#if icon}
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    {@html icon.path}
  </svg>
{:else}
  <span class="material-mark" style:--mark-size={size + 'px'} aria-hidden="true">{label}</span>
{/if}

<style>
  svg, .material-mark { flex: none; }
  .material-mark {
    display: inline-grid;
    place-items: center;
    width: var(--mark-size);
    height: var(--mark-size);
    border-radius: 6px;
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--text);
    font-size: calc(var(--mark-size) * .44);
    font-weight: 600;
    line-height: 1;
  }
</style>
