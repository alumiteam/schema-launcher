import { getInstanceIcon, getInstanceRoot, type Instance } from './model';
import type { InstallerDraft } from './catalog';
import type { InstalledInstance } from './native';

export function updateInstanceDefinition(
  current: Instance,
  draft: InstallerDraft
): Instance {
  const changed =
    current.version !== draft.version ||
    current.loader !== draft.loader ||
    (current.loaderVersion ?? '') !== draft.loaderVersion;
  return {
    ...current,
    name: draft.name.trim() || current.name,
    icon: draft.icon ?? getInstanceIcon(current),
    iconImage: draft.iconImage,
    useCatalogIcon: draft.useCatalogIcon,
    version: draft.version,
    loader: draft.loader,
    loaderVersion: draft.loaderVersion,
    rootDirectory: getInstanceRoot(current, '') || undefined,
    installation: changed ? undefined : current.installation,
  };
}

/** Complete a download without restoring library edits captured before it began. */
export function applyCompletedInstallation(
  current: Instance,
  captured: Instance,
  result: InstalledInstance,
  replaceDefinition = false,
  originalIcon?: Instance['icon'],
  originalAppearance?: Pick<Instance, 'icon' | 'iconImage' | 'useCatalogIcon'>
): Instance {
  if (
    current.id !== captured.id ||
    (!replaceDefinition &&
      (current.version !== captured.version ||
        current.loader !== captured.loader ||
        current.loaderVersion !== captured.loaderVersion))
  )
    return current;
  const appearanceChanged =
    !!originalAppearance &&
    (current.icon !== originalIcon ||
      current.iconImage !== originalAppearance.iconImage ||
      current.useCatalogIcon !== originalAppearance.useCatalogIcon);
  const updated: Instance = {
    ...current,
    ...(replaceDefinition ? captured : {}),
    icon:
      replaceDefinition && current.icon === originalIcon
        ? captured.icon
        : current.icon,
    iconImage:
      replaceDefinition && !appearanceChanged
        ? captured.iconImage
        : current.iconImage,
    useCatalogIcon:
      replaceDefinition && !appearanceChanged
        ? captured.useCatalogIcon
        : current.useCatalogIcon,
    rootDirectory: result.rootDirectory,
    loaderVersion: result.loaderVersion,
    installation: result,
  };
  if (current.categoryId) updated.categoryId = current.categoryId;
  else delete updated.categoryId;
  return updated;
}

/** A delayed disk inspection must not overwrite a download or edit made meanwhile. */
export function applyInstallationInspection(
  current: Instance,
  captured: Instance,
  inspectedRoot: string,
  sharedRoot: string,
  result: InstalledInstance | null
): Instance {
  if (
    current.id !== captured.id ||
    current.version !== captured.version ||
    current.loader !== captured.loader ||
    current.loaderVersion !== captured.loaderVersion ||
    getInstanceRoot(current, sharedRoot) !== inspectedRoot ||
    JSON.stringify(current.installation ?? null) !==
      JSON.stringify(captured.installation ?? null)
  )
    return current;
  const installation =
    result?.version === captured.version &&
    result.loader === captured.loader &&
    (!captured.loaderVersion || result.loaderVersion === captured.loaderVersion)
      ? result
      : undefined;
  const loaderVersion = installation?.loaderVersion || current.loaderVersion;
  const rootDirectory =
    getInstanceRoot(current, '') || installation?.rootDirectory;
  if (
    rootDirectory === current.rootDirectory &&
    loaderVersion === current.loaderVersion &&
    JSON.stringify(current.installation ?? null) ===
      JSON.stringify(installation ?? null)
  )
    return current;
  return { ...current, rootDirectory, installation, loaderVersion };
}
