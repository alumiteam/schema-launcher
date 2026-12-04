<script lang="ts">
  import { LoaderCircle, X } from './icons';
  import type { DownloadProgress } from './native';
  import type { Translator, TranslationKey } from './i18n';
  let {
    progress,
    name,
    t,
    cancelling = false,
    oncancel,
  }: {
    progress: DownloadProgress;
    name: string;
    t: Translator;
    cancelling?: boolean;
    oncancel: () => void;
  } = $props();
  const percent = $derived(
    Math.max(
      0,
      Math.min(100, Number.isFinite(progress.percent) ? progress.percent : 0)
    )
  );
  const phaseKeys: Record<DownloadProgress['phase'], TranslationKey> = {
    metadata: 'downloadPhaseMetadata',
    client: 'downloadPhaseClient',
    libraries: 'downloadPhaseLibraries',
    assets: 'downloadPhaseAssets',
    natives: 'downloadPhaseNatives',
    loader: 'downloadPhaseLoader',
    complete: 'downloadPhaseComplete',
    cancelled: 'downloadCancelled',
    error: 'downloadFailed',
    pack: 'packPhase',
    files: 'filesPhase',
    dependencies: 'dependenciesPhase',
    overrides: 'overridesPhase',
    minecraft: 'downloadPhaseClient',
    download: 'javaRuntimeDownloading',
    extract: 'javaRuntimeExtracting',
    verify: 'javaRuntimeVerifying',
  };
</script>

<div class="download-status">
  <div class="download-heading">
    <LoaderCircle class="spin" size={15} />
    <div class="download-title" role="status">
      <strong>{name}</strong><span>{t(phaseKeys[progress.phase])}</span>
    </div>
    <span class="download-percent">{Math.round(percent)}%</span>
    <button
      type="button"
      disabled={cancelling}
      aria-label={t('cancelDownload')}
      onclick={oncancel}><X size={16} /></button
    >
  </div>
  <progress
    max="100"
    value={progress.totalFiles > 0 ? percent : undefined}
    aria-label={t('downloading')}
  ></progress>
  <div class="download-detail">
    <span title={progress.file}>{progress.file || t('downloading')}</span>
    <span
      >{progress.totalFiles > 0
        ? t('downloadFilesProgress', {
            completed: progress.completedFiles,
            total: progress.totalFiles,
          })
        : ''}</span
    >
  </div>
</div>

<style>
  .download-status {
    margin-top: 15px;
    padding: 12px;
    border: 1px solid var(--accent-border);
    border-radius: 7px;
    background: var(--accent-light);
    min-width: 0;
  }
  .download-heading {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--accent-dark);
  }
  .download-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .download-title strong {
    font-size: 10px;
    overflow-wrap: anywhere;
    color: var(--text);
  }
  .download-title span,
  .download-percent {
    font-size: 9px;
  }
  .download-title span {
    overflow-wrap: anywhere;
  }
  .download-heading > :global(svg),
  .download-percent,
  .download-heading button {
    flex-shrink: 0;
  }
  .download-heading button {
    padding: 5px;
    display: flex;
    border-radius: 5px;
  }
  .download-heading button:hover {
    background: rgba(var(--accent-rgb), 0.1);
  }
  progress {
    appearance: none;
    width: 100%;
    height: 4px;
    border: 0;
    display: block;
    border-radius: 4px;
    margin: 11px 0 8px;
    background: var(--border);
    overflow: hidden;
    accent-color: var(--accent);
  }
  progress::-webkit-progress-bar {
    background: var(--border);
  }
  progress::-webkit-progress-value {
    background: var(--accent);
    border-radius: 4px;
    transition: width 160ms ease;
  }
  progress::-moz-progress-bar {
    background: var(--accent);
  }
  .download-detail {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--muted);
    font-size: 8px;
  }
  .download-detail span:first-child {
    min-width: 0;
    flex: 1 1 100px;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .download-detail span:last-child {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  @media (prefers-reduced-motion: reduce) {
    progress::-webkit-progress-value {
      transition: none;
    }
  }
</style>
