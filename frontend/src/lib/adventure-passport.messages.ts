export const adventurePassportEnglish = {
  title: 'Adventure passport',
  commandDescription:
    'Explore your build’s history, its DNA and world backups.',
  quickActionDescription:
    'A local build history and an overview of your worlds in one passport.',
  intro: 'Your worlds. Your build. A story worth keeping.',
  identity: 'Build DNA',
  identityHelp:
    'This emblem grows from a sampled fingerprint of your Minecraft setup and mod files. The same setup produces the same emblem; it is not a full integrity check.',
  observedChapters: 'Recorded chapters',
  modCount: 'Mod files',
  worldCount: 'Local worlds',
  loading: 'Reading your adventure…',
  refresh: 'Refresh passport',
  desktopOnly:
    'Open this passport in the desktop app to read your worlds and save chapters.',
  error: 'Could not read the passport. Refresh to try again.',
  captureError:
    'Could not record this chapter. Your existing chapters are still saved.',
  historyWarning:
    'Some passport data could not be read. Refresh before relying on this view.',
  backupWarning:
    'Backup information is unavailable. Open Worlds to check your backups.',
  worldsWarning:
    'Local worlds could not be read. Refresh or open Worlds to check this instance.',
  inventoryWarning:
    'Some mod files could not be inspected. This fingerprint may be incomplete.',
  configuration: 'Current setup',
  vanilla: 'Vanilla',
  unknownVersion: 'Version unknown',
  worldsTitle: 'Worlds in your care',
  worldsHelp:
    'Backup status compares the latest backup date with the world metadata’s modification date. These dates do not guarantee that every world change is backed up.',
  manageWorlds: 'Worlds & backups',
  noWorlds: 'Your next world starts here.',
  noWorldsHelp:
    'Local worlds will appear after you create or import them in this instance.',
  modifiedAt: 'World metadata updated {date}',
  backupCurrent: 'Backup after recorded update',
  backupStale: 'Recorded update after backup',
  backupNone: 'No saved backup',
  backupUnknown: 'Backup status unknown',
  latestBackup: 'Latest backup {date}',
  unknownDate: 'Date unknown',
  timelineTitle: 'Chapters of this build',
  timelineHelp: 'Select a chapter to see how your current setup has changed.',
  noChapters: 'The first page is yours.',
  noChaptersHelp:
    'Record your current setup and leave a note. Earlier history has not been observed.',
  firstObserved: 'First recorded chapter',
  firstObservedHelp:
    'Recording began here. This is not the creation date of your world or instance.',
  chapter: 'Chapter {number}',
  noteLabel: 'A note for this chapter',
  notePlaceholder:
    'A new modpack, a world with friends, the start of something…',
  record: 'Record chapter',
  recordFirst: 'Record the first chapter',
  recording: 'Recording…',
  recorded: 'Chapter recorded. Your current setup has a place in the story.',
  noteHelp:
    'Only a setup snapshot and your note are saved. This does not back up your worlds or mod files.',
  retention: 'Up to {count} recent chapters are kept.',
  compareTitle: 'What changed?',
  comparedWith: 'Current setup compared with {date}',
  noBaseline: 'Record a chapter to start comparing your setup.',
  noChanges: 'The same setup, a new adventure.',
  noChangesHelp:
    'No differences were found in the inspected mod files, Minecraft version or loader.',
  versionChanged: 'Minecraft version',
  loaderChanged: 'Mod loader',
  loaderVersionChanged: 'Loader version',
  modsAdded: 'Added',
  modsRemoved: 'Removed',
  modsChanged: 'Changed',
  enabled: 'Enabled',
  disabled: 'Disabled',
  contentChanged: 'Mod file changed',
  fileRenamed: 'Mod file renamed',
  showMore: 'Show {count} more',
  showLess: 'Show less',
  runningHint:
    'Minecraft is running. A chapter records the setup visible right now.',
} as const;

export type AdventurePassportTranslationKey =
  keyof typeof adventurePassportEnglish;
export type AdventurePassportMessages = Record<
  AdventurePassportTranslationKey,
  string
>;
