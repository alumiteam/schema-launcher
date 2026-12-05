<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Forks must use their own Microsoft Client ID](CLIENT_ID_POLICE.md#english)

**Minecraft Java Edition and Horizon on Windows**<br>
Keep mods, worlds and launch settings separate for each instance.

[**Download for Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Website](https://schema-launcher.pages.dev/) · [Report an issue](https://github.com/alumiteam/schema-launcher/issues)

**English** · [Русский](README.ru.md) · [Українська](README.uk.md) · [Español](README.es.md) · [Polski](README.pl.md) · [Deutsch](README.de.md)

</div>

[![Schema library with a vanilla instance, a Fabric instance, notes and a session timer](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/)

## First launch

1. Extract the ZIP from the [latest release](https://github.com/alumiteam/schema-launcher/releases/latest) and open **Schema Launcher.exe**. The interface requires [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Choose a language and sign in with Microsoft to play. Local and Ely.by profiles can open the launcher. Microsoft sign-in requires app approval from Minecraft Services.
3. Choose **Add instance**, pick a game version and mod loader, then download the game files and select **Play**.

### Play Horizon

Select **Horizon** in the top bar and download the client in Schema. Use Java to prepare its assets from a local **Minecraft 26.3** installation. Select **Play** in Horizon mode.

## Make each instance your own

| Task | Where to start |
| --- | --- |
| Find compatible mods on Modrinth and CurseForge | [Instance manager](https://schema-launcher.pages.dev/docs?lang=en&topic=mods) |
| Back up a world and restore it as a separate save | [Worlds and backups](https://schema-launcher.pages.dev/docs?lang=en&topic=worlds) |
| Check Java and choose a memory limit | [Java setup](https://schema-launcher.pages.dev/docs?lang=en&topic=java) · [Smart optimization](https://schema-launcher.pages.dev/docs?lang=en&topic=optimization) |
| Change the theme and arrange widgets around the library | [Appearance and widgets](https://schema-launcher.pages.dev/docs?lang=en&topic=workspace) |

Press <kbd>Ctrl</kbd> + <kbd>K</kbd> to find a setting or action.

## Development

This repository contains the Svelte interface, the Rust and Tauri app, the Windows bootstrapper and the [CurseForge catalog proxy](https://schema-launcher.pages.dev/docs?lang=en&topic=proxy). The [Schema website](https://github.com/alumiteam/schema-launcher-site) builds separately.

<details>
<summary>Build the Windows x64 portable version</summary>

Install Node.js 24, Rustup and MinGW-w64 with `gcc` and `windres`. Run these commands in PowerShell from the repository root.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

Find the EXE, ZIP and checksum in `build`. The CurseForge key is held by the proxy and is optional for local development.

</details>

[Build checks and releases](https://schema-launcher.pages.dev/docs?lang=en&topic=build) · [Launcher guide](https://schema-launcher.pages.dev/docs?lang=en&topic=start)

---

Schema and Horizon are unofficial projects. Schema is independent of Mojang and Microsoft. Minecraft and its license are sold separately.

[Guide](https://schema-launcher.pages.dev/docs?lang=en) · [Build a widget](https://schema-launcher.pages.dev/docs?lang=en&topic=widgets) · [GPLv3](LICENSE)

Schema code is GPLv3. The site and its guide use AGPLv3. Minecraft, Horizon, third-party assets and dependencies have separate terms.
