<script lang="ts">
  import { Check } from './icons';
  import type { Translator } from './i18n';
  import type { Account, NativeApp } from './native';
  import {
    canUseSavedWelcomeAccount,
    type WelcomeAccountMode,
  } from './welcome-account';
  import AlternativeLogin from './AlternativeLogin.svelte';
  import MicrosoftLogin from './MicrosoftLogin.svelte';
  import SteveAvatar from './SteveAvatar.svelte';
  import AuthProviderIcon from './AuthProviderIcon.svelte';

  let {
    mode = $bindable<WelcomeAccountMode>('microsoft'),
    nickname = $bindable(''),
    authBusy = $bindable(false),
    account,
    native,
    t,
    disabled = false,
    noDecorativeMotion = false,
    economyMotion = false,
    validate = false,
    onaccountselected,
  }: {
    mode?: WelcomeAccountMode;
    nickname?: string;
    authBusy?: boolean;
    account?: Account;
    native?: NativeApp;
    t: Translator;
    disabled?: boolean;
    noDecorativeMotion?: boolean;
    economyMotion?: boolean;
    validate?: boolean;
    onaccountselected?: (account: Account) => void;
  } = $props();
  type Method = Account['type'];
  let validateNickname = $state(false);
  let methodChanged = $state(false);
  const nicknameValid = $derived(/^[A-Za-z0-9_]{1,16}$/.test(nickname.trim()));
  const savedProfile = $derived(canUseSavedWelcomeAccount(account));
  const method = $derived<Method>(
    mode === 'microsoft'
      ? 'microsoft'
      : mode === 'offline'
        ? 'offline'
        : 'elyby'
  );

  function selectMethod(next: Method) {
    if (next === method) return;
    methodChanged = true;
    if (next === 'microsoft' || next === 'offline') {
      mode = next;
      if (next === 'offline' && !nicknameValid) nickname = 'Player';
    } else {
      mode = savedProfile && account?.type === next ? 'saved' : 'alternative';
    }
  }
  function signedIn(selected: Account) {
    onaccountselected?.(selected);
    mode = selected.type === 'microsoft' ? 'microsoft' : 'saved';
  }
</script>

<div
  class="welcome-account"
  class:static-motion={noDecorativeMotion}
  class:economy-motion={economyMotion}
