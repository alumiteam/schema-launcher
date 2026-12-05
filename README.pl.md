<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Forki muszą używać własnego identyfikatora klienta Microsoft](CLIENT_ID_POLICE.md#english)

**Minecraft Java Edition i Horizon w Windows**<br>
Każda instancja ma własne mody, światy i ustawienia uruchamiania.

[**Pobierz dla Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Witryna](https://schema-launcher.pages.dev/?lang=pl) · [Zgłoś błąd](https://github.com/alumiteam/schema-launcher/issues)

[English](README.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · [Español](README.es.md) · **Polski** · [Deutsch](README.de.md)

</div>

[![Biblioteka Schema z instancjami Vanilla i Fabric, notatkami i minutnikiem](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=pl)

## Pierwsze uruchomienie

1. Rozpakuj ZIP z [najnowszego wydania](https://github.com/alumiteam/schema-launcher/releases/latest) i otwórz **Schema Launcher.exe**. Interfejs wymaga [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Wybierz język i zaloguj się przez Microsoft, aby grać. Profile lokalne i Ely.by służą do obsługi launchera. Logowanie przez Microsoft wymaga zatwierdzenia aplikacji przez Minecraft Services.
3. Wybierz **Dodaj instancję**, wskaż wersję gry i loader modów. Pobierz pliki gry i kliknij **Graj**.

### Zagraj w Horizon

Kliknij **Horizon** na górnym pasku i pobierz klienta w Schema. Przygotuj zasoby z lokalnej instalacji **Minecraft 26.3** za pomocą Javy. Kliknij **Graj** w trybie Horizon.

## Dostosuj instancję

| Zadanie | Od czego zacząć |
| --- | --- |
| Wyszukaj zgodne mody w Modrinth i CurseForge | [Menedżer instancji](https://schema-launcher.pages.dev/docs?lang=pl&topic=mods) |
| Utwórz kopię świata i przywróć ją jako osobny zapis | [Światy i kopie zapasowe](https://schema-launcher.pages.dev/docs?lang=pl&topic=worlds) |
| Sprawdź Javę i dobierz limit pamięci | [Konfiguracja Javy](https://schema-launcher.pages.dev/docs?lang=pl&topic=java) · [Inteligentna optymalizacja](https://schema-launcher.pages.dev/docs?lang=pl&topic=optimization) |
| Zmień motyw i rozmieść widżety obok biblioteki | [Wygląd i widżety](https://schema-launcher.pages.dev/docs?lang=pl&topic=workspace) |

Naciśnij <kbd>Ctrl</kbd> + <kbd>K</kbd>, aby wyszukać ustawienie lub działanie.

## Dla programistów

To repozytorium zawiera interfejs Svelte, aplikację w Rust i Tauri, program rozruchowy Windows oraz [serwer pośredniczący katalogu CurseForge](https://schema-launcher.pages.dev/docs?lang=pl&topic=proxy). [Witryna Schema](https://github.com/alumiteam/schema-launcher-site) jest kompilowana osobno.

<details>
<summary>Zbuduj przenośną wersję dla Windows x64</summary>

Zainstaluj Node.js 24, Rustup i MinGW-w64 z `gcc` oraz `windres`. Uruchom polecenia w PowerShell z katalogu głównego repozytorium.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

Plik EXE, archiwum ZIP i sumę kontrolną znajdziesz w `build`. Klucz CurseForge jest przechowywany na serwerze. W pracy lokalnej jest opcjonalny.

</details>

[Testy i wydania](https://schema-launcher.pages.dev/docs?lang=pl&topic=build) · [Instrukcja launchera](https://schema-launcher.pages.dev/docs?lang=pl&topic=start)

---

Schema i Horizon to nieoficjalne projekty. Schema jest niezależny od Mojang i Microsoft. Grę i licencję Minecraft należy nabyć osobno.

[Poradnik](https://schema-launcher.pages.dev/docs?lang=pl) · [Własny widżet](https://schema-launcher.pages.dev/docs?lang=pl&topic=widgets) · [GPLv3](LICENSE)

Kod Schema ma licencję GPLv3, a witryna i poradnik AGPLv3. Minecraft, Horizon, materiały i biblioteki innych autorów mają odrębne warunki.
