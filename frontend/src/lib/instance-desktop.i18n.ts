import { locales, type Locale } from './i18n';
import { additionalDesktopTranslations } from './locales/desktop';

export const instanceDesktopTranslations = {
  desktopLaunch: ['Play', 'Играть', 'Грати', 'Jugar', 'Graj', 'Spielen'],
  desktopInstances: ['Instances', 'Сборки', 'Збірки', 'Instancias'],
  desktopFolder: ['Folder', 'Папка', 'Тека', 'Carpeta'],
  desktopConsole: ['Console', 'Консоль', 'Консоль', 'Consola'],
  desktopCatalog: [
    'Browse modpacks',
    'Каталог модпаков',
    'Каталог модпаків',
    'Explorar modpacks',
  ],
  desktopEmptyHint: [
    'Add Minecraft or a modpack. Each instance gets its own icon and game files.',
    'Добавь Minecraft или модпак. У каждой сборки будет своя иконка и файлы игры.',
    'Додай Minecraft або модпак. Кожна збірка матиме свою іконку та файли гри.',
    'Añade Minecraft o un modpack. Cada instancia tendrá su icono y sus archivos de juego.',
  ],
  desktopSelectHint: [
    'Select an instance to see its actions.',
    'Выбери сборку, чтобы открыть её действия.',
    'Вибери збірку, щоб відкрити її дії.',
    'Selecciona una instancia para ver sus acciones.',
  ],
  desktopEdit: [
    'Edit instance',
    'Изменить сборку',
    'Змінити збірку',
    'Editar instancia',
  ],
  desktopMods: [
    'Mods and files',
    'Моды и файлы',
    'Моди та файли',
    'Mods y archivos',
  ],
  desktopRemove: [
    'Remove instance',
    'Удалить сборку',
    'Видалити збірку',
    'Eliminar instancia',
  ],
  desktopReady: [
    'Ready to play',
    'Готова к запуску',
    'Готова до запуску',
    'Lista para jugar',
  ],
  desktopNotInstalled: [
    'Download required',
    'Нужно скачать игру',
    'Потрібно завантажити гру',
    'Necesita descarga',
  ],
  desktopDownloadAndPlay: [
    'Download and play',
    'Скачать и играть',
    'Завантажити й грати',
    'Descargar y jugar',
  ],
  desktopPreparing: ['Preparing…', 'Подготовка…', 'Підготовка…', 'Preparando…'],
  desktopAnotherRunning: [
    'Stop the running instance to launch another.',
    'Останови запущенную сборку, чтобы открыть другую.',
    'Зупини запущену збірку, щоб відкрити іншу.',
    'Detén la instancia en ejecución para iniciar otra.',
  ],
  desktopCount: [
    'Instances: {count}',
    'Сборок: {count}',
    'Збірок: {count}',
    'Instancias: {count}',
  ],
  desktopVersion: [
    'Minecraft version',
    'Версия Minecraft',
    'Версія Minecraft',
    'Versión de Minecraft',
  ],
  desktopClearSearch: [
    'Clear search',
    'Очистить поиск',
    'Очистити пошук',
    'Borrar búsqueda',
  ],
  desktopOpenHint: [
    'Double-click or Enter to play',
    'Двойной клик или Enter — играть',
    'Подвійний клік або Enter — грати',
    'Doble clic o Intro para jugar',
  ],
} as const;

export const desktopDictionaries = {
  ...Object.fromEntries(
    locales
      .slice(0, 4)
      .map((locale, index) => [
        locale,
        Object.fromEntries(
          Object.entries(instanceDesktopTranslations).map(([key, messages]) => [
            key,
            messages[index],
          ])
        ),
      ])
  ),
  ...additionalDesktopTranslations,
} as Record<Locale, Record<keyof typeof instanceDesktopTranslations, string>>;

export function createDesktopTranslator(locale: Locale) {
  const dictionary = desktopDictionaries[locale] ?? desktopDictionaries.en;
  return (
    key: keyof typeof instanceDesktopTranslations,
    params: Record<string, string | number> = {}
  ) =>
    dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
}
