<script lang="ts">
  import { sanitizeColor } from './theme';

  let {
    value = $bindable(''),
    label,
    disabled = false,
  }: {
    value: string;
    label: string;
    disabled?: boolean;
  } = $props();
  const color = $derived(sanitizeColor(value));
  const channels = $derived(
    [1, 3, 5].map((offset) =>
      Number.parseInt(color.slice(offset, offset + 2), 16)
    )
  );
  let hexDraft = $state<string>();

  function channelColor(index: number, amount: number) {
    return (
      '#' +
      channels
        .map((channel, position) =>
          (position === index ? amount : channel).toString(16).padStart(2, '0')
        )
        .join('')
    );
  }

  function updateHex(next: string) {
    hexDraft = next;
    if (/^#?[a-f\d]{6}$/i.test(next.trim()))
      value = sanitizeColor('#' + next.trim().replace(/^#/, ''));
  }

  function commitHex() {
    if (hexDraft && /^#?(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(hexDraft.trim()))
      value = sanitizeColor('#' + hexDraft.trim().replace(/^#/, ''));
    hexDraft = undefined;
  }
</script>

<fieldset class="accent-palette" aria-label={label} {disabled}>
  <div class="color-value">
    <span class="color-sample" style:--sample={color} aria-hidden="true"></span>
    <span class="palette-name">{label}</span>
    <label class="hex-field">
      <span>HEX</span>
      <input
        type="text"
        aria-label={`${label} HEX`}
        value={hexDraft ?? color.toUpperCase()}
        maxlength="7"
        spellcheck="false"
        autocomplete="off"
        oninput={(event) => updateHex(event.currentTarget.value)}
        onblur={commitHex}
        onkeydown={(event) => {
          if (event.key === 'Escape') {
            hexDraft = undefined;
            event.currentTarget.value = color.toUpperCase();
            event.preventDefault();
            event.stopPropagation();
          } else if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  </div>
  <div class="channels">
    {#each ['R', 'G', 'B'] as channel, index (channel)}
      <label class="channel">
        <span>{channel}</span>
        <input
          type="range"
          min="0"
          max="255"
          step="1"
          value={channels[index]}
          aria-label={channel}
          style:--range-track={`linear-gradient(to right, ${channelColor(index, 0)}, ${channelColor(index, 255)})`}
          oninput={(event) =>
            (value = channelColor(index, event.currentTarget.valueAsNumber))}
        />
        <output aria-hidden="true">{channels[index]}</output>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .accent-palette {
    display: grid;
    gap: 8px;
    min-width: 0;
    box-sizing: border-box;
    width: 100%;
    margin: 12px 0 0;
    padding: 12px 16px;
    border: 1px solid var(--border);
    border-radius: var(--m3-shape-small, 12px);
    background: var(--surface-soft);
    color: var(--text);
  }
  .color-value {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .color-sample {
    width: 28px;
    height: 28px;
    border: 1px solid var(--border);
    border-radius: 50%;
    background: var(--sample);
  }
  .palette-name { flex: 1; font-size: 14px; font-weight: 500; }
  .hex-field { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
  .hex-field input {
    box-sizing: border-box;
    min-width: 0;
    width: 11ch;
    padding-inline: 8px;
    height: 36px;
    text-align: center;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: 500 14px ui-monospace, monospace;
  }
  .accent-palette input:focus-visible { outline: 2px solid var(--accent-dark); outline-offset: 2px; }
  .channels {
    display: grid;
    gap: 4px;
    padding: 4px 0;
  }
  .channel {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) 4ch;
    align-items: center;
    gap: 8px;
    color: var(--text-soft);
    font:
      12px ui-monospace,
      monospace;
  }
  .channel output {
    text-align: end;
  }
  .channel input[type='range'] {
    --range-fill: transparent;
    height: 28px;
    width: 100%;
    min-width: 0;
    margin: 0;
  }
</style>