>
  <div class="profile-options" aria-label={t('wizardAccountMethod')}>
    {#each ['microsoft', 'elyby', 'offline'] as item}
      <button
        type="button"
        class="profile-choice"
        class:active={method === item}
        aria-pressed={method === item}
        {disabled}
        onclick={() => selectMethod(item as Method)}
      >
        <span class="provider-heading">
          <AuthProviderIcon provider={item as Method} size={18} />
          <span
            >{item === 'microsoft'
              ? t('accountMicrosoft')
              : item === 'offline'
                ? t('accountOffline')
                : 'Ely.by'}</span
          >
        </span>
        <small
          >{item === 'microsoft'
            ? t('wizardPrimaryAccount')
            : item === 'offline'
              ? t('wizardBackupAccount')
              : t('alternativeAccountLabel')}</small
        >
      </button>
    {/each}
  </div>
  <div class="account-panel">
    {#key method}
      <div class="account-method" class:method-change={methodChanged}>
        {#if mode === 'microsoft'}
          <MicrosoftLogin
            {native}
            {t}
            {account}
            {disabled}
            bind:busy={authBusy}
            onaccountselected={signedIn}
          />
          {#if validate && account?.type !== 'microsoft'}<p
              class="account-error"
              role="alert"
            >
              {t('wizardMicrosoftRequired')}
            </p>{/if}
        {:else if mode === 'saved' && savedProfile}
          <div class="saved-profile">
            <SteveAvatar size={38} {account} {native} /><span
              ><strong>{account?.username}</strong><small
                >Ely.by · {t('wizardSavedProfile')}</small
              ></span
            ><Check size={17} aria-hidden="true" />
          </div>
          <p class="panel-copy saved-copy">
            {t('gameOwnershipRequired')}
          </p>
          <button
            type="button"
            class="secondary-button"
            {disabled}
            onclick={() => (mode = 'alternative')}
            >{t('accountUseAnother')}</button
          >
        {:else if mode === 'alternative' || mode === 'saved'}
          <AlternativeLogin
            {native}
            {t}
            bind:busy={authBusy}
            onaccountselected={signedIn}
          />
          <p class="panel-hint">{t('gameOwnershipRequired')}</p>
          {#if validate}<p class="account-error" role="alert">
              {t('alternativeSignInRequired')}
            </p>{/if}
        {:else}
          <div class="offline-heading">
            <AuthProviderIcon provider="offline" size={26} /><strong
              >{t('accountOffline')}</strong
            >
          </div>
          <p class="panel-copy">{t('wizardOfflineDescription')}</p>
          <label class="nickname-field" for="welcome-offline-nickname"
            >{t('wizardOfflineNickname')}</label
          >
          <input
            id="welcome-offline-nickname"
            type="text"
            maxlength="16"
            autocomplete="off"
            spellcheck="false"
            bind:value={nickname}
            {disabled}
            onblur={() => (validateNickname = true)}
            aria-invalid={(validate || validateNickname) && !nicknameValid}
            aria-describedby={(validate || validateNickname) && !nicknameValid
              ? 'welcome-account-nickname-error'
              : 'welcome-account-offline-hint'}
          />
          {#if (validate || validateNickname) && !nicknameValid}<p
              id="welcome-account-nickname-error"
              class="account-error"
              role="alert"
            >
              {t('accountNicknameError')}
            </p>{/if}
          <p id="welcome-account-offline-hint" class="panel-hint">
            {t('gameOwnershipRequired')}
          </p>
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .welcome-account {
    min-width: 0;
    container-type: inline-size;
  }
  .profile-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 12px;
  }
  .profile-choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    padding: 12px;
    border-radius: 13px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    text-align: left;
    transition:
      background-color 160ms ease,
      border-color 160ms ease;
  }
  .profile-choice.active {
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .profile-choice:hover:not(:disabled) {
    border-color: var(--accent-border);
  }
  .profile-choice:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .profile-choice span {
    font-size: 11px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .provider-heading {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    max-width: 100%;
    width: 100%;
  }
  .profile-choice small {
    font-size: 10px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .saved-profile,
  .offline-heading {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 15px;
  }
  .saved-profile span {
    flex: 1;
    min-width: 0;
  }
  .saved-profile strong {
    display: block;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .saved-profile small {
    display: block;
    color: var(--muted);
    font-size: 10px;
    margin-top: 4px;
  }
  .saved-profile :global(svg) {
    color: var(--accent-dark);
    flex: none;
  }
  .offline-heading strong {
    font-size: 13px;
  }
  .account-panel {
    padding: 22px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
    min-width: 0;
  }
  .account-method {
    min-width: 0;
  }
  .account-method.method-change {
    animation: account-entry 180ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }
  .economy-motion .account-method.method-change {
    animation: account-fade 120ms ease-out both;
  }
  @keyframes account-entry {
    from {
      opacity: 0.7;
      transform: translateY(5px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @keyframes account-fade {
    from {
      opacity: 0.7;
    }
    to {
      opacity: 1;
    }
  }
  .static-motion .account-method.method-change {
    animation: none;
  }
  .static-motion .profile-choice {
    transition: none;
  }
  .economy-motion .profile-choice {
    transition-duration: 120ms;
  }
  .panel-copy {
    font-size: 11px;
    line-height: 1.7;
    color: var(--muted);
    margin: 0 0 15px;
  }
  .panel-hint {
    color: var(--muted);
    font-size: 10px;
    line-height: 1.6;
    margin: 10px 0 0;
  }
  .nickname-field {
    display: block;
    font-size: 11px;
    font-weight: 600;
    margin-bottom: 8px;
  }
  input {
    box-sizing: border-box;
    width: 100%;
    padding: 11px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
  }
  input[aria-invalid='true'] {
    border-color: var(--danger);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .account-error {
    font-size: 10px;
    line-height: 1.6;
    color: var(--danger);
    margin: 9px 0 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 530px) {
    .profile-options {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .profile-choice {
      padding: 11px;
    }
    .account-panel {
      padding: 15px;
    }
  }
  @container (min-width: 590px) {
    .profile-options {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .account-method.method-change {
      animation: none;
    }
    .profile-choice {
      transition: none;
    }
  }
</style>
