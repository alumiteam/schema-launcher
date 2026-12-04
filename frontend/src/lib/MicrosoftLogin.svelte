<script lang="ts">
  import { onDestroy } from 'svelte';
  import { copyDesktopText } from './desktop-runtime';
  import {
    Check,
    ExternalLink,
    LoaderCircle,
    ShieldCheck,
    X,
    Copy,
  } from './icons';
  import type { Account, DeviceChallenge, NativeApp } from './native';
  import type { Translator, TranslationKey } from './i18n';
  import { microsoftAuthDetails, microsoftAuthError } from './microsoft-auth';
  import MicrosoftAuthError from './MicrosoftAuthError.svelte';
  import AuthProviderIcon from './AuthProviderIcon.svelte';

  let {
    native,
    t,
    account,
    busy = $bindable(false),
    disabled = false,
    onaccountselected,
  }: {
    native?: NativeApp;
    t: Translator;
    account?: Account;
    busy?: boolean;
    disabled?: boolean;
    onaccountselected: (account: Account) => void;
  } = $props();
  let challenge = $state<DeviceChallenge | null>(null);
  let error = $state<TranslationKey | null>(null);
  let details = $state('');
  let copiedCode = $state(false);
  let alive = true;
  let revision = 0;
  const selected = $derived(
    account?.type === 'microsoft' && !!account.uuid && !!account.username
  );

  function cancel() {
    revision++;
    const sessionId = challenge?.sessionId;
    challenge = null;
    busy = false;
    error = null;
    details = '';
    copiedCode = false;
    if (sessionId && native)
      void native.CancelMicrosoftLogin(sessionId).catch(() => {});
  }
  onDestroy(() => {
    alive = false;
    cancel();
  });

  async function openLogin() {
    if (!native || !challenge) return;
    const attempt = revision;
    try {
      await native.OpenMicrosoftLogin(challenge.sessionId);
    } catch (reason) {
      if (alive && attempt === revision) {
        error = microsoftAuthError(reason);
        details = microsoftAuthDetails(reason);
      }
    }
  }
  async function copyCode() {
    const code = challenge?.userCode;
    if (!code) return;
    try {
      if (!(await copyDesktopText(code))) throw new Error('clipboard');
      if (alive && challenge?.userCode === code) {
        copiedCode = true;
        if (error === 'accountCodeCopyFailed') error = null;
      }
    } catch {
      if (alive && challenge?.userCode === code)
        error = 'accountCodeCopyFailed';
    }
  }
  async function signIn() {
    if (!native || busy || disabled) return;
    const attempt = ++revision;
    busy = true;
    error = null;
    details = '';
    copiedCode = false;
    let sessionId = '';
    try {
      const pending = await native.BeginMicrosoftLogin('');
      sessionId = pending.sessionId;
      if (!alive || attempt !== revision) {
        await native.CancelMicrosoftLogin(sessionId).catch(() => {});
        return;
      }
      if (!sessionId || !pending.userCode) throw new Error('auth.response');
      challenge = pending;
      await openLogin();
      if (!alive || attempt !== revision) return;
      const signedIn = await native.CompleteMicrosoftLogin(sessionId);
      if (!alive || attempt !== revision) return;
      if (signedIn.type !== 'microsoft' || !signedIn.uuid || !signedIn.username)
        throw new Error('auth.response');
      challenge = null;
      error = null;
      details = '';
      onaccountselected(signedIn);
    } catch (reason) {
      if (sessionId && attempt === revision)
        void native.CancelMicrosoftLogin(sessionId).catch(() => {});
      if (alive && attempt === revision) {
        challenge = null;
        error = microsoftAuthError(reason);
        details = microsoftAuthDetails(reason);
      }
    } finally {
      if (alive && attempt === revision) busy = false;
    }
  }
</script>

