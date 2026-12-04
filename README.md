<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

**Minecraft Java Edition и Horizon на Windows**  
У каждой сборки свои моды, миры и настройки запуска.

[**Скачать для Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest)　·　[Сайт](https://schema-launcher.pages.dev/?lang=ru)　·　[Сообщить об ошибке](https://github.com/alumiteam/schema-launcher/issues)

</div>

[![Библиотека Schema с ванильной сборкой Moss Valley, сборкой на Fabric, заметками и таймером](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=ru)

## Первый запуск

1. Распакуйте ZIP из [последнего релиза](https://github.com/alumiteam/schema-launcher/releases/latest) и откройте **Schema Launcher.exe**. Для интерфейса нужен [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Выберите язык и профиль. Доступны локальный профиль, Ely.by и Microsoft. Вход Microsoft зависит от одобрения приложения сервисом Minecraft.
3. Нажмите **Добавить сборку**, выберите версию игры и загрузчик модов. Скачайте файлы игры и нажмите **Играть**.

### Как сыграть в Horizon

Нажмите значок **Horizon** на верхней панели и скачайте клиент прямо в Schema. Подготовьте его ресурсы из локальной установки **Minecraft 26.3** с помощью Java. Затем нажмите **Играть** в режиме Horizon.

## Настройте сборку под себя

| Задача | Где начать |
| --- | --- |
| Подобрать моды из Modrinth и CurseForge под версию игры и загрузчик | [Управление сборками](https://schema-launcher.pages.dev/docs?lang=ru&topic=mods) |
| Сохранить мир перед экспериментом и восстановить его отдельной копией | [Миры и резервные копии](https://schema-launcher.pages.dev/docs?lang=ru&topic=worlds) |
| Проверить Java и подобрать объём памяти для игры | [Java](https://schema-launcher.pages.dev/docs?lang=ru&topic=java) · [Умная оптимизация](https://schema-launcher.pages.dev/docs?lang=ru&topic=optimization) |
| Изменить тему и расставить виджеты рядом с библиотекой | [Оформление и виджеты](https://schema-launcher.pages.dev/docs?lang=ru&topic=workspace) |

Откройте быстрые действия сочетанием <kbd>Ctrl</kbd> + <kbd>K</kbd>, чтобы найти нужную настройку.

## Для разработчиков

В этом репозитории находятся интерфейс на Svelte, приложение на Rust и Tauri, загрузчик для Windows и [сервер каталога CurseForge](https://schema-launcher.pages.dev/docs?lang=ru&topic=proxy). [Сайт Schema](https://github.com/alumiteam/schema-launcher-site) собирается отдельно.

<details>
<summary>Собрать переносимую версию для Windows x64</summary>

Установите Node.js 24, Rustup и MinGW-w64 с `gcc` и `windres`. Из корня проекта выполните в PowerShell

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

EXE, ZIP и контрольная сумма появятся в `build`. Ключ CurseForge для сборки не нужен.

</details>

[Проверки и выпуск версии](https://schema-launcher.pages.dev/docs?lang=ru&topic=build) · [Справочник](https://schema-launcher.pages.dev/docs?lang=ru&topic=start)

---

Schema и Horizon — неофициальные проекты. Schema не связан с Mojang или Microsoft. Лаунчер не включает игру или лицензию Minecraft.

[Справочник](https://schema-launcher.pages.dev/docs?lang=ru) · [Свой виджет](https://schema-launcher.pages.dev/docs?lang=ru&topic=widgets) · [GPLv3](LICENSE)

Код Schema распространяется по GPLv3, сайт и справочник — по AGPLv3. У Minecraft, Horizon, сторонних материалов и библиотек свои условия.
