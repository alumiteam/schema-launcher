<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Форкам нужен собственный Microsoft Client ID](CLIENT_ID_POLICE.md#русский)

**Minecraft Java Edition и Horizon на Windows**<br>
У каждой сборки свои моды, миры и настройки запуска.

[**Скачать для Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Сайт](https://schema-launcher.pages.dev/?lang=ru) · [Сообщить об ошибке](https://github.com/alumiteam/schema-launcher/issues)

[English](README.md) · **Русский** · [Українська](README.uk.md) · [Español](README.es.md) · [Polski](README.pl.md) · [Deutsch](README.de.md)

</div>

[![Библиотека Schema с ванильной сборкой, сборкой на Fabric, заметками и таймером](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=ru)

## Первый запуск

1. Распакуйте ZIP из [последнего релиза](https://github.com/alumiteam/schema-launcher/releases/latest) и откройте **Schema Launcher.exe**. Для интерфейса нужен [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Выбери язык и войди через Microsoft, чтобы играть. Локальный профиль и Ely.by доступны для работы с лаунчером. Вход Microsoft требует одобрения приложения сервисом Minecraft.
3. Нажмите **Добавить сборку**, выберите версию игры и загрузчик модов. Скачайте файлы игры и нажмите **Играть**.

### Как сыграть в Horizon

Нажмите **Horizon** на верхней панели и скачайте клиент в Schema. Подготовьте ресурсы из локальной установки **Minecraft 26.3** с помощью Java. Нажмите **Играть** в режиме Horizon.

## Настройте сборку под себя

| Задача | Где начать |
| --- | --- |
| Подобрать совместимые моды из Modrinth и CurseForge | [Управление сборками](https://schema-launcher.pages.dev/docs?lang=ru&topic=mods) |
| Сохранить мир и восстановить его отдельной копией | [Миры и резервные копии](https://schema-launcher.pages.dev/docs?lang=ru&topic=worlds) |
| Проверить Java и подобрать объём памяти | [Настройка Java](https://schema-launcher.pages.dev/docs?lang=ru&topic=java) · [Умная оптимизация](https://schema-launcher.pages.dev/docs?lang=ru&topic=optimization) |
| Изменить тему и расставить виджеты рядом с библиотекой | [Оформление и виджеты](https://schema-launcher.pages.dev/docs?lang=ru&topic=workspace) |

Откройте быстрые действия сочетанием <kbd>Ctrl</kbd> + <kbd>K</kbd>, чтобы найти нужную настройку.

## Для разработчиков

Здесь находятся интерфейс на Svelte, приложение на Rust и Tauri, загрузчик для Windows и [сервер каталога CurseForge](https://schema-launcher.pages.dev/docs?lang=ru&topic=proxy). [Сайт Schema](https://github.com/alumiteam/schema-launcher-site) собирается отдельно.

<details>
<summary>Собрать переносимую версию для Windows x64</summary>

Установите Node.js 24, Rustup и MinGW-w64 с `gcc` и `windres`. Выполните команды в PowerShell из корня проекта.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

EXE, ZIP и контрольная сумма появятся в `build`. Ключ CurseForge хранится на сервере. Для локальной разработки он необязателен.

</details>

[Проверки и выпуск версии](https://schema-launcher.pages.dev/docs?lang=ru&topic=build) · [Руководство по лаунчеру](https://schema-launcher.pages.dev/docs?lang=ru&topic=start)

---

Schema и Horizon — неофициальные проекты. Schema не связан с Mojang или Microsoft. Игра и лицензия Minecraft приобретаются отдельно.

[Справочник](https://schema-launcher.pages.dev/docs?lang=ru) · [Свой виджет](https://schema-launcher.pages.dev/docs?lang=ru&topic=widgets) · [GPLv3](LICENSE)

Код Schema распространяется по GPLv3, сайт и справочник — по AGPLv3. У Minecraft, Horizon, сторонних материалов и библиотек свои условия.
