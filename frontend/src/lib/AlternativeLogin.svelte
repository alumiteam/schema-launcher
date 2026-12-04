<script lang="ts">
  import CustomSelect from './CustomSelect.svelte';
  import { onDestroy } from 'svelte';
  import { ExternalLink, LoaderCircle, Check, X } from './icons';
  import type { Account, NativeApp } from './native';
  import type { Translator, TranslationKey } from './i18n';
  import AuthProviderIcon from './AuthProviderIcon.svelte';
  import {
    alternativeAuthError,
    validAlternativeAuthAccount,
  } from './alternative-auth';

  let {
    native,
    t,
    onaccountselected,
    busy = $bindable(false),
  }: {
    native?: NativeApp;
    t: Translator;
    onaccountselected: (account: Account) => void;
    busy?: boolean;
  } = $props();
  let login = $state('');
  let password = $state('');
  let otp = $state('');
  let sessionId = $state('');
  let profiles = $state<Account[]>([]);
  let profileID = $state('');
  let error = $state<TranslationKey | null>(null);
  let success = $state('');
  let alive = true;
  let revision = 0;

  function clearCredentials() {
    login = '';
    password = '';
    otp = '';
  }
  function cancel() {
    revision++;
    const pending = sessionId;
    sessionId = '';
    profiles = [];
    profileID = '';
    busy = false;
    error = null;
    success = '';
    clearCredentials();
    if (pending && native)
      void native.CancelAlternativeLogin(pending).catch(() => {});
  }
  onDestroy(() => {
    alive = false;
    cancel();
  });
  function credentialKey(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void signIn();
    }
  }
  async function signIn() {
    if (busy || !native || !login.trim() || !password) return;
    const attempt = ++revision;
    busy = true;
    error = null;
    success = '';
    try {
      const pending = await native.BeginAlternativeLogin(
        'elyby',
        login.trim(),
        password,
        otp.trim()
      );
      if (!alive || attempt !== revision) {
        await native.CancelAlternativeLogin(pending.sessionId).catch(() => {});
        return;
      }
      sessionId = pending.sessionId;
      profiles = pending.profiles;
      profileID = pending.profiles[0]?.id ?? '';
      if (!sessionId || !profiles.length) {
        cancel();
        error = 'alternativeErrorProfiles';
      }
    } catch (reason) {
      if (alive && attempt === revision) error = alternativeAuthError(reason);
    } finally {
      if (alive && attempt === revision) {
        busy = false;
        password = '';
        otp = '';
      }
    }
  }
  async function useProfile() {
    if (!native || busy || !sessionId || !profileID) return;
    const attempt = ++revision;
    const pending = sessionId;
    busy = true;
    error = null;
    try {
      const account = await native.CompleteAlternativeLogin(pending, profileID);
      if (!alive || attempt !== revision) return;
      if (!validAlternativeAuthAccount(account))
        throw new Error('auth.alternativeResponse');
      sessionId = '';
      profiles = [];
      profileID = '';
      clearCredentials();
      success = account.username;
      onaccountselected(account);
    } catch (reason) {
      if (alive && attempt === revision) error = alternativeAuthError(reason);
    } finally {
      if (alive && attempt === revision) busy = false;
    }
  }
</script>

<section class="alternative-login" aria-label={t('alternativeTitle')}>
  <h4>{t('alternativeTitle')}</h4>
  <p class="help">{t('alternativeHelp')}</p>
  <a href="https://ely.by/" target="_blank" rel="noopener noreferrer"
    >{t('alternativeWebsite', { provider: 'Ely.by' })}<ExternalLink
      size={13}
      aria-hidden="true"
    /></a
  >
  {#if sessionId}
    <div class="field">
      <span>{t('alternativeSelectProfile')}</span>
      <CustomSelect label={t('alternativeSelectProfile')} bind:value={profileID}
        disabled={busy} options={profiles.map((profile) => ({ value: profile.id, label: profile.username }))} />
    </div>
    <div class="actions">
      <button
        type="button"
        class="primary-button"
        disabled={busy || !profileID}
        onclick={useProfile}
        >{#if busy}<LoaderCircle
            size={15}
            class="spin"
            aria-hidden="true"
          />{:else}<Check size={15} aria-hidden="true" />{/if}{t(
          'alternativeUseProfile'
        )}</button
      ><button type="button" class="text-button" onclick={cancel}
        ><X size={13} aria-hidden="true" />{t('cancel')}</button
      >
    </div>
  {:else}
    <label class="field"
      >{t('alternativeLogin')}<input
        autocomplete="off"
        spellcheck="false"
        bind:value={login}
        disabled={busy}
        maxlength="254"
        onkeydown={credentialKey}
      /></label
    >
    <label class="field"
      >{t('alternativePassword')}<input
        type="password"
        autocomplete="off"
        bind:value={password}
        disabled={busy}
        maxlength="512"
        onkeydown={credentialKey}
      /></label
    >
    <label class="field"
      >{t('alternativeOTP')}<input
        inputmode="numeric"
        autocomplete="one-time-code"
        bind:value={otp}
        disabled={busy}
        maxlength="16"
        onkeydown={credentialKey}
      /></label
    >
    <p class="help">{t('alternativeCredentialsHelp')}</p>
    <div class="actions">
      <button
        type="button"
        class="primary-button"
        disabled={busy || !native || !login.trim() || !password}
        onclick={signIn}
        >{#if busy}<LoaderCircle
            size={15}
            class="spin"
            aria-hidden="true"
          />{:else}<AuthProviderIcon provider="elyby" size={18} />{/if}{t(
          busy ? 'alternativeSigningIn' : 'alternativeSignIn'
        )}</button
      >{#if busy}<button type="button" class="text-button" onclick={cancel}
          >{t('cancel')}</button
        >{/if}
    </div>
    {#if !native}<p class="help">{t('alternativeNeedsDesktop')}</p>{/if}
  {/if}
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
  {#if success}<p class="success" role="status">
      {t('alternativeSuccess', { name: success })}
    </p>{/if}
</section>

<style>
  .alternative-login {
    min-width: 0;
  }
  h4 {
    font-size: 13px;
    margin: 0 0 9px;
  }
  .help {
    font-size: 11px;
    line-height: 1.7;
    color: var(--muted);
    margin: 10px 0 14px;
    overflow-wrap: anywhere;
  }
  a {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--accent-dark);
    font-size: 11px;
    margin: 0 0 18px;
    overflow-wrap: anywhere;
  }
  .field {
    display: grid;
    gap: 8px;
    margin-bottom: 15px;
    font-size: 11px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .actions :global(button) {
    max-width: 100%;
    white-space: normal;
  }
  .error,
  .success {
    font-size: 11px;
    line-height: 1.6;
    margin: 12px 0 0;
    overflow-wrap: anywhere;
  }
  .error {
    color: var(--danger);
  }
  .success {
    color: var(--accent-dark);
  }
</style>
