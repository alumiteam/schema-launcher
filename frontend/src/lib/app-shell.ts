import {
  Activity,
  BookOpen,
  Camera,
  Code2,
  MousePointerClick,
  Gauge,
  Paintbrush,
  Image as ImageIcon,
  Info,
  FileSliders,
  Link,
  MessageSquare,
  Map as MapIcon,
  Palette,
  Server,
  Settings,
  SlidersHorizontal,
  StickyNote,
  Terminal,
  Timer,
  Trophy,
  AudioLines,
} from './icons';
import CirclePlay from '@lucide/svelte/icons/circle-play';
import type { TranslationKey } from './i18n';
import type { WidgetId } from './model';

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'personalization'
  | 'optimization'
  | 'advanced'
  | 'developer'
  | 'about';

export const settingsCategories = {
  general: {
    label: 'settingsBasics',
    help: 'settingsBasicsHelp',
    hint: 'settingsGeneralHint',
    icon: Settings,
  },
  appearance: {
    label: 'appearance',
    help: 'settingsLookHelp',
    hint: 'settingsAppearanceHint',
    icon: Palette,
  },
  personalization: {
    label: 'settingsEffects',
    help: 'settingsEffectsHelp',
    hint: 'settingsEffectsHint',
    icon: SlidersHorizontal,
  },
  optimization: {
    label: 'settingsOptimization',
    help: 'autoTuneHelp',
    hint: 'settingsOptimizationHint',
    icon: Gauge,
  },
  advanced: {
    label: 'settingsGame',
    help: 'settingsGameHelp',
    hint: 'settingsGameHint',
    icon: Terminal,
  },
  developer: {
    label: 'developerTitle',
    help: 'developerHelp',
    hint: 'developerHint',
    icon: Code2,
  },
  about: {
    label: 'aboutLauncher',
    help: 'settingsAboutHelp',
    hint: 'settingsAboutHint',
    icon: Info,
  },
} as const;

export const widgetCatalog = [
  { id: 'paint', title: 'paintTitle', description: 'paintDescription', icon: Paintbrush, tag: 'utilities' } as const,
  { id: 'local-ai', title: 'chatTitle', description: 'chatDescription', icon: MessageSquare, tag: 'utilities' } as const,
  {
    id: 'timer' as WidgetId,
    title: 'timerWidgetTitle' as TranslationKey,
    description: 'timerWidgetDescription' as TranslationKey,
    icon: Timer,
    tag: 'productivity' as TranslationKey,
  },
  {
    id: 'links' as WidgetId,
    title: 'linksWidgetTitle' as TranslationKey,
    description: 'linksWidgetDescription' as TranslationKey,
    icon: Link,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'audio' as WidgetId,
    title: 'audioTitle' as TranslationKey,
    description: 'audioDescription' as TranslationKey,
    icon: AudioLines,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'notes' as WidgetId,
    title: 'quickNotes' as TranslationKey,
    description: 'notesDescription' as TranslationKey,
    icon: StickyNote,
    tag: 'productivity' as TranslationKey,
  },
  {
    id: 'instance' as WidgetId,
    title: 'instanceDetails' as TranslationKey,
    description: 'instanceDescription' as TranslationKey,
    icon: FileSliders,
    tag: 'information' as TranslationKey,
  },
  {
    id: 'shortcuts' as WidgetId,
    title: 'quickActions' as TranslationKey,
    description: 'actionsDescription' as TranslationKey,
    icon: MousePointerClick,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'resources' as WidgetId,
    title: 'resourcesTitle' as TranslationKey,
    description: 'resourcesDescription' as TranslationKey,
    icon: Activity,
    tag: 'information' as TranslationKey,
  },
  {
    id: 'screenshots' as WidgetId,
    title: 'screenshotsTitle' as TranslationKey,
    description: 'screenshotsDescription' as TranslationKey,
    icon: Camera,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'minigame' as WidgetId,
    title: 'craftGameTitle' as TranslationKey,
    description: 'craftGameDescription' as TranslationKey,
    icon: Trophy,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'image' as WidgetId,
    title: 'imageWidgetTitle' as TranslationKey,
    description: 'imageWidgetDescription' as TranslationKey,
    icon: ImageIcon,
    tag: 'utilities' as TranslationKey,
  },
  {
    id: 'browser' as WidgetId,
    title: 'browserWidgetTitle' as TranslationKey,
    description: 'browserWidgetDescription' as TranslationKey,
    icon: BookOpen,
    tag: 'utilities' as TranslationKey,
  },
  { id: 'youtube', title: 'youtubeWidgetTitle', description: 'youtubeWidgetDescription', icon: CirclePlay, tag: 'utilities' } as const,
  {
    id: 'worldseed' as WidgetId,
    title: 'worldSeedTitle' as TranslationKey,
    description: 'worldSeedDescription' as TranslationKey,
    icon: MapIcon,
    tag: 'information' as TranslationKey,
  },
  {
    id: 'topservers' as WidgetId,
    title: 'topserversTitle' as TranslationKey,
    description: 'topserversDescription' as TranslationKey,
    icon: Server,
    tag: 'utilities' as TranslationKey,
  },
];

