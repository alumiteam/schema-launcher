<script lang="ts">
  import { LAUNCHER_VERSION } from './app-meta';
  import { githubRepositoryUrl } from '../../../project-links';
  import type { Translator } from './i18n';
  import {
    Info,
    Terminal,
    ArrowUpRight,
    Code2,
    Blocks,
    Globe2,
    Github,
  } from './icons';

  let {
    t,
    native = false,
    version = LAUNCHER_VERSION,
    onopenadvanced,
  }: {
    t: Translator;
    native?: boolean;
    version?: string;
    onopenadvanced?: () => void;
  } = $props();
  const repoUrl = githubRepositoryUrl.trim();
  const repoLabel = repoUrl.replace(/^https?:\/\//i, '');
  const loaders = [
    'Vanilla',
    'Fabric',
    'Forge',
    'NeoForge',
    'Quilt',
    'LiteLoader',
  ];
  const services = [
    'Modrinth',
    'CurseForge',
    'Microsoft',
    'Ely.by',
    'Discord RPC',
  ];
</script>

<section class="about-panel" aria-label={t('aboutLauncher')}>
  <header class="about-hero">
    <div class="about-product">
      <span class="about-emblem"
        ><img
          src="/branding/schema-map.png"
          alt=""
          width="52"
          height="52"
        /></span
      >
      <div>
        <h3>Schema Launcher</h3>
        <p class="about-release">{t('version')} {version} ·
          <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noreferrer">GNU GPLv3</a>
        </p>
      </div>
    </div>
    <p class="about-description">{t('aboutIntro')}</p>
  </header>

  <div class="about-capabilities">
    <section class="about-capability" aria-label={t('modLoader')}>
      <div class="about-card-heading">
        <span><Blocks size={18} aria-hidden="true" /></span>
        <h4>{t('modLoader')}</h4>
      </div>
      <ul>
        {#each loaders as loader}<li>{loader}</li>{/each}
      </ul>
    </section>
    <section class="about-capability" aria-label={t('aboutServices')}>
      <div class="about-card-heading">
        <span><Globe2 size={18} aria-hidden="true" /></span>
        <h4>{t('aboutServices')}</h4>
      </div>
      <ul>
        {#each services as service}<li>{service}</li>{/each}
      </ul>
    </section>
  </div>

  {#if onopenadvanced}
    <nav class="about-shortcuts" aria-label={t('settings')}>
      <button type="button" onclick={onopenadvanced}
        ><Terminal size={18} aria-hidden="true" /><span
          >{t('launchConfiguration')}</span
        ><ArrowUpRight size={15} aria-hidden="true" /></button
      >
    </nav>
  {/if}

  <div class="about-links">
    {#if repoUrl}
      <a
        class="about-link-card"
        href={repoUrl}
        target="_blank"
        rel="noreferrer"
      >
        <Github size={18} aria-hidden="true" />
        <span>
          <strong>{t('aboutGithub')}</strong>
          <small>{repoLabel}</small>
        </span>
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    {:else}
      <button type="button" class="about-link-card" disabled>
        <Github size={18} aria-hidden="true" />
        <span>
          <strong>{t('aboutGithub')}</strong>
          <small>{t('aboutGithubPending')}</small>
        </span>
        <ArrowUpRight size={15} aria-hidden="true" />
      </button>
    {/if}
  </div>

  {#if !native}<aside class="about-preview-note">
      <Info size={16} aria-hidden="true" />
      <p>{t('browserHelp')}</p>
    </aside>{/if}

  <footer class="about-footer">
    <details class="about-technology">
      <summary
        ><Code2 size={16} aria-hidden="true" /><span>{t('aboutTechStack')}</span
        ></summary
      >
      <p>Tauri · Rust · Svelte · TypeScript · WebView2</p>
    </details>
    <p class="about-legal">{t('aboutLegalNotice')}</p>
  </footer>
</section>

<style>
  .about-panel {
    display: grid;
    gap: 20px;
    min-width: 0;
    color: var(--text);
  }
  .about-hero {
    display: grid;
    gap: 16px;
    padding: 24px;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
  }
  .about-product {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
  }
  .about-emblem img {
    display: block;
    width: 56px;
    height: 56px;
    image-rendering: pixelated;
  }
  .about-product h3 {
    margin: 0;
    color: var(--text);
    font-size: clamp(22px, 3vw, 30px);
    font-weight: 600;
    line-height: 1.2;
  }
  .about-release, .about-description {
    margin: 4px 0 0;
    color: var(--text-soft);
    font-size: 14px;
    line-height: 1.5;
  }
  .about-release { font-size: 13px; font-variant-numeric: tabular-nums; }
  .about-capabilities { display: grid; }
  .about-capability {
    display: grid;
    grid-template-columns: minmax(132px, 1fr) 2fr;
    align-items: start;
    gap: 8px 16px;
    padding: 16px 0;
    border-bottom: 1px solid var(--border-soft);
  }
  .about-card-heading { display: flex; align-items: center; gap: 12px; min-height: 24px; }
  .about-card-heading > span { display: flex; color: var(--accent-dark); }
  .about-card-heading h4 { margin: 0; font-size: 14px; font-weight: 500; }
  .about-capability ul { display: flex; flex-wrap: wrap; align-content: center; gap: 4px 0; min-height: 24px; margin: 0; padding: 0; list-style: none; }
  .about-capability li { font-size: 14px; line-height: 1.5; color: var(--text-soft); }
  .about-capability li:not(:last-child)::after { content: '·'; padding-inline: 6px; color: var(--muted); }
  .about-shortcuts,
  .about-links { display: grid; }
  .about-shortcuts button,
  .about-link-card {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 12px 16px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    color: var(--muted);
    text-align: left;
    text-decoration: none;
    transition:
      background-color var(--motion-fast) var(--motion-ease),
      color var(--motion-fast) var(--motion-ease);
  }
  .about-shortcuts button span,
  .about-link-card span {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
    color: var(--text);
    font-size: 14px;
    font-weight: 500;
    line-height: 1.5;
  }
  .about-link-card strong {
    font-weight: 500;
  }
  .about-link-card small {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
    overflow-wrap: anywhere;
  }
  .about-shortcuts button :global(svg),
  .about-link-card :global(svg) {
    flex-shrink: 0;
  }
  .about-shortcuts button:hover,
  .about-link-card:not(:disabled):hover {
    background: var(--m3-surface-container-high, var(--accent-light));
    color: var(--text);
  }
  .about-link-card:disabled {
    opacity: 0.72;
    cursor: default;
  }
  .about-shortcuts button:focus-visible,
  .about-link-card:focus-visible,
  .about-technology summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .about-preview-note {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 12px 14px;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    color: var(--muted);
    background: var(--surface-soft);
  }
  .about-preview-note :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }
  .about-preview-note p {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
  }
  .about-footer {
    display: grid;
    gap: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--border-soft);
  }
  .about-technology {
    color: var(--text-soft);
    font-size: 13px;
  }
  .about-technology summary {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    list-style: none;
    width: fit-content;
    border-radius: 4px;
  }
  .about-technology summary::-webkit-details-marker {
    display: none;
  }
  .about-technology summary::after {
    content: '+';
    margin-left: 5px;
    font-size: 14px;
    color: var(--muted);
  }
  .about-technology[open] summary::after {
    content: '−';
  }
  .about-technology p {
    margin: 12px 0 0 24px;
    color: var(--text-soft);
    line-height: 1.6;
  }
  .about-legal {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
    max-width: 68ch;
  }
  .about-panel { container-type: inline-size; }
  @container (max-width: 460px) {
    .about-capability { grid-template-columns: 1fr; }
    .about-hero { padding: 16px; }
  }
</style>
