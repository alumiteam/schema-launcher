import type { Instance } from './model';
import { featureTranslations } from './features.i18n';
import { welcomeTranslations } from './welcome.i18n';
import { experienceTranslations } from './experience.i18n';
import { widgetTranslations } from './widgets.i18n';
import { managerTranslations } from './manager.i18n';
import { consoleTranslations } from './console.i18n';
import { settingsTranslations } from './settings.i18n';
import { iconTranslations } from './icons.i18n';
import { launchTranslations } from './launch.i18n';
import { playtimeTranslations } from './playtime.i18n';
import { instanceTranslations } from './instances.i18n';
import { quickActionsTranslations } from './quick-actions.i18n';
import { worldBackupsTranslations } from './world-backups.i18n';
import { autoTuneTranslations } from './auto-tune.i18n';
import { modConflictTranslations } from './mod-conflicts.i18n';
import { javaRuntimeTranslations } from './java-runtime.i18n';
import { microsoftAuthTranslations } from './microsoft-auth.i18n';
import { developerTranslations } from './developer.i18n';
import { developerToolsTranslations } from './developer-tools.i18n';
import { skinTranslations } from './skins.i18n';
import { screenshotViewerTranslations } from './screenshot-viewer.i18n';
import { polishTranslations } from './locales/pl';
import { germanTranslations } from './locales/de';

const baseLocales = ['en', 'ru', 'uk', 'es'] as const;
export const locales = [...baseLocales, 'pl', 'de'] as const;
export type Locale = (typeof locales)[number];
export const languageNames: Record<Locale, string> = {
  en: 'English',
  ru: 'Русский',
  uk: 'Українська',
  es: 'Español',
  pl: 'Polski',
  de: 'Deutsch',
};

