import { locales, type Locale } from './i18n';
import { additionalContentTranslations } from './locales/content';

export const contentTranslations = {
  mods: ['Mods', 'Моды', 'Моди', 'Mods'],
  resourcepacks: [
    'Resource packs',
    'Ресурспаки',
    'Пакети ресурсів',
    'Paquetes de recursos',
  ],
  shaderpacks: [
    'Shader packs',
    'Шейдеры',
    'Пакети шейдерів',
    'Paquetes de shaders',
  ],
  search: [
    'Search names or filenames',
    'Поиск по названию или файлу',
    'Пошук за назвою або файлом',
    'Buscar por nombre o archivo',
  ],
  import: ['Add files', 'Добавить файлы', 'Додати файли', 'Añadir archivos'],
  folder: ['Open folder', 'Открыть папку', 'Відкрити папку', 'Abrir carpeta'],
  refresh: ['Refresh', 'Обновить', 'Оновити', 'Actualizar'],
  trash: ['Trash', 'Корзина', 'Кошик', 'Papelera'],
  trashTitle: [
    'Content trash',
    'Корзина контента',
    'Кошик контенту',
    'Papelera de contenido',
  ],
  trashEmpty: [
    'Trash is empty',
    'Корзина пуста',
    'Кошик порожній',
    'La papelera está vacía',
  ],
  trashEmptyHint: [
    'Removed mods, shaders and resource packs remain recoverable here until cleared.',
    'Удалённые моды, шейдеры и ресурспаки сохраняются здесь перед окончательной очисткой.',
    'Видалені моди, шейдери та ресурспаки зберігаються тут перед остаточним очищенням.',
    'Los mods, shaders y paquetes eliminados se guardan aquí hasta vaciar la papelera.',
  ],
  trashClear: [
    'Empty trash',
    'Очистить корзину',
    'Очистити кошик',
    'Vaciar papelera',
  ],
  trashClearConfirm: [
    'Permanently delete all files in the trash? This cannot be undone.',
    'Навсегда удалить все файлы из корзины? Это действие нельзя отменить.',
    'Назавжди видалити всі файли з кошика? Цю дію не можна скасувати.',
    '¿Eliminar permanentemente todos los archivos de la papelera? Esta acción no se puede deshacer.',
  ],
  trashCleared: [
    'Trash emptied',
    'Корзина очищена',
    'Кошик очищено',
    'Papelera vaciada',
  ],
  trashRestore: ['Restore', 'Восстановить', 'Відновити', 'Restaurar'],
  trashRestored: [
    'File restored',
    'Файл восстановлен',
    'Файл відновлено',
    'Archivo restaurado',
  ],
  trashKindMods: ['Mods', 'Моды', 'Моди', 'Mods'],
  trashKindResourcepacks: [
    'Resource packs',
    'Текстур-паки',
    'Текстур-паки',
    'Paquetes de recursos',
  ],
  trashKindShaderpacks: ['Shaders', 'Шейдеры', 'Шейдери', 'Shaders'],
  trashItemsCount: [
    '{count} items',
    'Файлов: {count}',
    'Файлів: {count}',
    '{count} elementos',
  ],
  browse: ['Find mods', 'Найти моды', 'Знайти моди', 'Buscar mods'],
  browseResourcepacks: [
    'Find resource packs',
    'Найти текстур-паки',
    'Знайти текстур-паки',
    'Buscar paquetes de recursos',
  ],
  browseShaderpacks: [
    'Find shaders',
    'Найти шейдеры',
    'Знайти шейдери',
    'Buscar shaders',
  ],
  updateMods: [
    'Update mods',
    'Обновить моды',
    'Оновити моди',
    'Actualizar mods',
  ],
  updateChecking: [
    'Checking compatible updates…',
    'Проверяем совместимые обновления…',
    'Перевіряємо сумісні оновлення…',
    'Buscando actualizaciones compatibles…',
  ],
  updateDownloading: [
    'Downloading verified files…',
    'Скачиваем и проверяем файлы…',
    'Завантажуємо та перевіряємо файли…',
    'Descargando y verificando archivos…',
  ],
  updateInstalling: [
    'Installing updates…',
    'Устанавливаем обновления…',
    'Встановлюємо оновлення…',
    'Instalando actualizaciones…',
  ],
  updateSummary: [
    'Updated: {updated} · current: {current} · unidentified: {unmatched} · failed: {failed}',
    'Обновлено: {updated} · актуальных: {current} · не распознано: {unmatched} · ошибок: {failed}',
    'Оновлено: {updated} · актуальних: {current} · не розпізнано: {unmatched} · помилок: {failed}',
    'Actualizados: {updated} · al día: {current} · sin identificar: {unmatched} · errores: {failed}',
  ],
  updateAdded: [
    'Added required dependencies: {count}.',
    'Добавлено необходимых зависимостей: {count}.',
    'Додано необхідних залежностей: {count}.',
    'Dependencias necesarias añadidas: {count}.',
  ],
  updateBackupHint: [
    'Previous versions remain in .schema-mod-backups in the instance folder.',
    'Предыдущие версии сохранены в .schema-mod-backups в папке сборки.',
    'Попередні версії збережено в .schema-mod-backups у папці збірки.',
    'Las versiones anteriores se guardan en .schema-mod-backups en la carpeta de la instancia.',
  ],
  updateUnmatchedHint: [
    'Files are identified by exact Modrinth hashes or verified CurseForge install records. Unidentified local mods remain unchanged.',
    'Моды распознаются по точному хешу Modrinth или записи установки CurseForge. Неопознанные локальные моды остаются как есть.',
    'Моди розпізнаються за точним хешем Modrinth або записом встановлення CurseForge. Нерозпізнані локальні моди залишаються як є.',
    'Los mods se identifican por su hash exacto en Modrinth o un registro verificado de CurseForge. Los mods no identificados se conservan.',
  ],
  updateDetails: [
    'Results for each mod',
    'Результаты по каждому моду',
    'Результати для кожного мода',
    'Resultados de cada mod',
  ],
  updateUpdated: ['Updated', 'Обновлён', 'Оновлено', 'Actualizado'],
  updateCurrent: [
    'No newer compatible version',
    'Новой совместимой версии нет',
    'Нової сумісної версії немає',
    'Sin una versión compatible más reciente',
  ],
  updateUnmatched: [
    'Not identified',
    'Не распознан',
    'Не розпізнано',
    'Sin identificar',
  ],
  updateFailed: [
    'Update skipped',
    'Обновление пропущено',
    'Оновлення пропущено',
    'Actualización omitida',
  ],
  updateCancelled: ['Cancelled', 'Отменено', 'Скасовано', 'Cancelado'],
  updateCancelledSummary: [
    'Update cancelled. Remaining mods: {count}. Completed updates are kept.',
    'Обновление отменено. Не обработано модов: {count}. Завершённые обновления сохранены.',
    'Оновлення скасовано. Не опрацьовано модів: {count}. Завершені оновлення збережено.',
    'Actualización cancelada. Mods pendientes: {count}. Se conservan las actualizaciones completadas.',
  ],
  updateError: [
    'Could not update mods. Their existing files were kept.',
    'Не удалось обновить моды. Их прежние файлы сохранены.',
    'Не вдалося оновити моди. Їхні попередні файли збережено.',
    'No se pudieron actualizar los mods. Se conservaron sus archivos anteriores.',
  ],
  updateNetworkError: [
    'The catalog is unavailable. Check the connection and try again.',
    'Каталог недоступен. Проверь соединение и попробуй снова.',
    'Каталог недоступний. Перевір з’єднання та спробуй ще раз.',
    'El catálogo no está disponible. Comprueba la conexión e inténtalo de nuevo.',
  ],
  updateRateLimit: [
    'The catalog received too many requests. Try again later.',
    'Каталог получил слишком много запросов. Попробуй позже.',
    'Каталог отримав забагато запитів. Спробуй пізніше.',
    'El catálogo recibió demasiadas solicitudes. Inténtalo más tarde.',
  ],
  updateKeyError: [
    'Could not authorize the CurseForge request. Check the launcher integration settings.',
    'Не удалось авторизовать запрос CurseForge. Проверь настройки интеграции лаунчера.',
    'Не вдалося авторизувати запит CurseForge. Перевір налаштування інтеграції лаунчера.',
    'No se pudo autorizar la solicitud a CurseForge. Revisa la configuración de integración del launcher.',
  ],
  updateRestricted: [
    'The author or catalog restricts this download.',
    'Автор или каталог ограничил эту загрузку.',
    'Автор або каталог обмежив це завантаження.',
    'El autor o catálogo restringe esta descarga.',
  ],
  updateCompatibility: [
    'This update is incompatible with the instance’s Minecraft version or loader.',
    'Обновление несовместимо с версией Minecraft или загрузчиком сборки.',
    'Оновлення несумісне з версією Minecraft або завантажувачем збірки.',
    'La actualización no es compatible con la versión de Minecraft o el cargador.',
  ],
  updateDependencies: [
    'Dependencies conflict or are disabled. Review this mod’s requirements before updating it.',
    'Есть конфликт зависимостей или нужный мод выключен. Проверь требования мода перед обновлением.',
    'Є конфлікт залежностей або потрібний мод вимкнено. Перевір вимоги мода перед оновленням.',
    'Hay dependencias incompatibles o desactivadas. Revisa los requisitos del mod antes de actualizarlo.',
  ],
  updateChecksum: [
    'The downloaded file failed verification. The previous mod was kept.',
    'Скачанный файл не прошёл проверку. Прежний мод сохранён.',
    'Завантажений файл не пройшов перевірку. Попередній мод збережено.',
    'El archivo no superó la verificación. Se conservó el mod anterior.',
  ],
  updateNotInstalled: [
    'Install this instance and its mod loader before updating mods.',
    'Сначала установи эту сборку и её загрузчик модов.',
    'Спочатку встанови цю збірку та її завантажувач модів.',
    'Instala esta instancia y su cargador antes de actualizar mods.',
  ],
  enabled: ['Enabled', 'Включено', 'Увімкнено', 'Activado'],
  disabled: ['Disabled', 'Выключено', 'Вимкнено', 'Desactivado'],
  enable: ['Enable', 'Включить', 'Увімкнути', 'Activar'],
  disable: ['Disable', 'Выключить', 'Вимкнути', 'Desactivar'],
  remove: ['Move to trash', 'В корзину', 'До кошика', 'Mover a la papelera'],
  name: ['Name / file', 'Название / файл', 'Назва / файл', 'Nombre / archivo'],
  size: ['Size', 'Размер', 'Розмір', 'Tamaño'],
  packFolder: ['Folder', 'Папка', 'Папка', 'Carpeta'],
  select: [
    'Select {name}',
    'Выбрать {name}',
    'Вибрати {name}',
    'Seleccionar {name}',
  ],
  selectPage: [
    'Select this page',
    'Выбрать страницу',
    'Вибрати сторінку',
    'Seleccionar página',
  ],
  selected: [
    'Selected: {count}',
    'Выбрано: {count}',
    'Вибрано: {count}',
    'Seleccionados: {count}',
  ],
  total: [
    '{count} items',
    'Элементов: {count}',
    'Елементів: {count}',
    '{count} elementos',
  ],
  previous: ['Previous', 'Назад', 'Назад', 'Anterior'],
  next: ['Next', 'Далее', 'Далі', 'Siguiente'],
  page: [
    '{page} / {total}',
    '{page} / {total}',
    '{page} / {total}',
    '{page} / {total}',
  ],
  empty: [
    'Nothing here yet. Add files or open this instance’s folder.',
    'Здесь пока пусто. Добавь файлы или открой папку этой сборки.',
    'Тут поки порожньо. Додай файли або відкрий папку цієї збірки.',
    'Aún no hay archivos. Añádelos o abre la carpeta de esta instancia.',
  ],
  noMatches: [
    'No matching files.',
    'Подходящих файлов нет.',
    'Відповідних файлів немає.',
    'No hay archivos coincidentes.',
  ],
  desktop: [
    'Local content is managed in the desktop launcher.',
    'Локальные файлы доступны в настольном лаунчере.',
    'Локальні файли доступні в настільному лаунчері.',
    'Los archivos locales se gestionan en el launcher de escritorio.',
  ],
  running: [
    'Stop this instance before changing its files.',
    'Останови эту сборку перед изменением файлов.',
    'Зупини цю збірку перед зміною файлів.',
    'Detén esta instancia antes de cambiar sus archivos.',
  ],
  installationBusy: [
    'Wait for this instance’s installation to finish.',
    'Дождись завершения установки этой сборки.',
    'Дочекайся завершення встановлення цієї збірки.',
    'Espera a que termine la instalación de esta instancia.',
  ],
  modsHint: [
    'Import JAR mods or .litemod files for LiteLoader. Their Minecraft and loader versions must match this instance.',
    'Добавляй моды JAR или файлы .litemod для LiteLoader, совместимые с версией Minecraft и загрузчиком этой сборки.',
    'Додавай моди JAR або файли .litemod для LiteLoader, сумісні з версією Minecraft та завантажувачем цієї збірки.',
    'Añade mods JAR o archivos .litemod para LiteLoader compatibles con la versión de Minecraft y el cargador de esta instancia.',
  ],
  packsHint: [
    'Import ZIP packs. Existing pack folders can also be managed here.',
    'Добавляй паки ZIP. Папками паков тоже можно управлять здесь.',
    'Додавай паки ZIP. Папками пакетів також можна керувати тут.',
    'Añade paquetes ZIP. También puedes gestionar las carpetas existentes.',
  ],
  resourceHint: [
    'Enable resource packs inside Minecraft’s Resource Packs menu.',
    'Выбирай включённые ресурспаки в меню Minecraft «Наборы ресурсов».',
    'Вибирай увімкнені пакети ресурсів у відповідному меню Minecraft.',
    'Selecciona los paquetes activados en el menú de recursos de Minecraft.',
  ],
  shaderHint: [
    'Shaders require a mod compatible with this Minecraft version and loader. Select the enabled pack in the game settings.',
    'Для шейдеров нужен мод, совместимый с версией Minecraft и загрузчиком. Выбери включённый пак в настройках игры.',
    'Для шейдерів потрібен мод, сумісний із версією Minecraft і завантажувачем. Вибери увімкнений пакет у налаштуваннях гри.',
    'Los shaders necesitan un mod compatible con esta versión de Minecraft y cargador. Elige el paquete habilitado en los ajustes del juego.',
  ],
  vanillaHint: [
    'Vanilla does not load mods. Choose a compatible mod loader in the Version tab.',
    'Vanilla не загружает моды. Выбери подходящий загрузчик на вкладке версии.',
    'Vanilla не завантажує моди. Вибери відповідний завантажувач на вкладці версії.',
    'Vanilla no carga mods. Elige un cargador compatible en la pestaña Versión.',
  ],
  removeTitle: [
    'Move selected content to trash?',
    'Переместить файлы в корзину?',
    'Перемістити файли до кошика?',
    '¿Mover el contenido a la papelera?',
  ],
  removeHint: [
    'The files remain recoverable in .schema-content-trash inside this instance’s folder.',
    'Файлы сохранятся в .schema-content-trash внутри папки сборки. Их можно вернуть вручную.',
    'Файли збережуться в .schema-content-trash у папці збірки. Їх можна повернути вручну.',
    'Puedes recuperar los archivos desde .schema-content-trash en la carpeta de esta instancia.',
  ],
  cancel: ['Cancel', 'Отмена', 'Скасувати', 'Cancelar'],
  loading: [
    'Reading local content…',
    'Читаем локальные файлы…',
    'Читаємо локальні файли…',
    'Leyendo archivos locales…',
  ],
  readError: [
    'Could not read this instance’s content.',
    'Не удалось прочитать файлы сборки.',
    'Не вдалося прочитати файли збірки.',
    'No se pudieron leer los archivos de la instancia.',
  ],
  writeError: [
    'Could not change content. Refresh to check the files.',
    'Не удалось изменить файлы. Обнови список для проверки.',
    'Не вдалося змінити файли. Онови список для перевірки.',
    'No se pudieron cambiar los archivos. Actualiza para comprobarlos.',
  ],
  pathError: [
    'The filename or content path is unsafe or missing.',
    'Небезопасный или отсутствующий файл либо путь.',
    'Небезпечний або відсутній файл чи шлях.',
    'El archivo o la ruta no existe o no es seguro.',
  ],
  collisionError: [
    'A file with this name already exists. Rename or remove the existing copy first.',
    'Файл с таким именем уже существует. Сначала переименуй или убери существующую копию.',
    'Файл із такою назвою вже існує. Спочатку перейменуй або прибери наявну копію.',
    'Ya existe un archivo con este nombre. Renombra o retira la copia existente.',
  ],
  typeError: [
    'Choose valid JAR or .litemod mods, or ZIP packs, up to 512 MB per file.',
    'Выбери корректные моды JAR или .litemod либо паки ZIP до 512 МБ на файл.',
    'Вибери коректні моди JAR або .litemod чи пакети ZIP до 512 МБ на файл.',
    'Elige mods JAR o .litemod, o paquetes ZIP válidos, hasta 512 MB por archivo.',
  ],
  limitError: [
    'Import up to 100 files at once. Lists support up to 2000 items; open the folder for more.',
    'Импортируй до 100 файлов за раз. Список ограничен 2000 файлами; остальные доступны в папке.',
    'Імпортуй до 100 файлів за раз. Список обмежено 2000 файлами; решта доступна в папці.',
    'Importa hasta 100 archivos a la vez. La lista admite 2000 elementos; abre la carpeta para ver más.',
  ],
} as const;

