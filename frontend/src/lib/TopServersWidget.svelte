<script lang="ts">
  import {
    Search,
    Copy,
    Check,
    Plus,
    Play,
    RotateCcw,
    X,
    Server,
    Trash2,
  } from './icons';
  import type { Instance, ServerEntry } from './model';
  import type { Locale } from './i18n';
  import { copyDesktopText } from './desktop-runtime';
  import { parseServerAddress } from './widgets';
  import { startVisiblePolling } from './performance';
  import OverflowText from './OverflowText.svelte';
  import { scrollHorizontalStripOnWheel } from './overflow-text';
  import {
    getNativeApp,
    type MinecraftServerStatus,
    type NativeApp,
  } from './native';

  export type ServerCategory =
    | 'all'
    | 'saved'
    | 'unstable'
    | 'smp'
    | 'skyblock'
    | 'prison'
    | 'cobblemon'
    | 'minigames'
    | 'anarchy'
    | 'pvp'
    | 'cracked';

  export interface VerifiedServer {
    id: string;
    name: string;
    address: string;
    shortTag: string;
    category: Exclude<ServerCategory, 'all' | 'saved'>;
    categories?: Exclude<ServerCategory, 'all' | 'saved'>[];
    uptime?: 'stable' | 'unstable';
    onlineEstimate: string;
    versions: string;
    location: string;
    description: Record<string, string>;
    color: string;
    tags: string[];
    rank: number;
    customSaved?: boolean;
  }

  // Module-level memory caches (persist across widget open/close without disk I/O)
  const memoryStatuses: Record<string, MinecraftServerStatus> = {};
  const memoryIcons: Record<string, string> = {};

  let {
    native = getNativeApp(),
    locale = 'en',
    instance = undefined,
    running = false,
    launching = false,
    paused = false,
    savedServers = [],
    onjoin,
    onnotify,
    onaddserver,
    onremoveserver,
  }: {
    native?: NativeApp | null;
    locale?: Locale;
    instance?: Instance;
    running?: boolean;
    launching?: boolean;
    paused?: boolean;
    savedServers?: ServerEntry[];
    onjoin?: (address: string) => void;
    onnotify?: (message: string) => void;
    onaddserver?: (server: { name: string; address: string }) => void;
    onremoveserver?: (id: string) => void;
  } = $props();

  const I18N = {
    en: {
      searchPlaceholder: 'Search servers, IP or mode…',
      allCategories: 'All',
      regionalTab: 'Regional',
      catUnstable: 'Variable Uptime',
      catSmp: 'Survival & SMP',
      catSkyblock: 'Skyblock',
      catPrison: 'Prison',
      catCobblemon: 'Cobblemon & RPG',
      catMinigames: 'Minigames',
      catAnarchy: 'Anarchy',
      catPvp: 'PvP Duels',
      catCracked: 'No-License',
      joinServer: 'Join server',
      refreshServers: 'Refresh statuses',
      copyIp: 'Copy IP',
      copied: 'Copied',
      addToHub: 'Add to servers',
      inHub: 'Added',
      offline: 'Offline',
      notChecked: 'Not checked',
      uptimeUnstable: 'Variable Uptime',
      uptimeUnstableTooltip: 'Community server with periodic maintenance or restarts',
      uptimeStableTooltip: 'High uptime 24/7 network',
      noServersFound: 'No servers found matching "{query}"',
      resetFilters: 'Reset filters',
      verifiedTooltip: 'Minecraft Network • Live Pinged',
      savedTab: 'Saved',
      savedBadge: 'Saved',
      customBadge: 'Custom',
      addCustomServer: 'Add custom server',
      serverNamePlaceholder: 'Name (optional)',
      serverAddressPlaceholder: 'IP or domain, e.g. play.example.net',
      saveBtn: 'Add',
      cancelBtn: 'Cancel',
      invalidAddress: 'Enter a valid host or IP:port.',
      duplicateAddress: 'Server is already saved or the limit (24) is reached.',
      removeFromSaved: 'Remove saved server',
      emptySaved: 'No saved servers yet. Add an IP above or bookmark any server below.',
    },
    uk: {
      searchPlaceholder: 'Пошук серверів, IP чи режиму…',
      allCategories: 'Усі',
      regionalTab: 'UA Сервери',
      catUnstable: 'Змінний аптайм',
      catSmp: 'SMP та виживання',
      catSkyblock: 'Skyblock',
      catPrison: 'Prison',
      catCobblemon: 'Cobblemon та RPG',
      catMinigames: 'Міні-ігри',
      catAnarchy: 'Анархія',
      catPvp: 'PvP Дуелі',
      catCracked: 'Без ліцензії',
      joinServer: 'Приєднатися',
      refreshServers: 'Оновити статуси',
      copyIp: 'Копіювати IP',
      copied: 'Скопійовано',
      addToHub: 'Додати до серверів',
      inHub: 'Додано',
      offline: 'Не відповідає',
      notChecked: 'Не перевірено',
      uptimeUnstable: 'Змінний аптайм',
      uptimeUnstableTooltip: 'Спільнотний сервер із періодичними техобслуговуваннями',
      uptimeStableTooltip: 'Високий цілодобовий аптайм 24/7',
      noServersFound: 'Не знайдено серверів за запитом «{query}»',
      resetFilters: 'Скинути фільтри',
      verifiedTooltip: 'Мережа Minecraft • Живий моніторинг',
      savedTab: 'Мої',
      savedBadge: 'Збережено',
      customBadge: 'Свій',
      addCustomServer: 'Додати свій сервер',
      serverNamePlaceholder: 'Назва (необов’язково)',
      serverAddressPlaceholder: 'IP або домен, напр. play.example.net',
      saveBtn: 'Додати',
      cancelBtn: 'Скасувати',
      invalidAddress: 'Введи коректний домен або IP:порт.',
      duplicateAddress: 'Сервер уже збережено або досягнуто ліміт (24).',
      removeFromSaved: 'Видалити зі збережених',
      emptySaved: 'Збережених серверів поки немає. Додай свій IP або збережи будь-який сервер зі списку.',
    },
    ru: {
      searchPlaceholder: 'Поиск серверов, IP или режима…',
      allCategories: 'Все',
      regionalTab: 'Региональные',
      catUnstable: 'Переменный аптайм',
      catSmp: 'SMP и выживание',
      catSkyblock: 'Skyblock',
      catPrison: 'Prison',
      catCobblemon: 'Cobblemon и RPG',
      catMinigames: 'Мини-игры',
      catAnarchy: 'Анархия',
      catPvp: 'PvP Дуэли',
      catCracked: 'Без лицензии',
      joinServer: 'Подключиться',
      refreshServers: 'Обновить статусы',
      copyIp: 'Копировать IP',
      copied: 'Скопировано',
      addToHub: 'Добавить в серверы',
      inHub: 'Добавлено',
      offline: 'Не отвечает',
      notChecked: 'Не проверено',
      uptimeUnstable: 'Переменный аптайм',
      uptimeUnstableTooltip: 'Сервер сообщества с периодическими техработами',
      uptimeStableTooltip: 'Высокий круглосуточный аптайм 24/7',
      noServersFound: 'Не найдено серверов по запросу «{query}»',
      resetFilters: 'Сбросить фильтры',
      verifiedTooltip: 'Сеть Minecraft • Живой пинг',
      savedTab: 'Мои',
      savedBadge: 'Сохранён',
      customBadge: 'Свой',
      addCustomServer: 'Добавить свой сервер',
      serverNamePlaceholder: 'Название (необязательно)',
      serverAddressPlaceholder: 'IP или домен, напр. play.example.net',
      saveBtn: 'Добавить',
      cancelBtn: 'Отмена',
      invalidAddress: 'Введи корректный адрес или IP:порт.',
      duplicateAddress: 'Сервер уже сохранён или достигнут лимит (24).',
      removeFromSaved: 'Удалить из моих серверов',
      emptySaved: 'Сохранённых серверов пока нет. Добавь свой IP или выбери сервер из списка.',
    },
    pl: {
      searchPlaceholder: 'Szukaj serwerów, IP lub trybu…',
      allCategories: 'Wszystkie',
      regionalTab: 'PL Serwery',
      catUnstable: 'Zmienny uptime',
      catSmp: 'SMP & Survival',
      catSkyblock: 'Skyblock',
      catPrison: 'Prison',
      catCobblemon: 'Cobblemon i RPG',
      catMinigames: 'Minigry',
      catAnarchy: 'Anarchia',
      catPvp: 'Pojedynki PvP',
      catCracked: 'Non-Premium',
      joinServer: 'Dołącz',
      refreshServers: 'Odśwież statusy',
      copyIp: 'Kopiuj IP',
      copied: 'Skopiowano',
      addToHub: 'Dodaj do serwerów',
      inHub: 'Dodano',
      offline: 'Nie odpowiada',
      notChecked: 'Nie sprawdzono',
      uptimeUnstable: 'Zmienny uptime',
      uptimeUnstableTooltip: 'Serwer społeczności z okresowymi przerwami technicznymi',
      uptimeStableTooltip: 'Wysoka dostępność 24/7',
      noServersFound: 'Nie znaleziono serwerów dla „{query}”',
      resetFilters: 'Resetuj filtry',
      verifiedTooltip: 'Sieć Minecraft • Live Ping',
      savedTab: 'Zapisane',
      savedBadge: 'Zapisany',
      customBadge: 'Własny',
      addCustomServer: 'Dodaj własny serwer',
      serverNamePlaceholder: 'Nazwa (opcjonalnie)',
      serverAddressPlaceholder: 'IP lub domena, np. play.example.net',
      saveBtn: 'Dodaj',
      cancelBtn: 'Anuluj',
      invalidAddress: 'Wpisz poprawny adres lub IP:port.',
      duplicateAddress: 'Serwer jest już zapisany lub osiągnięto limit (24).',
      removeFromSaved: 'Usuń z zapisanych',
      emptySaved: 'Brak zapisanych serwerów. Dodaj adres IP wyżej lub wybierz serwer z listy.',
    },
    de: {
      searchPlaceholder: 'Server, IP oder Modus…',
      allCategories: 'Alle',
      regionalTab: 'DE Server',
      catUnstable: 'Schwankend',
      catSmp: 'Survival & SMP',
      catSkyblock: 'Skyblock',
      catPrison: 'Prison',
      catCobblemon: 'Cobblemon & RPG',
      catMinigames: 'Minispiele',
      catAnarchy: 'Anarchie',
      catPvp: 'PvP-Duelle',
      catCracked: 'Kein Premium',
      joinServer: 'Beitreten',
      refreshServers: 'Status aktualisieren',
      copyIp: 'IP kopieren',
      copied: 'Kopiert',
      addToHub: 'Zu Servern hinzufügen',
      inHub: 'Hinzugefügt',
      offline: 'Offline',
      notChecked: 'Nicht geprüft',
      uptimeUnstable: 'Schwankende Uptime',
      uptimeUnstableTooltip: 'Community-Server mit periodischen Wartungsarbeiten',
      uptimeStableTooltip: 'Hohe Uptime 24/7',
      noServersFound: 'Keine Server für „{query}“ gefunden',
      resetFilters: 'Filter zurücksetzen',
      verifiedTooltip: 'Minecraft-Netzwerk • Live Ping',
      savedTab: 'Gespeichert',
      savedBadge: 'Gespeichert',
      customBadge: 'Eigen',
      addCustomServer: 'Eigenen Server hinzufügen',
      serverNamePlaceholder: 'Name (optional)',
      serverAddressPlaceholder: 'IP oder Domain, z. B. play.example.net',
      saveBtn: 'Hinzufügen',
      cancelBtn: 'Abbrechen',
      invalidAddress: 'Gib einen gültigen Hostnamen oder IP:Port ein.',
      duplicateAddress: 'Server bereits gespeichert oder Limit (24) erreicht.',
      removeFromSaved: 'Aus gespeicherten entfernen',
      emptySaved: 'Noch keine Server gespeichert. Füge oben eine IP hinzu oder merke dir einen Server.',
    },
    es: {
      searchPlaceholder: 'Buscar servidor, IP o modo…',
      allCategories: 'Todos',
      regionalTab: 'Regionales',
      catUnstable: 'Uptime variable',
      catSmp: 'Supervivencia y SMP',
      catSkyblock: 'Skyblock',
      catPrison: 'Prisión',
      catCobblemon: 'Cobblemon y RPG',
      catMinigames: 'Minijuegos',
      catAnarchy: 'Anarquía',
      catPvp: 'Duelos PvP',
      catCracked: 'No-Premium',
      joinServer: 'Unirse',
      refreshServers: 'Actualizar estados',
      copyIp: 'Copiar IP',
      copied: 'Copiado',
      addToHub: 'Añadir a servidores',
      inHub: 'Añadido',
      offline: 'Desconectado',
      notChecked: 'Sin comprobar',
      uptimeUnstable: 'Uptime variable',
      uptimeUnstableTooltip: 'Servidor comunitario con mantenimientos periódicos',
      uptimeStableTooltip: 'Alta disponibilidad 24/7',
      noServersFound: 'No se encontraron servidores para "{query}"',
      resetFilters: 'Restablecer filtros',
      verifiedTooltip: 'Red de Minecraft • Ping en vivo',
      savedTab: 'Guardados',
      savedBadge: 'Guardado',
      customBadge: 'Propio',
      addCustomServer: 'Añadir servidor propio',
      serverNamePlaceholder: 'Nombre (opcional)',
      serverAddressPlaceholder: 'IP o dominio, ej. play.example.net',
      saveBtn: 'Añadir',
      cancelBtn: 'Cancelar',
      invalidAddress: 'Introduce un host o IP:puerto válido.',
      duplicateAddress: 'El servidor ya está guardado o alcanzó el límite (24).',
      removeFromSaved: 'Quitar de guardados',
      emptySaved: 'Aún no hay servidores guardados. Añade una IP arriba o guarda uno de la lista.',
    },
  };

  const t = $derived(I18N[locale] ?? I18N.en);

  // Global verified Minecraft networks (Ranked list from https://github.com/best-minecraft-server-lists + giants)
  const GLOBAL_TOP_SERVERS: VerifiedServer[] = [
    {
      id: 'talonmc',
      name: 'TalonMC',
      address: 'play.talonmc.net',
      shortTag: 'TL',
      category: 'smp',
      categories: ['smp', 'skyblock', 'prison'],
      uptime: 'stable',
      onlineEstimate: '2,600+ online',
      versions: '1.8 – 1.21+',
      location: 'US / EU',
      description: {
        en: '#1 ranked network by Best Minecraft Server Lists: high-performance Survival SMP, OP Skyblock, and fair economy.',
        uk: '№1 за рейтингом Best Minecraft Server Lists: потужне виживання SMP, OP Skyblock та чесна економіка.',
        ru: 'Топ-1 по версии Best Minecraft Server Lists: качественный SMP, OP Skyblock и сбалансированная экономика.',
        de: 'Platz 1 auf Best Minecraft Server Lists: Erstklassiges Survival SMP, OP Skyblock und faire Wirtschaft.',
        pl: 'Numer 1 rankingu Best Minecraft Server Lists: Survival SMP, OP Skyblock i zbalansowana ekonomia.',
        es: 'Red número 1 según Best Minecraft Server Lists: Supervivencia SMP de alto rendimiento, OP Skyblock y economía.',
      },
      color: '#3b82f6',
      tags: ['Survival SMP', 'OP Skyblock', 'OP Prison', 'Economy'],
      rank: 1,
    },
    {
      id: 'donutsmp',
      name: 'DonutSMP Hardcore',
      address: 'donutsmp.net',
      shortTag: 'DO',
      category: 'smp',
      categories: ['smp', 'pvp', 'anarchy'],
      uptime: 'stable',
      onlineEstimate: '27,000+ online',
      versions: '1.19 – 1.21+',
      location: 'Global (EU / NA)',
      description: {
        en: 'The hottest hardcore SMP today: death results in a temporary ban. Base raiding, ruthless PvP, and open economy.',
        uk: 'Найгарячіший хардкорний сервер сьогодення: тимчасовий бан за смерть, рейди баз, безжалісне PvP та вільна торгівля.',
        ru: 'Самый популярный хардкорный SMP: бан за смерть, рейды баз, PvP и открытая экономика.',
        de: 'Beliebtester Hardcore SMP: Tod führt zum temporären Ban. Base-Raids und PvP.',
        pl: 'Hardcore SMP: śmierć oznacza tymczasowego bana, rajdy baz i bezwzględne PvP.',
        es: 'El SMP hardcore más popular: morir implica un baneo temporal. Asaltos y PvP despiadado.',
      },
      color: '#f97316',
      tags: ['Hardcore', 'Ban on Death', 'PvP', 'Raiding'],
      rank: 2,
    },
    {
      id: 'mineberry',
      name: 'MineBerry Network',
      address: 'play.mineberry.net',
      shortTag: 'MB',
      category: 'smp',
      categories: ['smp', 'anarchy', 'cracked'],
      uptime: 'stable',
      onlineEstimate: '3,100+ online',
      versions: '1.8 – 1.21+',
      location: 'EU (Europe)',
      description: {
        en: 'Top European Survival and Anarchy network with thousands of daily players, custom crates, and cross-version support.',
        uk: 'Популярна європейська мережа виживання та анархії з тисячами гравців, кейсами та підтримкою різних версій.',
        ru: 'Крупная европейская сеть выживания и анархии: тысячи игроков, кейсы и кросс-версионность.',
        de: 'Großes europäisches Survival- und Anarchie-Netzwerk mit tausenden Spielern und Custom Crates.',
        pl: 'Europejska sieć Survivalu i Anarchii z tysiącami graczy, skrzynkami i wsparciem wielu wersji.',
        es: 'Gran red europea de Supervivencia y Anarquía con miles de jugadores diarios y cajas personalizadas.',
      },
      color: '#ec4899',
      tags: ['Survival', 'Anarchy', 'Economy', 'No-Premium'],
      rank: 3,
    },
    {
      id: 'hypixel',
      name: 'Hypixel Network',
      address: 'mc.hypixel.net',
      shortTag: 'HY',
      category: 'minigames',
      categories: ['minigames', 'skyblock'],
      uptime: 'stable',
      onlineEstimate: '25,000+ online',
      versions: '1.8 – 1.21+',
      location: 'US (Global Proxy)',
      description: {
        en: 'The #1 Minecraft server in the world: Bedwars, Skyblock, Skywars, Murder Mystery, and seasonal tournaments.',
        uk: 'Найпопулярніший сервер у світі: Bedwars, Skyblock, Skywars, Murder Mystery та регулярні турніри.',
        ru: 'Самый популярный сервер в мире: Bedwars, Skyblock, Skywars, Murder Mystery и турниры.',
        de: 'Der größte Minecraft-Server weltweit: Bedwars, Skyblock, Skywars und Murder Mystery.',
        pl: 'Największy serwer Minecraft na świecie: Bedwars, Skyblock, Skywars i turnieje.',
        es: 'El servidor de Minecraft número 1 del mundo: Bedwars, Skyblock, Skywars y torneos.',
      },
      color: '#eab308',
      tags: ['Bedwars', 'Skyblock', 'Skywars', 'Arcade'],
      rank: 4,
    },
    {
      id: '2b2t',
      name: '2b2t (2builders2tools)',
      address: '2b2t.org',
      shortTag: '2B',
      category: 'anarchy',
      categories: ['anarchy', 'smp'],
      uptime: 'stable',
      onlineEstimate: '1,300+ online',
      versions: '1.20+',
      location: 'US (North America)',
      description: {
        en: 'The oldest and most famous anarchy server in Minecraft history (since 2010). Zero rules, zero bans, zero map wipes.',
        uk: 'Найстаріший і найвідоміший анархічний сервер у світі (з 2010 року). Жодних правил, модерації чи вайпів карти.',
        ru: 'Старейший анархический сервер в истории Minecraft (с 2010 года). Без правил и вайпов.',
        de: 'Der älteste und berühmteste Anarchie-Server seit 2010: Keine Regeln, keine Bans, keine Wipes.',
        pl: 'Najstarszy serwer anarchii w historii (od 2010 roku): zero zasad, banów i wipe’ów.',
        es: 'El servidor de anarquía más antiguo y famoso de Minecraft (desde 2010). Sin reglas ni reinicios.',
      },
      color: '#ef4444',
      tags: ['Anarchy', 'No Rules', 'History', 'Survival'],
      rank: 5,
    },
    {
      id: 'wynncraft',
      name: 'Wynncraft MMORPG',
      address: 'play.wynncraft.com',
      shortTag: 'WY',
      category: 'cobblemon',
      categories: ['cobblemon', 'smp'],
      uptime: 'stable',
      onlineEstimate: '1,300+ online',
      versions: '1.12.2 – 1.21+',
      location: 'Global (EU / NA)',
      description: {
        en: 'Full-fledged free MMORPG inside Minecraft: 5 unique classes, spells, guilds, dungeons, and hundreds of voice-acted quests.',
        uk: 'Повноцінна безкоштовна рольова MMORPG у Minecraft: 5 унікальних класів, спели, гільдії, данжі та сотні озвучених квестів.',
        ru: 'Полноценная MMORPG в Minecraft: 5 классов, магия, гильдии, подземелья и сотни квестов.',
        de: 'Komplettes kostenloses MMORPG in Minecraft: 5 Klassen, Zauber, Gilden und Dungeons.',
        pl: 'Pełnoprawne darmowe MMORPG w Minecrafcie: 5 klas, zaklęcia, gildie i lochy.',
        es: 'Un MMORPG completo y gratuito en Minecraft: 5 clases, hechizos, mazmorras y cientos de misiones.',
      },
      color: '#06b6d4',
      tags: ['MMORPG', 'Quests', 'Guilds', 'Dungeons'],
      rank: 6,
    },
    {
      id: 'cubecraft',
      name: 'CubeCraft Games',
      address: 'play.cubecraft.net',
      shortTag: 'CC',
      category: 'minigames',
      categories: ['minigames'],
      uptime: 'stable',
      onlineEstimate: '1,100+ online',
      versions: '1.8 – 1.21+ (Java/Bedrock)',
      location: 'EU (Europe)',
      description: {
        en: 'European server with low latency: home of EggWars, Lucky Islands, and parkour.',
        uk: 'Європейський сервер з низьким пінгом: батьківщина EggWars, Lucky Islands та паркуру.',
        ru: 'Европейский сервер с низким пингом: родина EggWars, Lucky Islands и паркура.',
        de: 'Europäischer Server mit niedriger Latenz: Heimat von EggWars, Lucky Islands und Parkour.',
        pl: 'Europejski serwer: ojczyzna trybu EggWars, Lucky Islands i parkouru.',
        es: 'Servidor europeo legendario: cuna de EggWars, Lucky Islands y parkour.',
      },
      color: '#3b82f6',
      tags: ['EggWars', 'SkyWars', 'Lucky Islands', 'Crossplay'],
      rank: 7,
    },
    {
      id: 'complex',
      name: 'Complex Gaming',
      address: 'play.mc-complex.com',
      shortTag: 'CX',
      category: 'cobblemon',
      categories: ['cobblemon', 'smp', 'prison'],
      uptime: 'stable',
      onlineEstimate: '1,450+ online',
      versions: '1.12.2 – 1.21+',
      location: 'US (Global)',
      description: {
        en: 'Premier destination for Cobblemon, Pixelmon, custom Vanilla SMP, Towny, and community events.',
        uk: 'Величезна мережа з модами Cobblemon, Pixelmon, ванільним виживанням, квестами та турнірами.',
        ru: 'Крупнейшая сеть с Cobblemon, Pixelmon, ванильным выживанием и Towny.',
        de: 'Größtes Netzwerk für Cobblemon, Pixelmon, Vanilla SMP und Towny.',
        pl: 'Największa sieć serwerów z Cobblemon, Pixelmon, Vanilla SMP i Towny.',
        es: 'El principal destino para Cobblemon, Pixelmon, Vanilla SMP personalizado y Towny.',
      },
      color: '#14b8a6',
      tags: ['Cobblemon', 'Pixelmon', 'Towny', 'Survival'],
      rank: 8,
    },
    {
      id: 'manacube',
      name: 'ManaCube Network',
      address: 'play.manacube.com',
      shortTag: 'MC',
      category: 'skyblock',
      categories: ['skyblock', 'smp', 'prison', 'minigames'],
      uptime: 'stable',
      onlineEstimate: '1,300+ online',
      versions: '1.8 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Massive trusted network: Survival with balanced economy, Skyblock, Prison, and over 1,500 parkour maps.',
        uk: 'Гігантська мережа для комфортної гри: продуманий Survival з економікою, Skyblock, Prison та 1500+ рівнів паркуру.',
        ru: 'Огромная сеть: Survival с экономикой, Skyblock, Prison и 1500+ уровней паркура.',
        de: 'Großes Netzwerk: Survival mit Wirtschaft, Skyblock, Prison und 1500+ Parkour-Maps.',
        pl: 'Wielka sieć: Survival z ekonomią, Skyblock, Prison i 1500+ map parkour.',
        es: 'Gran red de confianza: Supervivencia con economía, Skyblock, Prisión y más de 1500 niveles de parkour.',
      },
      color: '#a855f7',
      tags: ['Skyblock', 'Survival', 'Parkour', 'Prison'],
      rank: 9,
    },
    {
      id: 'minemen',
      name: 'Minemen Club (MMC)',
      address: 'minemen.club',
      shortTag: 'MM',
      category: 'pvp',
      categories: ['pvp', 'minigames'],
      uptime: 'stable',
      onlineEstimate: '2,800+ online',
      versions: '1.8 – 1.21+',
      location: 'EU / NA / ASIA',
      description: {
        en: 'The golden standard of competitive 1v1 PvP: custom anti-cheat, duels (Nodebuff, Boxing, Sumo, Bridge), and ranked ladder.',
        uk: 'Золотий стандарт змагального PvP: ідеальний античит, дуелі (Nodebuff, Boxing, Sumo, Bridge), рейтинговий ладдер.',
        ru: 'Золотой стандарт соревновательного PvP: лучший античит, дуэли и рейтинговый ладдер.',
        de: 'Goldener Standard für kompetitives 1v1 PvP: Eigener Anticheat, Duelle und Ranked Ladder.',
        pl: 'Złoty standard rywalizacji 1v1 PvP: własny antycheat, pojedynki i ranking.',
        es: 'El estándar de oro del PvP 1v1 competitivo: anticheat propio, duelos y partidas clasificatorias.',
      },
      color: '#10b981',
      tags: ['PvP', 'Duels', 'Nodebuff', 'Ranked'],
      rank: 10,
    },
    {
      id: 'pika',
      name: 'PikaNetwork',
      address: 'play.pika-network.net',
      shortTag: 'PK',
      category: 'cracked',
      categories: ['cracked', 'minigames', 'prison', 'pvp'],
      uptime: 'stable',
      onlineEstimate: '2,600+ online',
      versions: '1.8 – 1.21+',
      location: 'EU (France)',
      description: {
        en: 'High-traffic no-premium network: OP-Prison, Bedwars, Skywars, KitPvP, and vibrant international community.',
        uk: 'Велика європейська піратська мережа: Bedwars, Skywars, OP-Prison, Lifesteal та великий онлайн.',
        ru: 'Крупная сеть без лицензии: Bedwars, OP-Prison, KitPvP и активное комьюнити.',
        de: 'Großes No-Premium Netzwerk: OP-Prison, Bedwars, KitPvP und aktiver internationaler Chat.',
        pl: 'Ogromna sieć Non-Premium: OP-Prison, Bedwars, KitPvP i tysiące graczy.',
        es: 'Red No-Premium muy concurrida: OP-Prison, Bedwars, Skywars y KitPvP.',
      },
      color: '#ec4899',
      tags: ['No-Premium', 'Bedwars', 'OP-Prison', 'KitPvP'],
      rank: 11,
    },
    {
      id: 'jartex',
      name: 'JartexNetwork',
      address: 'play.jartexnetwork.com',
      shortTag: 'JN',
      category: 'cracked',
      categories: ['cracked', 'minigames', 'skyblock', 'prison'],
      uptime: 'stable',
      onlineEstimate: '950+ online',
      versions: '1.8 – 1.21+',
      location: 'EU (Netherlands)',
      description: {
        en: 'One of the largest, most stable European networks playable without a paid Microsoft account. Bedwars, Skywars, Factions.',
        uk: 'Один із найстабільніших європейських серверів без потреби купувати ліцензію Microsoft. Bedwars, Skywars, Factions.',
        ru: 'Один из крупнейших серверов без лицензии: Bedwars, Skywars, Factions.',
        de: 'Großes europäisches Netzwerk spielbar auch ohne Premium-Account. Bedwars, Skywars, Factions.',
        pl: 'Jedna z największych sieci Non-Premium: Bedwars, Skywars, Factions.',
        es: 'Gran servidor europeo accesible sin cuenta de Microsoft de pago: Bedwars y Factions.',
      },
      color: '#f43f5e',
      tags: ['No-Premium', 'Bedwars', 'Skywars', 'Factions'],
      rank: 12,
    },
    {
      id: 'extremecraft',
      name: 'ExtremeCraft',
      address: 'extremecraft.net',
      shortTag: 'EX',
      category: 'smp',
      categories: ['smp', 'prison'],
      uptime: 'stable',
      onlineEstimate: '820+ online',
      versions: '1.8 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'High-ranking survival and prison network: balanced economy, custom enchants, and friendly player community.',
        uk: 'Популярна мережа виживання та тюремних шахт: збалансована економіка, чари та активна спільнота.',
        ru: 'Популярная сеть выживания и Prison: сбалансированная экономика, чары и живое комьюнити.',
        de: 'Beliebtes Survival- und Prison-Netzwerk mit ausgeglichener Wirtschaft und aktiver Community.',
        pl: 'Popularna sieć Survival i Prison: zbalansowana ekonomia, zaklęcia i aktywna społeczność.',
        es: 'Popular red de Supervivencia y Prisión: economía equilibrada, encantamientos y gran comunidad.',
      },
      color: '#0ea5e9',
      tags: ['Survival', 'Prison', 'Custom Enchants', 'Economy'],
      rank: 13,
    },
    {
      id: 'opblocks',
      name: 'OPBlocks',
      address: 'play.opblocks.com',
      shortTag: 'OP',
      category: 'prison',
      categories: ['prison', 'skyblock', 'smp'],
      uptime: 'stable',
      onlineEstimate: '700+ online',
      versions: '1.8 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'The premier OP Prison and Skyblock candy universe: custom mines, pets, and automated farming mechanics.',
        uk: 'Відомий сервер OP Prison та Skyblock: унікальні шахти, вихованці, авто-ферми та міні-ігри.',
        ru: 'Популярный сервер OP Prison и Skyblock: уникальные шахты, питомцы и авто-фермы.',
        de: 'Erstklassiges OP Prison und Skyblock mit eigenen Minen, Haustieren und automatischen Farmen.',
        pl: 'Serwer OP Prison i Skyblock: unikalne kopalnie, zwierzaki i zautomatyzowane farmy.',
        es: 'Destacado servidor de OP Prison y Skyblock: minas personalizadas, mascotas y granjas.',
      },
      color: '#f59e0b',
      tags: ['OP Prison', 'Skyblock', 'Mines', 'Pets'],
      rank: 14,
    },
    {
      id: 'purpleprison',
      name: 'Purple Prison',
      address: 'purpleprison.net',
      shortTag: 'PP',
      category: 'prison',
      categories: ['prison', 'smp'],
      uptime: 'stable',
      onlineEstimate: '400+ online',
      versions: '1.8 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Long-running prison server with over 10 years of history: mining ranks, gang fights, auctions, and custom items.',
        uk: 'Тюремний сервер з 10-річною історією: ранги шахт, війни банд, аукціони та кастомні предмети.',
        ru: 'Сервер Prison с 10-летней историей: ранги шахт, банды, аукционы и уникальные вещи.',
        de: 'Prison-Server mit über 10 Jahren Geschichte: Minen-Ränge, Gang-Kämpfe und Auktionshaus.',
        pl: 'Serwer Prison z ponad 10-letnią historią: rangi kopalni, walki gangów i aukcje.',
        es: 'Servidor de Prisión con más de 10 años: rangos de minas, guerras y subastas.',
      },
      color: '#8b5cf6',
      tags: ['Prison', 'Mining', 'Gangs', 'Economy'],
      rank: 15,
    },
    {
      id: 'earthmc',
      name: 'EarthMC',
      address: 'play.earthmc.net',
      shortTag: 'EM',
      category: 'smp',
      categories: ['smp'],
      uptime: 'stable',
      onlineEstimate: '400+ online',
      versions: '1.18 – 1.21+',
      location: 'EU / US',
      description: {
        en: 'Geopolitics on an authentic 1:500 scale map of Planet Earth. Found real nations, form alliances, and wage wars.',
        uk: 'Геополітика на карті Землі масштабу 1:500: засновуйте міста, створюйте союзи та воюйте за кордони.',
        ru: 'Геополитика на карте Земли 1:500: создавайте государства, союзы и воюйте за границы.',
        de: 'Geopolitik auf einer realistischen 1:500 Erde-Karte. Städte gründen und Bündnisse schließen.',
        pl: 'Geopolityka na mapie Ziemi 1:500: twórz państwa, sojusze i walcz o terytoria.',
        es: 'Geopolítica en un mapa real de la Tierra a escala 1:500. Funda naciones reales y crea alianzas.',
      },
      color: '#10b981',
      tags: ['Earth Map', 'Towny', 'Geopolitics', 'Nations'],
      rank: 16,
    },
    {
      id: 'lemoncloud',
      name: 'LemonCloud',
      address: 'play.lemoncloud.net',
      shortTag: 'LC',
      category: 'skyblock',
      categories: ['skyblock', 'smp'],
      uptime: 'stable',
      onlineEstimate: '380+ online',
      versions: '1.20 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Renowned Skyblock & Survival network with balanced economy, bedrock support, and player ranks.',
        uk: 'Популярна мережа Skyblock та виживання зі збалансованою економікою та підтримкою Bedrock.',
        ru: 'Популярная сеть Skyblock и выживания со сбалансированной экономикой и Bedrock.',
        de: 'Renommiertes Skyblock- und Survival-Netzwerk mit stabiler Wirtschaft und Bedrock-Support.',
        pl: 'Znana sieć Skyblock i Survival z dobrą ekonomią i wsparciem Bedrock.',
        es: 'Reconocida red de Skyblock y Supervivencia con economía equilibrada y soporte Bedrock.',
      },
      color: '#eab308',
      tags: ['Skyblock', 'Survival', 'Bedrock', 'Economy'],
      rank: 17,
    },
    {
      id: 'mccentral',
      name: 'Minecraft Central',
      address: 'play.mccentral.org',
      shortTag: 'MC',
      category: 'prison',
      categories: ['prison', 'skyblock', 'pvp'],
      uptime: 'stable',
      onlineEstimate: '1,050+ online',
      versions: '1.8 – 1.21+',
      location: 'US (North America)',
      description: {
        en: 'Classic high-population Prison, Skyblock, and KitPvP realms running continuously since 2013.',
        uk: 'Класичний сервер Prison, Skyblock та KitPvP з великим онлайном, що працює з 2013 року.',
        ru: 'Классический сервер Prison, Skyblock и KitPvP с большим онлайном с 2013 года.',
        de: 'Klassisches Prison-, Skyblock- und KitPvP-Netzwerk seit 2013 mit stabiler Spielerschaft.',
        pl: 'Klasyczny serwer Prison, Skyblock i KitPvP działający nieprzerwanie od 2013 roku.',
        es: 'Clásico servidor de Prisión, Skyblock y KitPvP con gran comunidad desde 2013.',
      },
      color: '#0284c7',
      tags: ['Prison', 'Classic', 'KitPvP', 'Skyblock'],
      rank: 18,
    },
    {
      id: 'minesuperior',
      name: 'MineSuperior',
      address: 'play.minesuperior.com',
      shortTag: 'MS',
      category: 'skyblock',
      categories: ['skyblock', 'smp'],
      uptime: 'stable',
      onlineEstimate: '250+ online',
      versions: '1.16 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Towny survival with custom Skyblock realms and seasonal leaderboards.',
        uk: 'Сучасне Towny виживання, продуманий Skyblock та сезонні таблиці лідерів.',
        ru: 'Современный Towny, Skyblock и сезонные лидерборды.',
        de: 'Modernes Towny Survival, Skyblock und saisonale Ranglisten.',
        pl: 'Nowoczesny survival Towny, autorski Skyblock i rankingi sezonowe.',
        es: 'Supervivencia Towny moderna, Skyblock y tablas de clasificación por temporadas.',
      },
      color: '#6366f1',
      tags: ['Towny', 'Skyblock', 'Leaderboards', 'Survival'],
      rank: 19,
    },
    {
      id: 'cobblegalaxy',
      name: 'CobbleGalaxy',
      address: 'play.cobblegalaxy.com',
      shortTag: 'CG',
      category: 'cobblemon',
      categories: ['cobblemon'],
      uptime: 'stable',
      onlineEstimate: '670+ online',
      versions: '1.21+',
      location: 'US / EU',
      description: {
        en: 'Premier dedicated Cobblemon server: mega evolutions, gym battles, tournaments, and active community.',
        uk: 'Головний сервер модифікації Cobblemon: мега-еволюції, гіми, турніри та велика спільнота.',
        ru: 'Ведущий сервер Cobblemon: мега-эволюции, гимы, турниры и активное сообщество.',
        de: 'Führender Cobblemon-Server mit Mega-Entwicklungen, Arenen und Turnieren.',
        pl: 'Wiodący serwer Cobblemon: mega-ewolucje, areny gym i turnieje.',
        es: 'Principal servidor de Cobblemon: megaevoluciones, gimnasios y torneos.',
      },
      color: '#8b5cf6',
      tags: ['Cobblemon', 'Megas', 'Gyms', 'Tournaments'],
      rank: 20,
    },
    {
      id: 'cobblemon_gg',
      name: 'Cobblemon GG',
      address: 'play.cobblemon.gg',
      shortTag: 'GG',
      category: 'cobblemon',
      categories: ['cobblemon'],
      uptime: 'stable',
      onlineEstimate: '370+ online',
      versions: '1.21+',
      location: 'EU / NA',
      description: {
        en: 'Feature-rich Cobblemon adventure: battle towers, player gyms, land claims, and weekly events.',
        uk: 'Пригодницький сервер Cobblemon: бойові вежі, гіми гравців, привати та щотижневі івенти.',
        ru: 'Сервер Cobblemon: башни битв, гимы игроков, приваты и регулярные ивенты.',
        de: 'Cobblemon-Abenteuer: Kampftürme, Arenen, Grundstücke und Events.',
        pl: 'Przygoda Cobblemon: wieże walki, areny graczy i cotygodniowe wydarzenia.',
        es: 'Aventura Cobblemon con torres de batalla, gimnasios y eventos semanales.',
      },
      color: '#14b8a6',
      tags: ['Cobblemon', 'Battle Towers', 'Claims', 'RPG'],
      rank: 21,
    },
    {
      id: 'lifestealsmp',
      name: 'Sulfur Cubes LifeSteal',
      address: 'play.lifestealsmp.com',
      shortTag: 'LS',
      category: 'smp',
      categories: ['smp', 'pvp'],
      uptime: 'stable',
      onlineEstimate: '390+ online',
      versions: '1.19 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Pure Lifesteal SMP: steal opponent hearts upon elimination. Intense combat and raiding mechanics.',
        uk: 'Справжній Lifesteal SMP: крадіть серця переможених ворогів. Динамічні битви та рейди.',
        ru: 'Настоящий Lifesteal SMP: забирайте сердца поверженных врагов. Рейды и сражения.',
        de: 'Reines Lifesteal SMP: Stehle Herzen besiegter Gegner bei intensiven Kämpfen.',
        pl: 'Czysty Lifesteal SMP: kradnij serca pokonanych graczy w emocjonujących walkach.',
        es: 'Auténtico Lifesteal SMP: roba corazones a tus rivales en intensos combates.',
      },
      color: '#dc2626',
      tags: ['Lifesteal', 'Hearts', 'Raiding', 'PvP'],
      rank: 22,
    },
    {
      id: 'minemalia',
      name: 'Minemalia Network',
      address: 'play.minemalia.com',
      shortTag: 'ML',
      category: 'smp',
      categories: ['smp', 'cracked'],
      uptime: 'stable',
      onlineEstimate: '470+ online',
      versions: '1.9 – 1.21+',
      location: 'EU / US',
      description: {
        en: 'Comprehensive SMP & Lifesteal network with Bedrock crossplay and player-driven commerce.',
        uk: 'Мережа виживання та Lifesteal з підтримкою кросплею Bedrock і вільною економікою.',
        ru: 'Сеть выживания и Lifesteal с поддержкой Bedrock и свободной торговлей.',
        de: 'Umfangreiches SMP- und Lifesteal-Netzwerk mit Bedrock-Crossplay.',
        pl: 'Kompleksowa sieć SMP i Lifesteal z obsługą Bedrock i handlem.',
        es: 'Completa red de SMP y Lifesteal con juego cruzado en Bedrock.',
      },
      color: '#0ea5e9',
      tags: ['SMP', 'Lifesteal', 'Bedrock', 'Economy'],
      rank: 23,
    },
    {
      id: 'skyblock_net',
      name: 'Skyblock.net',
      address: 'play.skyblock.net',
      shortTag: 'SN',
      category: 'skyblock',
      categories: ['skyblock'],
      uptime: 'stable',
      onlineEstimate: '230+ online',
      versions: '1.8 – 1.21+',
      location: 'US (Global)',
      description: {
        en: 'The original iconic Skyblock server: classic island survival as originally conceived by Noobcrew.',
        uk: 'Оригінальний культовий сервер Skyblock: класичне виживання на острові від творців режиму.',
        ru: 'Оригинальный культовый сервер Skyblock: классическое выживание на острове.',
        de: 'Der originale ikonische Skyblock-Server: Klassisches Insel-Survival.',
        pl: 'Oryginalny kultowy serwer Skyblock: klasyczne przetrwanie na wyspie.',
        es: 'El icónico servidor original de Skyblock: supervivencia clásica en islas.',
      },
      color: '#38bdf8',
      tags: ['Skyblock', 'Classic', 'Original', 'Islands'],
      rank: 24,
    },
    {
      id: 'cosmicprisons',
      name: 'CosmicPrisons',
      address: 'play.cosmicprisons.com',
      shortTag: 'CP',
      category: 'prison',
      categories: ['prison'],
      uptime: 'stable',
      onlineEstimate: '320+ online',
      versions: '1.12 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Space-themed mining empire: meteorites, planet gangs, custom enchants, and planetary warfare.',
        uk: 'Космічна тюрма: метеорити, банди на планетах, унікальні чари та війна за ресурси.',
        ru: 'Космический Prison: метеориты, банды, уникальные чары и битвы за планеты.',
        de: 'Weltraum-Prison: Meteoriten, Planeten-Gangs und eigene Verzauberungen.',
        pl: 'Kosmiczny serwer Prison: meteoryty, gangi planetarne i unikalne zaklęcia.',
        es: 'Prisión espacial: meteoritos, bandas interplanetarias y encantamientos.',
      },
      color: '#a855f7',
      tags: ['Space Prison', 'Gangs', 'Meteors', 'Economy'],
      rank: 25,
    },
    {
      id: 'ottersmp',
      name: 'OtterSMP',
      address: 'play.ottersmp.com',
      shortTag: 'OS',
      category: 'smp',
      categories: ['smp'],
      uptime: 'stable',
      onlineEstimate: '90+ online',
      versions: '1.20 – 1.21+',
      location: 'US (North America)',
      description: {
        en: 'Wholesome cozy community SMP with land claims, custom farming crops, and zero griefing.',
        uk: 'Затишний сервер спокійного виживання: захист будівель, кастомне фермерство та 0% гриферства.',
        ru: 'Уютный сервер спокойного выживания: защита построек, фермерство и доброжелательные игроки.',
        de: 'Gemütliches Community-Survival ohne Griefing, mit eigenem Anbau und Claims.',
        pl: 'Przyjazny serwer survivalowy bez griefu, z uprawami i ochroną terenu.',
        es: 'Acogedora comunidad de Supervivencia sin grifeo, con cultivos propios.',
      },
      color: '#10b981',
      tags: ['Cozy SMP', 'No Grief', 'Farming', 'Claims'],
      rank: 26,
    },
    {
      id: 'civmc',
      name: 'CivMC',
      address: 'play.civmc.net',
      shortTag: 'CV',
      category: 'smp',
      categories: ['smp', 'anarchy'],
      uptime: 'stable',
      onlineEstimate: '110+ online',
      versions: '1.20 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Hardcore civilization simulation: create legal systems, imprison criminals with pearls, and build history.',
        uk: 'Глибока симуляція цивілізації: власні закони, ув’язнення злочинців у перли та історія держав.',
        ru: 'Симулятор цивилизаций: судебная система, тюрьма в перлах и настоящая история.',
        de: 'Zivilisations-Simulation: Eigene Rechtssysteme, Gefängnisse und Nationen.',
        pl: 'Symulator cywilizacji: systemy prawne, więzienia i tworzenie historii.',
        es: 'Simulación de civilizaciones: crea leyes, encarcela criminales y forja historia.',
      },
      color: '#f59e0b',
      tags: ['Civilization', 'Politics', 'Law', 'History'],
      rank: 27,
    },
    {
      id: 'insanity',
      name: 'InsanityCraft',
      address: 'play.insanitycraft.net',
      shortTag: 'IC',
      category: 'cracked',
      categories: ['cracked', 'smp', 'skyblock'],
      uptime: 'stable',
      onlineEstimate: '200+ online',
      versions: '1.12 – 1.21+',
      location: 'EU / US',
      description: {
        en: 'Established survival & factions network since 2012: OP Factions, Skyblock, and accessible to all launchers.',
        uk: 'Мережа з OP-Factions, Skyblock, Lifesteal та регулярними івентами, доступна для будь-яких лаунчерів.',
        ru: 'Популярная сеть с 2012 года: OP Factions, Skyblock, Lifesteal.',
        de: 'Erfolgreiches Factions- und Skyblock-Netzwerk seit 2012 für alle Launcher.',
        pl: 'Znana sieć serwerów od 2012 roku: OP Factions, Skyblock i Lifesteal.',
        es: 'Veterana red de Factions y Skyblock abierta a todo tipo de lanzadores desde 2012.',
      },
      color: '#6366f1',
      tags: ['No-Premium', 'Factions', 'Skyblock', 'Lifesteal'],
      rank: 28,
    },
    {
      id: 'constantiam',
      name: 'Constantiam',
      address: 'constantiam.net',
      shortTag: 'CO',
      category: 'anarchy',
      categories: ['anarchy', 'smp'],
      uptime: 'stable',
      onlineEstimate: '~100 online',
      versions: '1.19 – 1.21+',
      location: 'US',
      description: {
        en: 'The top alternative to 2b2t without multi-hour wait queues: pure anarchy survival and historic monuments.',
        uk: 'Популярна класична анархія без багатогодинних черг: повна свобода дій, будівництво баз та хаос виживання.',
        ru: 'Классическая анархия без долгих очередей: свобода действий и история.',
        de: 'Die beliebteste Alternative zu 2b2t ohne stundenlange Warteschlangen: Reine Anarchie.',
        pl: 'Główna alternatywa dla 2b2t bez wielogodzinnych kolejek: czysta anarchia.',
        es: 'La mejor alternativa a 2b2t sin largas colas: anarquía pura y supervivencia.',
      },
      color: '#78716c',
      tags: ['Anarchy', 'No Queue', 'No Rules', 'Survival'],
      rank: 29,
    },
    {
      id: 'purityvanilla',
      name: 'Purity Vanilla',
      address: 'purityvanilla.com',
      shortTag: 'PV',
      category: 'anarchy',
      categories: ['anarchy', 'smp'],
      uptime: 'stable',
      onlineEstimate: '~100 online',
      versions: '1.20 – 1.21+',
      location: 'EU (Europe)',
      description: {
        en: 'European pure vanilla anarchy with no pay-to-win advantages: survival at its limit with high TPS and low ping.',
        uk: 'Європейська ванільна анархія без донатних переваг: виживання на межі можливого з високим TPS та низьким пінгом.',
        ru: 'Европейская ванильная анархия без доната: высокий TPS и низкий пинг.',
        de: 'Europäische Vanilla-Anarchie ohne Pay-to-Win mit konstant hohen TPS.',
        pl: 'Europejska czysta anarchia bez ułatwień za pieniądze i z wysokim TPS.',
        es: 'Anarquía vanilla europea sin ventajas de pago: supervivencia pura con TPS elevado.',
      },
      color: '#64748b',
      tags: ['Vanilla', 'No P2W', 'Anarchy', 'EU Ping'],
      rank: 30,
    },
    // Servers with variable / community uptime requested by user
    {
      id: 'blossomcraft',
      name: 'BlossomCraft',
      address: 'play.blossomcraft.org',
      shortTag: 'BC',
      category: 'smp',
      categories: ['smp'],
      uptime: 'unstable',
      onlineEstimate: '~400 online',
      versions: '1.20 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Aesthetic peaceful community SMP: custom flora, agriculture, jobs, and player chest shops (periodic maintenance).',
        uk: 'Казковий сервер для будівництва та відпочинку: кастомні рослини, фермерство, професії (періодичні техобслуговування).',
        ru: 'Красивый спокойный SMP сервер: фермерство, профессии и уют (периодические техработы).',
        de: 'Ästhetisches Peaceful SMP: Eigene Pflanzen, Berufe und Shops (gelegentliche Wartung).',
        pl: 'Przyjazny SMP: autorskie rośliny, zawody i jarmarki (okresowa konserwacja).',
        es: 'Servidor pacífico y estético: cultivos personalizados y tiendas (mantenimiento periódico).',
      },
      color: '#ec4899',
      tags: ['Cozy SMP', 'Farming', 'Economy', 'Maintenance'],
      rank: 31,
    },
    {
      id: 'originrealms',
      name: 'Origin Realms',
      address: 'originrealms.com',
      shortTag: 'OR',
      category: 'cobblemon',
      categories: ['cobblemon', 'smp'],
      uptime: 'unstable',
      onlineEstimate: '~100 online',
      versions: '1.20 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Minecraft 2.0: custom 3D entity models, animated NPCs, and rich realms with zero client mods required.',
        uk: 'Minecraft 2.0: кастомні 3D-моделі мобів, меблі, анімовані NPC, затишні королівства без клієнтських модів.',
        ru: 'Minecraft 2.0: кастомные 3D-модели, мебель, анимированные NPC без модов.',
        de: 'Minecraft 2.0: Eigene 3D-Modelle, Möbel, animierte NPCs ganz ohne Client-Mods.',
        pl: 'Minecraft 2.0: autorskie modele 3D, meble, animowane NPC bez żadnych modów.',
        es: 'Minecraft 2.0: modelos 3D personalizados, muebles, PNJ animados sin mods.',
      },
      color: '#10b981',
      tags: ['Custom 3D', 'Vanilla+', 'Quests', 'RPG'],
      rank: 32,
    },
    {
      id: 'tulipsurvival',
      name: 'TulipSurvival',
      address: 'play.tulipsurvival.com',
      shortTag: 'TS',
      category: 'smp',
      categories: ['smp'],
      uptime: 'unstable',
      onlineEstimate: '~300 online',
      versions: '1.18 – 1.21+',
      location: 'EU / NA',
      description: {
        en: 'Premier peaceful PvE survival: zero griefing, claim protections, player warps, and mature community.',
        uk: 'Відомий сервер спокійного PvE виживання: 0% гриферства, надійний захист будівель і ринок гравців.',
        ru: 'Мирное PvE выживание: 0% грифа, защита построек, рынок и взрослое комьюнити.',
        de: 'Friedliches PvE-Survival ohne Griefing, mit Claim-Schutz und Spielermarkt.',
        pl: 'Spokojny survival PvE: brak griefu, ochrona działek i dojrzała społeczność.',
        es: 'Supervivencia PvE pacífica: cero grifeo, protección de terrenos y economía.',
      },
      color: '#e11d48',
      tags: ['No Grief', 'PvE', 'Peaceful', 'Building'],
      rank: 33,
    },
    {
      id: 'advancius',
      name: 'Advancius Network',
      address: 'play.advancius.net',
      shortTag: 'AD',
      category: 'skyblock',
      categories: ['skyblock', 'smp', 'prison'],
      uptime: 'unstable',
      onlineEstimate: '~400 online',
      versions: '1.16 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Community-driven OneBlock, Skyblock, and custom Survival network with free ranks and seasonal resets.',
        uk: 'Популярний сервер OneBlock, Skyblock та кастомного виживання з безкоштовними рангами за час гри.',
        ru: 'Популярный сервер OneBlock, Skyblock и выживания с бесплатными рангами за время игры.',
        de: 'Community-Netzwerk für OneBlock, Skyblock und Custom Survival mit kostenlosen Rängen.',
        pl: 'Sieć OneBlock, Skyblock i Survival z darmowymi rangami za czas gry.',
        es: 'Red comunitaria de OneBlock, Skyblock y Supervivencia con rangos gratuitos.',
      },
      color: '#10b981',
      tags: ['OneBlock', 'Skyblock', 'Free Ranks', 'SMP'],
      rank: 34,
    },
    {
      id: 'mcpvp_club',
      name: 'MCPvP Club',
      address: 'mcpvp.club',
      shortTag: 'MP',
      category: 'pvp',
      categories: ['pvp', 'minigames'],
      uptime: 'unstable',
      onlineEstimate: '4,400+ online',
      versions: '1.19 – 1.21+',
      location: 'EU / NA / AS',
      description: {
        en: 'Modern 1.21 Crystal PvP, Sword, Mace, UHC, and Pot practice duels with low-ping regional proxies.',
        uk: 'Сучасний сервер 1.21 PvP: тренування Crystal PvP, мечів, булави (Mace), UHC та швидкі дуелі.',
        ru: 'Современный сервер 1.21 PvP: Crystal PvP, мечи, булава (Mace), UHC и быстрые дуэли.',
        de: 'Modernes 1.21 PvP-Training: Crystal PvP, Schwert, Streitkolben (Mace), UHC und Duelle.',
        pl: 'Nowoczesny trening 1.21 PvP: Crystal PvP, miecze, buzdygan (Mace), UHC i pojedynki.',
        es: 'Entrenamiento PvP 1.21 moderno: Crystal PvP, espada, maza, UHC y duelos rápidos.',
      },
      color: '#f59e0b',
      tags: ['1.21 PvP', 'Crystal', 'Mace', 'Duels'],
      rank: 35,
    },
    {
      id: 'loverfella',
      name: 'Loverfella Network',
      address: 'play.loverfella.com',
      shortTag: 'LF',
      category: 'smp',
      categories: ['smp', 'skyblock'],
      uptime: 'unstable',
      onlineEstimate: '~900 online',
      versions: '1.18 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Community survival network: Mega Earth 1:1000 scale map, custom pets, economy, and weekly events.',
        uk: 'Спільнотна мережа виживання: карта Землі 1:1000, кастомні улюбленці, розвинена економіка та щотижневі події.',
        ru: 'Популярная сеть выживания: карта Земли 1:1000, питомцы, экономика и еженедельные ивенты.',
        de: 'Community-Survival-Netzwerk: Mega Earth 1:1000 Karte, Haustiere und wöchentliche Events.',
        pl: 'Sieć survivalowa: mapa Ziemi w skali 1:1000, zwierzaki, ekonomia i cotygodniowe wydarzenia.',
        es: 'Red de supervivencia comunitaria: mapa de la Tierra 1:1000, mascotas personalizadas y eventos.',
      },
      color: '#0284c7',
      tags: ['Mega Earth', 'SMP', 'Pets', 'Economy'],
      rank: 36,
    },
    {
      id: 'vulengate',
      name: 'Vulengate Survival',
      address: 'play.vulengate.com',
      shortTag: 'VG',
      category: 'smp',
      categories: ['smp'],
      uptime: 'unstable',
      onlineEstimate: '~350 online',
      versions: '1.19 – 1.21+',
      location: 'EU / NA',
      description: {
        en: 'Peaceful survival network with keep-inventory, claim protections, player-driven economy, and custom quests.',
        uk: 'Спокійне затишне виживання зі збереженням інвентарю, захистом приватів, торгівлею та квестами.',
        ru: 'Мирное выживание с сохранением инвентаря, защитой приватов, торговлей и квестами.',
        de: 'Friedliches Survival mit Keep-Inventory, Claim-Schutz, Spielerwirtschaft und Quests.',
        pl: 'Spokojny survival z keep-inventory, ochroną działek, ekonomią graczy i zadaniami.',
        es: 'Supervivencia pacífica con keep-inventory, protección de terrenos, comercio y misiones.',
      },
      color: '#10b981',
      tags: ['KeepInventory', 'Survival', 'PvE', 'Quests'],
      rank: 37,
    },
    {
      id: 'penguin_gg',
      name: 'Penguin.GG',
      address: 'play.penguin.gg',
      shortTag: 'PG',
      category: 'skyblock',
      categories: ['skyblock', 'smp'],
      uptime: 'unstable',
      onlineEstimate: '~500 online',
      versions: '1.19 – 1.21+',
      location: 'US / EU',
      description: {
        en: 'Top custom Skyblock experience: autonomous minions, custom islands, auctions, and seasonal restarts.',
        uk: 'Якісний кастомний Skyblock: автономні міньйони, унікальні острови, аукціони та регулярні сезони.',
        ru: 'Качественный кастомный Skyblock: автономные миньоны, уникальные острова, аукцион и сезоны.',
        de: 'Erstklassiges Custom Skyblock: Autonome Minions, eigene Inseln, Auktionen und Saisons.',
        pl: 'Wyjątkowy Skyblock: autonomiczne miniony, unikalne wyspy, aukcje i sezony.',
        es: 'Experiencia personalizada de Skyblock: minions autónomos, islas únicas, subastas y temporadas.',
      },
      color: '#f59e0b',
      tags: ['Skyblock', 'Minions', 'Custom', 'Seasons'],
      rank: 38,
    },
  ];

  function parseEstimatedOnline(estimate: string): number {
    const digits = estimate.replace(/[^\d]/g, '');
    return digits ? Number.parseInt(digits, 10) : 0;
  }

  function getServerOnlineScore(
    srv: VerifiedServer,
    status?: MinecraftServerStatus
  ): number {
    if (status?.online) {
      return status.playersOnline;
    }
    if (status && !status.online) {
      return -1;
    }
    return parseEstimatedOnline(srv.onlineEstimate);
  }

  const savedByAddress = $derived(
    new Map(savedServers.map((s) => [s.address.toLowerCase(), s]))
  );

  // Unified pool: custom saved entries first, then curated global servers deduplicated
  const activeServers = $derived.by<VerifiedServer[]>(() => {
    const seenIds = new Set<string>();
    const seenAddresses = new Set<string>();
    const curated: VerifiedServer[] = [];
    for (const srv of GLOBAL_TOP_SERVERS) {
      const addr = srv.address.toLowerCase();
      if (seenIds.has(srv.id) || seenAddresses.has(addr)) continue;
      seenIds.add(srv.id);
      seenAddresses.add(addr);
      curated.push(srv);
    }
    const custom: VerifiedServer[] = [];
    for (const entry of savedServers) {
      const addr = entry.address.toLowerCase();
      if (seenAddresses.has(addr)) continue;
      seenAddresses.add(addr);
      const short = entry.name.replace(/[^a-zA-Z0-9\u0400-\u04FF]/g, '').slice(0, 2);
      custom.push({
        id: `saved:${entry.id}`,
        name: entry.name,
        address: entry.address,
        shortTag: (short || 'MC').toUpperCase(),
        category: 'smp',
        onlineEstimate: '0',
        versions: 'Java',
        location: '',
        description: {},
        color: '#4e7c6f',
        tags: [],
        rank: 0,
        customSaved: true,
      });
    }
    curated.sort((a, b) => {
      const estDiff =
        parseEstimatedOnline(b.onlineEstimate) -
        parseEstimatedOnline(a.onlineEstimate);
      if (estDiff !== 0) return estDiff;
      return a.rank - b.rank;
    });
    return [...custom, ...curated];
  });

  // Always start on 'all' (saved pinned first when present, then sorted by online count)
  let selectedCategory = $state<ServerCategory>('all');
  let searchQuery = $state('');
  let addOpen = $state(false);
  let customName = $state('');
  let customAddress = $state('');
  let customError = $state('');
  let copiedId = $state<string | null>(null);
  let addedId = $state<string | null>(null);
  let pingEpoch = $state(0);
  let pinging = $state(false);

  // In-memory module cache: preserves statuses and icons across tab/filter changes without deep proxy overhead
  let cachedIcons = $state.raw<Record<string, string>>({ ...memoryIcons });
  let serverStatuses = $state.raw<Record<string, MinecraftServerStatus>>({
    ...memoryStatuses,
  });
  let failedIcons = $state.raw<Record<string, boolean>>({});

  let feedEl = $state<HTMLDivElement | null>(null);

  function handleTabsWheel(e: WheelEvent) {
    scrollHorizontalStripOnWheel(e.currentTarget as HTMLElement, e, true);
  }

  function selectCategory(catId: ServerCategory) {
    selectedCategory = catId;
    if (feedEl) {
      feedEl.scrollTop = 0;
      const body = feedEl.closest('.workspace-widget-body');
      if (body instanceof HTMLElement) body.scrollTop = 0;
    }
  }

  function refreshVisibleServers() {
    const nextStatuses = { ...serverStatuses };
    for (const srv of filteredServers) {
      delete memoryStatuses[srv.id];
      delete nextStatuses[srv.id];
    }
    serverStatuses = nextStatuses;
    pingEpoch++;
  }

  async function pingServer(address: string): Promise<MinecraftServerStatus | null> {
    if (!native) return null;
    try {
      // The native request bounds both queue wait and network I/O.
      return await native.PingMinecraftServer(address);
    } catch {
      return {
        address,
        online: false,
        playersOnline: 0,
        playersMax: 0,
        latencyMS: -1,
        version: '',
        description: '',
        iconDataURL: '',
        error: 'server.offline',
      };
    }
  }

  function matchesCategory(srv: VerifiedServer, cat: ServerCategory): boolean {
    if (cat === 'saved') return savedByAddress.has(srv.address.toLowerCase());
    if (cat === 'all') return true;
    if (srv.customSaved) return false;
    if (cat === 'unstable') return srv.uptime === 'unstable';
    return (
      srv.category === cat ||
      (Array.isArray(srv.categories) && srv.categories.includes(cat))
    );
  }

  const categoriesList = $derived.by<
    { id: ServerCategory; label: string; count: number }[]
  >(() => {
    const list: { id: ServerCategory; label: string; count: number }[] = [];
    const pool = activeServers;

    list.push({
      id: 'all',
      label: t.allCategories,
      count: pool.length,
    });

    if (onaddserver || savedServers.length > 0) {
      list.push({
        id: 'saved',
        label: t.savedTab,
        count: savedServers.length,
      });
    }

    const otherCats: { id: ServerCategory; label: string }[] = [
      { id: 'smp', label: t.catSmp },
      { id: 'skyblock', label: t.catSkyblock },
      { id: 'minigames', label: t.catMinigames },
      { id: 'anarchy', label: t.catAnarchy },
      { id: 'pvp', label: t.catPvp },
      { id: 'cracked', label: t.catCracked },
      { id: 'cobblemon', label: t.catCobblemon },
      { id: 'prison', label: t.catPrison },
      { id: 'unstable', label: t.catUnstable },
    ];

    for (const cat of otherCats) {
      const count = pool.filter((s) => matchesCategory(s, cat.id)).length;
      list.push({ id: cat.id, label: cat.label, count });
    }

    return list;
  });

  const filteredServers = $derived.by<VerifiedServer[]>(() => {
    const pool = activeServers;
    const statuses = serverStatuses;
    const q = searchQuery.toLowerCase().trim();
    const filtered = pool.filter((s) => {
      if (!matchesCategory(s, selectedCategory)) return false;
      if (!q) return true;

      const desc =
        s.description[locale] ?? s.description.en ?? s.description.uk ?? '';
      return (
        s.name.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q) ||
        desc.toLowerCase().includes(q) ||
        s.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (selectedCategory === 'all') {
        const aSaved = savedByAddress.has(a.address.toLowerCase()) ? 1 : 0;
        const bSaved = savedByAddress.has(b.address.toLowerCase()) ? 1 : 0;
        if (aSaved !== bSaved) return bSaved - aSaved;
      }
      const scoreDiff =
        getServerOnlineScore(b, statuses[b.id]) -
        getServerOnlineScore(a, statuses[a.id]);
      if (scoreDiff !== 0) return scoreDiff;
      const estDiff =
        parseEstimatedOnline(b.onlineEstimate) -
        parseEstimatedOnline(a.onlineEstimate);
      if (estDiff !== 0) return estDiff;
      return a.rank - b.rank;
    });
  });

  // High-concurrency batched async ping for all active servers;
  // prioritizes visible servers first and pauses cleanly in background
  $effect(() => {
    if (paused || !native) return;
    void pingEpoch;
    const pool = activeServers;
    const saved = savedByAddress;
    let cancelled = false;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let dirtyStatuses = false;
    let dirtyIcons = false;

    function flushUpdates() {
      flushTimer = null;
      if (cancelled) return;
      if (dirtyStatuses) {
        dirtyStatuses = false;
        serverStatuses = { ...memoryStatuses };
      }
      if (dirtyIcons) {
        dirtyIcons = false;
        cachedIcons = { ...memoryIcons };
      }
    }

    function scheduleFlush() {
      if (flushTimer !== null || cancelled) return;
      flushTimer = setTimeout(flushUpdates, 90);
    }

    async function runPings() {
      await Promise.resolve();
      if (cancelled) return;

      const uncached = pool.filter((srv) => {
        const mem = memoryStatuses[srv.id];
        return saved.has(srv.address.toLowerCase()) || !mem || mem.error === 'server.busy';
      });
      if (uncached.length === 0) return;

      pinging = true;
      let index = 0;

      async function worker() {
        while (!cancelled && index < uncached.length) {
          const srv = uncached[index++];
          const status = await pingServer(srv.address);
          if (cancelled || !status) break;
          if (status.error !== 'server.busy') {
            memoryStatuses[srv.id] = status;
            dirtyStatuses = true;
            if (status.iconDataURL) {
              const key = srv.address.toLowerCase();
              memoryIcons[key] = status.iconDataURL;
              dirtyIcons = true;
            }
            scheduleFlush();
          }
        }
      }

      try {
        const workerCount = Math.min(10, uncached.length);
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      } finally {
        if (flushTimer !== null) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        flushUpdates();
        if (!cancelled) pinging = false;
      }
    }

    const stopPolling = startVisiblePolling(runPings, saved.size > 0 ? 30_000 : null);

    return () => {
      stopPolling();
      if (flushTimer !== null) clearTimeout(flushTimer);
      flushUpdates();
      pinging = false;
      cancelled = true;
    };
  });

  async function copyAddress(srv: VerifiedServer) {
    if (await copyDesktopText(srv.address)) {
      copiedId = srv.id;
      onnotify?.(`${t.copied} (${srv.address})`);
      setTimeout(() => {
        if (copiedId === srv.id) copiedId = null;
      }, 1800);
    }
  }

  function handleSaveToggle(srv: VerifiedServer) {
    const existing = savedByAddress.get(srv.address.toLowerCase());
    if (existing) {
      onremoveserver?.(existing.id);
      return;
    }
    if (onaddserver) {
      if (savedServers.length >= 24) {
        onnotify?.(t.duplicateAddress);
        return;
      }
      onaddserver({ name: srv.name, address: srv.address });
      addedId = srv.id;
      onnotify?.(`${t.inHub}: ${srv.name}`);
      setTimeout(() => {
        if (addedId === srv.id) addedId = null;
      }, 2000);
    }
  }

  function submitCustomServer(event: SubmitEvent) {
    event.preventDefault();
    const address = parseServerAddress(customAddress);
    if (!address) {
      customError = t.invalidAddress;
      return;
    }
    if (savedServers.length >= 24 || savedByAddress.has(address.toLowerCase())) {
      customError = t.duplicateAddress;
      return;
    }
    const name = customName.trim().slice(0, 60) || address;
    onaddserver?.({ name, address });
    customName = '';
    customAddress = '';
    customError = '';
    addOpen = false;
    onnotify?.(`${t.inHub}: ${name}`);
  }

