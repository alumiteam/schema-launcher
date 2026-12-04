import type { Locale } from './i18n';
import type { CrashCode, CrashSuggestion } from './crash-analysis';

interface CrashDictionary {
  analyze: string;
  analyzing: string;
  title: string;
  local: string;
  failed: string;
  evidence: string;
  next: string;
  partial: string;
  confidence: Record<'high' | 'medium' | 'low', string>;
  summaries: Record<CrashCode, string>;
  suggestions: Record<CrashSuggestion, string>;
}

const dictionaries: Record<Locale, CrashDictionary> = {
  en: {
    analyze: 'Explain crash',
    analyzing: 'Reading crash logs…',
    title: 'Crash analysis',
    local: 'Local analysis · no logs uploaded',
    failed:
      'Could not analyze this session. Try again or save the console log.',
    evidence: 'Log evidence',
    next: 'What to try',
    partial: 'Only part of the log is available; other causes may be missing.',
    confidence: {
      high: 'Explicit log evidence',
      medium: 'Likely cause',
      low: 'Cause not confirmed',
    },
    summaries: {
      memory: 'Java ran out of memory. The log reports OutOfMemoryError.',
      'native-memory':
        'Java could not obtain system memory or create a native thread.',
      'mod-conflict': 'The mod loader reports incompatible mods: {mods}.',
      'missing-dependency':
        'A required mod is missing or has an incompatible version: {mods}.',
      'java-version':
        'The selected Java version or JVM options are incompatible with this game setup.',
      graphics: 'The log points to an OpenGL or graphics driver problem.',
      unknown:
        'Minecraft exited unexpectedly. The available log does not confirm a specific cause.',
      'not-crashed':
        'This session did not report a crash, or it was stopped by you.',
    },
    suggestions: {
      'allocate-memory':
        'Review Smart optimization. To allocate more memory manually, turn off automatic tuning and increase memory only if your PC has free RAM.',
      'close-apps':
        'Close other apps and reduce the Java memory allocation if it leaves too little RAM for the system.',
      'reduce-mods': 'Try fewer mods or a lighter modpack.',
      'update-mods':
        'Use compatible versions of the named mods for this Minecraft version and loader, or disable one.',
      'install-dependency':
        'Install the required dependency version listed in the log.',
      'check-java':
        'Select the Java version required by this Minecraft version and review custom JVM arguments.',
      'update-drivers': 'Update the graphics driver from the GPU manufacturer.',
      'disable-shaders': 'Try launching with shaders disabled.',
      'review-log':
        'Save the console log and check the first error or ask the modpack author for help.',
    },
  },
  ru: {
    analyze: 'Объяснить вылет',
    analyzing: 'Читаем журнал вылета…',
    title: 'Анализ вылета',
    local: 'Локальный анализ · журналы не отправляются',
    failed:
      'Не удалось проанализировать сеанс. Повторите попытку или сохраните журнал консоли.',
    evidence: 'Подтверждение в журнале',
    next: 'Что попробовать',
    partial:
      'Доступна только часть журнала; другие причины могли не сохраниться.',
    confidence: {
      high: 'Явное сообщение в журнале',
      medium: 'Вероятная причина',
      low: 'Причина не подтверждена',
    },
    summaries: {
      memory:
        'Java не хватило памяти. В журнале обнаружена ошибка OutOfMemoryError.',
      'native-memory':
        'Java не смогла получить системную память или создать поток.',
      'mod-conflict': 'Загрузчик сообщает о несовместимости модов: {mods}.',
      'missing-dependency':
        'Нужный мод отсутствует или имеет неподходящую версию: {mods}.',
      'java-version':
        'Выбранная версия Java или параметры JVM несовместимы с этой сборкой.',
      graphics: 'Журнал указывает на проблему OpenGL или драйвера видеокарты.',
      unknown:
        'Minecraft завершился с ошибкой. Доступный журнал не подтверждает конкретную причину.',
      'not-crashed':
        'В этом сеансе вылет не зарегистрирован, либо вы остановили игру сами.',
    },
    suggestions: {
      'allocate-memory':
        'Проверьте «Умную оптимизацию». Для ручного увеличения памяти отключите автоподбор и увеличьте выделенную память, только если на ПК есть свободная ОЗУ.',
      'close-apps':
        'Закройте другие приложения и уменьшите память Java, если системе остаётся слишком мало ОЗУ.',
      'reduce-mods': 'Попробуйте меньше модов или более лёгкую сборку.',
      'update-mods':
        'Подберите совместимые версии указанных модов для этой версии Minecraft и загрузчика или отключите один.',
      'install-dependency':
        'Установите требуемую версию зависимости, указанную в журнале.',
      'check-java':
        'Выберите Java, требуемую этой версией Minecraft, и проверьте дополнительные аргументы JVM.',
      'update-drivers': 'Обновите драйвер видеокарты с сайта её производителя.',
      'disable-shaders': 'Попробуйте запустить игру без шейдеров.',
      'review-log':
        'Сохраните журнал консоли и проверьте первую ошибку или обратитесь к автору сборки.',
    },
  },
  uk: {
    analyze: 'Пояснити збій',
    analyzing: 'Читаємо журнал збою…',
    title: 'Аналіз збою',
    local: 'Локальний аналіз · журнали не надсилаються',
    failed:
      'Не вдалося проаналізувати сеанс. Спробуйте знову або збережіть журнал консолі.',
    evidence: 'Підтвердження в журналі',
    next: 'Що спробувати',
    partial: 'Доступна лише частина журналу; інші причини могли не зберегтися.',
    confidence: {
      high: 'Явне повідомлення в журналі',
      medium: 'Ймовірна причина',
      low: 'Причину не підтверджено',
    },
    summaries: {
      memory:
        'Java забракло пам’яті. У журналі виявлено помилку OutOfMemoryError.',
      'native-memory':
        'Java не змогла отримати системну пам’ять або створити потік.',
      'mod-conflict': 'Завантажувач повідомляє про несумісні моди: {mods}.',
      'missing-dependency':
        'Потрібний мод відсутній або має несумісну версію: {mods}.',
      'java-version':
        'Вибрана версія Java або параметри JVM несумісні з цією збіркою.',
      graphics: 'Журнал вказує на проблему OpenGL або драйвера відеокарти.',
      unknown:
        'Minecraft завершився з помилкою. Доступний журнал не підтверджує конкретну причину.',
      'not-crashed':
        'У цьому сеансі збій не зареєстровано, або ви зупинили гру самі.',
    },
    suggestions: {
      'allocate-memory':
        'Перевірте «Розумну оптимізацію». Для ручного збільшення пам’яті вимкніть автопідбір і збільште виділену пам’ять лише за наявності вільної ОЗП.',
      'close-apps':
        'Закрийте інші програми та зменште пам’ять Java, якщо системі залишається замало ОЗП.',
      'reduce-mods': 'Спробуйте менше модів або легшу збірку.',
      'update-mods':
        'Виберіть сумісні версії зазначених модів для цієї версії Minecraft і завантажувача або вимкніть один.',
      'install-dependency':
        'Установіть потрібну версію залежності, зазначену в журналі.',
      'check-java':
        'Виберіть Java, потрібну цій версії Minecraft, та перевірте додаткові аргументи JVM.',
      'update-drivers': 'Оновіть драйвер відеокарти із сайту її виробника.',
      'disable-shaders': 'Спробуйте запустити гру без шейдерів.',
      'review-log':
        'Збережіть журнал консолі та перевірте першу помилку або зверніться до автора збірки.',
    },
  },
  pl: {
    analyze: 'Wyjaśnij awarię',
    analyzing: 'Odczytywanie dziennika awarii…',
    title: 'Analiza awarii',
    local: 'Analiza lokalna · dzienniki nie są wysyłane',
    failed:
      'Nie udało się przeanalizować tej sesji. Spróbuj ponownie lub zapisz dziennik konsoli.',
    evidence: 'Informacje z dziennika',
    next: 'Co warto sprawdzić',
    partial:
      'Dostępna jest tylko część dziennika; inne przyczyny mogą być niewidoczne.',
    confidence: {
      high: 'Jednoznaczny komunikat w dzienniku',
      medium: 'Prawdopodobna przyczyna',
      low: 'Przyczyna niepotwierdzona',
    },
    summaries: {
      memory: 'Java zabrakło pamięci. Dziennik zawiera błąd OutOfMemoryError.',
      'native-memory':
        'Java nie mogła uzyskać pamięci systemowej lub utworzyć wątku natywnego.',
      'mod-conflict': 'Loader zgłasza niezgodne mody: {mods}.',
      'missing-dependency':
        'Brakuje wymaganego moda lub jego wersja jest niezgodna: {mods}.',
      'java-version':
        'Wybrana wersja Java lub opcje JVM są niezgodne z tą konfiguracją gry.',
      graphics:
        'Dziennik wskazuje na problem z OpenGL lub sterownikiem graficznym.',
      unknown:
        'Minecraft zakończył działanie niespodziewanie. Dostępny dziennik nie potwierdza konkretnej przyczyny.',
      'not-crashed':
        'Ta sesja nie zgłosiła awarii lub została przez Ciebie zatrzymana.',
    },
    suggestions: {
      'allocate-memory':
        'Sprawdź Inteligentną optymalizację. Aby ręcznie przydzielić więcej pamięci, wyłącz automatyczny dobór i zwiększ przydział tylko wtedy, gdy komputer ma wolną pamięć RAM.',
      'close-apps':
        'Zamknij inne aplikacje i zmniejsz przydział pamięci Java, jeśli systemowi pozostaje zbyt mało RAM.',
      'reduce-mods':
        'Spróbuj użyć mniejszej liczby modów lub lżejszego modpacka.',
      'update-mods':
        'Użyj zgodnych wersji wskazanych modów dla tej wersji Minecraft i loadera lub wyłącz jeden z nich.',
      'install-dependency':
        'Zainstaluj wymaganą wersję zależności wskazaną w dzienniku.',
      'check-java':
        'Wybierz wersję Java wymaganą przez tę wersję Minecraft i sprawdź własne argumenty JVM.',
      'update-drivers':
        'Zaktualizuj sterownik graficzny ze strony producenta karty.',
      'disable-shaders': 'Spróbuj uruchomić grę z wyłączonymi shaderami.',
      'review-log':
        'Zapisz dziennik konsoli i sprawdź pierwszy błąd lub poproś autora modpacka o pomoc.',
    },
  },
  de: {
    analyze: 'Absturz erklären',
    analyzing: 'Absturzprotokolle werden gelesen…',
    title: 'Absturzanalyse',
    local: 'Lokale Analyse · keine Protokolle werden hochgeladen',
    failed:
      'Diese Sitzung konnte nicht analysiert werden. Versuche es erneut oder speichere das Konsolenprotokoll.',
    evidence: 'Hinweise im Protokoll',
    next: 'Mögliche Schritte',
    partial:
      'Nur ein Teil des Protokolls ist verfügbar; weitere Ursachen fehlen möglicherweise.',
    confidence: {
      high: 'Eindeutiger Hinweis im Protokoll',
      medium: 'Wahrscheinliche Ursache',
      low: 'Ursache nicht bestätigt',
    },
    summaries: {
      memory:
        'Java hat keinen Speicher mehr. Das Protokoll meldet OutOfMemoryError.',
      'native-memory':
        'Java konnte keinen Systemspeicher reservieren oder keinen nativen Thread erstellen.',
      'mod-conflict': 'Der Modloader meldet inkompatible Mods: {mods}.',
      'missing-dependency':
        'Ein erforderlicher Mod fehlt oder hat eine inkompatible Version: {mods}.',
      'java-version':
        'Die gewählte Java-Version oder die JVM-Optionen sind mit dieser Spielkonfiguration nicht kompatibel.',
      graphics:
        'Das Protokoll weist auf ein Problem mit OpenGL oder dem Grafiktreiber hin.',
      unknown:
        'Minecraft wurde unerwartet beendet. Das verfügbare Protokoll bestätigt keine bestimmte Ursache.',
      'not-crashed':
        'Diese Sitzung hat keinen Absturz gemeldet oder wurde von dir beendet.',
    },
    suggestions: {
      'allocate-memory':
        'Prüfe die intelligente Optimierung. Deaktiviere die automatische Anpassung, um manuell mehr Speicher zuzuweisen, und erhöhe den Wert nur, wenn dein PC freien RAM hat.',
      'close-apps':
        'Schließe andere Anwendungen und verringere den Java-Speicher, wenn dem System zu wenig RAM bleibt.',
      'reduce-mods':
        'Versuche es mit weniger Mods oder einem kleineren Modpack.',
      'update-mods':
        'Verwende Versionen der genannten Mods, die zu dieser Minecraft-Version und dem Loader passen, oder deaktiviere einen davon.',
      'install-dependency':
        'Installiere die im Protokoll genannte erforderliche Version der Abhängigkeit.',
      'check-java':
        'Wähle die für diese Minecraft-Version erforderliche Java-Version und prüfe eigene JVM-Argumente.',
      'update-drivers':
        'Aktualisiere den Grafiktreiber von der Website des GPU-Herstellers.',
      'disable-shaders': 'Versuche, das Spiel ohne Shader zu starten.',
      'review-log':
        'Speichere das Konsolenprotokoll und prüfe den ersten Fehler oder bitte den Modpack-Autor um Hilfe.',
    },
  },
  es: {
    analyze: 'Explicar fallo',
    analyzing: 'Leyendo registros del fallo…',
    title: 'Análisis del fallo',
    local: 'Análisis local · no se envían registros',
    failed:
      'No se pudo analizar esta sesión. Reintenta o guarda el registro de la consola.',
    evidence: 'Evidencia en el registro',
    next: 'Qué probar',
    partial:
      'Solo está disponible parte del registro; pueden faltar otras causas.',
    confidence: {
      high: 'Mensaje explícito del registro',
      medium: 'Causa probable',
      low: 'Causa no confirmada',
    },
    summaries: {
      memory:
        'Java se quedó sin memoria. El registro muestra OutOfMemoryError.',
      'native-memory':
        'Java no pudo obtener memoria del sistema o crear un hilo nativo.',
      'mod-conflict': 'El cargador indica mods incompatibles: {mods}.',
      'missing-dependency':
        'Falta un mod necesario o su versión es incompatible: {mods}.',
      'java-version':
        'La versión de Java o las opciones JVM elegidas no son compatibles con esta instalación.',
      graphics:
        'El registro apunta a un problema de OpenGL o del controlador gráfico.',
      unknown:
        'Minecraft terminó con un error. El registro disponible no confirma una causa específica.',
      'not-crashed':
        'Esta sesión no registró un fallo o la detuviste manualmente.',
    },
    suggestions: {
      'allocate-memory':
        'Revisa Optimización inteligente. Para asignar más memoria manualmente, desactiva el ajuste automático y aumenta la memoria solo si el PC tiene RAM libre.',
      'close-apps':
        'Cierra otras aplicaciones y reduce la memoria de Java si deja muy poca RAM para el sistema.',
      'reduce-mods': 'Prueba con menos mods o un modpack más ligero.',
      'update-mods':
        'Usa versiones compatibles de los mods indicados para esta versión de Minecraft y cargador, o desactiva uno.',
      'install-dependency':
        'Instala la versión de la dependencia indicada en el registro.',
      'check-java':
        'Selecciona la versión de Java requerida por Minecraft y revisa los argumentos JVM personalizados.',
      'update-drivers':
        'Actualiza el controlador gráfico desde el fabricante de la GPU.',
      'disable-shaders': 'Prueba a iniciar sin shaders.',
      'review-log':
        'Guarda el registro de la consola y revisa el primer error o consulta al autor del modpack.',
    },
  },
};

export function crashDictionary(locale: Locale): CrashDictionary {
  return dictionaries[locale] ?? dictionaries.en;
}