export type ContentTranslationKey = keyof typeof contentTranslations;

export const contentDictionaries = {
  ...Object.fromEntries(
    locales
      .slice(0, 4)
      .map((locale, index) => [
        locale,
        Object.fromEntries(
          Object.entries(contentTranslations).map(([key, messages]) => [
            key,
            messages[index],
          ])
        ),
      ])
  ),
  ...additionalContentTranslations,
} as Record<Locale, Record<ContentTranslationKey, string>>;

export function createContentTranslator(locale: Locale) {
  const dictionary = contentDictionaries[locale] ?? contentDictionaries.en;
  return (
    key: ContentTranslationKey,
    values: Record<string, string | number> = {}
  ) => {
    const template = dictionary[key];
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      String(values[name] ?? match)
    );
  };
}

export function contentErrorKey(error: unknown): ContentTranslationKey {
  const message = String(error);
  if (message.includes('[content.running]')) return 'running';
  if (message.includes('[content.busy]')) return 'installationBusy';
  if (message.includes('[native.unavailable]')) return 'desktop';
  if (message.includes('[content.path]') || message.includes('[install.path]'))
    return 'pathError';
  if (message.includes('[content.collision]')) return 'collisionError';
  if (message.includes('[content.type]')) return 'typeError';
  if (message.includes('[content.limit]')) return 'limitError';
  if (message.includes('[content.read]')) return 'readError';
  return 'writeError';
}