// The original languages share rows; additional languages use complete keyed
// dictionaries checked against the same TranslationKey type below.
const translations = {
  ...featureTranslations,
  ...welcomeTranslations,
  ...experienceTranslations,
  ...widgetTranslations,
  ...managerTranslations,
  ...consoleTranslations,
  ...settingsTranslations,
  ...iconTranslations,
  ...launchTranslations,
  ...playtimeTranslations,
  ...instanceTranslations,
  ...quickActionsTranslations,
  ...worldBackupsTranslations,
  ...autoTuneTranslations,
  ...modConflictTranslations,
  ...javaRuntimeTranslations,
  ...microsoftAuthTranslations,
  ...developerTranslations,
  ...developerToolsTranslations,
  ...skinTranslations,
  ...screenshotViewerTranslations,
  downloadDesktopOnly: [
    'Downloading Minecraft is available in the desktop app.',
    'Скачивание Minecraft доступно в приложении.',
    'Завантаження Minecraft доступне в застосунку.',
    'La descarga de Minecraft está disponible en la aplicación.',
  ],
  installErrorJavaVersion: [
    'This installation requires another Java version. Select a compatible Java executable in launch settings and retry.',
    'Для этой сборки нужна другая версия Java. Выбери совместимый файл Java в настройках запуска и повтори попытку.',
    'Для цієї збірки потрібна інша версія Java. Вибери сумісний файл Java в налаштуваннях запуску й спробуй ще раз.',
    'Esta instalación necesita otra versión de Java. Elige un ejecutable compatible en los ajustes de inicio y reinténtalo.',
  ],
  installErrorJavaFailed: [
    'Java could not run the installer. Check the Java executable in launch settings and retry.',
    'Java не смогла запустить установщик. Проверь файл Java в настройках запуска и повтори попытку.',
    'Java не змогла запустити інсталятор. Перевір файл Java в налаштуваннях запуску й спробуй ще раз.',
    'Java no pudo ejecutar el instalador. Revisa el ejecutable de Java y reinténtalo.',
  ],
  catalogOffline: [
    'Connection unavailable · using the saved catalog',
    'Нет соединения · используется сохранённый каталог',
    'Немає з’єднання · використовується збережений каталог',
    'Sin conexión · se usa el catálogo guardado',
  ],
  installerIntro: [
    'Choose an official Minecraft version and a mod loader. Download the game or save a configuration for later.',
    'Выбери официальную версию Minecraft и загрузчик модов. Скачай игру или сохрани конфигурацию на потом.',
    'Вибери офіційну версію Minecraft і завантажувач модів. Завантаж гру або збережи конфігурацію на потім.',
    'Elige una versión oficial de Minecraft y un cargador de mods. Descarga el juego o guarda una configuración para después.',
  ],
  catalogLoading: [
    'Loading official versions…',
    'Загрузка официальных версий…',
    'Завантаження офіційних версій…',
    'Cargando versiones oficiales…',
  ],
  catalogLive: [
    'Official version catalog',
    'Официальный каталог версий',
    'Офіційний каталог версій',
    'Catálogo oficial de versiones',
  ],
  catalogCached: [
    'Saved catalog · refresh to check for updates',
    'Сохранённый каталог · обнови, чтобы проверить новые версии',
    'Збережений каталог · онови, щоб перевірити нові версії',
    'Catálogo guardado · actualiza para buscar novedades',
  ],
  catalogFetchFailed: [
    'The official catalog is out of reach for a moment. Try refreshing it shortly.',
    'Официальный каталог пока вне зоны связи. Попробуй обновить его чуть позже.',
    'Офіційний каталог поки поза зоною зв’язку. Спробуй оновити його трохи пізніше.',
    'El catálogo oficial está fuera de alcance por un momento. Intenta actualizarlo dentro de poco.',
  ],
  refreshCatalog: [
    'Refresh version catalog',
    'Обновить каталог версий',
    'Оновити каталог версій',
    'Actualizar catálogo de versiones',
  ],
  searchVersions: [
    'Search Minecraft versions',
    'Поиск версий Minecraft',
    'Пошук версій Minecraft',
    'Buscar versiones de Minecraft',
  ],
  searchLoaderVersions: [
    'Search loader versions',
    'Поиск версий загрузчика',
    'Пошук версій завантажувача',
    'Buscar versiones del cargador',
  ],
  noVersionsFound: [
    'No matching versions',
    'Подходящие версии не найдены',
    'Відповідних версій не знайдено',
    'No hay versiones coincidentes',
  ],
  versionFilter: [
    'Version type',
    'Тип версии',
    'Тип версії',
    'Tipo de versión',
  ],
  releaseVersions: ['Releases', 'Релизы', 'Релізи', 'Lanzamientos'],
  snapshotVersions: ['Snapshots', 'Тестовые', 'Тестові', 'Snapshots'],
  allVersions: [
    'All versions',
    'Все версии',
    'Усі версії',
    'Todas las versiones',
  ],
  releaseVersion: ['Release', 'Релиз', 'Реліз', 'Lanzamiento'],
  snapshotVersion: [
    'Snapshot',
    'Тестовая версия',
    'Тестова версія',
    'Snapshot',
  ],
  legacyVersion: [
    'Legacy version',
    'Старая версия',
    'Стара версія',
    'Versión antigua',
  ],
  latestRelease: [
    'Latest release',
    'Последний релиз',
    'Останній реліз',
    'Último lanzamiento',
  ],
  latestSnapshot: [
    'Latest snapshot',
    'Последняя тестовая версия',
    'Остання тестова версія',
    'Último snapshot',
  ],
  loaderVersion: [
    'Loader version',
    'Версия загрузчика',
    'Версія завантажувача',
    'Versión del cargador',
  ],
  loaderLoading: [
    'Checking compatible loaders…',
    'Проверка совместимых загрузчиков…',
    'Перевірка сумісних завантажувачів…',
    'Comprobando cargadores compatibles…',
  ],
  stableLoader: ['Stable', 'Стабильная', 'Стабільна', 'Estable'],
  loaderNotCompatible: [
    '{loader} has no compatible builds for Minecraft {version}. Choose another version or loader.',
    'У {loader} нет совместимых сборок для Minecraft {version}. Выбери другую версию или загрузчик.',
    'У {loader} немає сумісних збірок для Minecraft {version}. Вибери іншу версію або завантажувач.',
    '{loader} no tiene versiones compatibles con Minecraft {version}. Elige otra versión o cargador.',
  ],
  loaderFetchFailed: [
    'Could not check loader compatibility. Retry before creating this instance.',
    'Не удалось проверить совместимость загрузчика. Повтори попытку перед созданием сборки.',
    'Не вдалося перевірити сумісність завантажувача. Спробуй ще раз перед створенням збірки.',
    'No se pudo comprobar la compatibilidad. Reinténtalo antes de crear la instancia.',
  ],
  forgeBrowserHelp: [
    'The browser could not access Forge metadata. Retry or use the desktop app to check compatible Forge versions.',
    'Браузер не смог получить данные Forge. Повтори попытку или проверь совместимые версии в приложении.',
    'Браузер не зміг отримати дані Forge. Спробуй ще раз або перевір сумісні версії в застосунку.',
    'El navegador no pudo acceder a los datos de Forge. Reinténtalo o consulta las versiones compatibles en la aplicación.',
  ],
  vanillaLoaderHelp: [
    'Original Minecraft, without a mod loader.',
    'Оригинальный Minecraft без загрузчика модов.',
    'Оригінальний Minecraft без завантажувача модів.',
    'Minecraft original, sin cargador de mods.',
  ],
  fabricLoaderHelp: [
    'A lightweight mod loader. Compatible builds are fetched from Fabric Meta.',
    'Лёгкий загрузчик модов. Совместимые сборки загружаются из Fabric Meta.',
    'Легкий завантажувач модів. Сумісні збірки отримуються з Fabric Meta.',
    'Un cargador de mods ligero. Las versiones compatibles se consultan en Fabric Meta.',
  ],
  forgeLoaderHelp: [
    'A mod loader for Forge modpacks. Builds are matched to the selected Minecraft version.',
    'Загрузчик для сборок модов Forge. Версии подбираются под выбранный Minecraft.',
    'Завантажувач для збірок модів Forge. Версії добираються під вибраний Minecraft.',
    'Un cargador para modpacks de Forge. Las versiones se filtran por la versión de Minecraft.',
  ],
  forgeJavaHelp: [
    'The Forge installer needs compatible Java. The launcher finds installed runtimes automatically; you can also install Java in Minecraft & Java settings.',
    'Установщику Forge нужна совместимая Java. Лаунчер найдёт установленную Java автоматически; скачать её можно в настройках Minecraft и Java.',
    'Інсталятору Forge потрібна сумісна Java. Лаунчер знайде встановлену Java автоматично; завантажити її можна в налаштуваннях Minecraft і Java.',
    'El instalador de Forge necesita Java compatible. El launcher la busca automáticamente; también puedes instalarla en los ajustes de Minecraft y Java.',
  ],
  downloadIncludesHelp: [
    'Downloads the client, libraries, assets and the selected loader into a separate instance folder.',
    'Скачивает клиент, библиотеки, ресурсы и выбранный загрузчик в отдельную папку сборки.',
    'Завантажує клієнт, бібліотеки, ресурси й вибраний завантажувач до окремої папки збірки.',
    'Descarga el cliente, las bibliotecas, los recursos y el cargador en una carpeta propia.',
  ],
  downloadDesktopHelp: [
    'The catalog works in this preview. Downloading Minecraft requires the desktop app.',
    'Каталог доступен в предпросмотре. Для скачивания Minecraft требуется приложение.',
    'Каталог доступний у попередньому перегляді. Для завантаження Minecraft потрібен застосунок.',
    'El catálogo funciona en esta vista previa. Para descargar Minecraft necesitas la aplicación.',
  ],
  downloadLocation: [
    'Download location',
    'Папка загрузки',
    'Папка завантаження',
    'Ubicación de descarga',
  ],
  downloadDefaultLocation: [
    'Uses the default instance folder.',
    'Используется стандартная папка сборок.',
    'Використовується типова папка збірок.',
    'Se usa la carpeta predeterminada de instancias.',
  ],
  chooseCatalogVersion: [
    'Select an available version and a compatible loader.',
    'Выбери доступную версию и совместимый загрузчик.',
    'Вибери доступну версію й сумісний завантажувач.',
    'Selecciona una versión disponible y un cargador compatible.',
  ],
  createConfiguration: [
    'Create configuration',
    'Создать конфигурацию',
    'Створити конфігурацію',
    'Crear configuración',
  ],
  createAndDownload: [
    'Create & download',
    'Создать и скачать',
    'Створити й завантажити',
    'Crear y descargar',
  ],
  downloadMinecraft: [
    'Download Minecraft',
    'Скачать Minecraft',
    'Завантажити Minecraft',
    'Descargar Minecraft',
  ],
  downloading: [
    'Downloading Minecraft…',
    'Скачивание Minecraft…',
    'Завантаження Minecraft…',
    'Descargando Minecraft…',
  ],
  downloadReady: [
    'Minecraft downloaded. Ready to launch.',
    'Minecraft скачан. Готов к запуску.',
    'Minecraft завантажено. Готовий до запуску.',
    'Minecraft descargado. Listo para iniciar.',
  ],
  downloadFailed: [
    'Download failed',
    'Ошибка скачивания',
    'Помилка завантаження',
    'Error de descarga',
  ],
  downloadCancelled: [
    'Download cancelled. You can retry later.',
    'Скачивание отменено. Можно повторить позже.',
    'Завантаження скасовано. Можна повторити пізніше.',
    'Descarga cancelada. Puedes reintentarlo después.',
  ],
  cancelDownload: [
    'Cancel download',
    'Отменить скачивание',
    'Скасувати завантаження',
    'Cancelar descarga',
  ],
  retryDownload: [
    'Retry download',
    'Повторить скачивание',
    'Повторити завантаження',
    'Reintentar descarga',
  ],
  installed: ['Installed', 'Установлено', 'Встановлено', 'Instalado'],
  notInstalled: [
    'Not installed',
    'Не установлено',
    'Не встановлено',
    'Sin instalar',
  ],
  downloadPhaseMetadata: [
    'Preparing version metadata',
    'Подготовка данных версии',
    'Підготовка даних версії',
    'Preparando datos de versión',
  ],
  downloadPhaseClient: [
    'Downloading the game client',
    'Скачивание клиента игры',
    'Завантаження клієнта гри',
    'Descargando el cliente del juego',
  ],
  downloadPhaseLibraries: [
    'Downloading libraries',
    'Скачивание библиотек',
    'Завантаження бібліотек',
    'Descargando bibliotecas',
  ],
  downloadPhaseAssets: [
    'Downloading game assets',
    'Скачивание ресурсов игры',
    'Завантаження ресурсів гри',
    'Descargando recursos del juego',
  ],
  downloadPhaseNatives: [
    'Preparing native libraries',
    'Подготовка нативных библиотек',
    'Підготовка нативних бібліотек',
    'Preparando bibliotecas nativas',
  ],
  downloadPhaseLoader: [
    'Installing the mod loader',
    'Установка загрузчика модов',
    'Встановлення завантажувача модів',
    'Instalando el cargador de mods',
  ],
  downloadPhaseVerify: [
    'Verifying downloaded files',
    'Проверка скачанных файлов',
    'Перевірка завантажених файлів',
    'Verificando los archivos descargados',
  ],
  downloadPhaseComplete: [
    'Installation complete',
    'Установка завершена',
    'Встановлення завершено',
    'Instalación completada',
  ],
  downloadPhaseCancelled: [
    'Installation cancelled',
    'Установка отменена',
    'Встановлення скасовано',
    'Instalación cancelada',
  ],
  downloadPhaseError: [
    'Installation failed',
    'Ошибка установки',
    'Помилка встановлення',
    'Error de instalación',
  ],
  installErrorUnknown: [
    'Could not install Minecraft. Retry the download.',
    'Не удалось установить Minecraft. Повтори скачивание.',
    'Не вдалося встановити Minecraft. Повтори завантаження.',
    'No se pudo instalar Minecraft. Reintenta la descarga.',
  ],
  installErrorNetwork: [
    'The download server is unavailable. Check your connection and retry.',
    'Сервер загрузки недоступен. Проверь соединение и повтори попытку.',
    'Сервер завантаження недоступний. Перевір з’єднання й спробуй ще раз.',
    'El servidor de descarga no está disponible. Comprueba la conexión y reinténtalo.',
  ],
  installErrorChecksum: [
    'A downloaded file failed verification. Retry to download it again.',
    'Скачанный файл не прошёл проверку. Повтори скачивание.',
    'Завантажений файл не пройшов перевірку. Повтори завантаження.',
    'Un archivo no superó la verificación. Reintenta la descarga.',
  ],
  installErrorDisk: [
    'Could not write the game files. Check available space and folder permissions.',
    'Не удалось записать файлы игры. Проверь свободное место и доступ к папке.',
    'Не вдалося записати файли гри. Перевір вільне місце й доступ до папки.',
    'No se pudieron escribir los archivos. Comprueba el espacio libre y los permisos de la carpeta.',
  ],
  installErrorCancelled: [
    'Installation was cancelled.',
    'Установка отменена.',
    'Встановлення скасовано.',
    'La instalación se canceló.',
  ],
  installErrorJavaMissing: [
    'Compatible Java was not found. Install it or choose its executable in Minecraft & Java settings, then retry.',
    'Совместимая Java не найдена. Установи её или выбери исполняемый файл в настройках Minecraft и Java, затем повтори попытку.',
    'Сумісну Java не знайдено. Установи її або вибери виконуваний файл у налаштуваннях Minecraft і Java, потім повтори спробу.',
    'No se encontró Java compatible. Instálala o elige su ejecutable en los ajustes de Minecraft y Java y reintenta.',
  ],
  installErrorUnsupportedLoader: [
    'This loader build cannot be installed. Choose another compatible build.',
    'Эту версию загрузчика нельзя установить. Выбери другую совместимую сборку.',
    'Цю версію завантажувача неможливо встановити. Вибери іншу сумісну збірку.',
    'No se puede instalar esta versión del cargador. Elige otra compatible.',
  ],
  installErrorInvalidVersion: [
    'The selected Minecraft version is unavailable. Refresh the catalog and choose again.',
    'Выбранная версия Minecraft недоступна. Обнови каталог и выбери снова.',
    'Вибрана версія Minecraft недоступна. Онови каталог і вибери знову.',
    'La versión seleccionada no está disponible. Actualiza el catálogo y vuelve a elegir.',
  ],
  installErrorBusy: [
    'Another installation is already running. Wait for it to finish or cancel it.',
    'Другая установка уже выполняется. Дождись завершения или отмени её.',
    'Інше встановлення вже виконується. Дочекайся завершення або скасуй його.',
    'Ya hay otra instalación en curso. Espera a que termine o cancélala.',
  ],
  downloadFilesProgress: [
    'Files: {completed}/{total}',
    'Файлы: {completed}/{total}',
    'Файли: {completed}/{total}',
    'Archivos: {completed}/{total}',
  ],
  downloadBytesProgress: [
    '{completed} / {total}',
    '{completed} / {total}',
    '{completed} / {total}',
    '{completed} / {total}',
  ],
  retryConfig: ['Retry', 'Повторить', 'Повторити', 'Reintentar'],
  launcherHome: [
    'Schema launcher home',
    'Главная лаунчера Schema',
    'Головна лаунчера Schema',
    'Inicio de Schema',
  ],
  minecraftLauncher: [
    'MINECRAFT LAUNCHER',
    'ЛАУНЧЕР MINECRAFT',
    'ЛАУНЧЕР MINECRAFT',
    'LANZADOR DE MINECRAFT',
  ],
  tagline: [
    'Minecraft, mods and modpacks.',
    'Minecraft, моды и сборки.',
    'Minecraft, моди та збірки.',
    'Minecraft, mods y modpacks.',
  ],
  account: ['ACCOUNT', 'АККАУНТ', 'ОБЛІКОВИЙ ЗАПИС', 'CUENTA'],
  settings: ['Settings', 'Настройки', 'Налаштування', 'Ajustes'],
  workspaceEyebrow: [
    'MINECRAFT JAVA',
    'MINECRAFT JAVA',
    'MINECRAFT JAVA',
    'MINECRAFT JAVA',
  ],
  workspace: [
    'Home',
    'Главная',
    'Головна',
    'Inicio',
  ],
  possibilities: [
    'Versions, mods and modpacks.',
    'Версии, моды и сборки.',
    'Версії, моди та збірки.',
    'Versiones, mods y modpacks.',
  ],
  adventureReady: [
    'Ready to play',
    'Можно играть',
    'Можна грати',
    'Listo para jugar',
  ],
  profiles: ['Profiles', 'Профили', 'Профілі', 'Perfiles'],
  currentProfile: [
    'Current profile',
    'Текущий профиль',
    'Поточний профіль',
    'Perfil actual',
  ],
  editNamed: [
    'Edit {name}',
    'Изменить {name}',
    'Змінити {name}',
    'Editar {name}',
  ],
  removeNamed: [
    'Remove {name}',
    'Удалить {name}',
    'Видалити {name}',
    'Eliminar {name}',
  ],
  newProfile: ['New profile', 'Новый профиль', 'Новий профіль', 'Nuevo perfil'],
  differentWay: [
    'A different way to play.',
    'Новый способ играть.',
    'Новий спосіб грати.',
    'Otra forma de jugar.',
  ],
  profileSpaces: [
    'Profiles for your worlds and mods.',
    'Профили для твоих миров и модов.',
    'Профілі для твоїх світів і модів.',
    'Perfiles para tus mundos y mods.',
  ],
  profilesCount: [
    'Profiles: {count}',
    'Профилей: {count}',
    'Профілів: {count}',
    'Perfiles: {count}',
  ],
  instancesCount: [
    'Instances: {count}',
    'Сборок: {count}',
    'Збірок: {count}',
    'Instancias: {count}',
  ],
  minecraftVersions: [
    'Minecraft versions',
    'Версии Minecraft',
    'Версії Minecraft',
    'Versiones de Minecraft',
  ],
  manageInstances: [
    'Manage instances',
    'Управление сборками',
    'Керування збірками',
    'Gestionar instancias',
  ],
  selectedInstance: [
    'SELECTED INSTANCE',
    'ВЫБРАННАЯ СБОРКА',
    'ВИБРАНА ЗБІРКА',
    'INSTANCIA SELECCIONADA',
  ],
  noSelectedProfile: [
    'No profile selected',
    'Профиль не выбран',
    'Профіль не вибрано',
    'Ningún perfil seleccionado',
  ],
  emptyProfilesTitle: [
    'No profiles yet',
    'Профилей пока нет',
    'Профілів поки немає',
    'Todavía no hay perfiles',
  ],
  emptyProfilesHint: [
    'Create a profile to save your launch settings.',
    'Создай профиль, чтобы сохранить настройки запуска.',
    'Створи профіль, щоб зберегти налаштування запуску.',
    'Crea un perfil para guardar los ajustes de inicio.',
  ],
  profileInstanceOptional: [
    'You can create a profile without an instance and choose one later.',
    'Можно создать профиль без сборки и выбрать её позже.',
    'Можна створити профіль без збірки й вибрати її пізніше.',
    'Puedes crear un perfil sin una instancia y elegirla más tarde.',
  ],
  addInstance: [
    'Add instance',
    'Добавить сборку',
    'Додати збірку',
    'Añadir instancia',
  ],
  memoryAllocated: [
    '{amount} GB allocated',
    'Выделено {amount} ГБ',
    'Виділено {amount} ГБ',
    '{amount} GB asignados',
  ],
  memoryGB: ['{amount} GB', '{amount} ГБ', '{amount} ГБ', '{amount} GB'],
  openFolder: [
    'Open folder',
    'Открыть папку',
    'Відкрити папку',
    'Abrir carpeta',
  ],
  pluginSpace: [
    'YOUR PLUGIN SPACE',
    'ПРОСТРАНСТВО ПЛАГИНОВ',
    'ПРОСТІР ПЛАГІНІВ',
    'TU ESPACIO DE COMPLEMENTOS',
  ],
  editPlugins: [
    'Widgets',
    'Виджеты',
    'Віджети',
    'Widgets',
  ],
  launcherYourWay: [
    'Widgets on your home screen',
    'Виджеты на главном экране',
    'Віджети на головному екрані',
    'Widgets en la pantalla de inicio',
  ],
  blankCanvas: [
    'No widgets here yet.',
    'Здесь пока нет виджетов.',
    'Тут поки немає віджетів.',
    'Todavía no hay widgets aquí.',
  ],
  addWidgetsHelp: [
    'Choose widgets for your home screen.',
    'Выбери виджеты для главного экрана.',
    'Вибери віджети для головного екрана.',
    'Elige widgets para la pantalla de inicio.',
  ],
  addFirstWidget: [
    'Add your first widget',
    'Добавить первый виджет',
    'Додати перший віджет',
    'Añadir tu primer widget',
  ],
  pluginPlaceholder: [
    'PLACE CUSTOM PLUGIN WIDGET HERE',
    'МЕСТО ДЛЯ ВИДЖЕТА ПЛАГИНА',
    'МІСЦЕ ДЛЯ ВІДЖЕТА ПЛАГІНА',
    'COLOCA AQUÍ TU WIDGET',
  ],
  pluginWidgets: [
    'Widgets',
    'Виджеты',
    'Віджети',
    'Widgets',
  ],
  quickNotes: ['Quick notes', 'Заметки', 'Нотатки', 'Notas rápidas'],
  notesDescription: [
    'Keep coordinates, plans, and little reminders close.',
    'Координаты, планы и напоминания всегда под рукой.',
    'Координати, плани й нагадування завжди поруч.',
    'Ten a mano coordenadas, planes y recordatorios.',
  ],
  productivity: [
    'PRODUCTIVITY',
    'ПРОДУКТИВНОСТЬ',
    'ПРОДУКТИВНІСТЬ',
    'PRODUCTIVIDAD',
  ],
  instanceDetails: [
    'Instance details',
    'Информация о сборке',
    'Інформація про збірку',
    'Detalles de la instancia',
  ],
  instanceDescription: [
    'Your version, mod loader, and memory at a glance.',
    'Версия, загрузчик модов и память в одном месте.',
    'Версія, завантажувач модів і пам’ять в одному місці.',
    'Tu versión, cargador de mods y memoria de un vistazo.',
  ],
  information: ['INFORMATION', 'ИНФОРМАЦИЯ', 'ІНФОРМАЦІЯ', 'INFORMACIÓN'],
  quickActions: [
    'Quick actions',
    'Быстрые действия',
    'Швидкі дії',
    'Acciones rápidas',
  ],
  actionsDescription: [
    'A shortcut to your game folder and launcher settings.',
    'Быстрый доступ к папке игры и настройкам лаунчера.',
    'Швидкий доступ до папки гри й налаштувань лаунчера.',
    'Acceso rápido a la carpeta del juego y los ajustes.',
  ],
  utilities: ['UTILITIES', 'ИНСТРУМЕНТЫ', 'ІНСТРУМЕНТИ', 'UTILIDADES'],
  notesPlaceholder: [
    'Your next build. That perfect seed.\nCoordinates worth keeping.',
    'Следующая постройка. Идеальный сид.\nКоординаты, которые стоит сохранить.',
    'Наступна споруда. Ідеальний сід.\nКоординати, які варто зберегти.',
    'Tu próxima construcción. La semilla perfecta.\nCoordenadas que merece la pena guardar.',
  ],
  savedAsYouType: [
    'Saved as you type',
    'Сохраняется при вводе',
    'Зберігається під час введення',
    'Se guarda al escribir',
  ],
  version: ['Version', 'Версия', 'Версія', 'Versión'],
  modLoader: [
    'Mod loader',
    'Загрузчик модов',
    'Завантажувач модів',
    'Cargador de mods',
  ],
  memory: ['Memory', 'Память', 'Пам’ять', 'Memoria'],
  profile: ['Profile', 'Профиль', 'Профіль', 'Perfil'],
  openGameFolder: [
    'Open game folder',
    'Открыть папку игры',
    'Відкрити папку гри',
    'Abrir carpeta del juego',
  ],
  launcherSettings: [
    'Launcher settings',
    'Настройки лаунчера',
    'Налаштування лаунчера',
    'Ajustes del lanzador',
  ],
  createInstance: [
    'Create an instance',
    'Создать сборку',
    'Створити збірку',
    'Crear una instancia',
  ],
  launchMinecraft: [
    'Launch Minecraft',
    'Запустить Minecraft',
    'Запустити Minecraft',
    'Iniciar Minecraft',
  ],
  minecraftRunning: [
    'Minecraft is running',
    'Minecraft запущен',
    'Minecraft запущено',
    'Minecraft está en ejecución',
  ],
  startingMinecraft: [
    'Starting Minecraft',
    'Запуск Minecraft',
    'Запуск Minecraft',
    'Iniciando Minecraft',
  ],
  readyToLaunch: [
    'Ready to launch',
    'Готов к запуску',
    'Готовий до запуску',
    'Listo para iniciar',
  ],
  launchProfile: [
    'Profile: {name}',
    'Профиль: {name}',
    'Профіль: {name}',
    'Perfil: {name}',
  ],
  launchButton: [
    'LAUNCH MINECRAFT',
    'ЗАПУСТИТЬ MINECRAFT',
    'ЗАПУСТИТИ MINECRAFT',
    'INICIAR MINECRAFT',
  ],
  runningButton: [
    'MINECRAFT RUNNING',
    'MINECRAFT ЗАПУЩЕН',
    'MINECRAFT ЗАПУЩЕНО',
    'MINECRAFT EN EJECUCIÓN',
  ],
  startingButton: [
    'STARTING MINECRAFT',
    'ЗАПУСК MINECRAFT',
    'ЗАПУСК MINECRAFT',
    'INICIANDO MINECRAFT',
  ],
  ownWorld: [
    'Built for a world of your own.',
    'Создан для твоего мира.',
    'Створений для твого світу.',
    'Hecho para tu propio mundo.',
  ],
  aboutSchema: ['About Schema', 'О Schema', 'Про Schema', 'Acerca de Schema'],
  makeItYours: [
    'MAKE IT YOURS',
    'НАСТРОЙ ПОД СЕБЯ',
    'НАЛАШТУЙ ПІД СЕБЕ',
    'HAZLO TUYO',
  ],
  editProfile: [
    'Edit profile',
    'Изменить профиль',
    'Змінити профіль',
    'Editar perfil',
  ],
  freshStart: [
    'A fresh start',
    'Новое начало',
    'Новий початок',
    'Un nuevo comienzo',
  ],
  addAnInstance: [
    'Add an instance',
    'Добавить сборку',
    'Додати збірку',
    'Añadir una instancia',
  ],
  yourInstances: [
    'Your instances',
    'Твои сборки',
    'Твої збірки',
    'Tus instancias',
  ],
  pluginsTitle: [
    'Widget catalog',
    'Каталог виджетов',
    'Каталог віджетів',
    'Catálogo de widgets',
  ],
  yourAccount: [
    'Your account',
    'Твой аккаунт',
    'Твій обліковий запис',
    'Tu cuenta',
  ],
  welcomeSchema: [
    'Welcome to Schema',
    'Добро пожаловать в Schema',
    'Ласкаво просимо до Schema',
    'Bienvenido a Schema',
  ],
  closeDialog: [
    'Close dialog',
    'Закрыть окно',
    'Закрити вікно',
    'Cerrar diálogo',
  ],
  dismissNotification: [
    'Dismiss notification',
    'Закрыть уведомление',
    'Закрити сповіщення',
    'Cerrar notificación',
  ],
  profileIntro: [
    'A home for a different way to play.',
    'Место для нового способа играть.',
    'Місце для нового способу грати.',
    'Un hogar para otra forma de jugar.',
  ],
  profileName: [
    'Profile name',
    'Название профиля',
    'Назва профілю',
    'Nombre del perfil',
  ],
  profileNamePlaceholder: [
    'e.g. Weekend builds',
    'Например, стройки на выходных',
    'Наприклад, будівництво на вихідних',
    'P. ej., construcciones de fin de semana',
  ],
  description: ['Description', 'Описание', 'Опис', 'Descripción'],
  optional: ['Optional', 'Необязательно', 'Необов’язково', 'Opcional'],
  descriptionPlaceholder: [
    'What will you make here?',
    'Что ты создашь здесь?',
    'Що ти створиш тут?',
    '¿Qué crearás aquí?',
  ],
  minecraftInstance: [
    'Minecraft instance',
    'Сборка Minecraft',
    'Збірка Minecraft',
    'Instancia de Minecraft',
  ],
  profileIcon: [
    'Profile icon',
    'Значок профиля',
    'Значок профілю',
    'Icono del perfil',
  ],
  grassIcon: [
    'Sprout',
    'Росток',
    'Паросток',
    'Brote',
  ],
  craftIcon: [
    'Hammer',
    'Молот',
    'Молот',
    'Martillo',
  ],
  experimentIcon: [
    'Flask',
    'Колба',
    'Колба',
    'Matraz',
  ],
  deleteProfile: [
    'Delete profile',
    'Удалить профиль',
    'Видалити профіль',
    'Eliminar perfil',
  ],
  cancel: ['Cancel', 'Отмена', 'Скасувати', 'Cancelar'],
  saveProfile: [
    'Save profile',
    'Сохранить профиль',
    'Зберегти профіль',
    'Guardar perfil',
  ],
  instanceIntro: [
    'Another version. Another possibility.',
    'Новая версия. Новые возможности.',
    'Нова версія. Нові можливості.',
    'Otra versión. Otra posibilidad.',
  ],
  instanceName: [
    'Instance name',
    'Название сборки',
    'Назва збірки',
    'Nombre de la instancia',
  ],
  minecraftVersion: [
    'Minecraft version',
    'Версия Minecraft',
    'Версія Minecraft',
    'Versión de Minecraft',
  ],
  versionPlaceholder: [
    'e.g. 1.21',
    'Например, 1.21',
    'Наприклад, 1.21',
    'P. ej., 1.21',
  ],
  instanceSetupHelp: [
    'Download Minecraft for this instance, or save its configuration and download later.',
    'Скачай Minecraft для этой сборки или сохрани конфигурацию и скачай позже.',
    'Завантаж Minecraft для цієї збірки або збережи конфігурацію й завантаж пізніше.',
    'Descarga Minecraft para esta instancia o guarda la configuración y descárgalo después.',
  ],
  instancesIntro: [
    'Your Minecraft versions and modpacks.',
    'Твои версии Minecraft и модпаки.',
    'Твої версії Minecraft та модпаки.',
    'Tus versiones de Minecraft y modpacks.',
  ],
  selected: ['Selected', 'Выбрано', 'Вибрано', 'Seleccionada'],
  select: ['Select', 'Выбрать', 'Вибрати', 'Seleccionar'],
  gameFilesKept: [
    'Game files stay on your device.',
    'Файлы игры останутся на устройстве.',
    'Файли гри залишаться на пристрої.',
    'Los archivos del juego permanecen en tu dispositivo.',
  ],
  pluginsIntro: [
    'Choose which widgets to show.',
    'Выбери, какие виджеты показывать.',
    'Вибери, які віджети показувати.',
    'Elige qué widgets mostrar.',
  ],
  pluginsHelp: [
    'Start with the built-in widgets.',
    'Начни со встроенных виджетов.',
    'Почни з вбудованих віджетів.',
    'Empieza con los widgets integrados.',
  ],
  widgetsSelected: [
    'Selected widgets: {count}',
    'Выбрано виджетов: {count}',
    'Вибрано віджетів: {count}',
    'Widgets seleccionados: {count}',
  ],
  applyWorkspace: [
    'Apply',
    'Применить',
    'Застосувати',
    'Aplicar',
  ],
  settingsCategory: [
    'Settings category',
    'Раздел настроек',
    'Розділ налаштувань',
    'Categoría de ajustes',
  ],
  general: ['General', 'Основные', 'Загальні', 'General'],
  appearance: ['Appearance', 'Оформление', 'Оформлення', 'Apariencia'],
  launchConfiguration: [
    'Launch configuration',
    'Настройки запуска',
    'Налаштування запуску',
    'Configuración de inicio',
  ],
  displayName: [
    'Display name',
    'Отображаемое имя',
    'Відображуване ім’я',
    'Nombre visible',
  ],
  gameDirectory: [
    'Game directory',
    'Папка игры',
    'Папка гри',
    'Carpeta del juego',
  ],
  gameDirectoryPlaceholder: [
    'Select your .minecraft directory',
    'Выбери папку .minecraft',
    'Вибери папку .minecraft',
    'Selecciona tu carpeta .minecraft',
  ],
  browseGameDirectory: [
    'Browse for game directory',
    'Выбрать папку игры',
    'Вибрати папку гри',
    'Buscar carpeta del juego',
  ],
  gameDirectoryHelp: [
    'The directory containing your installed Minecraft files.',
    'Папка с файлами установленного Minecraft.',
    'Папка з файлами встановленого Minecraft.',
    'La carpeta con los archivos de tu instalación de Minecraft.',
  ],
  allocatedMemory: [
    'Allocated memory',
    'Выделенная память',
    'Виділена пам’ять',
    'Memoria asignada',
  ],
  memoryHelp: [
    '4 GB is a good starting point. Larger modpacks may need more.',
    'Начни с 4 ГБ. Для больших сборок модов может потребоваться больше.',
    'Почни з 4 ГБ. Для великих збірок модів може знадобитися більше.',
    '4 GB es un buen punto de partida. Los modpacks grandes pueden necesitar más.',
  ],
  accentHelp: [
    'A subtle touch that feels like you.',
    'Небольшой штрих в твоём стиле.',
    'Невеликий штрих у твоєму стилі.',
    'Un toque sutil a tu estilo.',
  ],
  softTeal: [
    'Soft teal',
    'Мягкий бирюзовый',
    'М’який бірюзовий',
    'Turquesa suave',
  ],
  forest: ['Forest', 'Лесной', 'Лісовий', 'Bosque'],
  slateBlue: ['Slate blue', 'Серо-синий', 'Сіро-синій', 'Azul pizarra'],
  compactWorkspace: [
    'Compact workspace',
    'Компактное пространство',
    'Компактний простір',
    'Espacio compacto',
  ],
  compactHelp: [
    'A little less spacing, a little more room.',
    'Меньше отступов, больше свободного места.',
    'Менше відступів, більше вільного місця.',
    'Menos separación, más espacio.',
  ],
  advancedHelp: [
    'Downloaded instances configure launch automatically. Set Java if it is not on PATH. Game arguments extend the generated command; main class and classpath are for manual installations.',
    'Скачанные сборки настраивают запуск автоматически. Укажи Java, если её нет в PATH. Аргументы игры дополняют команду запуска; главный класс и classpath нужны для ручной установки.',
    'Завантажені збірки налаштовують запуск автоматично. Вкажи Java, якщо її немає в PATH. Аргументи гри доповнюють команду запуску; головний клас і classpath потрібні для ручної інсталяції.',
    'Las instancias descargadas configuran el inicio automáticamente. Indica Java si no está en PATH. Los argumentos amplían el comando generado; la clase principal y el classpath son para instalaciones manuales.',
  ],
  javaExecutable: [
    'Java executable',
    'Исполняемый файл Java',
    'Виконуваний файл Java',
    'Ejecutable de Java',
  ],
  gamePathPlaceholder: [
    'Path to .minecraft',
    'Путь к .minecraft',
    'Шлях до .minecraft',
    'Ruta a .minecraft',
  ],
  mainClass: [
    'Main class',
    'Главный класс',
    'Головний клас',
    'Clase principal',
  ],
  classpath: [
    'Classpath',
    'Пути к классам',
    'Шляхи до класів',
    'Rutas de clases',
  ],
  classpathPlaceholder: [
    'One absolute path per line: client JAR and required libraries',
    'Один абсолютный путь на строку: JAR клиента и необходимые библиотеки',
    'Один абсолютний шлях на рядок: JAR клієнта й необхідні бібліотеки',
    'Una ruta absoluta por línea: JAR del cliente y bibliotecas necesarias',
  ],
  gameArguments: [
    'Game arguments',
    'Аргументы игры',
    'Аргументи гри',
    'Argumentos del juego',
  ],
  javaArguments: [
    'Java arguments',
    'Аргументы Java',
    'Аргументи Java',
    'Argumentos de Java',
  ],
  argumentPlaceholder: [
    'One argument per line',
    'Один аргумент на строку',
    'Один аргумент на рядок',
    'Un argumento por línea',
  ],
  sharedConfigurationHelp: [
    'Manual launch configuration is used for profiles without a downloaded instance. Launching uses your selected account.',
    'Ручная конфигурация запуска используется для профилей без скачанной сборки. Игра запускается с выбранным аккаунтом.',
    'Ручна конфігурація запуску використовується для профілів без завантаженої збірки. Гра запускається з вибраним акаунтом.',
    'La configuración manual se usa en perfiles sin una instancia descargada. El juego usa tu cuenta seleccionada.',
  ],
  resetPreferences: [
    'Reset preferences',
    'Сбросить настройки',
    'Скинути налаштування',
    'Restablecer preferencias',
  ],
  saveChanges: [
    'Save changes',
    'Сохранить изменения',
    'Зберегти зміни',
    'Guardar cambios',
  ],
  localProfile: [
    'Local workspace profile',
    'Локальный профиль',
    'Локальний профіль',
    'Perfil local',
  ],
  yourName: ['Your name', 'Твоё имя', 'Твоє ім’я', 'Tu nombre'],
  accountHelp: [
    'Choose an offline nickname or sign in with Microsoft in Accounts. Switch saved accounts on the home screen.',
    'Создай офлайн-аккаунт по никнейму или войди через Microsoft в окне аккаунтов. Переключай сохранённые аккаунты на главном экране.',
    'Створи офлайн-акаунт за нікнеймом або ввійди через Microsoft у вікні акаунтів. Перемикай збережені акаунти на головному екрані.',
    'Crea una cuenta con un apodo o entra con Microsoft en Cuentas. Cambia de cuenta en la pantalla principal.',
  ],
  saveDisplayName: [
    'Save display name',
    'Сохранить имя',
    'Зберегти ім’я',
    'Guardar nombre',
  ],
  aboutIntro: [
    'A Minecraft launcher built with Tauri and Svelte.',
    'Лаунчер Minecraft на Tauri и Svelte.',
    'Лаунчер Minecraft на Tauri і Svelte.',
    'Un launcher de Minecraft creado con Tauri y Svelte.',
  ],
  browserHelp: [
    'This browser preview supports profiles, widgets, preferences and the official version catalog. Downloading and launching Minecraft requires the desktop app.',
    'В предпросмотре доступны профили, виджеты, настройки и официальный каталог версий. Для скачивания и запуска Minecraft требуется десктопное приложение.',
    'У попередньому перегляді доступні профілі, віджети, налаштування й офіційний каталог версій. Для завантаження та запуску Minecraft потрібен десктопний застосунок.',
    'Esta vista previa incluye perfiles, widgets, preferencias y el catálogo oficial. Descargar e iniciar Minecraft requiere la aplicación de escritorio.',
  ],
  aboutDetail: [
    'Install Vanilla, Fabric, Forge, NeoForge, Quilt or LiteLoader, browse Modrinth and CurseForge, and sign in with Microsoft, Ely.by or an offline account. Launching requires compatible Java.',
    'Устанавливай Vanilla, Fabric, Forge, NeoForge, Quilt или LiteLoader, находи моды в Modrinth и CurseForge. Для входа доступны Microsoft, Ely.by и офлайн-аккаунты. Для запуска нужна совместимая Java.',
    'Установлюй Vanilla, Fabric, Forge, NeoForge, Quilt або LiteLoader, знаходь моди у Modrinth і CurseForge. Для входу доступні Microsoft, Ely.by та офлайн-акаунти. Для запуску потрібна сумісна Java.',
    'Instala Vanilla, Fabric, Forge, NeoForge, Quilt o LiteLoader, explora Modrinth y CurseForge y entra con Microsoft, Ely.by o una cuenta sin conexión. El juego necesita Java compatible.',
  ],
  gotIt: ['Got it', 'Понятно', 'Зрозуміло', 'Entendido'],
  minecraftClosed: [
    'Minecraft closed',
    'Minecraft закрыт',
    'Minecraft закрито',
    'Minecraft se cerró',
  ],
  minecraftExited: [
    'Minecraft exited with code {code}. Check your launch configuration.',
    'Minecraft завершился с кодом {code}. Проверь настройки запуска.',
    'Minecraft завершився з кодом {code}. Перевір налаштування запуску.',
    'Minecraft terminó con el código {code}. Revisa la configuración de inicio.',
  ],
  profileNameRequired: [
    'Give your profile a name to continue.',
    'Укажи название профиля.',
    'Укажи назву профілю.',
    'Indica un nombre para el perfil.',
  ],
  profileUpdated: [
    'Profile updated. Make yourself at home.',
    'Профиль обновлён. Обустраивайся.',
    'Профіль оновлено. Облаштовуйся.',
    'Perfil actualizado. Ponte cómodo.',
  ],
  profileAdded: [
    'New profile added. A fresh start awaits.',
    'Профиль добавлен. Впереди новое начало.',
    'Профіль додано. Попереду новий початок.',
    'Perfil añadido. Te espera un nuevo comienzo.',
  ],
  profileRemoved: [
    'Profile removed. Your instance files are kept.',
    'Профиль удалён. Файлы сборок сохранены.',
    'Профіль видалено. Файли збірок збережено.',
    'Perfil eliminado. Los archivos de las instancias se conservan.',
  ],
  versionRequired: [
    'Enter a Minecraft version.',
    'Укажи версию Minecraft.',
    'Укажи версію Minecraft.',
    'Indica una versión de Minecraft.',
  ],
  customInstance: [
    'Your custom instance',
    'Твоя сборка',
    'Твоя збірка',
    'Tu instancia personalizada',
  ],
  instanceAdded: [
    '{instance} added to {profile}.',
    '{instance} добавлена в профиль {profile}.',
    '{instance} додано до профілю {profile}.',
    '{instance} añadida a {profile}.',
  ],
  instanceSelected: [
    '{instance} selected for {profile}.',
    'Для профиля {profile} выбрана сборка {instance}.',
    'Для профілю {profile} вибрано збірку {instance}.',
    '{instance} seleccionada para {profile}.',
  ],
  instanceRemoved: [
    'Instance removed from the list. Game files are kept.',
    'Сборка удалена из списка. Файлы игры сохранены.',
    'Збірку видалено зі списку. Файли гри збережено.',
    'Instancia eliminada de la lista. Los archivos del juego se conservan.',
  ],
  instanceDeleteAction: ['Delete', 'Удалить', 'Видалити', 'Eliminar'],
  instanceDeleteConfirm: [
    'This permanently deletes the instance folder, including its worlds, mods, settings and world backups. Shared Minecraft files stay available to other instances.',
    'Папка сборки будет удалена безвозвратно вместе с мирами, модами, настройками и резервными копиями миров. Общие файлы Minecraft останутся доступны другим сборкам.',
    'Папку збірки буде видалено назавжди разом зі світами, модами, налаштуваннями та резервними копіями світів. Спільні файли Minecraft залишаться доступними іншим збіркам.',
    'La carpeta de la instancia se eliminará de forma permanente, incluidos sus mundos, mods, ajustes y copias de seguridad. Los archivos compartidos seguirán disponibles para otras instancias.',
  ],
  instanceRemoveConfirm: [
    'Remove this instance from the library?',
    'Убрать сборку из библиотеки?',
    'Вилучити збірку з бібліотеки?',
    '¿Quitar la instancia de la biblioteca?',
  ],
  instanceDeleted: [
    'Instance and its files deleted.',
    'Сборка и её файлы удалены.',
    'Збірку та її файли видалено.',
    'Instancia y archivos eliminados.',
  ],
  instanceDeleteFailed: [
    'Could not delete the instance folder.',
    'Не удалось удалить папку сборки.',
    'Не вдалося видалити папку збірки.',
    'No se pudo eliminar la carpeta de la instancia.',
  ],
  displayNameRequired: [
    'Enter a display name.',
    'Укажи отображаемое имя.',
    'Укажи відображуване ім’я.',
    'Indica un nombre visible.',
  ],
  invalidMemory: [
    'Memory must be between 512 and 65536 MB.',
    'Память должна быть от 512 до 65536 МБ.',
    'Пам’ять має бути від 512 до 65536 МБ.',
    'La memoria debe estar entre 512 y 65536 MB.',
  ],
  preferencesSaved: [
    'Preferences saved.',
    'Настройки сохранены.',
    'Налаштування збережено.',
    'Preferencias guardadas.',
  ],
  folderPickerDesktop: [
    'The folder picker is available in the desktop app. You can enter a path here.',
    'Выбор папки доступен в приложении. Здесь можно ввести путь вручную.',
    'Вибір папки доступний у застосунку. Тут можна ввести шлях вручну.',
    'El selector de carpetas está disponible en la aplicación. Aquí puedes introducir una ruta.',
  ],
  chooseGameDirectory: [
    'Choose your game directory first.',
    'Сначала выбери папку игры.',
    'Спочатку вибери папку гри.',
    'Selecciona primero la carpeta del juego.',
  ],
  openFolderDesktop: [
    'Opening a local folder is available in the desktop app.',
    'Открытие локальных папок доступно в десктопном приложении.',
    'Відкриття локальних папок доступне в десктопному застосунку.',
    'Las carpetas locales se pueden abrir desde la aplicación de escritorio.',
  ],
  installationRequired: [
    'Connect an installed Minecraft client before launching. Set your Java executable, game directory, main class, and classpath.',
    'Перед запуском подключи установленный Minecraft. Укажи файл Java, папку игры, главный класс и пути к классам.',
    'Перед запуском підключи встановлений Minecraft. Укажи файл Java, папку гри, головний клас і шляхи до класів.',
    'Conecta un cliente de Minecraft instalado antes de iniciar. Indica el ejecutable de Java, la carpeta, la clase principal y las rutas de clases.',
  ],
  minecraftStarted: [
    'Minecraft started (process {pid}). Have a good adventure.',
    'Minecraft запущен (процесс {pid}). Удачных приключений.',
    'Minecraft запущено (процес {pid}). Гарних пригод.',
    'Minecraft iniciado (proceso {pid}). Disfruta de la aventura.',
  ],
  workspaceUpdated: [
    'Appearance updated.',
    'Оформление обновлено.',
    'Оформлення оновлено.',
    'Aspecto actualizado.',
  ],
  displayNameUpdated: [
    'Display name updated.',
    'Имя обновлено.',
    'Ім’я оновлено.',
    'Nombre actualizado.',
  ],
  nativeError: [
    'The desktop action failed. Check your configuration and try again.',
    'Действие в приложении не выполнено. Проверь настройки и повтори попытку.',
    'Дію в застосунку не виконано. Перевір налаштування й спробуй ще раз.',
    'La acción falló. Revisa la configuración e inténtalo de nuevo.',
  ],
  snapshotInstance: [
    'Snapshot {version}',
    'Тестовая версия {version}',
    'Тестова версія {version}',
    'Snapshot {version}',
  ],
  vanillaDescription: [
    'Minecraft, just as you know it.',
    'Minecraft, каким ты его знаешь.',
    'Minecraft, яким ти його знаєш.',
    'Minecraft, tal como lo conoces.',
  ],
  fabricDescription: [
    'A lightweight foundation for your favorite mods.',
    'Лёгкая основа для любимых модов.',
    'Легка основа для улюблених модів.',
    'Una base ligera para tus mods favoritos.',
  ],
  snapshotDescription: [
    'Try the next chapter of Minecraft.',
    'Попробуй новую главу Minecraft.',
    'Спробуй нову главу Minecraft.',
    'Prueba el próximo capítulo de Minecraft.',
  ],
  language: ['Language', 'Язык', 'Мова', 'Idioma'],
  customizeLayout: [
    'Customize layout',
    'Настроить макет',
    'Налаштувати макет',
    'Personalizar disposición',
  ],
  finishLayout: [
    'Finish editing',
    'Завершить настройку',
    'Завершити налаштування',
    'Terminar edición',
  ],
  resetLayout: [
    'Reset layout',
    'Сбросить макет',
    'Скинути макет',
    'Restablecer disposición',
  ],
  moveBlock: [
    'Move {name}',
    'Переместить {name}',
    'Перемістити {name}',
    'Mover {name}',
  ],
  moveEarlier: [
    'Move earlier',
    'Переместить раньше',
    'Перемістити раніше',
    'Mover antes',
  ],
  moveLater: [
    'Move later',
    'Переместить позже',
    'Перемістити пізніше',
    'Mover después',
  ],
  layoutSaved: [
    'Layout saved.',
    'Макет сохранён.',
    'Макет збережено.',
    'Disposición guardada.',
  ],
  theme: ['Theme', 'Тема', 'Тема', 'Tema'],
  lightTheme: ['Light', 'Светлая', 'Світла', 'Claro'],
  darkTheme: ['Dark', 'Тёмная', 'Темна', 'Oscuro'],
  accentColor: [
    'Accent color',
    'Акцентный цвет',
    'Акцентний колір',
    'Color de acento',
  ],
  customColor: [
    'Custom color',
    'Свой цвет',
    'Власний колір',
    'Color personalizado',
  ],
  glassEffect: [
    'Glass effect',
    'Эффект стекла',
    'Ефект скла',
    'Efecto de cristal',
  ],
  glassBlur: ['Blur', 'Размытие', 'Розмиття', 'Desenfoque'],
  glassOpacity: ['Opacity', 'Непрозрачность', 'Непрозорість', 'Opacidad'],
  glassHelp: [
    'Adjust the blur and opacity of the launcher panels.',
    'Настрой размытие и непрозрачность панелей лаунчера.',
    'Налаштуй розмиття й непрозорість панелей лаунчера.',
    'Ajusta el desenfoque y la opacidad de los paneles.',
  ],
  savingConfig: [
    'Saving configuration…',
    'Сохранение настроек…',
    'Збереження налаштувань…',
    'Guardando configuración…',
  ],
  configSaved: [
    'Configuration saved.',
    'Настройки сохранены.',
    'Налаштування збережено.',
    'Configuración guardada.',
  ],
  configSaveFailed: [
    'Could not save schema.json. Your changes are still available in this session.',
    'Не удалось сохранить schema.json. Изменения доступны в текущем сеансе.',
    'Не вдалося зберегти schema.json. Зміни доступні в поточному сеансі.',
    'No se pudo guardar schema.json. Los cambios siguen disponibles en esta sesión.',
  ],
  configLoadFailed: [
    'Could not load schema.json. Autosave is disabled. Retry loading the configuration.',
    'Не удалось загрузить schema.json. Автосохранение отключено. Повтори загрузку настроек.',
    'Не вдалося завантажити schema.json. Автозбереження вимкнено. Повтори завантаження налаштувань.',
    'No se pudo cargar schema.json. El guardado automático está desactivado. Reintenta cargar la configuración.',
  ],
  exportConfig: [
    'Export schema.json',
    'Экспорт schema.json',
    'Експорт schema.json',
    'Exportar schema.json',
  ],
  importConfig: [
    'Import schema.json',
    'Импорт schema.json',
    'Імпорт schema.json',
    'Importar schema.json',
  ],
  importInvalid: [
    'Choose a valid Schema JSON configuration.',
    'Выбери корректный JSON-файл настроек Schema.',
    'Вибери коректний JSON-файл налаштувань Schema.',
    'Selecciona una configuración JSON de Schema válida.',
  ],
  configPath: [
    'Configuration file',
    'Файл настроек',
    'Файл налаштувань',
    'Archivo de configuración',
  ],
  loadingConfig: [
    'Loading configuration…',
    'Загрузка настроек…',
    'Завантаження налаштувань…',
    'Cargando configuración…',
  ],
  resetAppearance: [
    'Reset appearance',
    'Сбросить оформление',
    'Скинути оформлення',
    'Restablecer apariencia',
  ],
  launchBar: [
    'Launch bar',
    'Панель запуска',
    'Панель запуску',
    'Barra de inicio',
  ],
  layoutHelp: [
    'Drag a handle onto another block to swap positions. Arrow keys also work.',
    'Перетащи блок за ручку на другой блок, чтобы поменять их местами. Также можно использовать клавиши со стрелками.',
    'Перетягни блок за ручку на інший блок, щоб поміняти їх місцями. Також можна використовувати клавіші зі стрілками.',
    'Arrastra un bloque por su asa hasta otro para intercambiarlos. También puedes usar las flechas del teclado.',
  ],
  layoutMode: [
    'Layout style',
    'Стиль макета',
    'Стиль макета',
    'Estilo de disposición',
  ],
  layoutDashboard: ['Dashboard', 'Панель', 'Панель', 'Panel'],
  layoutBalanced: [
    'Balanced',
    'Сбалансированный',
    'Збалансований',
    'Equilibrado',
  ],
  layoutStacked: ['Stacked', 'Вертикальный', 'Вертикальний', 'Vertical'],
  layoutEditStatus: [
    'Layout editing enabled',
    'Настройка макета включена',
    'Налаштування макета ввімкнено',
    'Edición de disposición activada',
  ],
  cancelLayout: [
    'Cancel editing',
    'Отменить настройку',
    'Скасувати налаштування',
    'Cancelar edición',
  ],
  noNativeRuntime: [
    'Available in the desktop app',
    'Доступно в приложении',
    'Доступно в застосунку',
    'Disponible en la aplicación',
  ],
  configBrowserHelp: [
    'Browser preferences are kept locally. Export schema.json to move your workspace to the desktop app.',
    'Настройки браузера сохраняются локально. Экспортируй schema.json, чтобы перенести пространство в приложение.',
    'Налаштування браузера зберігаються локально. Експортуй schema.json, щоб перенести простір до застосунку.',
    'Las preferencias del navegador se guardan localmente. Exporta schema.json para llevar tu espacio a la aplicación.',
  ],
  configRestored: [
    'Configuration restored.',
    'Настройки восстановлены.',
    'Налаштування відновлено.',
    'Configuración restaurada.',
  ],
  configImportSuccess: [
    'Configuration imported.',
    'Настройки импортированы.',
    'Налаштування імпортовано.',
    'Configuración importada.',
  ],
  configWriteError: [
    'The configuration file could not be written. Check that its folder is writable.',
    'Не удалось записать файл настроек. Проверь доступ к папке для записи.',
    'Не вдалося записати файл налаштувань. Перевір доступ до папки для запису.',
    'No se pudo escribir el archivo de configuración. Comprueba los permisos de la carpeta.',
  ],
} as const satisfies Record<string, readonly [string, string, string, string]>;

