<script lang="ts">
  import { Check, Plus, Skin, Trash2 } from './icons';
  import { onDestroy } from 'svelte';
  import type { Account, NativeApp } from './native';
  import type { Translator, TranslationKey } from './i18n';
  import AlternativeLogin from './AlternativeLogin.svelte';
  import MicrosoftLogin from './MicrosoftLogin.svelte';
  import SteveAvatar from './SteveAvatar.svelte';
  import AuthProviderIcon from './AuthProviderIcon.svelte';
  import { loadProfileAppearance } from './profile-appearance';

  let {
    accounts,
    activeAccountId,
    native,
    t,
    onchange,
    onskins,
  }: {
    accounts: Account[];
    activeAccountId: string;
    native?: NativeApp;
    t: Translator;
    onchange: (accounts: Account[], activeId: string) => void;
    onskins?: () => void;
  } = $props();
  type Method = Account['type'];
  let method = $state<Method>('microsoft');
  let nickname = $state('');
  let removing = $state(false);
  let signingIn = $state(false);
  const busy = $derived(removing || signingIn);
  let error = $state<TranslationKey | null>(null);
  let alive = true;
  onDestroy(() => {
    alive = false;
  });

  function accountLabel(account: Account) {
    return account.type === 'elyby'
      ? 'Ely.by'
      : t(account.type === 'microsoft' ? 'accountMicrosoft' : 'accountOffline');
  }
  function addSignedAccount(account: Account) {
    const existing = accounts.some((item) => item.id === account.id);
    const next = existing
      ? accounts.map((item) => (item.id === account.id ? account : item))
      : [...accounts, account];
    if (native && account.type !== 'offline') {
      void loadProfileAppearance(native, account.id, true).catch(() => {});
    }
    onchange(next, account.id);
  }
  function addOffline() {
    const name = nickname.trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) {
      error = 'accountNicknameError';
      return;
    }
    const existing = accounts.find(
      (item) =>
        item.type === 'offline' &&
        item.username.toLowerCase() === name.toLowerCase()
    );
    const account: Account = existing ?? {
      id: 'offline:' + crypto.randomUUID().replace(/-/g, ''),
      type: 'offline',
      username: name,
      uuid: '',
    };
    onchange(existing ? accounts : [...accounts, account], account.id);
    nickname = '';
    error = null;
  }
  async function remove(account: Account) {
    if (busy || accounts.length <= 1) return;
    removing = true;
    error = null;
    try {
      if (account.type !== 'offline' && native)
        await native.RemoveAccountCredentials(account.id);
      if (!alive) return;
      const next = accounts.filter((item) => item.id !== account.id);
      if (!next.length) return;
      onchange(
        next,
        activeAccountId === account.id ? next[0].id : activeAccountId
      );
    } catch {
      if (alive) error = 'accountAuthError';
    } finally {
      if (alive) removing = false;
    }
  }
</script>

