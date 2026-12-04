<script lang="ts">
  import {
    BookmarkPlus,
    Check,
    ChevronRight,
    ExternalLink,
    ImagePlus,
    RefreshCw,
    RotateCcw,
    Skin,
    Cape,
    ShieldCheck,
    Trash2,
  } from './icons';
  import { onDestroy } from 'svelte';
  import type { Account, NativeApp } from './native';
  import type { Translator, TranslationKey } from './i18n';
  import SteveAvatar from './SteveAvatar.svelte';
  import {
    beginProfileAppearanceMutation,
    cacheProfileAppearance,
    getCachedProfileAppearance,
    loadProfileAppearance,
  } from './profile-appearance';
  import {
    drawSkinPreview,
    inspectSkinPNG,
    isSkinDataURL,
    maximumSkinBytes,
    providerAppearanceURL,
    skinError,
    skinPreviewTexture,
    type ProfileAppearance,
    type SavedSkin,
    type SkinModel,
    type SkinView,
  } from './skins';

  let {
    account,
    native,
    t,
    onaccounts,
  }: {
    account?: Account;
    native?: NativeApp;
    t: Translator;
    onaccounts?: () => void;
  } = $props();
  const accountId = $derived(account?.id);
  const accountType = $derived(account?.type);
  let tab = $state<'skin' | 'capes'>('skin');
  let appearance = $state<ProfileAppearance | null>(null);
  let library = $state<SavedSkin[]>([]);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state<TranslationKey | null>(null);
  let success = $state<TranslationKey | null>(null);
  let importedDataURL = $state('');
  let presetName = $state('');
  let selectedPresetId = $state('');
  let selectedCapeId = $state('');
  let model = $state<SkinModel>('classic');
  let side = $state<SkinView>('front');
  let legacy = $state(false);
  let previewImage = $state.raw<HTMLImageElement | undefined>();
  let previewCanvas = $state<HTMLCanvasElement>();
  let fileInput = $state<HTMLInputElement>();
  let alive = true;
  let profileRevision = 0;
  let imageRevision = 0;
  let mutationRevision = 0;
  const effectiveAppearance = $derived(
    appearance && appearance.accountId === accountId
      ? appearance
      : accountType !== 'offline'
        ? (getCachedProfileAppearance(native, accountId) ?? null)
        : null
  );
  const sourceDataURL = $derived(
    importedDataURL || effectiveAppearance?.skinDataUrl || ''
  );
  const previewSource = $derived(skinPreviewTexture(sourceDataURL, model));
  const providerName = $derived(
    account?.type === 'elyby'
      ? 'Ely.by'
      : account?.type === 'microsoft'
        ? 'Microsoft'
        : t('accountOffline')
  );
  const website = $derived(
    account ? providerAppearanceURL(account.type) : undefined
  );
  const canUpload = $derived(!!native && !!effectiveAppearance?.canUploadSkin);
  const canManageCapes = $derived(
    !!native && !!effectiveAppearance?.canManageCapes
  );
  const currentCapeId = $derived(
    effectiveAppearance?.activeCapeId ??
      effectiveAppearance?.capes.find((cape) => cape.active)?.id ??
      ''
  );
  const hasChanges = $derived(
    !!importedDataURL ||
      (!!sourceDataURL && model !== effectiveAppearance?.skinModel)
  );

  onDestroy(() => {
    alive = false;
    profileRevision++;
    imageRevision++;
    mutationRevision++;
  });

  $effect(() => {
    const selectedId = accountId;
    const selectedType = accountType;
    const bridge = native;
    const revision = ++profileRevision;
    mutationRevision++;
    const cached =
      bridge && selectedId && selectedType !== 'offline'
        ? (getCachedProfileAppearance(bridge, selectedId) ?? null)
        : null;
    appearance = cached;
    importedDataURL = '';
    presetName = '';
    selectedPresetId = '';
    selectedCapeId =
      cached?.activeCapeId ??
      cached?.capes.find((cape) => cape.active)?.id ??
      '';
    model = cached?.skinModel === 'slim' ? 'slim' : 'classic';
    error = null;
    success = null;
    busy = false;
    loading =
      !!bridge && !!selectedId && selectedType !== 'offline' && !cached;
    if (!bridge || !selectedId || selectedType === 'offline' || cached) return;
    void loadProfileAppearance(bridge, selectedId, false)
      .then((result) => {
        if (
          !alive ||
          revision !== profileRevision ||
          result.accountId !== selectedId
        )
          return;
        appearance = result;
        model = result.skinModel === 'slim' ? 'slim' : 'classic';
        selectedCapeId =
          result.activeCapeId ??
          result.capes.find((cape) => cape.active)?.id ??
          '';
      })
      .catch((reason: unknown) => {
        if (alive && revision === profileRevision) error = skinError(reason);
      })
      .finally(() => {
        if (alive && revision === profileRevision) loading = false;
      });
  });

  $effect(() => {
    const bridge = native;
    if (!bridge) return;
    let valid = true;
    void bridge
      .ListSavedSkins()
      .then((result) => {
        if (alive && valid)
          library = result.filter((skin) => isSkinDataURL(skin.skinDataUrl));
      })
      .catch(() => {
        if (alive && valid) error = 'skinsErrorLibrary';
      });
    return () => {
      valid = false;
    };
  });

  $effect(() => {
    if (tab !== 'skin') return;
    const imageSource = previewSource;
    const revision = ++imageRevision;
    const image = new Image();
    image.src = imageSource;
    void image
      .decode()
      .then(() => {
        if (!alive || revision !== imageRevision) return;
        if (
          image.naturalWidth !== 64 ||
          (image.naturalHeight !== 64 && image.naturalHeight !== 32)
        ) {
          error = 'skinsErrorDimensions';
          return;
        }
        previewImage = image;
        legacy = image.naturalHeight === 32;
        if (legacy) model = 'classic';
      })
      .catch(() => {
        if (alive && revision === imageRevision) error = 'skinsErrorPNG';
      });
    return () => {
      imageRevision++;
      previewImage = undefined;
    };
  });
  $effect(() => {
    if (previewCanvas && previewImage)
      drawSkinPreview(previewCanvas, previewImage, model, side, legacy);
  });

  async function refresh() {
    if (!native || !account || busy || loading) return;
    const revision = ++profileRevision;
    const id = account.id;
    loading = true;
    error = null;
    success = null;
    try {
      const result = await loadProfileAppearance(native, id, true);
      if (!alive || revision !== profileRevision || result.accountId !== id)
        return;
      appearance = result;
      if (!importedDataURL)
        model = result.skinModel === 'slim' ? 'slim' : 'classic';
      selectedCapeId =
        result.activeCapeId ??
        result.capes.find((cape) => cape.active)?.id ??
        '';
    } catch (reason) {
      if (alive && revision === profileRevision) error = skinError(reason);
    } finally {
      if (alive && revision === profileRevision) loading = false;
    }
  }
  async function importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    const revision = ++mutationRevision;
    error = null;
    success = null;
    try {
      if (file.size > maximumSkinBytes) throw new Error('skins.size');
      const metadata = inspectSkinPNG(new Uint8Array(await file.arrayBuffer()));
      const dataURL = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('skins.png'));
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('skins.png'));
        reader.readAsDataURL(new Blob([file], { type: 'image/png' }));
      });
      if (!isSkinDataURL(dataURL)) throw new Error('skins.png');
      // Validate the full compressed PNG, not merely its header.
      const image = new Image();
      image.src = dataURL;
      await image.decode();
      if (
        image.naturalWidth !== metadata.width ||
        image.naturalHeight !== metadata.height
      )
        throw new Error('skins.dimensions');
      if (!alive || revision !== mutationRevision) return;
      importedDataURL = dataURL;
      legacy = metadata.legacy;
      if (metadata.legacy) model = 'classic';
      presetName = file.name.replace(/\.png$/i, '').slice(0, 64);
      selectedPresetId = '';
    } catch (reason) {
      if (alive && revision === mutationRevision) error = skinError(reason);
    }
  }
  function choosePreset(preset: SavedSkin) {
    if (busy || !isSkinDataURL(preset.skinDataUrl)) return;
    mutationRevision++;
    importedDataURL = preset.skinDataUrl;
    model = preset.skinModel;
    presetName = preset.name;
    selectedPresetId = preset.id;
    error = null;
    success = null;
  }
  function showCurrent() {
    if (busy) return;
    mutationRevision++;
    importedDataURL = '';
    model = effectiveAppearance?.skinModel === 'slim' ? 'slim' : 'classic';
    selectedPresetId = '';
    presetName = '';
    success = null;
    error = null;
  }
  async function mutateProfile(action: 'apply' | 'reset' | 'cape') {
    if (!native || !account || busy || loading) return;
    if (action === 'cape' ? !canManageCapes : !canUpload) return;
    if (action === 'apply' && (!previewImage || !isSkinDataURL(sourceDataURL)))
      return;
    const bridge = native;
    const id = account.id;
    const revision = ++mutationRevision;
    const profile = profileRevision;
    const mutation = beginProfileAppearanceMutation(bridge, id);
    busy = true;
    error = null;
    success = null;
    try {
      const result =
        action === 'apply'
          ? await bridge.UploadProfileSkin(
              id,
              sourceDataURL.split(',')[1],
              model
            )
          : action === 'reset'
            ? await bridge.ResetProfileSkin(id)
            : await bridge.SetProfileCape(id, selectedCapeId);
      const current =
        result.accountId === id &&
        cacheProfileAppearance(bridge, result, mutation);
      if (
        !current ||
        !alive ||
        revision !== mutationRevision ||
        profile !== profileRevision ||
        result.accountId !== id
      )
        return;
      appearance = result;
      importedDataURL = '';
      selectedPresetId = '';
      model = result.skinModel === 'slim' ? 'slim' : 'classic';
      selectedCapeId =
        result.activeCapeId ??
        result.capes.find((cape) => cape.active)?.id ??
        '';
      success = action === 'cape' ? 'skinsCapeApplied' : 'skinsApplied';
    } catch (reason) {
      if (alive && revision === mutationRevision && profile === profileRevision)
        error = skinError(reason);
    } finally {
      if (alive && revision === mutationRevision && profile === profileRevision)
        busy = false;
    }
  }
  async function savePreset() {
    if (!native || busy || !previewImage || !isSkinDataURL(sourceDataURL))
      return;
    const name = presetName.trim();
    if (!name || [...name].length > 64) {
      error = 'skinsErrorPresetName';
      return;
    }
    const revision = ++mutationRevision;
    busy = true;
    error = null;
    success = null;
    try {
      const preset = await native.SaveSkinPreset(
        name,
        sourceDataURL.split(',')[1],
        model
      );
      if (!alive || revision !== mutationRevision) return;
      library = [preset, ...library.filter((skin) => skin.id !== preset.id)];
      selectedPresetId = preset.id;
      success = 'skinsPresetSaved';
    } catch (reason) {
      if (alive && revision === mutationRevision) error = skinError(reason);
    } finally {
      if (alive && revision === mutationRevision) busy = false;
    }
  }
  async function removePreset(preset: SavedSkin) {
    if (!native || busy) return;
    const revision = ++mutationRevision;
    busy = true;
    error = null;
    success = null;
    try {
      await native.DeleteSkinPreset(preset.id);
      if (!alive || revision !== mutationRevision) return;
      library = library.filter((skin) => skin.id !== preset.id);
      if (selectedPresetId === preset.id) selectedPresetId = '';
    } catch (reason) {
      if (alive && revision === mutationRevision) error = skinError(reason);
    } finally {
      if (alive && revision === mutationRevision) busy = false;
    }
  }
  function thumbnail(node: HTMLCanvasElement, preset: SavedSkin) {
    let valid = true;
    const image = new Image();
    image.src = preset.skinDataUrl;
    void image
      .decode()
      .then(() => {
        if (
          valid &&
          image.naturalWidth === 64 &&
          (image.naturalHeight === 64 || image.naturalHeight === 32)
        )
          drawSkinPreview(
            node,
            image,
            preset.skinModel,
            'front',
            image.naturalHeight === 32
          );
      })
      .catch(() => {});
    return {
      destroy() {
        valid = false;
        node.width = node.height = 0;
      },
    };
  }
  function capeThumbnail(node: HTMLCanvasElement, dataURL: string) {
    let valid = true;
    const image = new Image();
    image.src = dataURL;
    void image
      .decode()
      .then(() => {
        if (!valid) return;
        const context = node.getContext('2d');
        if (!context) return;
        const factor = image.naturalWidth / 64;
        const atlas =
          Number.isInteger(factor) &&
          factor > 0 &&
          image.naturalHeight === 32 * factor;
        const scale = Math.min(1, 96 / image.naturalWidth, 144 / image.naturalHeight);
        node.width = atlas ? 10 : Math.max(1, Math.round(image.naturalWidth * scale));
        node.height = atlas ? 16 : Math.max(1, Math.round(image.naturalHeight * scale));
        context.imageSmoothingEnabled = false;
        if (atlas)
          context.drawImage(
            image,
            factor,
            factor,
            10 * factor,
            16 * factor,
            0,
            0,
            10,
            16
          );
        else context.drawImage(image, 0, 0, node.width, node.height);
      })
      .catch(() => {});
    return {
      destroy() {
        valid = false;
        node.width = node.height = 0;
      },
    };
  }