export type TranslationKey = keyof typeof translations;
export type TranslationParams = Record<string, string | number>;
export type Translator = (
  key: TranslationKey,
  params?: TranslationParams
) => string;

const additionalTranslations = {
  pl: polishTranslations,
  de: germanTranslations,
} satisfies Record<
  Exclude<Locale, (typeof baseLocales)[number]>,
  Record<TranslationKey, string>
>;

type Dictionary = Record<TranslationKey, string>;
const baseDictionaries: Partial<
  Record<(typeof baseLocales)[number], Dictionary>
> = {};

function baseDictionary(
  locale: (typeof baseLocales)[number],
  index: number
): Dictionary {
  const cached = baseDictionaries[locale];
  if (cached) return cached;
  const dictionary = {} as Dictionary;
  for (const key in translations) {
    const messageKey = key as TranslationKey;
    dictionary[messageKey] = translations[messageKey][index];
  }
  baseDictionaries[locale] = dictionary;
  return dictionary;
}

// Building a dictionary is deferred until its language is actually selected.
export const dictionaries = {
  get en() {
    return baseDictionary('en', 0);
  },
  get ru() {
    return baseDictionary('ru', 1);
  },
  get uk() {
    return baseDictionary('uk', 2);
  },
  get es() {
    return baseDictionary('es', 3);
  },
  ...additionalTranslations,
} as Record<Locale, Record<TranslationKey, string>>;

