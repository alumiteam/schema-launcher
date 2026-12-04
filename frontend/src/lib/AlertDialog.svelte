<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Info, TriangleAlert, X } from './icons';

  let {
    open,
    title,
    message,
    confirmLabel,
    cancelLabel,
    closeLabel,
    tone = 'danger',
    onconfirm,
    oncancel,
  }: {
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
    closeLabel?: string;
    tone?: 'warning' | 'danger' | 'info';
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let confirmButton = $state<HTMLButtonElement>();
  let trigger: HTMLElement | undefined;
  let backdropPressed = false;

  function restoreFocus() {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = undefined;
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

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      trigger =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : undefined;
      dialog.showModal();
      (tone === 'danger' && cancelLabel ? cancelButton : confirmButton)?.focus({
        preventScroll: true,
      });
    } else if (!open && dialog.open) {
      dialog.close();
      restoreFocus();
    }
  });

  onDestroy(() => {
    if (dialog?.open) dialog.close();
    restoreFocus();
  });
</script>

<dialog
  bind:this={dialog}
  class="alert-dialog"
  class:danger={tone === 'danger'}
  class:warning={tone === 'warning'}
  role="alertdialog"
  aria-modal="true"
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-message`}
  oncancel={(event) => {
    event.preventDefault();
    oncancel();
  }}
  onpointerdown={(event) => {
    backdropPressed = outsideDialog(event);
  }}
  onclick={(event) => {
    if (backdropPressed && outsideDialog(event)) oncancel();
    backdropPressed = false;
  }}
>
  <div class="alert-heading">
    <span class="alert-symbol" aria-hidden="true">
      {#if tone === 'info'}<Info size={22} />{:else}<TriangleAlert
          size={22}
        />{/if}
    </span>
    <h2 id={`${id}-title`}>{title}</h2>
    <button
      type="button"
      class="alert-close"
      aria-label={closeLabel ?? cancelLabel ?? confirmLabel}
      onclick={oncancel}><X size={18} /></button
    >
  </div>
  <p id={`${id}-message`} class="alert-message">{message}</p>
  <div class="alert-actions">
    {#if cancelLabel}
      <button
        bind:this={cancelButton}
        type="button"
        class="alert-cancel"
        onclick={oncancel}>{cancelLabel}</button
      >
    {/if}
    <button
      bind:this={confirmButton}
      type="button"
      class="alert-confirm"
      onclick={onconfirm}>{confirmLabel}</button
    >
  </div>
</dialog>

<style>
  .alert-dialog {
    width: min(440px, calc(100vw - 32px));
    max-width: none;
    max-height: calc(100dvh - 32px);
    padding: 0;
    overflow: auto;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: var(--m3-shape-xl, 28px);
    background: var(--surface-floating);
    color: var(--text);
    box-shadow: 0 20px 80px rgba(var(--shadow), 0.28);
  }

  .alert-dialog::backdrop {
    background: rgba(var(--overlay), 0.5);
    backdrop-filter: var(--overlay-filter, blur(8px));
  }

  .alert-heading {
    display: flex;
    align-items: center;
    gap: 13px;
    padding: 24px 22px 0;
  }

  .alert-symbol {
    display: grid;
    place-items: center;
    flex: 0 0 42px;
    height: 42px;
    border: 1px solid var(--accent-border);
    border-radius: var(--m3-shape-medium, 14px);
    background: var(--accent-light);
    color: var(--accent-dark);
  }

  .danger .alert-symbol,
  .warning .alert-symbol {
    background: var(--danger-surface);
    border-color: var(--danger-border);
    color: var(--danger);
  }

  .alert-heading h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 17px;
    line-height: 1.4;
    letter-spacing: -0.3px;
    overflow-wrap: anywhere;
  }

  .alert-close {
    display: grid;
    place-items: center;
    flex: 0 0 32px;
    height: 32px;
    padding: 0;
    border-radius: var(--m3-shape-full, 9999px);
    color: var(--muted);
  }

  .alert-close:hover {
    color: var(--text);
    background: var(--surface-floating-soft);
  }

  .alert-message {
    margin: 16px 22px 24px;
    color: var(--text-soft);
    font-size: 12px;
    line-height: 1.7;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .alert-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 10px;
    padding: 16px 22px;
    border-top: 1px solid var(--border-soft);
    background: var(--surface-floating-soft);
  }

  .alert-actions button {
    min-width: 0;
    max-width: 100%;
    min-height: 38px;
    padding: 9px 20px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: var(--m3-shape-full, 9999px);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.5;
    white-space: normal;
    overflow-wrap: anywhere;
    transition: background-color var(--motion-fast) var(--motion-ease), transform var(--motion-fast) var(--motion-ease-out);
  }

  .alert-cancel {
    color: var(--text-soft);
    background: var(--surface-floating);
  }

  .alert-cancel:hover {
    color: var(--text);
    border-color: var(--accent-border);
    background: var(--surface-floating-soft);
  }

  .alert-actions button.alert-confirm {
    color: var(--accent-contrast, #fff);
    background: var(--accent);
    border-color: transparent;
    box-shadow: 0 2px 8px color-mix(in srgb, var(--accent) 30%, transparent);
  }

  .alert-actions button.alert-confirm:hover {
    background: var(--accent-hover, var(--accent-dark));
  }

  .danger .alert-actions button.alert-confirm {
    color: #fff;
    background: var(--danger);
    border-color: transparent;
    box-shadow: 0 2px 8px rgba(224, 108, 117, 0.3);
  }

  .danger .alert-actions button.alert-confirm:hover {
    background: color-mix(in srgb, var(--danger) 85%, black);
  }

  button:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 3px;
  }

  @media (max-width: 420px) {
    .alert-heading {
      padding: 20px 17px 0;
      gap: 10px;
    }

    .alert-message {
      margin-right: 17px;
      margin-left: 17px;
    }

    .alert-actions {
      padding-right: 17px;
      padding-left: 17px;
    }

    .alert-actions button {
      flex: 1;
    }
  }
</style>