<div class="modal-body accounts-body">
  <div class="account-list" aria-label={t('accountsTitle')}>
    {#each accounts as account (account.id)}
      <div class="saved-account" class:active={account.id === activeAccountId}>
        <button
          type="button"
          class="account-select"
          disabled={busy}
          onclick={() => onchange(accounts, account.id)}
          aria-pressed={account.id === activeAccountId}
        >
          <span class="account-avatar"
            ><SteveAvatar size={30} {account} {native} /></span
          >
          <span class="account-name"
            ><strong>{account.username}</strong><small
              >{accountLabel(account)}</small
            ></span
          >
          {#if account.id === activeAccountId}<Check
              size={16}
              aria-hidden="true"
            />{/if}
        </button>
        <button
          class="icon-button"
          type="button"
          disabled={busy || accounts.length <= 1}
          aria-label={t('accountRemove', { name: account.username })}
          onclick={() => remove(account)}
          ><Trash2 size={14} aria-hidden="true" /></button
        >
      </div>
    {/each}
  </div>
  <section class="add-account" aria-label={t('accountAddTitle')}>
    <h3>{t('accountAddTitle')}</h3>
    <div class="account-methods" aria-label={t('wizardAccountMethod')}>
      {#each ['microsoft', 'elyby', 'offline'] as item}
        <button
          type="button"
          class:active={method === item}
          aria-pressed={method === item}
          disabled={removing}
          onclick={() => {
            method = item as Method;
            error = null;
          }}
        >
          <AuthProviderIcon provider={item as Method} size={19} />
          {item === 'microsoft'
            ? t('accountMicrosoft')
            : item === 'offline'
              ? t('accountOffline')
              : 'Ely.by'}
        </button>
      {/each}
    </div>
    <div class="login-panel">
      {#key method}
        {#if method === 'microsoft'}
          <MicrosoftLogin
            {native}
            {t}
            bind:busy={signingIn}
            disabled={removing}
            onaccountselected={addSignedAccount}
          />
        {:else if method === 'offline'}
          <p class="help">{t('wizardOfflineDescription')}</p>
          <form
            class="offline-form"
            onsubmit={(event) => {
              event.preventDefault();
              addOffline();
            }}
          >
            <label class="field"
              >{t('accountNickname')}<input
                bind:value={nickname}
                maxlength="16"
                placeholder="Steve"
                autocomplete="off"
                disabled={busy}
              /></label
            >
            <button
              class="secondary-button"
              type="submit"
              disabled={busy || !nickname.trim()}
              ><Plus size={15} aria-hidden="true" />{t(
                'accountAddOffline'
              )}</button
            >
          </form>
          <p class="help offline-hint">{t('wizardOfflineLicense')}</p>
        {:else}
          <AlternativeLogin
            {native}
            {t}
            bind:busy={signingIn}
            onaccountselected={addSignedAccount}
          />
        {/if}
      {/key}
    </div>
  </section>
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
  {#if onskins}<div class="account-actions">
      <button
        type="button"
        class="secondary-button"
        disabled={busy}
        onclick={onskins}
        ><Skin size={15} aria-hidden="true" />{t('skinsTitle')}</button
      >
    </div>{/if}
</div>

<style>
  .accounts-body {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .account-list {
    display: grid;
    gap: 8px;
    margin-bottom: 24px;
  }
  .saved-account {
    display: flex;
    align-items: center;
    padding-right: 12px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    transition: background-color var(--motion-fast);
  }
  .saved-account.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .account-select {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    padding: 12px 16px;
    min-width: 0;
    color: inherit;
  }
  .account-select:disabled {
    opacity: 0.5;
  }
  .account-avatar {
    flex: none;
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--surface) 75%, transparent);
    border: 0;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    overflow: hidden;
  }
  .account-name {
    display: grid;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }
  .account-select strong {
    font-size: 14px;
    font-weight: 550;
    overflow-wrap: anywhere;
  }
  .account-select small,
  .help {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .saved-account.active .account-select small {
    color: inherit;
    opacity: 0.78;
  }
  h3 {
    font-size: 16px;
    font-weight: 550;
    letter-spacing: -0.2px;
    margin: 0 0 12px;
  }
  .add-account {
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
  }
  .account-methods {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 16px;
  }
  .account-methods button {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    padding: 10px 12px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: transparent;
    color: var(--text-soft);
    font-size: 13px;
    font-weight: 500;
    white-space: normal;
  }
  .account-methods button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .login-panel {
    padding: 20px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
  }
  .help {
    margin: 0 0 14px;
  }
  .offline-form .field {
    margin-bottom: 12px;
  }
  .offline-hint {
    margin: 12px 0 0;
  }
  .account-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding-top: 16px;
    margin-top: 20px;
    border-top: 1px solid var(--border-soft);
  }
  .account-actions :global(button) {
    max-width: 100%;
    white-space: normal;
  }
  .error {
    color: var(--danger);
    font-size: 12px;
    line-height: 1.6;
    margin: 14px 0 0;
  }
  @media (max-width: 420px) {
    .account-methods {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .login-panel {
      padding: 16px;
    }
  }
</style>
