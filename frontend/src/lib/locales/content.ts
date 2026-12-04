import type { ContentTranslationKey } from '../content.i18n';

export const additionalContentTranslations = {
  pl: {
    mods: 'Mody',
    resourcepacks: 'Pakiety zasobów',
    shaderpacks: 'Pakiety shaderów',
    search: 'Szukaj nazw lub plików',
    import: 'Dodaj pliki',
    folder: 'Otwórz folder',
    refresh: 'Odśwież',
    trash: 'Kosz',
    trashTitle: 'Kosz zawartości',
    trashEmpty: 'Kosz jest pusty',
    trashEmptyHint:
      'Usunięte mody, shadery i pakiety zasobów pozostają tutaj do momentu wyczyszczenia.',
    trashClear: 'Wyczyść kosz',
    trashClearConfirm:
      'Czy trwale usunąć wszystkie pliki z kosza? Tej operacji nie można cofnąć.',
    trashCleared: 'Kosz został wyczyszczony',
    trashRestore: 'Przywróć',
    trashRestored: 'Element został przywrócony',
    trashKindMods: 'Mody',
    trashKindResourcepacks: 'Pakiety zasobów',
    trashKindShaderpacks: 'Shadery',
    trashItemsCount: '{count} elementów',
    browse: 'Znajdź mody',
    browseResourcepacks: 'Znajdź pakiety zasobów',
    browseShaderpacks: 'Znajdź shadery',
    updateMods: 'Zaktualizuj mody',
    updateChecking: 'Sprawdzanie zgodnych aktualizacji…',
    updateDownloading: 'Pobieranie i weryfikacja plików…',
    updateInstalling: 'Instalowanie aktualizacji…',
    updateSummary:
      'Zaktualizowane: {updated} · aktualne: {current} · nierozpoznane: {unmatched} · błędy: {failed}',
    updateAdded: 'Dodano wymagane zależności: {count}.',
    updateBackupHint:
      'Poprzednie wersje pozostają w .schema-mod-backups w folderze instancji.',
    updateUnmatchedHint:
      'Pliki są rozpoznawane na podstawie dokładnych sum kontrolnych Modrinth lub zweryfikowanych danych instalacji CurseForge. Nierozpoznane lokalne mody pozostają bez zmian.',
    updateDetails: 'Wyniki dla poszczególnych modów',
    updateUpdated: 'Zaktualizowano',
    updateCurrent: 'Brak nowszej zgodnej wersji',
    updateUnmatched: 'Nierozpoznany',
    updateFailed: 'Pominięto aktualizację',
    updateCancelled: 'Anulowano',
    updateCancelledSummary:
      'Anulowano aktualizację. Pozostałe mody: {count}. Ukończone aktualizacje zostają zachowane.',
    updateError:
      'Nie udało się zaktualizować modów. Zachowano ich dotychczasowe pliki.',
    updateNetworkError:
      'Katalog jest niedostępny. Sprawdź połączenie i spróbuj ponownie.',
    updateRateLimit:
      'Katalog otrzymał zbyt wiele zapytań. Spróbuj ponownie później.',
    updateKeyError:
      'Nie udało się autoryzować zapytania do CurseForge. Sprawdź ustawienia integracji launchera.',
    updateRestricted: 'Autor lub katalog ogranicza pobieranie tego pliku.',
    updateCompatibility:
      'Ta aktualizacja jest niezgodna z wersją Minecraft lub loaderem tej instancji.',
    updateDependencies:
      'Zależności są sprzeczne lub wyłączone. Sprawdź wymagania tego moda przed aktualizacją.',
    updateChecksum:
      'Pobrany plik nie przeszedł weryfikacji. Zachowano poprzednią wersję moda.',
    updateNotInstalled:
      'Zainstaluj tę instancję i jej loader przed aktualizacją modów.',
    enabled: 'Włączony',
    disabled: 'Wyłączony',
    enable: 'Włącz',
    disable: 'Wyłącz',
    remove: 'Przenieś do kosza',
    name: 'Nazwa / plik',
    size: 'Rozmiar',
    packFolder: 'Folder',
    select: 'Wybierz {name}',
    selectPage: 'Wybierz tę stronę',
    selected: 'Wybrano: {count}',
    total: 'Elementy: {count}',
    previous: 'Poprzednia',
    next: 'Następna',
    page: '{page} / {total}',
    empty:
      'Tu jeszcze nic nie ma. Dodaj pliki lub otwórz folder tej instancji.',
    noMatches: 'Brak pasujących plików.',
    desktop: 'Lokalnymi plikami zarządza się w desktopowej wersji launchera.',
    running: 'Zatrzymaj tę instancję przed zmianą jej plików.',
    installationBusy: 'Poczekaj na zakończenie instalacji tej instancji.',
    modsHint:
      'Importuj mody JAR lub pliki .litemod dla LiteLoader. Ich wersje Minecraft i loadera muszą być zgodne z tą instancją.',
    packsHint:
      'Importuj pakiety ZIP. Możesz tu także zarządzać istniejącymi folderami pakietów.',
    resourceHint: 'Włącz pakiety zasobów w menu Pakiety zasobów w Minecraft.',
    shaderHint:
      'Shadery wymagają moda zgodnego z tą wersją Minecraft i loaderem. Wybierz włączony pakiet w ustawieniach gry.',
    vanillaHint:
      'Vanilla nie wczytuje modów. Wybierz zgodny loader w zakładce Wersja.',
    removeTitle: 'Przenieść wybrane pliki do kosza?',
    removeHint:
      'Pliki można odzyskać z .schema-content-trash w folderze tej instancji.',
    cancel: 'Anuluj',
    loading: 'Odczytywanie lokalnych plików…',
    readError: 'Nie udało się odczytać plików tej instancji.',
    writeError:
      'Nie udało się zmienić plików. Odśwież listę, aby sprawdzić ich stan.',
    pathError:
      'Nazwa pliku lub jego ścieżka jest niebezpieczna albo nie istnieje.',
    collisionError:
      'Plik o tej nazwie już istnieje. Najpierw zmień nazwę lub usuń istniejącą kopię.',
    typeError:
      'Wybierz poprawne mody JAR lub .litemod albo pakiety ZIP, do 512 MB na plik.',
    limitError:
      'Importuj do 100 plików naraz. Lista obsługuje do 2000 elementów; pozostałe znajdziesz w folderze.',
  },
  de: {
    mods: 'Mods',
    resourcepacks: 'Ressourcenpakete',
    shaderpacks: 'Shaderpakete',
    search: 'Namen oder Dateinamen suchen',
    import: 'Dateien hinzufügen',
    folder: 'Ordner öffnen',
    refresh: 'Aktualisieren',
    trash: 'Papierkorb',
    trashTitle: 'Inhalts-Papierkorb',
    trashEmpty: 'Papierkorb ist leer',
    trashEmptyHint:
      'Gelöschte Mods, Shader und Ressourcenpakete bleiben hier erhalten, bis sie endgültig gelöscht werden.',
    trashClear: 'Papierkorb leeren',
    trashClearConfirm:
      'Alle Dateien unwiderruflich aus dem Papierkorb löschen? Dies kann nicht rückgängig gemacht werden.',
    trashCleared: 'Papierkorb geleert',
    trashRestore: 'Wiederherstellen',
    trashRestored: 'Element wiederhergestellt',
    trashKindMods: 'Mods',
    trashKindResourcepacks: 'Ressourcenpakete',
    trashKindShaderpacks: 'Shader',
    trashItemsCount: '{count} Elemente',
    browse: 'Mods finden',
    browseResourcepacks: 'Ressourcenpakete finden',
    browseShaderpacks: 'Shader finden',
    updateMods: 'Mods aktualisieren',
    updateChecking: 'Kompatible Updates werden geprüft…',
    updateDownloading: 'Dateien werden heruntergeladen und geprüft…',
    updateInstalling: 'Updates werden installiert…',
    updateSummary:
      'Aktualisiert: {updated} · aktuell: {current} · unbekannt: {unmatched} · fehlgeschlagen: {failed}',
    updateAdded: 'Erforderliche Abhängigkeiten hinzugefügt: {count}.',
    updateBackupHint:
      'Vorherige Versionen bleiben in .schema-mod-backups im Instanzordner erhalten.',
    updateUnmatchedHint:
      'Dateien werden anhand exakter Modrinth-Prüfsummen oder geprüfter CurseForge-Installationsdaten erkannt. Nicht erkannte lokale Mods bleiben unverändert.',
    updateDetails: 'Ergebnisse für jeden Mod',
    updateUpdated: 'Aktualisiert',
    updateCurrent: 'Keine neuere kompatible Version',
    updateUnmatched: 'Nicht erkannt',
    updateFailed: 'Update übersprungen',
    updateCancelled: 'Abgebrochen',
    updateCancelledSummary:
      'Update abgebrochen. Verbleibende Mods: {count}. Abgeschlossene Updates bleiben erhalten.',
    updateError:
      'Mods konnten nicht aktualisiert werden. Die bisherigen Dateien bleiben erhalten.',
    updateNetworkError:
      'Der Katalog ist nicht verfügbar. Prüfe die Verbindung und versuche es erneut.',
    updateRateLimit:
      'Der Katalog hat zu viele Anfragen erhalten. Versuche es später erneut.',
    updateKeyError:
      'Die CurseForge-Anfrage konnte nicht autorisiert werden. Prüfe die Integrationseinstellungen des Launchers.',
    updateRestricted: 'Der Autor oder Katalog schränkt diesen Download ein.',
    updateCompatibility:
      'Dieses Update ist mit der Minecraft-Version oder dem Modloader dieser Instanz nicht kompatibel.',
    updateDependencies:
      'Abhängigkeiten stehen im Konflikt oder sind deaktiviert. Prüfe die Anforderungen dieses Mods vor dem Update.',
    updateChecksum:
      'Die heruntergeladene Datei hat die Prüfung nicht bestanden. Der vorherige Mod bleibt erhalten.',
    updateNotInstalled:
      'Installiere diese Instanz und ihren Modloader, bevor du Mods aktualisierst.',
    enabled: 'Aktiviert',
    disabled: 'Deaktiviert',
    enable: 'Aktivieren',
    disable: 'Deaktivieren',
    remove: 'In den Papierkorb verschieben',
    name: 'Name / Datei',
    size: 'Größe',
    packFolder: 'Ordner',
    select: '{name} auswählen',
    selectPage: 'Diese Seite auswählen',
    selected: 'Ausgewählt: {count}',
    total: '{count} Elemente',
    previous: 'Zurück',
    next: 'Weiter',
    page: '{page} / {total}',
    empty:
      'Noch keine Dateien. Füge Dateien hinzu oder öffne den Ordner dieser Instanz.',
    noMatches: 'Keine passenden Dateien.',
    desktop: 'Lokale Inhalte werden im Desktop-Launcher verwaltet.',
    running: 'Beende diese Instanz, bevor du ihre Dateien änderst.',
    installationBusy:
      'Warte, bis die Installation dieser Instanz abgeschlossen ist.',
    modsHint:
      'Importiere JAR-Mods oder .litemod-Dateien für LiteLoader. Ihre Minecraft- und Loaderversionen müssen zu dieser Instanz passen.',
    packsHint:
      'Importiere ZIP-Pakete. Auch vorhandene Paketordner lassen sich hier verwalten.',
    resourceHint:
      'Aktiviere Ressourcenpakete im Ressourcenpaketmenü von Minecraft.',
    shaderHint:
      'Shader benötigen einen Mod, der mit dieser Minecraft-Version und dem Loader kompatibel ist. Wähle das aktivierte Paket in den Spieleinstellungen.',
    vanillaHint:
      'Vanilla lädt keine Mods. Wähle einen kompatiblen Modloader im Reiter Version.',
    removeTitle: 'Ausgewählte Inhalte in den Papierkorb verschieben?',
    removeHint:
      'Die Dateien können aus .schema-content-trash im Ordner dieser Instanz wiederhergestellt werden.',
    cancel: 'Abbrechen',
    loading: 'Lokale Inhalte werden gelesen…',
    readError: 'Die Inhalte dieser Instanz konnten nicht gelesen werden.',
    writeError:
      'Inhalte konnten nicht geändert werden. Aktualisiere die Liste, um die Dateien zu prüfen.',
    pathError: 'Der Dateiname oder Inhaltspfad ist unsicher oder fehlt.',
    collisionError:
      'Eine Datei mit diesem Namen existiert bereits. Benenne die vorhandene Kopie zuerst um oder entferne sie.',
    typeError:
      'Wähle gültige JAR- oder .litemod-Mods oder ZIP-Pakete mit bis zu 512 MB pro Datei.',
    limitError:
      'Importiere bis zu 100 Dateien auf einmal. Listen unterstützen bis zu 2000 Elemente; weitere findest du im Ordner.',
  },
} as const satisfies Record<'pl' | 'de', Record<ContentTranslationKey, string>>;