const translators = new Map<Locale, Translator>();

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' && (locales as readonly string[]).includes(value)
  );
}

export function createTranslator(locale: Locale): Translator {
  const language = isLocale(locale) ? locale : 'en';
  const cached = translators.get(language);
  if (cached) return cached;
  const dictionary = dictionaries[language];
  const translate: Translator = (key, params) => {
    const message = dictionary[key];
    if (!params || !message.includes('{')) return message;
    return message.replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
  };
  translators.set(language, translate);
  return translate;
}

export function translateInstanceName(
  instance: Pick<Instance, 'id' | 'name' | 'version'>,
  locale: Locale
): string {
  return instance.id === 'snapshot-24w14a' &&
    instance.name === 'Snapshot 24w14a'
    ? createTranslator(locale)('snapshotInstance', {
        version: instance.version,
      })
    : instance.name;
}

export function translateInstanceDescription(
  instance: Pick<Instance, 'id' | 'description'>,
  locale: Locale
): string {
  const originals: Record<string, readonly [string, TranslationKey]> = {
    'vanilla-1-21': ['Minecraft, just as you know it.', 'vanillaDescription'],
    'fabric-1-20': [
      'A lightweight foundation for your favorite mods.',
      'fabricDescription',
    ],
    'snapshot-24w14a': [
      'Try the next chapter of Minecraft.',
      'snapshotDescription',
    ],
  };
  const original = originals[instance.id];
  if (original && instance.description === original[0])
    return createTranslator(locale)(original[1]);
  return instance.description === 'Your custom instance'
    ? createTranslator(locale)('customInstance')
    : instance.description;
}
