import type { Locale, TranslationParams } from './i18n';

export const newsEnglish = {
  title: 'News',
  eyebrow: 'Minecraft · Official Feed',
  intro:
    'Live news, articles, and Java Edition patch notes straight from Mojang.',
  quickActionDescription:
    'Read live Minecraft news and Java Edition patch notes from Mojang.',
  tabAll: 'All news',
  tabMinecraft: 'Minecraft & Java',
  tabPatches: 'Java Patch Notes',
  searchPlaceholder: 'Search news or versions…',
  clearSearch: 'Clear search',
  emptySearch: 'No news articles match your search.',
  loadingFeed: 'Loading official Mojang news feed…',
  feedError:
    'Could not load the live Mojang news feed. Check your internet connection and try again.',
  retryFeed: 'Try again',
  refreshFeed: 'Refresh news',
  refreshingFeed: 'Refreshing…',
  latestRelease: 'Latest Release',
  latestSnapshot: 'Latest Snapshot',
  createFromVersion: 'Create instance',
  readArticle: 'Read on Minecraft.net',
  viewChangelog: 'Patch notes',
  badgeJava: 'Minecraft: Java Edition',
  badgeNews: 'Minecraft News',
  badgeRelease: 'Java Release',
  badgeSnapshot: 'Java Snapshot',
  featuredStory: 'Featured Story',
  officialChangelog: 'Minecraft Changelogs',
  minecraftNewsPortal: 'Minecraft.net News',
  close: 'Done',
};

export type NewsTranslationKey = keyof typeof newsEnglish;
export type NewsTranslator = (
  key: NewsTranslationKey,
  params?: TranslationParams
) => string;

export const newsDictionaries: Record<
  Locale,
  Record<NewsTranslationKey, string>
