import type { Locale, TranslationParams } from './i18n';

const launchBackupsEnglish = {
  title: 'Back up worlds before launch',
  help: 'Saves every world before each launch. Keeps the latest 3 automatic backups of each world; manual backups are kept. If a backup fails, Minecraft will not start.',
  automatic: 'Automatic',
  preparing: 'Backing up worlds before launch…',
  error:
    'World backup failed, so Minecraft did not start. Check your backups in Worlds and try again.',
  complete: 'Worlds backed up before launch: {count}.',
};

export type LaunchBackupsTranslationKey = keyof typeof launchBackupsEnglish;
export type LaunchBackupsTranslator = (
  key: LaunchBackupsTranslationKey,
  params?: TranslationParams
) => string;

export const launchBackupsDictionaries = {
  en: launchBackupsEnglish,
  ru: {
    title: 'Копия миров перед запуском',
    help: 'Перед каждым запуском сохраняет все миры. Хранит последние 3 автокопии каждого мира; ручные копии сохраняются. Если копия не получится, Minecraft не запустится.',
    automatic: 'Автокопия',
    preparing: 'Сохраняем миры перед запуском…',
    error:
      'Не удалось создать копии миров, поэтому Minecraft не запущен. Проверь копии в разделе «Миры» и попробуй снова.',
    complete: 'Миры сохранены перед запуском: {count}.',
  },
  uk: {
    title: 'Копія світів перед запуском',
    help: 'Перед кожним запуском зберігає всі світи. Зберігає останні 3 автокопії кожного світу; ручні копії залишаються. Якщо копія не вдасться, Minecraft не запуститься.',
    automatic: 'Автокопія',
    preparing: 'Зберігаємо світи перед запуском…',
    error:
      'Не вдалося створити копії світів, тому Minecraft не запущено. Перевір копії в розділі «Світи» й спробуй знову.',
    complete: 'Світи збережено перед запуском: {count}.',
  },
  es: {
    title: 'Guardar mundos antes de iniciar',
    help: 'Guarda todos los mundos antes de cada inicio. Conserva las últimas 3 copias automáticas de cada mundo y las copias manuales. Si una copia falla, Minecraft no se iniciará.',
    automatic: 'Automática',
    preparing: 'Guardando mundos antes de iniciar…',
    error:
      'No se pudieron guardar los mundos, por lo que Minecraft no se inició. Revisa las copias en Mundos e inténtalo de nuevo.',
    complete: 'Mundos guardados antes de iniciar: {count}.',
  },
  pl: {
    title: 'Kopie światów przed uruchomieniem',
    help: 'Zapisuje wszystkie światy przed każdym uruchomieniem. Zachowuje ostatnie 3 automatyczne kopie każdego świata oraz kopie ręczne. Jeśli kopia się nie uda, Minecraft nie zostanie uruchomiony.',
    automatic: 'Automatyczna',
    preparing: 'Zapisywanie światów przed uruchomieniem…',
    error:
      'Nie udało się zapisać kopii światów, więc Minecraft nie został uruchomiony. Sprawdź kopie w sekcji Światy i spróbuj ponownie.',
    complete: 'Światy zapisane przed uruchomieniem: {count}.',
  },
  de: {
    title: 'Welten vor dem Start sichern',
    help: 'Sichert alle Welten vor jedem Start. Behält die letzten 3 automatischen Sicherungen jeder Welt sowie manuelle Sicherungen. Schlägt eine Sicherung fehl, wird Minecraft nicht gestartet.',
    automatic: 'Automatisch',
    preparing: 'Welten werden vor dem Start gesichert…',
    error:
      'Die Welten konnten nicht gesichert werden, daher wurde Minecraft nicht gestartet. Prüfe die Sicherungen unter Welten und versuche es erneut.',
    complete: 'Vor dem Start gesicherte Welten: {count}.',
  },
} satisfies Record<Locale, Record<LaunchBackupsTranslationKey, string>>;

export function createLaunchBackupsTranslator(
  locale: Locale
): LaunchBackupsTranslator {
  const dictionary =
    launchBackupsDictionaries[locale] ?? launchBackupsDictionaries.en;
  return (key, params = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
}