</script>

<article class="widget top-servers-widget">
  <div class="server-controls">
    <search class="server-search-row">
      <div class="server-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          aria-label={t.searchPlaceholder}
          placeholder={t.searchPlaceholder}
          bind:value={searchQuery}
        />
        {#if searchQuery}
          <button
            type="button"
            class="icon-button clear-btn"
            aria-label={t.resetFilters}
            onclick={() => (searchQuery = '')}
          >
            <X size={13} />
          </button>
        {/if}
      </div>
      {#if onaddserver}
        <button
          type="button"
          class="icon-button"
          class:active-action={addOpen}
          aria-label={t.addCustomServer}
          aria-expanded={addOpen}
          title={t.addCustomServer}
          onclick={() => {
            addOpen = !addOpen;
            customError = '';
          }}
        >
          {#if addOpen}
            <X size={14} />
          {:else}
            <Plus size={14} />
          {/if}
        </button>
      {/if}
      {#if native}
        <button
          type="button"
          class="icon-button refresh-btn"
          aria-label={t.refreshServers}
          title={t.refreshServers}
          disabled={pinging}
          onclick={refreshVisibleServers}
        >
          <RotateCcw size={14} class={pinging ? 'spin' : ''} />
        </button>
      {/if}
    </search>

    {#if addOpen && onaddserver}
      <form class="add-server-form" onsubmit={submitCustomServer}>
        <input
          type="text"
          maxlength="60"
          aria-label={t.serverNamePlaceholder}
          placeholder={t.serverNamePlaceholder}
          bind:value={customName}
        />
        <div class="add-address-row">
          <input
            type="text"
            maxlength="320"
            required
            aria-label={t.serverAddressPlaceholder}
            placeholder={t.serverAddressPlaceholder}
            aria-invalid={!!customError}
            bind:value={customAddress}
            oninput={() => (customError = '')}
          />
          <button type="submit" class="add-submit-btn">{t.saveBtn}</button>
        </div>
        {#if customError}
          <p class="form-error" role="alert" aria-live="polite">{customError}</p>
        {/if}
      </form>
    {/if}

    <div
      class="category-filters tabs-row"
      role="tablist"
      aria-label="Server categories"
      onwheel={handleTabsWheel}
    >
      {#each categoriesList as cat (cat.id)}
        <button
          type="button"
          class="tab-btn"
          class:active={selectedCategory === cat.id}
          role="tab"
          aria-selected={selectedCategory === cat.id}
          onclick={() => selectCategory(cat.id)}
        >
          <span>{cat.label}</span>
          <span class="filter-count">{cat.count}</span>
        </button>
      {/each}
    </div>
  </div>

  <div bind:this={feedEl} class="server-list servers-list">
    {#each filteredServers as srv (srv.id)}
      {@const savedEntry = savedByAddress.get(srv.address.toLowerCase())}
      {@const alreadyAdded = !!savedEntry || addedId === srv.id}
      {@const status = serverStatuses[srv.id]}
      {@const liveIcon =
        status?.iconDataURL || cachedIcons[srv.address.toLowerCase()]}

      <article class="server-entry" class:saved={!!savedEntry}>
        {#if liveIcon && !failedIcons[srv.id]}
          <img
            src={liveIcon}
            alt=""
            width="36"
            height="36"
            loading="lazy"
            onerror={() => {
              failedIcons = { ...failedIcons, [srv.id]: true };
            }}
          />
        {:else}
          <span class="server-avatar">{srv.shortTag}</span>
        {/if}

        <div class="server-info">
          <div class="server-heading">
            <strong><OverflowText text={srv.name} /></strong>
            {#if savedEntry}
              <span class="server-badge saved-badge">{t.savedBadge}</span>
            {/if}
            {#if srv.uptime === 'unstable'}
              <span class="server-badge" title={t.uptimeUnstableTooltip}
                >{t.uptimeUnstable}</span
              >
            {/if}
          </div>

          <span class="server-address">{srv.address} · {srv.versions}</span>

          <p class:online={status?.online === true}>
            {#if status?.online}
              <span class="online-dot" aria-hidden="true"></span>
              {status.playersOnline.toLocaleString()} / {status.playersMax.toLocaleString()}{status.latencyMS >=
              0
                ? ` · ${Math.round(status.latencyMS)} ms`
                : ''}
            {:else if status && !status.online}
              {t.offline}
            {:else}
              {t.notChecked}
            {/if}
          </p>

          {#if srv.tags && srv.tags.length > 0}
            <div class="server-tags">
              {#each srv.tags.slice(0, 3) as tag}
                <span>{tag}</span>
              {/each}
            </div>
          {/if}
        </div>

        <div class="server-actions">
          {#if onjoin}
            <button
              type="button"
              class="icon-button join"
              aria-label={`${t.joinServer}: ${srv.name}`}
              title={t.joinServer}
              disabled={running || launching || !instance}
              onclick={() => onjoin?.(srv.address)}
            >
              <Play size={14} />
            </button>
          {/if}

          <button
            type="button"
            class="icon-button"
            class:active-action={copiedId === srv.id}
            aria-label={`${t.copyIp}: ${srv.address}`}
            title={copiedId === srv.id
              ? t.copied
              : `${t.copyIp} (${srv.address})`}
            onclick={() => copyAddress(srv)}
          >
            {#if copiedId === srv.id}
              <Check size={14} />
            {:else}
              <Copy size={14} />
            {/if}
          </button>

          {#if savedEntry && onremoveserver}
            <button
              type="button"
              class="icon-button danger-action"
              aria-label={`${t.removeFromSaved}: ${srv.name}`}
              title={t.removeFromSaved}
              onclick={() => handleSaveToggle(srv)}
            >
              <Trash2 size={14} />
            </button>
          {:else if onaddserver}
            <button
              type="button"
              class="icon-button"
              class:active-action={alreadyAdded}
              disabled={alreadyAdded}
              aria-label={`${alreadyAdded ? t.inHub : t.addToHub}: ${srv.name}`}
              title={alreadyAdded ? t.inHub : t.addToHub}
              onclick={() => handleSaveToggle(srv)}
            >
              {#if alreadyAdded}
                <Check size={14} />
              {:else}
                <Plus size={14} />
              {/if}
            </button>
          {/if}
        </div>
      </article>
    {:else}
      <div class="empty-results">
        <Server size={20} />
        <p>
          {selectedCategory === 'saved' && !searchQuery
            ? t.emptySaved
            : t.noServersFound.replace('{query}', searchQuery)}
        </p>
        {#if selectedCategory === 'saved' && !searchQuery && onaddserver}
          <button
            type="button"
            class="add-submit-btn"
            onclick={() => (addOpen = true)}
          >
            {t.addCustomServer}
          </button>
        {:else}
          <button
            type="button"
            class="secondary-button"
            onclick={() => {
              searchQuery = '';
              selectedCategory = 'all';
            }}
          >
            {t.resetFilters}
          </button>
        {/if}
      </div>
    {/each}
  </div>
</article>

<style>
  .top-servers-widget {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: 0 14px 14px;
    gap: 10px;
  }

  .server-controls {
    position: sticky;
    top: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
    margin: -12px -16px 0;
    padding: 8px 16px 8px;
    background: var(--win-surface, var(--surface));
    border-bottom: 0;
  }

  .server-search-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .server-search {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--m3-surface-container-high, var(--surface));
    color: var(--muted);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }

  .server-search > :global(svg) {
    flex-shrink: 0;
  }

  .server-search input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: 12px;
  }

  .server-search input::placeholder {
    color: var(--muted);
  }

  .server-search input::-webkit-search-cancel-button {
    -webkit-appearance: none;
  }

  .clear-btn {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
  }

  .refresh-btn {
    flex-shrink: 0;
  }

  /* Single scrollable row keeps server list immediately visible below search */
  .category-filters {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    padding: 2px 0;
  }
  .category-filters::-webkit-scrollbar {
    display: none;
  }

  .category-filters button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 26px;
    min-height: 26px;
    flex-shrink: 0;
    padding: 0 10px;
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--m3-surface-container-high, var(--surface-soft));
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background 150ms ease,
      border-color 150ms ease,
      color 150ms ease,
      transform 100ms ease;
  }

  .category-filters button.active {
    background: var(--accent);
    border-color: transparent;
    color: var(--accent-contrast, #ffffff);
    font-weight: 600;
  }

  .category-filters button:hover {
    background: var(--m3-surface-container-highest, var(--surface));
    border-color: var(--border);
    color: var(--text);
  }

  .category-filters button.active:hover {
    background: var(--accent);
    color: var(--accent-contrast, #ffffff);
  }

  .category-filters button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .filter-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-size: 12px;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .category-filters button.active .filter-count {
    color: var(--accent-contrast, #ffffff);
    opacity: 0.9;
  }

  .server-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .add-server-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: var(--m3-shape-medium, 14px);
    background: var(--m3-surface-container-low, var(--surface-soft));
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
  }

  .add-address-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .add-server-form input {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 10px;
    border-radius: 10px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    background: var(--m3-surface-container, var(--surface));
    color: var(--text);
    font-size: 12px;
  }

  .add-server-form input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }

  .add-submit-btn,
  .secondary-button {
    height: 32px;
    padding: 0 12px;
    border-radius: var(--m3-shape-full, 9999px);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }

  .add-submit-btn {
    border: 0;
    background: var(--accent);
    color: var(--accent-contrast, #ffffff);
  }

  .secondary-button {
    border: 1px solid var(--m3-outline-variant, var(--border));
    background: var(--m3-surface-container-high, var(--surface));
    color: var(--text);
  }

  .form-error {
    margin: 0;
    font-size: 11px;
    color: var(--danger, #ffb4ab);
  }

  .server-entry {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 12px;
    border-radius: var(--m3-shape-large, 16px);
    background: color-mix(in srgb, var(--m3-surface-container-low) 82%, transparent);
    border: 1px solid var(--m3-outline-variant, rgba(255, 255, 255, 0.08));
    flex-shrink: 0;
    contain: content;
    transition: background-color 150ms ease, border-color 150ms ease;
  }

  .server-entry.saved {
    border-color: color-mix(in srgb, var(--accent) 32%, var(--m3-outline-variant, transparent));
  }

  .server-entry:hover {
    background: color-mix(in srgb, var(--m3-surface-container) 88%, transparent);
    border-color: var(--accent-border, var(--border));
  }

  .server-avatar {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    background: var(--accent-light);
    color: var(--accent-dark);
    border-radius: var(--m3-shape-medium, 12px);
    font-size: 13px;
    font-weight: 600;
    flex: none;
  }

  .server-entry > img {
    width: 36px;
    height: 36px;
    border-radius: var(--m3-shape-medium, 12px);
    image-rendering: pixelated;
    object-fit: contain;
    flex: none;
  }

  .server-info {
    min-width: 0;
    flex: 1;
    display: grid;
    gap: 4px;
  }

  .server-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .server-heading strong {
    flex: 0 1 auto;
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }

  .server-badge {
    font-size: 11px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--m3-surface-container-high, var(--surface));
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    color: var(--text-soft);
    white-space: nowrap;
  }

  .saved-badge {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    border-color: color-mix(in srgb, var(--accent) 36%, transparent);
    color: var(--accent-dark);
  }

  .server-address {
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .server-info p {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .server-info p.online {
    color: var(--accent-dark);
  }

  .online-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #55b47b;
    flex-shrink: 0;
  }

  .server-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-top: 2px;
  }

  .server-tags span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 20px;
    font-size: 11px;
    line-height: 1;
    padding: 0 8px;
    border-radius: 6px;
    background: var(--m3-surface-container-high, var(--surface));
    color: var(--text-soft);
    white-space: nowrap;
  }

  .server-actions {
    display: flex;
    flex: none;
    gap: 4px;
    align-self: center;
  }

  .join {
    color: var(--accent-dark);
  }

  .active-action {
    background: var(--accent-light);
    color: var(--accent-dark);
  }

  .danger-action:hover {
    color: var(--danger, #ffb4ab);
  }

  .empty-results {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 28px 12px;
    gap: 8px;
    color: var(--muted);
    font-size: 13px;
    text-align: center;
  }

  .empty-results p {
    margin: 0;
  }
</style>