> = {
  en: newsEnglish,
  ru: {
    title: 'Новости',
    eyebrow: 'Minecraft · Официальная лента Mojang',
    intro:
      'Актуальные новости мира Minecraft, события и патчноуты Java Edition напрямую с серверов Mojang.',
    quickActionDescription:
      'Актуальные новости Minecraft и патчноуты Java Edition с сайта Mojang.',
    tabAll: 'Все новости',
    tabMinecraft: 'Статьи Minecraft',
    tabPatches: 'Патчноуты Java',
    searchPlaceholder: 'Поиск новостей и версий…',
    clearSearch: 'Очистить поиск',
    emptySearch: 'По вашему запросу новостей не найдено.',
    loadingFeed: 'Загружаем свежие новости с серверов Mojang…',
    feedError:
      'Не удалось загрузить ленту новостей Mojang. Проверь подключение к интернету и попробуй снова.',
    retryFeed: 'Повторить',
    refreshFeed: 'Обновить ленту',
    refreshingFeed: 'Обновление…',
    latestRelease: 'Актуальный релиз',
    latestSnapshot: 'Свежий снапшот',
    createFromVersion: 'Создать сборку',
    readArticle: 'Читать на Minecraft.net',
    viewChangelog: 'Патчноут',
    badgeJava: 'Minecraft: Java Edition',
    badgeNews: 'Новости Minecraft',
    badgeRelease: 'Релиз Java',
    badgeSnapshot: 'Снапшот Java',
    featuredStory: 'Главная новость',
    officialChangelog: 'Чейнджлоги Minecraft',
    minecraftNewsPortal: 'Статьи Minecraft.net',
    close: 'Готово',
  },
  uk: {
    title: 'Новини',
    eyebrow: 'Minecraft · Офіційна стрічка Mojang',
    intro:
      'Актуальні новини світу Minecraft, події та патчноути Java Edition напряму з серверів Mojang.',
    quickActionDescription:
      'Актуальні новини Minecraft та патчноути Java Edition із сайту Mojang.',
    tabAll: 'Усі новини',
    tabMinecraft: 'Статті Minecraft',
    tabPatches: 'Патчноути Java',
    searchPlaceholder: 'Пошук новин і версій…',
    clearSearch: 'Очистити пошук',
    emptySearch: 'За вашим запитом новин не знайдено.',
    loadingFeed: 'Завантажуємо свіжі новини з серверів Mojang…',
    feedError:
      'Не вдалося завантажити стрічку новин Mojang. Перевір підключення до інтернету та спробуй знову.',
    retryFeed: 'Повторити',
    refreshFeed: 'Оновити стрічку',
    refreshingFeed: 'Оновлення…',
    latestRelease: 'Актуальний реліз',
    latestSnapshot: 'Свіжий снапшот',
    createFromVersion: 'Створити збірку',
    readArticle: 'Читати на Minecraft.net',
    viewChangelog: 'Патчноут',
    badgeJava: 'Minecraft: Java Edition',
    badgeNews: 'Новини Minecraft',
    badgeRelease: 'Реліз Java',
    badgeSnapshot: 'Снапшот Java',
    featuredStory: 'Головна новина',
    officialChangelog: 'Чейнджлоги Minecraft',
    minecraftNewsPortal: 'Статті Minecraft.net',
    close: 'Готово',
  },
  es: {
    title: 'Noticias',
    eyebrow: 'Minecraft · Fuente oficial de Mojang',
    intro:
      'Noticias actuales de Minecraft, eventos y notas de parche de Java Edition directamente desde Mojang.',
    quickActionDescription:
      'Lee noticias actuales de Minecraft y notas de versión de Java Edition desde Mojang.',
    tabAll: 'Todas',
    tabMinecraft: 'Artículos Minecraft',
    tabPatches: 'Notas de Java',
    searchPlaceholder: 'Buscar noticias o versiones…',
    clearSearch: 'Limpiar búsqueda',
    emptySearch: 'No hay noticias que coincidan con tu búsqueda.',
    loadingFeed: 'Cargando noticias oficiales de Mojang…',
    feedError:
      'No se pudo cargar la fuente de noticias de Mojang. Comprueba tu conexión e inténtalo de nuevo.',
    retryFeed: 'Reintentar',
    refreshFeed: 'Actualizar',
    refreshingFeed: 'Actualizando…',
    latestRelease: 'Última versión',
    latestSnapshot: 'Última snapshot',
    createFromVersion: 'Crear instancia',
    readArticle: 'Leer en Minecraft.net',
    viewChangelog: 'Notas de versión',
    badgeJava: 'Minecraft: Java Edition',
    badgeNews: 'Noticias Minecraft',
    badgeRelease: 'Versión Java',
    badgeSnapshot: 'Snapshot Java',
    featuredStory: 'Destacado',
    officialChangelog: 'Notas de Minecraft',
    minecraftNewsPortal: 'Artículos en Minecraft.net',
    close: 'Listo',
  },
  pl: {
    title: 'Aktualności',
    eyebrow: 'Minecraft · Oficjalny kanał Mojang',
    intro:
      'Najnowsze wiadomości ze świata Minecraft, wydarzenia i listy zmian Java Edition prosto z serwerów Mojang.',
    quickActionDescription:
      'Czytaj aktualności Minecraft i listy zmian Java Edition z Mojang.',
    tabAll: 'Wszystkie',
    tabMinecraft: 'Artykuły Minecraft',
    tabPatches: 'Listy zmian Java',
    searchPlaceholder: 'Szukaj nowości lub wersji…',
    clearSearch: 'Wyczyść wyszukiwanie',
    emptySearch: 'Brak aktualności pasujących do wyszukiwania.',
    loadingFeed: 'Ładowanie oficjalnych aktualności Mojang…',
    feedError:
      'Nie udało się pobrać aktualności Mojang. Sprawdź połączenie z internetem i spróbuj ponownie.',
    retryFeed: 'Spróbuj ponownie',
    refreshFeed: 'Odśwież',
    refreshingFeed: 'Odświeżanie…',
    latestRelease: 'Najnowsze wydanie',
    latestSnapshot: 'Najnowszy snapshot',
    createFromVersion: 'Utwórz instancję',
    readArticle: 'Czytaj na Minecraft.net',
    viewChangelog: 'Lista zmian',
    badgeJava: 'Minecraft: Java Edition',
    badgeNews: 'Aktualności Minecraft',
    badgeRelease: 'Wydanie Java',
    badgeSnapshot: 'Snapshot Java',
    featuredStory: 'Wyróżnione',
    officialChangelog: 'Dzienniki zmian Minecraft',
    minecraftNewsPortal: 'Artykuły Minecraft.net',
    close: 'Gotowe',
  },
  de: {
    title: 'Neuigkeiten',
    eyebrow: 'Minecraft · Offizieller Mojang-Feed',
    intro:
      'Aktuelle Minecraft-Neuigkeiten, Events und Java Edition-Patchnotes direkt von den Mojang-Servern.',
    quickActionDescription:
      'Aktuelle Minecraft-Neuigkeiten und Java Edition-Patchnotes von Mojang lesen.',
    tabAll: 'Alle Neuigkeiten',
    tabMinecraft: 'Minecraft-Artikel',
    tabPatches: 'Java-Patchnotes',
    searchPlaceholder: 'News oder Versionen suchen…',
    clearSearch: 'Suche löschen',
    emptySearch: 'Keine Neuigkeiten entsprechen deiner Suche.',
    loadingFeed: 'Offizieller Mojang-Newsfeed wird geladen…',
    feedError:
      'Der Mojang-Newsfeed konnte nicht geladen werden. Prüfe deine Internetverbindung und versuche es erneut.',
    retryFeed: 'Erneut versuchen',
    refreshFeed: 'Aktualisieren',
    refreshingFeed: 'Aktualisiere…',
    latestRelease: 'Aktuelles Release',
    latestSnapshot: 'Aktueller Snapshot',
    createFromVersion: 'Instanz erstellen',
    readArticle: 'Auf Minecraft.net lesen',
    viewChangelog: 'Patchnotes',
    badgeJava: 'Minecraft: Java Edition',
    badgeNews: 'Minecraft-News',
    badgeRelease: 'Java-Release',
    badgeSnapshot: 'Java-Snapshot',
    featuredStory: 'Hauptbeitrag',
    officialChangelog: 'Minecraft-Changelogs',
    minecraftNewsPortal: 'Minecraft.net-Artikel',
    close: 'Fertig',
  },
};

export function createNewsTranslator(locale: Locale): NewsTranslator {
  const dictionary = newsDictionaries[locale] ?? newsDictionaries.en;
  return (key, params = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
}
