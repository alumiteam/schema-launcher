import type { instanceDesktopTranslations } from '../instance-desktop.i18n';

export const additionalDesktopTranslations = {
  pl: {
    desktopLaunch: 'Graj',
    desktopInstances: 'Instancje',
    desktopFolder: 'Folder',
    desktopConsole: 'Konsola',
    desktopCatalog: 'Przeglądaj modpacki',
    desktopEmptyHint:
      'Dodaj Minecraft lub modpack. Każda instancja ma własną ikonę i pliki gry.',
    desktopSelectHint: 'Wybierz instancję, aby zobaczyć dostępne działania.',
    desktopEdit: 'Edytuj instancję',
    desktopMods: 'Mody i pliki',
    desktopRemove: 'Usuń instancję',
    desktopReady: 'Gotowa do gry',
    desktopNotInstalled: 'Wymaga pobrania',
    desktopDownloadAndPlay: 'Pobierz i graj',
    desktopPreparing: 'Przygotowywanie…',
    desktopAnotherRunning:
      'Zatrzymaj działającą instancję, aby uruchomić inną.',
    desktopCount: 'Instancje: {count}',
    desktopVersion: 'Wersja Minecraft',
    desktopClearSearch: 'Wyczyść wyszukiwanie',
    desktopOpenHint: 'Kliknij dwukrotnie lub naciśnij Enter, aby grać',
  },
  de: {
    desktopLaunch: 'Spielen',
    desktopInstances: 'Instanzen',
    desktopFolder: 'Ordner',
    desktopConsole: 'Konsole',
    desktopCatalog: 'Modpacks durchsuchen',
    desktopEmptyHint:
      'Füge Minecraft oder ein Modpack hinzu. Jede Instanz erhält ein eigenes Symbol und eigene Spieldateien.',
    desktopSelectHint: 'Wähle eine Instanz, um ihre Aktionen anzuzeigen.',
    desktopEdit: 'Instanz bearbeiten',
    desktopMods: 'Mods und Dateien',
    desktopRemove: 'Instanz entfernen',
    desktopReady: 'Bereit zum Spielen',
    desktopNotInstalled: 'Download erforderlich',
    desktopDownloadAndPlay: 'Herunterladen und spielen',
    desktopPreparing: 'Vorbereitung…',
    desktopAnotherRunning:
      'Beende die laufende Instanz, um eine andere zu starten.',
    desktopCount: 'Instanzen: {count}',
    desktopVersion: 'Minecraft-Version',
    desktopClearSearch: 'Suche löschen',
    desktopOpenHint: 'Doppelklick oder Enter zum Spielen',
  },
} as const satisfies Record<
  'pl' | 'de',
  Record<keyof typeof instanceDesktopTranslations, string>
>;
