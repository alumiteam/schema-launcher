<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="88" alt="">

# Schema Launcher

[![License GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-b32630?logo=gnu&logoColor=white)](LICENSE)

[Los forks deben usar su propio Client ID de Microsoft](CLIENT_ID_POLICE.md#english)

**Minecraft Java Edition y Horizon en Windows**<br>
Cada instancia tiene sus propios mods, mundos y ajustes de inicio.

[**Descargar para Windows x64**](https://github.com/alumiteam/schema-launcher/releases/latest) · [Sitio web](https://schema-launcher.pages.dev/?lang=es) · [Informar de un problema](https://github.com/alumiteam/schema-launcher/issues)

[English](README.md) · [Русский](README.ru.md) · [Українська](README.uk.md) · **Español** · [Polski](README.pl.md) · [Deutsch](README.de.md)

</div>

[![Biblioteca de Schema con instancias de Vanilla y Fabric, notas y temporizador](https://raw.githubusercontent.com/alumiteam/schema-launcher-site/main/public/screens/home.png)](https://schema-launcher.pages.dev/?lang=es)

## Primer inicio

1. Descomprime el ZIP de la [última versión](https://github.com/alumiteam/schema-launcher/releases/latest) y abre **Schema Launcher.exe**. La interfaz requiere [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Elige un idioma e inicia sesión con Microsoft para jugar. Los perfiles locales y de Ely.by sirven para usar el lanzador. Minecraft Services debe aprobar el inicio de sesión con Microsoft.
3. Selecciona **Añadir instancia**, elige una versión del juego y un cargador de mods, descarga los archivos y pulsa **Jugar**.

### Jugar a Horizon

Pulsa **Horizon** en la barra superior y descarga el cliente desde Schema. Usa Java para preparar sus recursos desde una instalación local de **Minecraft 26.3**. Pulsa **Jugar** en el modo Horizon.

## Personaliza cada instancia

| Tarea | Por dónde empezar |
| --- | --- |
| Encontrar mods compatibles en Modrinth y CurseForge | [Gestor de instancias](https://schema-launcher.pages.dev/docs?lang=es&topic=mods) |
| Guardar un mundo y restaurarlo como una copia independiente | [Mundos y copias de seguridad](https://schema-launcher.pages.dev/docs?lang=es&topic=worlds) |
| Comprobar Java y elegir un límite de memoria | [Configuración de Java](https://schema-launcher.pages.dev/docs?lang=es&topic=java) · [Optimización inteligente](https://schema-launcher.pages.dev/docs?lang=es&topic=optimization) |
| Cambiar el tema y organizar los widgets junto a la biblioteca | [Apariencia y widgets](https://schema-launcher.pages.dev/docs?lang=es&topic=workspace) |

Pulsa <kbd>Ctrl</kbd> + <kbd>K</kbd> para buscar un ajuste o una acción.

## Desarrollo

Este repositorio contiene la interfaz de Svelte, la aplicación de Rust y Tauri, el cargador de Windows y el [proxy del catálogo de CurseForge](https://schema-launcher.pages.dev/docs?lang=es&topic=proxy). El [sitio de Schema](https://github.com/alumiteam/schema-launcher-site) se compila por separado.

<details>
<summary>Compilar la versión portátil para Windows x64</summary>

Instala Node.js 24, Rustup y MinGW-w64 con `gcc` y `windres`. Ejecuta estos comandos en PowerShell desde la raíz del repositorio.

```powershell
rustup toolchain install 1.98.0-x86_64-pc-windows-gnu
npm --prefix frontend ci
.\build\build-release.ps1
```

Encontrarás el EXE, el ZIP y la suma de comprobación en `build`. El servidor guarda la clave de CurseForge. Es opcional para el desarrollo local.

</details>

[Comprobaciones y publicación](https://schema-launcher.pages.dev/docs?lang=es&topic=build) · [Guía del lanzador](https://schema-launcher.pages.dev/docs?lang=es&topic=start)

---

Schema y Horizon son proyectos no oficiales. Schema es independiente de Mojang y Microsoft. El juego y la licencia de Minecraft se adquieren por separado.

[Guía](https://schema-launcher.pages.dev/docs?lang=es) · [Crea un widget](https://schema-launcher.pages.dev/docs?lang=es&topic=widgets) · [GPLv3](LICENSE)

El código de Schema usa GPLv3. El sitio y la guía usan AGPLv3. Minecraft, Horizon, los recursos y las bibliotecas de terceros tienen sus propios términos.