</script>

<div class="modal-body skins-body">
  <div class="skin-header">
    <div class="skin-profile">
      <SteveAvatar size={36} {account} {native} />
      <div>
        <h3>{account?.username ?? t('accountOffline')}</h3>
        <span>{providerName}</span>
      </div>
    </div>
    {#if onaccounts}<button
        type="button"
        class="secondary-button"
        disabled={busy}
        onclick={onaccounts}
        >{t('skinsChangeProfile')}<ChevronRight
          size={14}
          aria-hidden="true"
        /></button
      >{/if}
  </div>
  <div class="skin-tabs material-segments" role="tablist" aria-label={t('skinsTitle')}>
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'skin'}
      aria-controls="skin-panel"
      id="skin-tab"
      class:active={tab === 'skin'}
      onclick={() => {
        tab = 'skin';
      }}><Skin size={16} aria-hidden="true" />{t('skinsSkinTab')}</button
    >
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'capes'}
      aria-controls="cape-panel"
      id="cape-tab"
      class:active={tab === 'capes'}
      onclick={() => {
        tab = 'capes';
      }}><Cape size={16} aria-hidden="true" />{t('skinsCapeTab')}</button
    >
  </div>
  {#if error}<p class="skin-feedback error" role="alert">{t(error)}</p>{/if}
  {#if success}<p class="skin-feedback success" role="status">
      <Check size={15} aria-hidden="true" />{t(success)}
    </p>{/if}
  {#if tab === 'skin'}
    <div
      id="skin-panel"
      role="tabpanel"
      aria-labelledby="skin-tab"
      tabindex="0"
    >
      <div class="skin-workbench">
        <div
          class="preview-card"
          class:slim={model === 'slim'}
          aria-busy={loading}
        >
          <div class="preview-label">
            <span
              >{importedDataURL
                ? t('skinsPreviewOnly')
                : effectiveAppearance?.skinDataUrl
                  ? t('skinsCurrent')
                  : t('skinsDefault')}</span
            ><span class="preview-model"
              >{model === 'classic' ? t('skinsClassic') : t('skinsSlim')}</span
            >
          </div>
          <div class="preview-stage" role="img" aria-label={t('skinsPreview')}>
            <canvas
              bind:this={previewCanvas}
              class="skin-figure"
              aria-hidden="true"
            ></canvas>
          </div>
          <div class="view-switch" aria-label={t('skinsPreview')}>
            <button
              type="button"
              aria-pressed={side === 'front'}
              class:active={side === 'front'}
              onclick={() => {
                side = 'front';
              }}>{t('skinsFront')}</button
            ><button
              type="button"
              aria-pressed={side === 'back'}
              class:active={side === 'back'}
              onclick={() => {
                side = 'back';
              }}>{t('skinsBack')}</button
            >
          </div>
        </div>
        <div class="skin-controls">
          <div class="skin-intro">
            <h3>{t('skinsIntro')}</h3>
            <p class="help">{t('skinsIntroHelp')}</p>
          </div>
          <input
            bind:this={fileInput}
            type="file"
            accept="image/png,.png"
            class="skin-file"
            tabindex="-1"
            aria-label={t('skinsImport')}
            onchange={importFile}
          />
          <button
            type="button"
            class="secondary-button import-button"
            disabled={busy}
            onclick={() => fileInput?.click()}
            ><ImagePlus size={17} aria-hidden="true" />{t(
              'skinsImport'
            )}</button
          >
          <p class="file-help">{t('skinsFileHelp')}</p>
          <div class="model-field">
            <span>{t('skinsModel')}</span>
            <div class="model-options">
              <button
                type="button"
                class:active={model === 'classic'}
                aria-pressed={model === 'classic'}
                disabled={busy}
                onclick={() => {
                  model = 'classic';
                  success = null;
                }}
                ><strong>{t('skinsClassic')}</strong><small
                  >{t('skinsClassicHelp')}</small
                ></button
              ><button
                type="button"
                class:active={model === 'slim'}
                aria-pressed={model === 'slim'}
                disabled={busy || legacy}
                onclick={() => {
                  model = 'slim';
                  success = null;
                }}
                ><strong>{t('skinsSlim')}</strong><small
                  >{t('skinsSlimHelp')}</small
                ></button
              >
            </div>
            {#if legacy}<p class="help">{t('skinsLegacyHelp')}</p>{/if}
          </div>
          {#if account?.type === 'offline'}<p class="skin-notice">
              {t('skinsOfflineHelp')}
            </p>{:else if account?.type === 'microsoft' && !canUpload}<p
              class="skin-notice"
            >
              {t('skinsMicrosoftHelp')}
            </p>{:else if !canUpload && website}<p class="skin-notice">
              {t('skinsWebsiteHelp')}
            </p>{:else if !canUpload && !loading}<p class="skin-notice">
              {t('skinsReadOnlyHelp')}
            </p>{/if}
          <div class="profile-actions">
            {#if canUpload}<button
                type="button"
                class="primary-button"
                disabled={busy || loading || !previewImage || !hasChanges}
                onclick={() => mutateProfile('apply')}
                ><Check size={16} aria-hidden="true" />{busy
                  ? t('skinsApplying')
                  : t('skinsApply')}</button
              >{/if}
            {#if website}<a
                class="secondary-button"
                href={website}
                target="_blank"
                rel="noopener noreferrer"
                >{t('skinsWebsite', { provider: providerName })}<ExternalLink
                  size={14}
                  aria-hidden="true"
                /></a
              >{/if}
            {#if native && account?.type !== 'offline'}<button
                type="button"
                class="icon-button refresh-button"
                aria-label={t('skinsRefresh')}
                title={t('skinsRefresh')}
                disabled={busy || loading}
                onclick={refresh}
                ><RefreshCw
                  size={16}
                  class={loading ? 'refreshing' : ''}
                  aria-hidden="true"
                /></button
              >{/if}
          </div>
          {#if importedDataURL || canUpload}<div class="quiet-actions">
              {#if importedDataURL}<button
                  type="button"
                  disabled={busy}
                  onclick={showCurrent}>{t('skinsReloadCurrent')}</button
                >{/if}{#if canUpload}<button
                  type="button"
                  disabled={busy || loading}
                  onclick={() => mutateProfile('reset')}
                  ><RotateCcw size={12} aria-hidden="true" />{t(
                    'skinsReset'
                  )}</button
                >{/if}
            </div>{/if}
        </div>
      </div>
      <section class="wardrobe">
        <div class="section-heading">
          <div>
            <h3>{t('skinsWardrobe')}</h3>
            <p class="help">{t('skinsWardrobeHelp')}</p>
          </div>
          <span class="wardrobe-count">{library.length} / 16</span>
        </div>
        {#if sourceDataURL && previewImage}<form
            class="save-preset"
            onsubmit={(event) => {
              event.preventDefault();
              void savePreset();
            }}
          >
            <label class="field"
              ><span>{t('skinsPresetName')}</span><input
                bind:value={presetName}
                maxlength="64"
                placeholder={t('skinsPresetName')}
                autocomplete="off"
                disabled={busy}
              /></label
            ><button
              type="submit"
              class="secondary-button"
              disabled={busy || !native || !presetName.trim()}
              ><BookmarkPlus size={16} aria-hidden="true" />{t(
                'skinsSavePreset'
              )}</button
            >
          </form>{/if}
        {#if library.length}<div class="wardrobe-grid">
            {#each library as preset (preset.id)}<div
                class="wardrobe-item"
                class:selected={selectedPresetId === preset.id}
              >
                <button
                  type="button"
                  class="preset-select"
                  disabled={busy}
                  aria-pressed={selectedPresetId === preset.id}
                  onclick={() => choosePreset(preset)}
                  ><span class="preset-stage"
                    ><canvas use:thumbnail={preset} aria-hidden="true"
                    ></canvas></span
                  ><strong>{preset.name}</strong><small
                    >{preset.skinModel === 'slim'
                      ? t('skinsSlim')
                      : t('skinsClassic')}</small
                  >{#if selectedPresetId === preset.id}<Check
                      size={13}
                      class="preset-check"
                      aria-hidden="true"
                    />{/if}</button
                ><button
                  type="button"
                  class="icon-button preset-delete"
                  disabled={busy}
                  aria-label={t('skinsRemovePreset', { name: preset.name })}
                  onclick={() => removePreset(preset)}
                  ><Trash2 size={12} aria-hidden="true" /></button
                >
              </div>{/each}
          </div>{:else}<div class="wardrobe-empty">
            <Skin size={22} aria-hidden="true" />
            <p>{native ? t('skinsWardrobeEmpty') : t('skinsDesktopOnly')}</p>
          </div>{/if}
      </section>
    </div>
  {:else}
    <div
      id="cape-panel"
      role="tabpanel"
      aria-labelledby="cape-tab"
      class="cape-panel"
      tabindex="0"
    >
      <div class="cape-heading">
        <span class="intro-icon"><Cape size={20} aria-hidden="true" /></span>
        <h3>{t('skinsCapeIntro')}</h3>
        <p class="help">{t('skinsCapeHelp')}</p>
      </div>
      {#if effectiveAppearance?.capes.length}<div class="cape-grid">
          {#each effectiveAppearance.capes as cape (cape.id)}<button
              type="button"
              class="cape-option"
              class:active={selectedCapeId === cape.id}
              disabled={!canManageCapes || busy}
              aria-pressed={selectedCapeId === cape.id}
              onclick={() => {
                selectedCapeId = cape.id;
              }}
              ><span class="cape-picture"
                >{#if isSkinDataURL(cape.imageDataUrl)}<canvas
                    use:capeThumbnail={cape.imageDataUrl}
                    aria-hidden="true"
                  ></canvas>{:else}<Cape
                    size={34}
                    aria-hidden="true"
                  />{/if}</span
              ><strong>{cape.alias}</strong>{#if cape.active}<span
                  class="cape-selected"
                  ><Check size={12} aria-hidden="true" />{t(
                    'skinsCapeSelected'
                  )}</span
                >{/if}</button
            >{/each}
        </div>{:else if isSkinDataURL(effectiveAppearance?.capeDataUrl)}<div
          class="cape-grid"
        >
          <div class="cape-option">
            <span class="cape-picture"
              ><canvas
                use:capeThumbnail={effectiveAppearance.capeDataUrl}
                aria-hidden="true"
              ></canvas></span
            ><strong>{t('skinsCapeSelected')}</strong>
          </div>
        </div>{:else if canManageCapes}<p class="skin-notice">
          {t('skinsCapeEmpty')}
        </p>{/if}
      {#if canManageCapes}<div class="profile-actions">
          <button
            type="button"
            class="secondary-button"
            aria-pressed={selectedCapeId === ''}
            disabled={busy}
            onclick={() => {
              selectedCapeId = '';
            }}>{t('skinsCapeNone')}</button
          ><button
            type="button"
            class="primary-button"
            disabled={busy || loading || selectedCapeId === currentCapeId}
            onclick={() => mutateProfile('cape')}>{t('skinsCapeApply')}</button
          >
        </div>{/if}
      {#if !canManageCapes}<div class="cape-future">
          <div class="cape-emblem" aria-hidden="true">
            <Cape size={30} strokeWidth={1.4} />
            <span><ShieldCheck size={13} /></span>
          </div>
          <div class="cape-copy">
            <h4>{t('skinsCapeMicrosoftFuture')}</h4>
            <p>{t('skinsCapeFutureHelp')}</p>
            {#if onaccounts}<button
                type="button"
                class="secondary-button"
                disabled={busy}
                onclick={onaccounts}>{t('skinsChangeProfile')}</button
              >{/if}
          </div>
        </div>
        <p class="help cape-auth-help">{t('skinsMicrosoftHelp')}</p>
        {#if website}<div class="cape-provider">
            <p class="help">{t('skinsWebsiteHelp')}</p>
            <a
              class="secondary-button"
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              >{t('skinsWebsite', { provider: providerName })}<ExternalLink
                size={14}
                aria-hidden="true"
              /></a
            >
          </div>{/if}{/if}
    </div>
  {/if}
</div>

<style>
  .skins-body {
    min-width: 0;
    padding-top: 8px;
    overflow-wrap: anywhere;
    container-type: inline-size;
  }
  .skin-header {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    align-items: center;
    margin-bottom: 16px;
    padding: 0 0 12px;
    border-bottom: 1px solid var(--border-soft);
  }
  .skin-profile { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .skin-profile h3 { margin: 0 0 2px; font-size: 18px; line-height: 1.25; font-weight: 500; }
  .skin-profile span { color: var(--text-soft); font-size: 12px; }
  .skin-tabs {
    display: flex;
    width: fit-content;
    max-width: 100%;
    gap: 4px;
    border: 0;
    margin-bottom: 16px;
  }
  .skin-tabs button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 8px 16px;
    border: 0;
    color: var(--text-soft);
    font-size: 13px;
    font-weight: 500;
  }
  .skin-tabs button.active {
    color: var(--m3-on-primary-container);
    background: var(--m3-primary-container);
  }
  .skin-workbench {
    display: grid;
    grid-template-columns: minmax(210px, 0.85fr) minmax(260px, 1.15fr);
    gap: 20px;
    padding: 12px;
    border-radius: var(--m3-shape-large);
    background: var(--surface-soft);
  }
  .preview-card {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 350px;
    overflow: hidden;
    border: 0;
    border-radius: var(--m3-shape-medium);
    background: var(--surface);
  }
  .preview-label {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 16px 20px 8px;
    font-size: 12px;
    color: var(--muted);
  }
  .preview-model {
    opacity: 0.75;
  }
  .preview-stage {
    position: relative;
    display: grid;
    place-items: center;
    flex: 1;
    min-height: 264px;
  }
  .skin-figure {
    width: 116px;
    height: 232px;
    image-rendering: pixelated;
    z-index: 1;
    filter: drop-shadow(4px 7px 0 #0000000d);

  }
  .slim .skin-figure {
    width: 101.5px;
  }
  .view-switch {
    display: flex;
    gap: 4px;
    padding: 4px;
    align-self: center;
    max-width: calc(100% - 24px);
    margin: 0 12px 12px;
    background: var(--surface);
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
  }
  .view-switch button {
    flex: 0 1 auto;
    white-space: nowrap;
    padding: 8px 16px;
    border: 0;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }
  .view-switch button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .skin-controls {
    min-width: 0;
    padding: 12px 12px 12px 0;
  }
  .skin-intro {
    margin-bottom: 16px;
  }
  .intro-icon {
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: calc(10px * var(--ui-corner-factor, 1));
    color: var(--muted);
    background: var(--surface);
  }
  .skin-intro h3,
  .section-heading h3,
  .cape-heading h3 {
    margin: 0 0 4px;
    font-size: 16px;
    font-weight: 550;
  }
  .help {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
    margin: 0;
  }
  .skin-file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .import-button {
    width: 100%;
    justify-content: center;
    min-height: 44px;
    background: var(--surface) !important;
  }
  .file-help {
    font-size: 11px;
    color: var(--muted);
    text-align: center;
    margin: 8px 0 16px;
  }
  .model-field > span {
    display: block;
    font-size: 12px;
    font-weight: 500;
    margin-bottom: 8px;
    color: var(--text-soft);
  }
  .model-options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 8px;
  }
  .model-options button {
    border: 0;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    padding: 12px 14px;
    text-align: left;
    min-width: 0;
    background: var(--surface);
    color: var(--text);
  }
  .model-options button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .model-options strong {
    display: block;
    font-size: 13px;
    font-weight: 550;
  }
  .model-options small {
    display: block;
    font-size: 11px;
    margin-top: 2px;
    color: var(--muted);
  }
  .model-options button.active small {
    color: inherit;
    opacity: 0.8;
  }
  .model-options button:disabled {
    opacity: 0.45;
  }
  .skin-notice {
    margin: 14px 0;
    padding: 12px 14px;
    border: 0;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .profile-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 16px;
  }
  .profile-actions a {
    text-decoration: none;
    font-size: 13px;
  }
  .refresh-button {
    flex: none;
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: var(--surface);
  }
  .quiet-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    margin-top: 12px;
  }
  .quiet-actions button {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    color: var(--muted);
    text-decoration: none;
  }
  .quiet-actions button:hover {
    color: var(--text);
  }
  .skin-feedback {
    padding: 12px 16px;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    margin: 0 0 16px;
    font-size: 13px;
    line-height: 1.5;
  }
  .skin-feedback.success {
    display: flex;
    gap: 8px;
    align-items: center;
    color: var(--m3-on-primary-container);
    background: var(--m3-primary-container);
    border: 0;
  }
  .skin-feedback.error {
    color: var(--danger, #c35151);
    background: var(--surface-soft);
    border: 0;
  }
  .wardrobe {
    margin-top: 24px;
    padding: 20px 4px 4px;
    border-top: 1px solid var(--border-soft);
  }
  .section-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
  }
  .wardrobe-count {
    flex: none;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
    padding: 4px 10px;
    background: var(--surface);
    border-radius: calc(12px * var(--ui-corner-factor, 1));
  }
  .save-preset {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    margin-bottom: 16px;
  }
  .save-preset .field {
    flex: 1;
    min-width: 0;
    margin-bottom: 0;
    display: grid;
    gap: 6px;
  }
  .save-preset .field span {
    font-size: 12px;
    color: var(--muted);
  }
  .save-preset .field input {
    width: 100%;
    min-width: 0;
    border: 0;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--text);
    padding: 10px 14px;
    font-size: 13px;
  }
  .save-preset button {
    flex: none;
    min-height: 44px;
    font-size: 13px;
    background: var(--surface) !important;
  }
  .wardrobe-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 28px 20px;
    border: 0;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--muted);
  }
  .wardrobe-empty p {
    font-size: 13px;
    line-height: 1.6;
    margin: 0;
  }
  .wardrobe-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 12px;
  }
  .wardrobe-item {
    position: relative;
    border: 0;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    overflow: hidden;
    min-width: 0;
    background: var(--surface);
  }
  .wardrobe-item.selected {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .preset-select {
    width: 100%;
    text-align: left;
    padding: 12px;
    color: inherit;
  }
  .preset-stage {
    display: grid;
    place-items: center;
    height: 96px;
    margin-bottom: 10px;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
  }
  .preset-stage canvas {
    width: auto;
    height: 80px;
    image-rendering: pixelated;
  }
  .preset-select strong {
    display: block;
    font-size: 12px;
    font-weight: 550;
    line-height: 1.4;
    padding-right: 8px;
  }
  .preset-select small {
    display: block;
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
  }
  .wardrobe-item.selected .preset-select small {
    color: inherit;
    opacity: 0.78;
  }
  .preset-delete {
    position: absolute;
    top: 6px;
    right: 6px;
    padding: 6px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--surface) 82%, transparent);
    color: var(--muted);
  }
  .wardrobe-item :global(.preset-check) {
    position: absolute;
    right: 10px;
    bottom: 10px;
    color: currentColor;
  }
  .cape-heading {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    align-items: center;
    gap: 6px 12px;
    margin-bottom: 16px;
    max-width: 540px;
  }
  .cape-heading .intro-icon {
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 0;
    background: transparent;
  }
  .cape-heading h3 {
    margin: 0;
    font-size: 16px;
    line-height: 1.4;
  }
  .cape-heading .help {
    grid-column: 2;
  }
  .cape-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .cape-option {
    padding: 16px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    text-align: left;
  }
  .cape-option.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .cape-picture {
    display: grid;
    place-items: center;
    height: 110px;
    background: var(--surface);
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    margin-bottom: 12px;
    color: var(--muted);
  }
  .cape-option.active .cape-picture {
    color: var(--accent);
  }
  .cape-picture canvas {
    max-width: 100%;
    max-height: 100%;
    height: 96px;
    width: auto;
    object-fit: contain;
    image-rendering: pixelated;
  }
  .cape-option strong {
    font-size: 13px;
    font-weight: 550;
    display: block;
  }
  .cape-selected {
    display: flex;
    gap: 4px;
    align-items: center;
    color: var(--muted);
    font-size: 11px;
    margin-top: 6px;
  }
  .cape-option.active .cape-selected {
    color: inherit;
    opacity: 0.85;
  }
  .cape-future {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 18px;
    align-items: start;
    border: 0;
    border-radius: calc(24px * var(--ui-corner-factor, 1));
    padding: 20px;
    background: var(--surface-soft);
  }
  .cape-emblem {
    position: relative;
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: calc(18px * var(--ui-corner-factor, 1));
    color: var(--m3-on-primary-container);
    border: 0;
    background: var(--m3-primary-container);
  }
  .cape-emblem > span {
    position: absolute;
    right: -4px;
    bottom: -4px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 3px solid var(--surface-soft);
    border-radius: 9px;
    color: var(--accent-contrast, #202329);
    background: var(--accent);
  }
  .cape-copy {
    min-width: 0;
  }
  .cape-future h4 {
    margin: 6px 0 7px;
    font-size: 17px;
  }
  .cape-future p {
    font-size: 11px;
    line-height: 1.7;
    margin: 0 0 10px;
  }
  .cape-future button {
    margin-top: 8px;
    max-width: 100%;
  }
  .cape-auth-help {
    margin: 12px 4px 0;
    max-width: 720px;
    font-size: 10px;
    line-height: 1.65;
  }
  .cape-provider {
    margin-top: 22px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }
  .cape-provider p {
    flex: 1;
    min-width: 200px;
  }
  .cape-provider a {
    font-size: 11px;
    text-decoration: none;
  }
  :global(.refreshing) {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.refreshing) {
      animation: none;
    }
  }
  @media (max-width: 680px) {
    .skin-workbench {
      grid-template-columns: 1fr;
      gap: 20px;
    }
    .preview-card {
      min-height: 320px;
    }
    .preview-stage {
      min-height: 250px;
    }

  }
  @container (max-width: 540px) {
    .skin-workbench {
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }
    .skin-header {
      flex-wrap: wrap;
    }
    .skin-controls {
      padding: 4px;
    }
    .cape-future {
      grid-template-columns: 64px minmax(0, 1fr);
      padding: 16px;
      gap: 16px;
    }
  }
  @container (max-width: 380px) {
    .cape-future {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 430px) {
    .save-preset {
      align-items: stretch;
      flex-direction: column;
    }

  }
</style>
