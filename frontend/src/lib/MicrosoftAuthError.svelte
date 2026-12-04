<script lang="ts">
  import { ExternalLink } from './icons';
  import type { TranslationKey, Translator } from './i18n';

  let {
    error,
    t,
    details = '',
  }: {
    error: TranslationKey;
    t: Translator;
    details?: string;
  } = $props();

  const approvalURL = 'https://aka.ms/mce-reviewappid';
</script>

<div class="auth-error" role="alert">
  <p>{t(error)}</p>
  {#if error === 'accountMinecraftAccess'}
    <a href={approvalURL} target="_blank" rel="noopener noreferrer">
      {t('accountMinecraftApproval')}<ExternalLink size={13} />
    </a>
  {/if}
  {#if details && (error === 'accountMinecraftAccess' || error === 'accountMinecraftForbidden' || error === 'accountAuthError')}
    <details>
      <summary>{t('accountAuthDetails')}</summary>
      <code>{details}</code>
    </details>
  {/if}
</div>

<style>
  .auth-error {
    margin-top: 10px;
    color: var(--danger);
    font-size: 11px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
  }
  a {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    margin-top: 7px;
    color: var(--accent-dark);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  a :global(svg) {
    flex: none;
  }
  details {
    margin-top: 8px;
    color: var(--muted);
  }
  summary {
    width: fit-content;
    cursor: pointer;
  }
  summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  code {
    display: block;
    margin-top: 6px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--text);
    background: var(--surface-soft);
    font-size: 10px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