<section class="microsoft-login" aria-label={t('accountMicrosoft')}>
  <div class="license-heading">
    <ShieldCheck size={19} aria-hidden="true" /><strong
      >Minecraft: Java Edition</strong
    >
  </div>
  <p class="help">{t('wizardMicrosoftLicense')}</p>
  {#if selected && !busy}
    <div class="signed-profile">
      <Check size={18} aria-hidden="true" /><span
        ><strong>{account?.username}</strong><small
          >{t('wizardMicrosoftReady')}</small
        ></span
      >
    </div>
  {/if}
  {#if challenge}
    <p class="help">{t('accountDeviceHelp')}</p>
    <div class="device-code">
      <span>{t('wizardDeviceCode')}</span><code>{challenge.userCode}</code>
      <button
        type="button"
        class="secondary-button copy-code"
        onclick={copyCode}
        ><Copy size={14} />{t(
          copiedCode ? 'accountCodeCopied' : 'accountCopyCode'
        )}</button
      >
    </div>
    <a
      class="verification-link"
      href={challenge.verificationUri}
      target="_blank"
      rel="noopener noreferrer">{challenge.verificationUri}</a
    >
    <div class="actions">
      <button type="button" class="secondary-button" onclick={openLogin}
        ><ExternalLink size={15} aria-hidden="true" />{t(
          'accountOpenLogin'
        )}</button
      >
      <button type="button" class="text-button" onclick={cancel}
        ><X size={14} aria-hidden="true" />{t('cancel')}</button
      >
    </div>
    <p class="waiting" role="status">
      <LoaderCircle size={14} class="spin" aria-hidden="true" />{t(
        'accountWaiting'
      )}
    </p>
  {:else}
    <div class="actions">
      <button
        type="button"
        class="primary-button"
        disabled={!native || busy || disabled}
        onclick={signIn}
      >
        {#if busy}<LoaderCircle
            size={15}
            class="spin"
            aria-hidden="true"
          />{:else}<AuthProviderIcon provider="microsoft" size={18} />{/if}
        {t(selected ? 'wizardChangeMicrosoft' : 'accountSignIn')}
      </button>
      {#if busy}<button type="button" class="text-button" onclick={cancel}
          >{t('cancel')}</button
        >{/if}
    </div>
  {/if}
  <p class="help browser-hint">{t('wizardMicrosoftBrowser')}</p>
  {#if !native}<p class="help">{t('accountNeedsDesktop')}</p>{/if}
  {#if error}<MicrosoftAuthError {error} {details} {t} />{/if}
</section>

<style>
  .copy-code {
    margin-top: 12px;
  }
  .verification-link {
    display: inline-block;
    margin: 0 0 14px;
    color: var(--accent-dark);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .microsoft-login {
    min-width: 0;
  }
  .license-heading,
  .actions,
  .waiting {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .license-heading {
    font-size: 13px;
  }
  .license-heading :global(svg),
  .signed-profile :global(svg),
  .waiting :global(svg) {
    flex: none;
    color: var(--accent-dark);
  }
  .help {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.7;
    margin: 12px 0 17px;
    overflow-wrap: anywhere;
  }
  .browser-hint {
    margin-bottom: 0;
  }
  .actions {
    flex-wrap: wrap;
    gap: 12px;
  }
  .actions :global(button) {
    max-width: 100%;
    white-space: normal;
  }
  .signed-profile {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 12px;
    margin-bottom: 16px;
    border: 1px solid var(--accent-border);
    background: var(--accent-light);
    border-radius: 9px;
  }
  .signed-profile span {
    min-width: 0;
  }
  .signed-profile strong {
    display: block;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .signed-profile small {
    display: block;
    color: var(--muted);
    font-size: 10px;
    margin-top: 4px;
  }
  .device-code {
    padding: 13px;
    margin-bottom: 15px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface);
  }
  .device-code span {
    display: block;
    color: var(--muted);
    font-size: 10px;
    margin-bottom: 8px;
  }
  .device-code code {
    font-size: 23px;
    letter-spacing: 3px;
    overflow-wrap: anywhere;
  }
  .waiting {
    color: var(--muted);
    font-size: 11px;
    margin: 15px 0 0;
  }
</style>
