import type { Locale } from './i18n';

const messages = {
  title: ['Transfer modpack', 'Перенос сборки', 'Перенесення збірки'],
  intro: ['Choose a target version to check which mods can be installed in a new copy', 'Выбери целевую версию, чтобы проверить, какие моды можно установить в новую копию', 'Вибери цільову версію, щоб перевірити, які моди можна встановити в нову копію'],
  choose: ['Choose a version', 'Выбрать версию', 'Вибрати версію'],
  check: ['Check compatibility', 'Проверить совместимость', 'Перевірити сумісність'],
  checking: ['Checking mods…', 'Проверяем моды…', 'Перевіряємо моди…'],
  loading: ['Loading Minecraft versions…', 'Загружаем версии Minecraft…', 'Завантажуємо версії Minecraft…'],
  versionsError: ['Could not load Minecraft versions', 'Не удалось загрузить версии Minecraft', 'Не вдалося завантажити версії Minecraft'],
  noLoader: ['The loader has no builds for this Minecraft version', 'У загрузчика нет сборок для этой версии Minecraft', 'Завантажувач не має збірок для цієї версії Minecraft'],
  checkError: ['Could not check the pack. Make sure it is closed and try again', 'Не удалось проверить сборку. Закрой игру и повтори проверку', 'Не вдалося перевірити збірку. Закрий гру та повтори перевірку'],
  retry: ['Retry', 'Повторить', 'Повторити'],
  report: ['Mod compatibility', 'Совместимость модов', 'Сумісність модів'],
  willMove: ['to transfer', 'к переносу', 'до перенесення'],
  limited: ['with warnings', 'с предупреждениями', 'із застереженнями'],
  skipped: ['to skip', 'будет пропущено', 'буде пропущено'],
  empty: ['The source instance has no mod JARs', 'В исходной сборке нет JAR-файлов модов', 'У вихідній збірці немає JAR-файлів модів'],
  create: ['Create and install copy', 'Создать и установить копию', 'Створити й встановити копію'],
  creating: ['Installing copy…', 'Устанавливаем копию…', 'Встановлюємо копію…'],
  scope: ['The copy contains the game and the listed mods. Worlds, settings, scripts and resource packs stay in the source instance.', 'В копию попадут игра и указанные моды. Миры, настройки, скрипты и ресурспаки останутся в исходной сборке.', 'До копії потраплять гра й зазначені моди. Світи, налаштування, скрипти й ресурспаки залишаться у вихідній збірці.'],
  ready: ['Stable release', 'Стабильный релиз', 'Стабільний реліз'],
  beta: ['Beta', 'Бета', 'Бета'],
  alpha: ['Alpha', 'Альфа', 'Альфа'],
  unknownChannel: ['Release channel unknown', 'Канал релиза неизвестен', 'Канал релізу невідомий'],
  disabled: ['Will stay disabled', 'Останется выключен', 'Залишиться вимкненим'],
  noVersion: ['No build for this version and loader', 'Нет сборки для этой версии и загрузчика', 'Немає збірки для цієї версії та завантажувача'],
  noDownload: ['No verified download available', 'Проверенный файл недоступен для скачивания', 'Перевірений файл недоступний для завантаження'],
  unidentified: ['Could not identify this JAR', 'Не удалось опознать JAR', 'Не вдалося розпізнати JAR'],
  lookupError: ['Catalog check failed', 'Не удалось проверить каталог', 'Не вдалося перевірити каталог'],
  unreadable: ['Could not read this file safely', 'Не удалось безопасно прочитать файл', 'Не вдалося безпечно прочитати файл'],
  duplicate: ['Duplicate mod or filename', 'Дубликат мода или имени файла', 'Дублікат мода чи імені файлу'],
  dependency: ['Missing required dependency', 'Нет обязательной зависимости', 'Немає обов’язкової залежності'],
  incompatible: ['Conflicts with a listed mod', 'Конфликтует с модом из списка', 'Конфліктує з модом зі списку'],
  applyError: ['Could not install the copy', 'Не удалось установить копию', 'Не вдалося встановити копію'],
} as const;

export function transferText(locale: Locale) {
  const index = locale === 'ru' ? 1 : locale === 'uk' ? 2 : 0;
  return (key: keyof typeof messages) => messages[key][index];
}