export function suppressBrowserShortcuts(
  event: KeyboardEvent,
  onFocusSearch?: () => void
): boolean {
  if (event.key === 'F3' || event.key === 'F5' || event.key === 'F7') {
    event.preventDefault();
    return true;
  }
  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  ) {
    event.preventDefault();
    return true;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    if (event.code === 'KeyF') {
      event.preventDefault();
      onFocusSearch?.();
      return true;
    }
    if (
      event.code === 'KeyP' ||
      event.code === 'KeyR' ||
      event.code === 'KeyG' ||
      event.code === 'KeyU' ||
      event.code === 'KeyH' ||
      event.code === 'KeyJ' ||
      event.code === 'KeyS' ||
      event.code === 'KeyO' ||
      event.code === 'Equal' ||
      event.code === 'Minus' ||
      event.code === 'Digit0' ||
      event.code === 'NumpadAdd' ||
      event.code === 'NumpadSubtract' ||
      event.code === 'Numpad0'
    ) {
      event.preventDefault();
      return true;
    }
  }
  return false;
}

export function installErrorKey(error: unknown): TranslationKey {
  const message = String(error);
  if (/auth\.alternativeJavaRequired/i.test(message))
    return 'alternativeJavaRequired';
  if (/auth\.alternativeAgentConflict/i.test(message))
    return 'alternativeAgentConflict';
  if (/auth\.alternativeProvider/i.test(message))
    return 'alternativeProviderInvalid';
  if (/launch\.alreadyRunning/i.test(message)) return 'gameAlreadyRunning';
  if (/auth\.usernameInvalid/i.test(message)) return 'accountNicknameError';
  if (/auth\.(signInRequired|accountMissing|accountChanged)/i.test(message))
    return 'accountReauth';
  if (/auth\.gameOwnershipRequired/i.test(message)) return 'gameOwnershipRequired';
  if (/auth\.(notOwned|profileMissing)/i.test(message))
    return 'accountOwnership';
  if (/auth\./i.test(message)) return 'accountAuthError';
  if (
    /catalog\..*(apiKey|unauthorized|forbidden)|integrationMissing/i.test(
      message
    )
  )
    return 'curseKeyHelp';
  if (/downloadRestricted|unavailableDownload|restricted/i.test(message))
    return 'contentRestricted';
  if (/dependency/i.test(message)) return 'contentDependency';
  if (/unsafe|archive|packInvalid|manifestInvalid/i.test(message))
    return 'contentUnsafePack';
  if (/cancelled|canceled|context canceled/i.test(message))
    return 'installErrorCancelled';
  if (/checksum|hashMismatch|download.integrity/i.test(message))
    return 'installErrorChecksum';
  if (/javaVersion/i.test(message)) return 'installErrorJavaVersion';
  if (/javaFailed|forgeFailed|neoforgeFailed/i.test(message))
    return 'installErrorJavaFailed';
  if (/javaMissing|javaNotFound|autotune\.javaMissing/i.test(message))
    return 'installErrorJavaMissing';
  if (
    /loaderUnavailable|forgeLegacyUnsupported|unsupported|loaderInvalid|\[install.loader\]/i.test(
      message
    )
  )
    return 'installErrorUnsupportedLoader';
  if (/notInstalled/i.test(message)) return 'notInstalled';
  if (
    /invalidVersion|versionNotFound|invalidId|\[install.(?:invalid|version)\]/i.test(
      message
    )
  )
    return 'installErrorInvalidVersion';
  if (/busy|alreadyInstalling/i.test(message)) return 'installErrorBusy';
  if (
    /network|http|timeout|metadataFetch|loaderMetadata|loaderDownload/i.test(
      message
    )
  )
    return 'installErrorNetwork';
  if (/disk|directory|write|permission|rename|extract|path/i.test(message))
    return 'installErrorDisk';
  return 'installErrorUnknown';
}
