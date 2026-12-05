<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Forks benötigen eine eigene Microsoft Client ID](CLIENT_ID_POLICE.md#english)

**Minecraft Java Edition und Horizon unter Windows**<br>
Jede Instanz hat eigene Mods, Welten und Starteinstellungen.

[**Für Windows x64 herunterladen**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Website](https://schema-launcher.pages.dev/?lang=de) · [Problem melden](https://github.com/alumiteam/schema-launcher/issues)

[English](README.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · [Español](README.es.md) · [Polski](README.pl.md) · **Deutsch**

</div>

[![Schema-Bibliothek mit einer Vanilla-Instanz, einer Fabric-Instanz, Notizen und einem Timer](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=de)

## Erster Start

1. Entpacke die ZIP-Datei der [neuesten Version](https://github.com/alumiteam/schema-launcher/releases/latest) und öffne **Schema Launcher.exe**. Die Oberfläche benötigt [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Wähle eine Sprache und melde dich zum Spielen bei Microsoft an. Lokale Profile und Ely.by stehen im Launcher zur Verfügung. Minecraft Services muss die App für die Microsoft-Anmeldung freigeben.
3. Wähle **Instanz hinzufügen**, eine Spielversion und einen Modloader. Lade die Spieldateien herunter und klicke auf **Spielen**.

### Horizon spielen

Wähle **Horizon** in der oberen Leiste und lade den Client in Schema herunter. Bereite die Ressourcen mit Java aus einer lokalen Installation von **Minecraft 26.3** vor. Klicke im Horizon-Modus auf **Spielen**.

## Instanzen anpassen

| Aufgabe | Einstieg |
| --- | --- |
| Kompatible Mods auf Modrinth und CurseForge finden | [Instanzverwaltung](https://schema-launcher.pages.dev/docs?lang=de&topic=mods) |
| Eine Welt sichern und als separaten Spielstand wiederherstellen | [Welten und Sicherungen](https://schema-launcher.pages.dev/docs?lang=de&topic=worlds) |
| Java prüfen und ein Speicherlimit festlegen | [Java einrichten](https://schema-launcher.pages.dev/docs?lang=de&topic=java) · [Intelligente Optimierung](https://schema-launcher.pages.dev/docs?lang=de&topic=optimization) |
| Design ändern und Widgets neben der Bibliothek anordnen | [Darstellung und Widgets](https://schema-launcher.pages.dev/docs?lang=de&topic=workspace) |

Drücke <kbd>Strg</kbd> + <kbd>K</kbd>, um eine Einstellung oder Aktion zu suchen.

## Entwicklung

Dieses Repository enthält die Svelte-Oberfläche, die Anwendung in Rust und Tauri, das Windows-Startprogramm und den [Proxy für den CurseForge-Katalog](https://schema-launcher.pages.dev/docs?lang=de&topic=proxy). Die [Schema-Website](https://github.com/alumiteam/schema-launcher-site) wird separat gebaut.

<details>
<summary>Portable Version für Windows x64 erstellen</summary>

Installiere Node.js 24, Rustup und MinGW-w64 mit `gcc` und `windres`. Führe die folgenden Befehle in PowerShell im Stammverzeichnis des Repositorys aus.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

EXE, ZIP und Prüfsumme liegen in `build`. Der Proxy verwaltet den CurseForge-Schlüssel. Für die lokale Entwicklung ist er optional.

</details>

[Prüfungen und Veröffentlichungen](https://schema-launcher.pages.dev/docs?lang=de&topic=build) · [Launcher-Anleitung](https://schema-launcher.pages.dev/docs?lang=de&topic=start)

---

Schema und Horizon sind inoffizielle Projekte. Schema ist unabhängig von Mojang und Microsoft. Minecraft und die Spiellizenz sind separat erhältlich.

[Handbuch](https://schema-launcher.pages.dev/docs?lang=de) · [Eigenes Widget](https://schema-launcher.pages.dev/docs?lang=de&topic=widgets) · [GPLv3](LICENSE)

Der Code von Schema steht unter GPLv3, Website und Handbuch unter AGPLv3. Für Minecraft, Horizon und Inhalte und Bibliotheken Dritter gelten eigene Bedingungen.
