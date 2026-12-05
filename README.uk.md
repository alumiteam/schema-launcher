<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Форкам потрібен власний Microsoft Client ID](CLIENT_ID_POLICE.md#english)

**Minecraft Java Edition і Horizon у Windows**<br>
Кожна збірка має власні моди, світи й налаштування запуску.

[**Завантажити для Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Сайт](https://schema-launcher.pages.dev/?lang=uk) · [Повідомити про помилку](https://github.com/alumiteam/schema-launcher/issues)

[English](README.md) · [Русский](README.ru.md) · **Українська** · [Español](README.es.md) · [Polski](README.pl.md) · [Deutsch](README.de.md)

</div>

[![Бібліотека Schema зі збірками Vanilla і Fabric, нотатками та таймером](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=uk)

## Перший запуск

1. Розпакуйте ZIP з [останнього випуску](https://github.com/alumiteam/schema-launcher/releases/latest) та відкрийте **Schema Launcher.exe**. Для інтерфейсу потрібен [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Вибери мову й увійди через Microsoft, щоб грати. Локальний профіль та Ely.by доступні для роботи з лаунчером. Вхід Microsoft потребує схвалення застосунку службою Minecraft.
3. Натисніть **Додати збірку**, виберіть версію гри й завантажувач модів. Завантажте файли гри та натисніть **Грати**.

### Як зіграти в Horizon

Виберіть **Horizon** на верхній панелі й завантажте клієнт у Schema. Підготуйте ресурси з локальної інсталяції **Minecraft 26.3** за допомогою Java. Натисніть **Грати** в режимі Horizon.

## Налаштуйте збірку

| Завдання | З чого почати |
| --- | --- |
| Знайти сумісні моди в Modrinth і CurseForge | [Керування збірками](https://schema-launcher.pages.dev/docs?lang=uk&topic=mods) |
| Зберегти світ і відновити його окремою копією | [Світи й резервні копії](https://schema-launcher.pages.dev/docs?lang=uk&topic=worlds) |
| Перевірити Java й вибрати обсяг пам’яті | [Налаштування Java](https://schema-launcher.pages.dev/docs?lang=uk&topic=java) · [Розумна оптимізація](https://schema-launcher.pages.dev/docs?lang=uk&topic=optimization) |
| Змінити тему й розмістити віджети поруч із бібліотекою | [Оформлення й віджети](https://schema-launcher.pages.dev/docs?lang=uk&topic=workspace) |

Натисніть <kbd>Ctrl</kbd> + <kbd>K</kbd>, щоб знайти налаштування або дію.

## Для розробників

Тут містяться інтерфейс Svelte, застосунок на Rust і Tauri, завантажувач для Windows і [проксі каталогу CurseForge](https://schema-launcher.pages.dev/docs?lang=uk&topic=proxy). [Сайт Schema](https://github.com/alumiteam/schema-launcher-site) збирається окремо.

<details>
<summary>Зібрати портативну версію для Windows x64</summary>

Установіть Node.js 24, Rustup і MinGW-w64 з `gcc` та `windres`. Виконайте команди в PowerShell з кореня репозиторію.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

EXE, ZIP і контрольна сума з’являться в `build`. Ключ CurseForge зберігається на сервері. Для локальної розробки він необов’язковий.

</details>

[Перевірки й випуски](https://schema-launcher.pages.dev/docs?lang=uk&topic=build) · [Посібник із лаунчера](https://schema-launcher.pages.dev/docs?lang=uk&topic=start)

---

Schema та Horizon — неофіційні проєкти. Schema не пов’язаний з Mojang або Microsoft. Гра й ліцензія Minecraft купуються окремо.

[Довідник](https://schema-launcher.pages.dev/docs?lang=uk) · [Власний віджет](https://schema-launcher.pages.dev/docs?lang=uk&topic=widgets) · [GPLv3](LICENSE)

Код Schema поширюється за GPLv3, сайт і довідник — за AGPLv3. Minecraft, Horizon, сторонні матеріали й бібліотеки мають власні умови.
