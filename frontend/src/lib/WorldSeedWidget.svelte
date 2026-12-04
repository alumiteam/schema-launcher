<script lang="ts">
  import { onMount } from 'svelte';
  import { copyDesktopText } from './desktop-runtime';
  import { randomMinecraftSeed } from './world-seeds';
  import { scrollHorizontalStripOnWheel } from './overflow-text';
  import {
    MapPin,
    Copy,
    Check,
    Star,
    Dices,
    Search,
    Compass,
    World,
  } from './icons';
  import type { Locale } from './i18n';

  interface SeedEntry {
    id: string;
    seed: string;
    name: Record<string, string> | string;
    version: string;
    category: '1.21' | 'scenic' | 'survival' | 'caves' | 'random';
    biome: string;
    coords: string;
    description: Record<string, string> | string;
    custom?: boolean;
  }

  let {
    locale = 'en',
  }: {
    locale?: Locale;
  } = $props();

  const SEED_I18N = {
    en: {
      title: 'Your Next World',
      subtitle: 'Curated seeds & your random worlds',
      randomBtn: 'Random',
      searchPlaceholder: 'Search biome, structure or seed…',
      tabAll: 'All',
      tab121: '1.21 Tricky Trials',
      tabScenic: 'Scenic',
      tabSurvival: 'Survival',
      tabCaves: 'Caves',
      tabFavorites: 'Favorites',
      copySeed: 'Copy seed',
      copied: 'Copied',
      copyError: 'Could not copy. Select seed and press Ctrl+C.',
      rndName: 'New random world',
      rndBiome: 'Unexplored',
      rndCoords: 'Coordinates unverified',
      rndDesc: 'Randomly generated seed for a fresh adventure.',
      noSeeds: 'No seeds found for "{query}"',
      resetFilters: 'Reset filters',
      curatedOrigin: 'Curated collection · verify in your game version',
      favAdd: 'Add to favorites',
      favRemove: 'Remove from favorites',
    },
    uk: {
      title: 'Твій наступний світ',
      subtitle: 'Підбірка та твої випадкові світи',
      randomBtn: 'Випадковий',
      searchPlaceholder: 'Пошук за біомом або сідом…',
      tabAll: 'Усі',
      tab121: '1.21 Випробування',
      tabScenic: 'Краєвиди',
      tabSurvival: 'Виживання',
      tabCaves: 'Печери',
      tabFavorites: 'Улюблені',
      copySeed: 'Копіювати сід',
      copied: 'Скопійовано',
      copyError: 'Не вдалося скопіювати. Виділи сід і натисни Ctrl+C.',
      rndName: 'Новий випадковий світ',
      rndBiome: 'Не досліджено',
      rndCoords: 'Координати не перевірені',
      rndDesc: 'Випадково згенерований сід для свіжої пригоди.',
      noSeeds: 'Не знайдено сідів за запитом «{query}»',
      resetFilters: 'Скинути фільтри',
      curatedOrigin: 'З підбірки · перевір у своїй версії гри',
      favAdd: 'В обране',
      favRemove: 'Прибрати з обраного',
    },
    ru: {
      title: 'Твой следующий мир',
      subtitle: 'Подборка и твои случайные миры',
      randomBtn: 'Случайный',
      searchPlaceholder: 'Поиск по биому или сиду…',
      tabAll: 'Все',
      tab121: '1.21 Испытания',
      tabScenic: 'Красивые',
      tabSurvival: 'Выживание',
      tabCaves: 'Пещеры',
      tabFavorites: 'Избранные',
      copySeed: 'Скопировать сид',
      copied: 'Скопировано',
      copyError: 'Не удалось скопировать. Выдели сид и нажми Ctrl+C.',
      rndName: 'Новый случайный мир',
      rndBiome: 'Не исследован',
      rndCoords: 'Координаты не проверены',
      rndDesc: 'Случайно сгенерированный сид для свежего приключения.',
      noSeeds: 'Не найдено сидов по запросу «{query}»',
      resetFilters: 'Сбросить фильтры',
      curatedOrigin: 'Из подборки · проверь в своей версии игры',
      favAdd: 'В избранное',
      favRemove: 'Убрать из избранного',
    },
    pl: {
      title: 'Twój kolejny świat',
      subtitle: 'Kolekcja i twoje losowe światy',
      randomBtn: 'Losowy',
      searchPlaceholder: 'Szukaj biomu lub seeda…',
      tabAll: 'Wszystkie',
      tab121: '1.21 Wyzwania',
      tabScenic: 'Widokowe',
      tabSurvival: 'Survival',
      tabCaves: 'Jaskinie',
      tabFavorites: 'Ulubione',
      copySeed: 'Kopiuj seed',
      copied: 'Skopiowano',
      copyError: 'Nie udało się skopiować. Zaznacz seed i naciśnij Ctrl+C.',
      rndName: 'Nowy losowy świat',
      rndBiome: 'Niezbadany',
      rndCoords: 'Współrzędne niesprawdzone',
      rndDesc: 'Losowo wygenerowany seed na nową przygodę.',
      noSeeds: 'Nie znaleziono seedów dla „{query}”',
      resetFilters: 'Resetuj filtry',
      curatedOrigin: 'Z kolekcji · sprawdź w swojej wersji gry',
      favAdd: 'Do ulubionych',
      favRemove: 'Usuń z ulubionych',
    },
    de: {
      title: 'Deine nächste Welt',
      subtitle: 'Kuratierte Seeds & deine Zufallswelten',
      randomBtn: 'Zufällig',
      searchPlaceholder: 'Biom, Struktur oder Seed…',
      tabAll: 'Alle',
      tab121: '1.21 Tricky Trials',
      tabScenic: 'Malerisch',
      tabSurvival: 'Survival',
      tabCaves: 'Höhlen',
      tabFavorites: 'Favoriten',
      copySeed: 'Seed kopieren',
      copied: 'Kopiert',
      copyError: 'Kopieren fehlgeschlagen. Markiere den Seed und drücke Strg+C.',
      rndName: 'Neue Zufallswelt',
      rndBiome: 'Unerforscht',
      rndCoords: 'Koordinaten ungeprüft',
      rndDesc: 'Zufällig generierter Seed für ein neues Abenteuer.',
      noSeeds: 'Keine Seeds für „{query}“ gefunden',
      resetFilters: 'Filter zurücksetzen',
      curatedOrigin: 'Aus Sammlung · in deiner Spielversion prüfen',
      favAdd: 'Zu Favoriten',
      favRemove: 'Aus Favoriten entfernen',
    },
    es: {
      title: 'Tu próximo mundo',
      subtitle: 'Semillas seleccionadas y mundos aleatorios',
      randomBtn: 'Aleatorio',
      searchPlaceholder: 'Buscar bioma o semilla…',
      tabAll: 'Todas',
      tab121: '1.21 Desafíos',
      tabScenic: 'Paisajes',
      tabSurvival: 'Supervivencia',
      tabCaves: 'Cuevas',
      tabFavorites: 'Favoritas',
      copySeed: 'Copiar semilla',
      copied: 'Copiado',
      copyError: 'No se pudo copiar. Selecciona la semilla y pulsa Ctrl+C.',
      rndName: 'Nuevo mundo aleatorio',
      rndBiome: 'Inexplorado',
      rndCoords: 'Coordenadas no verificadas',
      rndDesc: 'Semilla generada al azar para una aventura nueva.',
      noSeeds: 'No se encontraron semillas para "{query}"',
      resetFilters: 'Restablecer filtros',
      curatedOrigin: 'De la selección · prueba en tu versión de juego',
      favAdd: 'Añadir a favoritos',
      favRemove: 'Quitar de favoritos',
    },
  };

  const ui = $derived(SEED_I18N[locale] ?? SEED_I18N.en);

  const defaultSeeds: SeedEntry[] = [
    {
      id: 'cherry_crater',
      seed: '6942002389174',
      name: {
        en: 'Cherry Blossom Crater',
        uk: 'Вишневий кратер',
        ru: 'Вишнёвый кратер',
        pl: 'Wiśniowy krater',
        de: 'Kirschblüten-Krater',
        es: 'Cráter de cerezos',
      },
      version: '1.20+',
      category: 'scenic',
      biome: 'Cherry Grove & Plains',
      coords: 'X: 120, Z: -200',
      description: {
        en: 'Emerald lake enclosed by a ring of blooming cherry trees with a cozy village.',
        uk: 'Смарагдове озеро всередині кільця квітучої сакури із затишним селом.',
        ru: 'Изумрудное озеро внутри кольца цветущей сакуры с уютной деревней.',
        pl: 'Szmaragdowe jezioro wewnątrz pierścienia kwitnącej wiśni z przytulną wioską.',
        de: 'Smaragdsee innerhalb eines Rings blühender Kirschbäume mit gemütlichem Dorf.',
        es: 'Lago esmeralda rodeado de cerezos en flor con una acogedora aldea.',
      },
    },
    {
      id: 'trial_village',
      seed: '86753091238472',
      name: {
        en: 'Trial Chamber & Village',
        uk: 'Палац випробувань і село',
        ru: 'Дворец испытаний и деревня',
        pl: 'Komnata Prób i wioska',
        de: 'Trial-Kammer & Dorf',
        es: 'Cámara del juicio y aldea',
      },
      version: '1.21+',
      category: '1.21',
      biome: 'Plains & Trial Chamber',
      coords: 'X: -140, Z: 280',
      description: {
        en: 'Spawn directly above massive new 1.21 Trial Chamber catacombs with breezes.',
        uk: 'Спавн прямо над новими катакомбами Палацу випробувань 1.21 із вихорами.',
        ru: 'Спавн прямо над новыми катакомбами Дворца испытаний 1.21 с вихрями.',
        pl: 'Spawn bezpośrednio nad katakumbami Komnaty Prób 1.21 z breeze’ami.',
        de: 'Spawn direkt über den neuen 1.21 Trial-Chamber-Katakomben mit Breezes.',
        es: 'Aparece justo encima de las nuevas catacumbas de cámaras del juicio 1.21.',
      },
    },
    {
      id: 'mansion_ancient',
      seed: '-5635907409255288220',
      name: {
        en: 'Woodland Mansion over Ancient City',
        uk: 'Особняк над Стародавнім містом',
        ru: 'Особняк над Древним городом',
        pl: 'Leśny dwór nad Starożytnym Miastem',
        de: 'Waldanwesen über Antiker Stadt',
        es: 'Mansión sobre Ciudad Antigua',
      },
      version: '1.20+',
      category: 'survival',
      biome: 'Dark Forest & Deep Dark',
      coords: 'X: 350, Y: -40, Z: 60',
      description: {
        en: 'Illager woodland mansion generated directly above a Warden acoustic ancient city.',
        uk: 'Лісовий особняк розбійників стоїть просто над акустичним містом Вардена.',
        ru: 'Лесной особняк разбойников стоит прямо над акустическим городом Вардена.',
        pl: 'Leśny dwór rozbójników położony bezpośrednio nad miastem Wardena.',
        de: 'Waldanwesen der Illager direkt über einer akustischen Antiken Stadt des Wardens.',
        es: 'Mansión del bosque generada justo encima de una ciudad antigua de Warden.',
      },
    },
    {
      id: 'ice_survival',
      seed: '-18723658231',
      name: {
        en: 'Frozen Ocean Island',
        uk: 'Острів серед криги',
        ru: 'Остров среди льдов',
        pl: 'Wyspa wśród lodów',
        de: 'Eisinsel-Überleben',
        es: 'Isla entre témpanos de hielo',
      },
      version: '1.20+',
      category: 'survival',
      biome: 'Frozen Ocean & Ice Spikes',
      coords: 'X: 0, Z: 0',
      description: {
        en: 'Hardcore survival: a lone tree on a tiny island surrounded by icebergs and spikes.',
        uk: 'Хардкорне виживання: одиноке дерево на крихітному острові серед айсбергів.',
        ru: 'Хардкорное выживание: одинокое дерево на крошечном острове среди айсбергов.',
        pl: 'Hardcore survival: samotne drzewo na małej wyspie pośród gór lodowych.',
        de: 'Hardcore-Survival: Ein einsamer Baum auf einer winzigen Insel zwischen Eisbergen.',
        es: 'Supervivencia extrema: un árbol solitario en una diminuta isla entre témpanos.',
      },
    },
    {
      id: 'lush_waterfalls',
      seed: '84920482019482',
      name: {
        en: 'Lush Caves with Waterfalls',
        uk: 'Пишні печери з водоспадами',
        ru: 'Пышные пещеры с каньонами',
        pl: 'Bujne jaskinie z wodospadami',
        de: 'Üppige Höhlen mit Wasserfällen',
        es: 'Cuevas frondosas con cascadas',
      },
      version: '1.20+',
      category: 'caves',
      biome: 'Lush Caves & Forest',
      coords: 'X: -300, Y: -15, Z: 120',
      description: {
        en: 'Enormous surface chasm descending into a blooming cave with cascading waterfalls.',
        uk: 'Величезний розлом у землі, що веде до квітучої печери з каскадом водоспадів.',
        ru: 'Громадный разлом в земле, ведущий в цветущую пещеру с каскадом водопадов.',
        pl: 'Ogromna szczelina w ziemi prowadząca do kwitnącej jaskini z kaskadami.',
        de: 'Riesiger Erdriss, der in eine blühende Höhle mit Kaskaden-Wasserfällen führt.',
        es: 'Enorme grieta en la superficie que baja a una cueva frondosa con cascadas.',
      },
    },
    {
      id: 'quadro_biome',
      seed: '284729183748291',
      name: {
        en: 'Quadro-Biome at Spawn',
        uk: 'Квадро-біом на спавні',
        ru: 'Квадро-биом на спавне',
        pl: 'Cztery biomy na spawnie',
        de: 'Quadro-Biom am Spawn',
        es: 'Cuatro biomas en el punto de aparición',
      },
      version: '1.20+',
      category: 'scenic',
      biome: 'Badlands, Jungle & Mangrove',
      coords: 'X: 45, Z: 80',
      description: {
        en: 'Intersection of four rare warm biomes directly at the player starting point.',
        uk: 'Стик чотирьох рідкісних теплих біомів прямо біля стартової точки гравця.',
        ru: 'Стык четырёх редких тёплых биомов прямо у стартовой точки игрока.',
        pl: 'Styk czterech rzadkich ciepłych biomów tuż przy punkcie startowym gracza.',
        de: 'Kreuzung von vier seltenen warmen Biomen direkt am Startpunkt des Spielers.',
        es: 'Intersección de cuatro biomas cálidos raros justo en el punto de inicio.',
      },
    },
  ];

  let seeds = $state<SeedEntry[]>(defaultSeeds);
  let searchQuery = $state('');
  let activeTab = $state<
    'all' | '1.21' | 'scenic' | 'survival' | 'caves' | 'favorites'
  >('all');
  let copiedId = $state<string | null>(null);
  let copyTimeout: ReturnType<typeof setTimeout> | null = null;
  let copyError = $state('');
  let favoriteIds = $state<Set<string>>(new Set());

  onMount(() => {
    try {
      const savedFavs = localStorage.getItem('schema_fav_seeds');
      if (savedFavs) {
        favoriteIds = new Set(JSON.parse(savedFavs));
      }
      const customSaved = localStorage.getItem('schema_custom_seeds');
      if (customSaved) {
        const parsed: SeedEntry[] = JSON.parse(customSaved);
        seeds = [...parsed, ...defaultSeeds];
      }
    } catch {
      // ignore
    }
  });

  function toggleFavorite(id: string) {
    const next = new Set(favoriteIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    favoriteIds = next;
    try {
      localStorage.setItem('schema_fav_seeds', JSON.stringify([...next]));
    } catch {}
  }

  async function copyText(text: string, id: string) {
    copyError = '';
    try {
      if (!(await copyDesktopText(text))) throw new Error('clipboard');
      copiedId = id;
      if (copyTimeout) clearTimeout(copyTimeout);
      copyTimeout = setTimeout(() => {
        copiedId = null;
      }, 2000);
    } catch {
      copyError = ui.copyError;
    }
  }

  function generateRandomSeed() {
    const randomSeedVal = randomMinecraftSeed();

    const newEntry: SeedEntry = {
      id: `rnd_${randomSeedVal}`,
      seed: randomSeedVal,
      name: ui.rndName,
      version: 'Java',
      category: 'random',
      biome: ui.rndBiome,
      coords: ui.rndCoords,
      description: ui.rndDesc,
      custom: true,
    };

    seeds = [newEntry, ...seeds];
    copyText(newEntry.seed, newEntry.id);

    try {
      const customOnes = seeds.filter((s) => s.custom);
      localStorage.setItem('schema_custom_seeds', JSON.stringify(customOnes));
    } catch {}
  }

  function resolveText(val: Record<string, string> | string): string {
    if (typeof val === 'string') return val;
    return val[locale] ?? val.en ?? val.uk ?? Object.values(val)[0] ?? '';
  }

  const filteredSeeds = $derived.by(() => {
    const q = searchQuery.toLowerCase().trim();
    return seeds.filter((s) => {
      if (activeTab === 'favorites') {
        if (!favoriteIds.has(s.id)) return false;
      } else if (activeTab !== 'all' && s.category !== activeTab) {
        return false;
      }

      if (q) {
        const nameStr = resolveText(s.name).toLowerCase();
        const descStr = resolveText(s.description).toLowerCase();
        return (
          nameStr.includes(q) ||
          s.seed.includes(q) ||
          s.biome.toLowerCase().includes(q) ||
          descStr.includes(q)
        );
      }
      return true;
    });
  });
</script>

<article class="worldseed-widget">
  <header class="worldseed-header">
    <div class="header-info">
      <h3>
        <Compass size={16} class="glow-icon" />
        <span>{ui.title}</span>
      </h3>
      <p class="subtitle">{ui.subtitle}</p>
    </div>
    <div class="header-actions">
      <button
        type="button"
        class="roll-seed-btn"
        title={ui.randomBtn}
        onclick={generateRandomSeed}
      >
        <Dices size={14} />
        <span>{ui.randomBtn}</span>
      </button>
    </div>
  </header>

  <!-- Search & filter bar -->
  <div class="controls-bar">
    <div class="search-input-wrap">
      <Search size={13} class="search-icon" />
      <input
        type="text"
        bind:value={searchQuery}
        placeholder={ui.searchPlaceholder}
        aria-label={ui.searchPlaceholder}
        class="search-input"
      />
    </div>

    <div
      class="tabs-row"
      onwheel={(event) =>
        scrollHorizontalStripOnWheel(event.currentTarget, event, true)}
    >
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'all'}
        onclick={() => (activeTab = 'all')}>{ui.tabAll}</button
      >
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === '1.21'}
        onclick={() => (activeTab = '1.21')}>{ui.tab121}</button
      >
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'scenic'}
        onclick={() => (activeTab = 'scenic')}>{ui.tabScenic}</button
      >
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'survival'}
        onclick={() => (activeTab = 'survival')}>{ui.tabSurvival}</button
      >
      <button
        type="button"
        class="tab-btn"
        class:active={activeTab === 'caves'}
        onclick={() => (activeTab = 'caves')}>{ui.tabCaves}</button
      >
      <button
        type="button"
        class="tab-btn fav-tab"
        class:active={activeTab === 'favorites'}
        onclick={() => (activeTab = 'favorites')}
        aria-label={ui.tabFavorites}
      >
        <Star
          size={11}
          fill={activeTab === 'favorites' ? 'currentColor' : 'none'}
        />
        <span>({favoriteIds.size})</span>
      </button>
    </div>
  </div>

  {#if copyError}<p class="copy-error" role="status">{copyError}</p>{/if}
  <!-- Seeds scroll list -->
  <div class="seeds-list">
    {#if filteredSeeds.length === 0}
      <div class="empty-state">
        <World size={20} class="empty-icon" />
        <span>{ui.noSeeds.replace('{query}', searchQuery)}</span>
      </div>
    {:else}
      {#each filteredSeeds as item (item.id)}
        {@const resolvedName = resolveText(item.name)}
        {@const resolvedDesc = resolveText(item.description)}
        <div class="seed-card">
          <div class="seed-top-row">
            <div class="seed-title-group">
              <span class="seed-name">{resolvedName}</span>
              <span class="version-tag">{item.version}</span>
            </div>
            <button
              type="button"
              class="fav-btn"
              class:is-fav={favoriteIds.has(item.id)}
              aria-pressed={favoriteIds.has(item.id)}
              title={favoriteIds.has(item.id) ? ui.favRemove : ui.favAdd}
              onclick={() => toggleFavorite(item.id)}
            >
              <Star
                size={13}
                fill={favoriteIds.has(item.id) ? '#f59e0b' : 'none'}
                stroke={favoriteIds.has(item.id) ? '#f59e0b' : 'currentColor'}
              />
            </button>
          </div>

          <p class="seed-desc">{resolvedDesc}</p>
          {#if !item.custom}<span class="seed-origin"
              >{ui.curatedOrigin}</span
            >{/if}

          <div class="seed-meta">
            <div class="meta-item">
              <MapPin size={11} />
              <span>{item.coords}</span>
            </div>
            <div class="meta-item biome">
              <span>{item.biome}</span>
            </div>
          </div>

          <div class="seed-bottom-row">
            <code class="seed-code" title={item.seed}>{item.seed}</code>
            <button
              type="button"
              class="copy-btn"
              class:copied={copiedId === item.id}
              onclick={() => copyText(item.seed, item.id)}
              title={ui.copySeed}
            >
              {#if copiedId === item.id}
                <Check size={12} />
                <span>{ui.copied}</span>
              {:else}
                <Copy size={12} />
                <span>{ui.copySeed}</span>
              {/if}
            </button>
          </div>
        </div>
      {/each}
    {/if}
  </div>
</article>

<style>
  .worldseed-widget {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: 12px 14px 14px;
    gap: 9px;
    color: var(--text);
  }

  .worldseed-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-shrink: 0;
  }

  .header-info h3 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
  }

  :global(.glow-icon) {
    color: var(--accent);
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--muted);
  }

  .roll-seed-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    min-height: 32px;
    flex-shrink: 0;
    background: var(--m3-surface-container-high, var(--surface-soft));
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    color: var(--text);
    padding: 0 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 550;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 150ms ease,
      border-color 150ms ease,
      color 150ms ease;
  }

  .roll-seed-btn:hover {
    background: var(--m3-surface-container-highest, var(--surface));
    border-color: var(--accent-border);
    color: var(--accent);
  }

  .controls-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
  }

  .search-input-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: 999px;
    background: var(--m3-surface-container-high, var(--surface-soft));
    color: var(--muted);
    box-sizing: border-box;
  }

  .search-input {
    flex: 1;
    min-width: 0;
    width: 100%;
    height: 34px;
    background: transparent;
    border: 0;
    outline: none;
    padding: 0;
    font-size: 12px;
    color: var(--text);
    box-sizing: border-box;
  }

  .search-input:focus {
    outline: none;
  }

  :global(.search-icon) {
    flex-shrink: 0;
    color: var(--muted);
    pointer-events: none;
  }

  .tabs-row {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    padding: 2px 0;
  }
  .tabs-row::-webkit-scrollbar {
    display: none;
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 26px;
    min-height: 26px;
    flex-shrink: 0;
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    background: var(--m3-surface-container-high, var(--surface-soft));
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    padding: 0 10px;
    border-radius: 999px;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color 0.15s ease,
      border-color 0.15s ease,
      color 0.15s ease;
  }

  .tab-btn:hover {
    background: var(--m3-surface-container-highest, var(--surface));
    color: var(--text);
    border-color: var(--border);
  }

  .tab-btn.active {
    background: var(--accent);
    color: var(--accent-contrast, #ffffff);
    border-color: transparent;
    font-weight: 600;
  }

  .fav-tab {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .copy-error {
    margin: 0;
    font-size: 12px;
    color: var(--danger, #ef4444);
  }

  .seeds-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 30px 10px;
    color: var(--muted);
    font-size: 13px;
    gap: 6px;
  }

  .seed-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 16px;
    background: var(--m3-surface-container);
    border: 1px solid var(--win-border, var(--border));
    border-radius: 16px;
    transition: border-color 0.15s ease;
  }

  .seed-card:hover {
    border-color: var(--accent-border);
  }

  .seed-top-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .seed-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .seed-name {
    font-size: 13px;
    font-weight: 650;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .version-tag {
    font-size: 8.5px;
    font-weight: 600;
    background: var(--surface-soft, rgba(0, 0, 0, 0.25));
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: 4px;
    color: var(--accent);
    flex-shrink: 0;
  }

  .fav-btn {
    background: none;
    border: none;
    color: var(--muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
    align-items: center;
    transition: transform 0.1s ease;
  }

  .fav-btn:hover {
    transform: scale(1.15);
  }

  .seed-desc {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
    line-height: 1.35;
  }

  .seed-origin {
    font-size: 12px;
    color: var(--text-soft, var(--muted));
    opacity: 0.7;
    margin-top: -2px;
  }

  .seed-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 9.5px;
    color: var(--muted);
    flex-wrap: wrap;
  }

  .meta-item {
    display: flex;
    align-items: center;
    gap: 3px;
  }

  .meta-item.biome {
    color: var(--text-soft, var(--text));
    font-weight: 500;
  }

  .seed-bottom-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 2px;
  }

  .seed-code {
    font-family: ui-monospace, 'Cascadia Code', monospace;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    background: var(--m3-surface-container-high, var(--surface-soft));
    border: 1px solid var(--m3-outline-variant, var(--border));
    padding: 2px 7px;
    border-radius: 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .copy-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--surface-soft, rgba(0, 0, 0, 0.25));
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 3px 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      border-color 0.15s ease,
      color 0.15s ease;
    flex-shrink: 0;
  }

  .copy-btn:hover {
    border-color: var(--accent);
    color: var(--accent);
  }

  .copy-btn.copied {
    background: #16a34a;
    border-color: #15803d;
    color: #ffffff;
  }
</style>