export function modUpdateErrorKey(error: unknown): ContentTranslationKey {
  const message = String(error);
  if (
    message.includes('[mods.notInstalled]') ||
    message.includes('[mods.loader]')
  )
    return 'updateNotInstalled';
  if (
    message.includes('[catalog.network]') ||
    message.includes('[download.network]') ||
    message.includes('[catalog.http]') ||
    message.includes('[download.http]')
  )
    return 'updateNetworkError';
  if (message.includes('[catalog.rateLimit]')) return 'updateRateLimit';
  if (
    message.includes('[catalog.apiKeyMissing]') ||
    message.includes('[catalog.apiKeyInvalid]')
  )
    return 'updateKeyError';
  if (message.includes('[catalog.restricted]')) return 'updateRestricted';
  if (message.includes('[catalog.compatibility]')) return 'updateCompatibility';
  if (
    message.includes('[catalog.dependencies]') ||
    message.includes('[catalog.dependencyConflict]')
  )
    return 'updateDependencies';
  if (
    message.includes('[catalog.checksum]') ||
    message.includes('[catalog.checksumMissing]') ||
    message.includes('[download.integrity]')
  )
    return 'updateChecksum';
  if (message.includes('[catalog.fileConflict]')) return 'collisionError';
  if (message.includes('[mods.cancelled]')) return 'updateCancelled';
  if (
    message.includes('[content.') ||
    message.includes('[native.unavailable]') ||
    message.includes('[install.path]')
  )
    return contentErrorKey(error);
  return 'updateError';
}
