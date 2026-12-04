import type { Locale, TranslationParams } from './i18n';
import {
  adventurePassportEnglish,
  type AdventurePassportMessages,
  type AdventurePassportTranslationKey,
} from './adventure-passport.messages';

export type { AdventurePassportTranslationKey } from './adventure-passport.messages';
export type AdventurePassportTranslator = (
  key: AdventurePassportTranslationKey,
  params?: TranslationParams
) => string;

export const adventurePassportDictionaries = {
  en: adventurePassportEnglish,
  ru: {
    title: 'Паспорт приключения',
    commandDescription: 'История сборки, её ДНК и резервные копии миров.',
    quickActionDescription:
      'История сборки и обзор твоих миров в одном паспорте.',
    intro: 'Твои миры. Твоя сборка. История, которую хочется сохранить.',
    identity: 'ДНК сборки',
    identityHelp:
      'Эта эмблема создаётся из выборочного отпечатка настроек Minecraft и файлов модов. Одинаковый состав даёт одинаковую эмблему; это не полная проверка целостности.',
    observedChapters: 'Записанные главы',
    modCount: 'Файлы модов',
    worldCount: 'Локальные миры',
    loading: 'Читаем историю приключения…',
    refresh: 'Обновить паспорт',
    desktopOnly:
      'Открой паспорт в приложении для компьютера, чтобы увидеть миры и записывать главы.',
    error: 'Не удалось прочитать паспорт. Обнови его и попробуй снова.',
    captureError: 'Не удалось записать главу. Предыдущие главы сохранены.',
    historyWarning:
      'Часть данных паспорта не удалось прочитать. Обнови его, прежде чем полагаться на эти сведения.',
    backupWarning:
      'Сведения о копиях недоступны. Проверь резервные копии в разделе «Миры».',
    worldsWarning:
      'Не удалось прочитать локальные миры. Обнови паспорт или проверь сборку в разделе «Миры».',
    inventoryWarning:
      'Часть файлов модов не удалось проверить. Отпечаток может быть неполным.',
    configuration: 'Текущая сборка',
    vanilla: 'Vanilla',
    unknownVersion: 'Версия неизвестна',
    worldsTitle: 'Миры под твоей заботой',
    worldsHelp:
      'Статус копии сравнивает её дату с датой изменения метаданных мира. Эти даты не гарантируют, что копия содержит все изменения мира.',
    manageWorlds: 'Миры и резервные копии',
    noWorlds: 'Твой следующий мир начинается здесь.',
    noWorldsHelp: 'Миры появятся после создания или импорта в эту сборку.',
    modifiedAt: 'Метаданные мира обновлены {date}',
    backupCurrent: 'Копия после записанного изменения',
    backupStale: 'Записанное изменение после копии',
    backupNone: 'Нет сохранённой копии',
    backupUnknown: 'Статус копии неизвестен',
    latestBackup: 'Последняя копия: {date}',
    unknownDate: 'Дата неизвестна',
    timelineTitle: 'Главы этой сборки',
    timelineHelp: 'Выбери главу, чтобы увидеть изменения в текущей сборке.',
    noChapters: 'Первая страница — твоя.',
    noChaptersHelp:
      'Запиши текущую сборку и оставь заметку. Более ранняя история не наблюдалась.',
    firstObserved: 'Первая записанная глава',
    firstObservedHelp:
      'Здесь началась запись. Это не дата создания мира или сборки.',
    chapter: 'Глава {number}',
    noteLabel: 'Заметка к этой главе',
    notePlaceholder: 'Новые моды, мир с друзьями, начало чего-то особенного…',
    record: 'Записать главу',
    recordFirst: 'Записать первую главу',
    recording: 'Записываем…',
    recorded: 'Глава записана. Текущая сборка стала частью истории.',
    noteHelp:
      'Сохраняются только сведения о сборке и заметка. Это не резервная копия миров или файлов модов.',
    retention: 'Хранится до {count} последних глав.',
    compareTitle: 'Что изменилось?',
    comparedWith: 'Текущая сборка в сравнении с {date}',
    noBaseline: 'Запиши главу, чтобы начать сравнивать сборку.',
    noChanges: 'Та же сборка, новое приключение.',
    noChangesHelp:
      'В проверенных файлах модов, версии Minecraft и загрузчике различий не найдено.',
    versionChanged: 'Версия Minecraft',
    loaderChanged: 'Загрузчик модов',
    loaderVersionChanged: 'Версия загрузчика',
    modsAdded: 'Добавлены',
    modsRemoved: 'Удалены',
    modsChanged: 'Изменены',
    enabled: 'Включён',
    disabled: 'Отключён',
    contentChanged: 'Файл мода изменён',
    fileRenamed: 'Файл мода переименован',
    showMore: 'Показать ещё {count}',
    showLess: 'Свернуть',
    runningHint:
      'Minecraft запущен. Глава сохранит сведения о сборке, доступные сейчас.',
  },
  uk: {
    title: 'Паспорт пригоди',
    commandDescription: 'Історія збірки, її ДНК і резервні копії світів.',
    quickActionDescription:
      'Історія збірки й огляд твоїх світів в одному паспорті.',
    intro: 'Твої світи. Твоя збірка. Історія, яку хочеться зберегти.',
    identity: 'ДНК збірки',
    identityHelp:
      'Ця емблема створюється з вибіркового відбитка налаштувань Minecraft і файлів модів. Однаковий склад дає однакову емблему; це не повна перевірка цілісності.',
    observedChapters: 'Записані розділи',
    modCount: 'Файли модів',
    worldCount: 'Локальні світи',
    loading: 'Читаємо історію пригоди…',
    refresh: 'Оновити паспорт',
    desktopOnly:
      'Відкрий паспорт у застосунку для комп’ютера, щоб побачити світи й записувати розділи.',
    error: 'Не вдалося прочитати паспорт. Онови його та спробуй знову.',
    captureError: 'Не вдалося записати розділ. Попередні розділи збережено.',
    historyWarning:
      'Частину даних паспорта не вдалося прочитати. Онови його, перш ніж покладатися на ці відомості.',
    backupWarning:
      'Відомості про копії недоступні. Перевір резервні копії в розділі «Світи».',
    worldsWarning:
      'Не вдалося прочитати локальні світи. Онови паспорт або перевір збірку в розділі «Світи».',
    inventoryWarning:
      'Частину файлів модів не вдалося перевірити. Відбиток може бути неповним.',
    configuration: 'Поточна збірка',
    vanilla: 'Vanilla',
    unknownVersion: 'Версія невідома',
    worldsTitle: 'Світи під твоєю опікою',
    worldsHelp:
      'Статус копії порівнює її дату з датою зміни метаданих світу. Ці дати не гарантують, що копія містить усі зміни світу.',
    manageWorlds: 'Світи та резервні копії',
    noWorlds: 'Твій наступний світ починається тут.',
    noWorldsHelp: 'Світи з’являться після створення або імпорту в цю збірку.',
    modifiedAt: 'Метадані світу оновлено {date}',
    backupCurrent: 'Копія після записаної зміни',
    backupStale: 'Записана зміна після копії',
    backupNone: 'Немає збереженої копії',
    backupUnknown: 'Статус копії невідомий',
    latestBackup: 'Остання копія: {date}',
    unknownDate: 'Дата невідома',
    timelineTitle: 'Розділи цієї збірки',
    timelineHelp: 'Вибери розділ, щоб побачити зміни в поточній збірці.',
    noChapters: 'Перша сторінка — твоя.',
    noChaptersHelp:
      'Запиши поточну збірку та залиш нотатку. Раніша історія не спостерігалася.',
    firstObserved: 'Перший записаний розділ',
    firstObservedHelp:
      'Тут почався запис. Це не дата створення світу чи збірки.',
    chapter: 'Розділ {number}',
    noteLabel: 'Нотатка до цього розділу',
    notePlaceholder: 'Нові моди, світ із друзями, початок чогось особливого…',
    record: 'Записати розділ',
    recordFirst: 'Записати перший розділ',
    recording: 'Записуємо…',
    recorded: 'Розділ записано. Поточна збірка стала частиною історії.',
    noteHelp:
      'Зберігаються лише відомості про збірку та нотатка. Це не резервна копія світів чи файлів модів.',
    retention: 'Зберігається до {count} останніх розділів.',
    compareTitle: 'Що змінилося?',
    comparedWith: 'Поточна збірка в порівнянні з {date}',
    noBaseline: 'Запиши розділ, щоб почати порівнювати збірку.',
    noChanges: 'Та сама збірка, нова пригода.',
    noChangesHelp:
      'У перевірених файлах модів, версії Minecraft та завантажувачі відмінностей не знайдено.',
    versionChanged: 'Версія Minecraft',
    loaderChanged: 'Завантажувач модів',
    loaderVersionChanged: 'Версія завантажувача',
    modsAdded: 'Додані',
    modsRemoved: 'Видалені',
    modsChanged: 'Змінені',
    enabled: 'Увімкнено',
    disabled: 'Вимкнено',
    contentChanged: 'Файл мода змінено',
    fileRenamed: 'Файл мода перейменовано',
    showMore: 'Показати ще {count}',
    showLess: 'Згорнути',
    runningHint:
      'Minecraft запущено. Розділ збереже відомості про збірку, доступні зараз.',
  },
  es: {
    title: 'Pasaporte de aventuras',
    commandDescription:
      'Explora el historial de tu instalación, su ADN y las copias de tus mundos.',
    quickActionDescription:
      'El historial local de tu instalación y un resumen de tus mundos en un solo pasaporte.',
    intro: 'Tus mundos. Tu instalación. Una historia que merece guardarse.',
    identity: 'ADN de la instalación',
    identityHelp:
      'Este emblema se genera a partir de una huella parcial de la configuración de Minecraft y los archivos de mods. La misma composición produce el mismo emblema; no es una comprobación completa de integridad.',
    observedChapters: 'Capítulos guardados',
    modCount: 'Archivos de mods',
    worldCount: 'Mundos locales',
    loading: 'Leyendo tu aventura…',
    refresh: 'Actualizar pasaporte',
    desktopOnly:
      'Abre el pasaporte en la aplicación de escritorio para ver tus mundos y guardar capítulos.',
    error:
      'No se pudo leer el pasaporte. Actualízalo para volver a intentarlo.',
    captureError:
      'No se pudo guardar este capítulo. Los anteriores siguen guardados.',
    historyWarning:
      'No se pudieron leer algunos datos del pasaporte. Actualízalo antes de basarte en esta información.',
    backupWarning:
      'La información de las copias no está disponible. Revisa tus copias en Mundos.',
    worldsWarning:
      'No se pudieron leer los mundos locales. Actualiza el pasaporte o revisa esta instancia en Mundos.',
    inventoryWarning:
      'No se pudieron revisar algunos archivos de mods. La huella puede estar incompleta.',
    configuration: 'Configuración actual',
    vanilla: 'Vanilla',
    unknownVersion: 'Versión desconocida',
    worldsTitle: 'Mundos a tu cuidado',
    worldsHelp:
      'El estado compara la fecha de la última copia con la modificación de los metadatos del mundo. Estas fechas no garantizan que la copia incluya todos los cambios del mundo.',
    manageWorlds: 'Mundos y copias de seguridad',
    noWorlds: 'Tu próximo mundo empieza aquí.',
    noWorldsHelp:
      'Los mundos aparecerán cuando los crees o importes en esta instancia.',
    modifiedAt: 'Metadatos del mundo actualizados {date}',
    backupCurrent: 'Copia posterior al cambio registrado',
    backupStale: 'Cambio registrado posterior a la copia',
    backupNone: 'Sin copia guardada',
    backupUnknown: 'Estado de la copia desconocido',
    latestBackup: 'Última copia: {date}',
    unknownDate: 'Fecha desconocida',
    timelineTitle: 'Capítulos de esta instalación',
    timelineHelp:
      'Elige un capítulo para ver qué ha cambiado en la configuración actual.',
    noChapters: 'La primera página es tuya.',
    noChaptersHelp:
      'Guarda la configuración actual y añade una nota. No se ha observado el historial anterior.',
    firstObserved: 'Primer capítulo guardado',
    firstObservedHelp:
      'Aquí empezó el registro. No es la fecha de creación del mundo ni de la instancia.',
    chapter: 'Capítulo {number}',
    noteLabel: 'Una nota para este capítulo',
    notePlaceholder:
      'Nuevos mods, un mundo con amigos, el comienzo de algo especial…',
    record: 'Guardar capítulo',
    recordFirst: 'Guardar el primer capítulo',
    recording: 'Guardando…',
    recorded:
      'Capítulo guardado. Tu configuración actual ya forma parte de la historia.',
    noteHelp:
      'Solo se guardan los datos de la configuración y tu nota. Esto no crea una copia de los mundos ni de los archivos de mods.',
    retention: 'Se conservan hasta {count} capítulos recientes.',
    compareTitle: '¿Qué ha cambiado?',
    comparedWith: 'Configuración actual comparada con {date}',
    noBaseline: 'Guarda un capítulo para empezar a comparar tu configuración.',
    noChanges: 'La misma configuración, una nueva aventura.',
    noChangesHelp:
      'No se encontraron diferencias en los archivos de mods revisados, la versión de Minecraft ni el cargador.',
    versionChanged: 'Versión de Minecraft',
    loaderChanged: 'Cargador de mods',
    loaderVersionChanged: 'Versión del cargador',
    modsAdded: 'Añadidos',
    modsRemoved: 'Eliminados',
    modsChanged: 'Modificados',
    enabled: 'Activado',
    disabled: 'Desactivado',
    contentChanged: 'Archivo del mod modificado',
    fileRenamed: 'Archivo del mod renombrado',
    showMore: 'Mostrar {count} más',
    showLess: 'Mostrar menos',
    runningHint:
      'Minecraft está en marcha. El capítulo guardará la configuración visible ahora.',
  },
  pl: {
    title: 'Paszport przygody',
    commandDescription:
      'Poznaj historię instancji, jej DNA i kopie zapasowe światów.',
    quickActionDescription:
      'Lokalna historia instancji i przegląd twoich światów w jednym paszporcie.',
    intro: 'Twoje światy. Twoja instancja. Historia warta zachowania.',
    identity: 'DNA instancji',
    identityHelp:
      'Ten emblemat powstaje z częściowego odcisku konfiguracji Minecrafta i plików modów. Ten sam zestaw daje ten sam emblemat; nie jest to pełna kontrola integralności.',
    observedChapters: 'Zapisane rozdziały',
    modCount: 'Pliki modów',
    worldCount: 'Lokalne światy',
    loading: 'Odczytywanie twojej przygody…',
    refresh: 'Odśwież paszport',
    desktopOnly:
      'Otwórz paszport w aplikacji komputerowej, aby zobaczyć światy i zapisywać rozdziały.',
    error:
      'Nie udało się odczytać paszportu. Odśwież go, aby spróbować ponownie.',
    captureError:
      'Nie udało się zapisać rozdziału. Poprzednie rozdziały są nadal zapisane.',
    historyWarning:
      'Nie udało się odczytać części danych paszportu. Odśwież go, zanim oprzesz się na tych informacjach.',
    backupWarning:
      'Informacje o kopiach są niedostępne. Sprawdź kopie zapasowe w sekcji Światy.',
    worldsWarning:
      'Nie udało się odczytać lokalnych światów. Odśwież paszport lub sprawdź tę instancję w sekcji Światy.',
    inventoryWarning:
      'Nie udało się sprawdzić części plików modów. Odcisk może być niepełny.',
    configuration: 'Obecna konfiguracja',
    vanilla: 'Vanilla',
    unknownVersion: 'Nieznana wersja',
    worldsTitle: 'Światy pod twoją opieką',
    worldsHelp:
      'Status porównuje datę ostatniej kopii z datą zmiany metadanych świata. Te daty nie gwarantują, że kopia zawiera wszystkie zmiany świata.',
    manageWorlds: 'Światy i kopie zapasowe',
    noWorlds: 'Twój następny świat zaczyna się tutaj.',
    noWorldsHelp:
      'Światy pojawią się po utworzeniu lub zaimportowaniu ich do tej instancji.',
    modifiedAt: 'Metadane świata zaktualizowano {date}',
    backupCurrent: 'Kopia po zapisanej zmianie',
    backupStale: 'Zapisana zmiana po kopii',
    backupNone: 'Brak zapisanej kopii',
    backupUnknown: 'Nieznany status kopii',
    latestBackup: 'Ostatnia kopia: {date}',
    unknownDate: 'Nieznana data',
    timelineTitle: 'Rozdziały tej instancji',
    timelineHelp:
      'Wybierz rozdział, aby zobaczyć zmiany w obecnej konfiguracji.',
    noChapters: 'Pierwsza strona należy do ciebie.',
    noChaptersHelp:
      'Zapisz obecną konfigurację i dodaj notatkę. Wcześniejsza historia nie była obserwowana.',
    firstObserved: 'Pierwszy zapisany rozdział',
    firstObservedHelp:
      'Tutaj rozpoczęto zapis. To nie jest data utworzenia świata ani instancji.',
    chapter: 'Rozdział {number}',
    noteLabel: 'Notatka do tego rozdziału',
    notePlaceholder:
      'Nowe mody, świat z przyjaciółmi, początek czegoś wyjątkowego…',
    record: 'Zapisz rozdział',
    recordFirst: 'Zapisz pierwszy rozdział',
    recording: 'Zapisywanie…',
    recorded:
      'Rozdział zapisany. Obecna konfiguracja stała się częścią historii.',
    noteHelp:
      'Zapisywane są tylko informacje o konfiguracji i notatka. To nie jest kopia zapasowa światów ani plików modów.',
    retention: 'Zachowywanych jest do {count} ostatnich rozdziałów.',
    compareTitle: 'Co się zmieniło?',
    comparedWith: 'Obecna konfiguracja w porównaniu z {date}',
    noBaseline: 'Zapisz rozdział, aby zacząć porównywać konfigurację.',
    noChanges: 'Ta sama konfiguracja, nowa przygoda.',
    noChangesHelp:
      'Nie znaleziono różnic w sprawdzonych plikach modów, wersji Minecrafta ani programie ładującym.',
    versionChanged: 'Wersja Minecrafta',
    loaderChanged: 'Program ładujący mody',
    loaderVersionChanged: 'Wersja programu ładującego',
    modsAdded: 'Dodane',
    modsRemoved: 'Usunięte',
    modsChanged: 'Zmienione',
    enabled: 'Włączony',
    disabled: 'Wyłączony',
    contentChanged: 'Plik moda zmieniony',
    fileRenamed: 'Plik moda przemianowany',
    showMore: 'Pokaż jeszcze {count}',
    showLess: 'Pokaż mniej',
    runningHint:
      'Minecraft jest uruchomiony. Rozdział zapisze konfigurację widoczną teraz.',
  },
  de: {
    title: 'Abenteuerpass',
    commandDescription:
      'Entdecke die Geschichte deiner Instanz, ihre DNA und die Sicherungen deiner Welten.',
    quickActionDescription:
      'Die lokale Geschichte deiner Instanz und eine Übersicht deiner Welten in einem Pass.',
    intro:
      'Deine Welten. Deine Instanz. Eine Geschichte, die es wert ist, bewahrt zu werden.',
    identity: 'DNA der Instanz',
    identityHelp:
      'Dieses Emblem entsteht aus einem Stichproben-Fingerabdruck deiner Minecraft-Konfiguration und Moddateien. Dieselbe Zusammenstellung ergibt dasselbe Emblem; dies ist keine vollständige Integritätsprüfung.',
    observedChapters: 'Aufgezeichnete Kapitel',
    modCount: 'Moddateien',
    worldCount: 'Lokale Welten',
    loading: 'Dein Abenteuer wird gelesen…',
    refresh: 'Pass aktualisieren',
    desktopOnly:
      'Öffne den Pass in der Desktop-App, um deine Welten anzusehen und Kapitel aufzuzeichnen.',
    error:
      'Der Pass konnte nicht gelesen werden. Aktualisiere ihn und versuche es erneut.',
    captureError:
      'Dieses Kapitel konnte nicht aufgezeichnet werden. Die bisherigen Kapitel sind weiterhin gespeichert.',
    historyWarning:
      'Einige Passdaten konnten nicht gelesen werden. Aktualisiere den Pass, bevor du dich auf diese Angaben verlässt.',
    backupWarning:
      'Informationen zu Sicherungen sind nicht verfügbar. Prüfe deine Sicherungen unter Welten.',
    worldsWarning:
      'Lokale Welten konnten nicht gelesen werden. Aktualisiere den Pass oder prüfe diese Instanz unter Welten.',
    inventoryWarning:
      'Einige Moddateien konnten nicht geprüft werden. Der Fingerabdruck kann unvollständig sein.',
    configuration: 'Aktuelle Konfiguration',
    vanilla: 'Vanilla',
    unknownVersion: 'Version unbekannt',
    worldsTitle: 'Welten in deiner Obhut',
    worldsHelp:
      'Der Status vergleicht das Datum der letzten Sicherung mit dem Änderungsdatum der Weltmetadaten. Diese Daten garantieren nicht, dass alle Weltänderungen gesichert sind.',
    manageWorlds: 'Welten und Sicherungen',
    noWorlds: 'Deine nächste Welt beginnt hier.',
    noWorldsHelp:
      'Lokale Welten erscheinen, sobald du sie in dieser Instanz erstellst oder importierst.',
    modifiedAt: 'Weltmetadaten aktualisiert: {date}',
    backupCurrent: 'Sicherung nach erfasster Änderung',
    backupStale: 'Erfasste Änderung nach Sicherung',
    backupNone: 'Keine gespeicherte Sicherung',
    backupUnknown: 'Sicherungsstatus unbekannt',
    latestBackup: 'Letzte Sicherung: {date}',
    unknownDate: 'Datum unbekannt',
    timelineTitle: 'Kapitel dieser Instanz',
    timelineHelp:
      'Wähle ein Kapitel, um Änderungen an deiner aktuellen Konfiguration zu sehen.',
    noChapters: 'Die erste Seite gehört dir.',
    noChaptersHelp:
      'Zeichne die aktuelle Konfiguration auf und füge eine Notiz hinzu. Die frühere Geschichte wurde nicht beobachtet.',
    firstObserved: 'Erstes aufgezeichnetes Kapitel',
    firstObservedHelp:
      'Hier begann die Aufzeichnung. Dies ist nicht das Erstellungsdatum der Welt oder Instanz.',
    chapter: 'Kapitel {number}',
    noteLabel: 'Eine Notiz zu diesem Kapitel',
    notePlaceholder:
      'Neue Mods, eine Welt mit Freunden, der Beginn von etwas Besonderem…',
    record: 'Kapitel aufzeichnen',
    recordFirst: 'Erstes Kapitel aufzeichnen',
    recording: 'Wird aufgezeichnet…',
    recorded:
      'Kapitel aufgezeichnet. Deine aktuelle Konfiguration gehört jetzt zur Geschichte.',
    noteHelp:
      'Gespeichert werden nur Angaben zur Konfiguration und deine Notiz. Dies sichert weder Welten noch Moddateien.',
    retention: 'Bis zu {count} der letzten Kapitel werden aufbewahrt.',
    compareTitle: 'Was hat sich geändert?',
    comparedWith: 'Aktuelle Konfiguration im Vergleich zu {date}',
    noBaseline:
      'Zeichne ein Kapitel auf, um deine Konfiguration vergleichen zu können.',
    noChanges: 'Dieselbe Konfiguration, ein neues Abenteuer.',
    noChangesHelp:
      'In den geprüften Moddateien, der Minecraft-Version und dem Modloader wurden keine Unterschiede gefunden.',
    versionChanged: 'Minecraft-Version',
    loaderChanged: 'Modloader',
    loaderVersionChanged: 'Loaderversion',
    modsAdded: 'Hinzugefügt',
    modsRemoved: 'Entfernt',
    modsChanged: 'Geändert',
    enabled: 'Aktiviert',
    disabled: 'Deaktiviert',
    contentChanged: 'Moddatei geändert',
    fileRenamed: 'Moddatei umbenannt',
    showMore: '{count} weitere anzeigen',
    showLess: 'Weniger anzeigen',
    runningHint:
      'Minecraft läuft. Das Kapitel hält die jetzt sichtbare Konfiguration fest.',
  },
} satisfies Record<Locale, AdventurePassportMessages>;

export function createAdventurePassportTranslator(
  locale: Locale
): AdventurePassportTranslator {
  const dictionary =
    adventurePassportDictionaries[locale] ?? adventurePassportDictionaries.en;
  return (key, params = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
}
