<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import {
    CRAFT_MODES,
    makeCraftDeck,
    matchesCraftRecipe,
    parseCraftSave,
    type CraftMode,
    type CraftSave,
  } from './crafting-game';
  import {
    CRAFT_RECIPES,
    MINECRAFT_ITEMS,
    type CraftRecipe,
  } from './minecraft-assets';
  import MinecraftIcon from './MinecraftIcon.svelte';
  import {
    Trophy,
    Wrench,
    RotateCcw,
    CircleHelp,
    Flame,
    Play,
    SkipForward,
    Clock3,
    ArrowRight,
  } from './icons';
  import { type Locale, type Translator } from './i18n';

  const CRAFT_I18N = {
    en: {
      eyebrow: 'Minecraft Workshop',
      heading: 'Recall every recipe',
      summary: '{count} game recipes. Non-repeating rounds, scaling difficulty, and answer streaks.',
      modeAria: 'Game mode',
      modeNames: { workshop: 'Workshop', challenge: 'Timed Trial', marathon: 'Marathon' },
      modeDescs: { workshop: '20 rounds, no timer', challenge: '15 rounds in 4 minutes', marathon: 'All {count} recipes' },
      start: 'Start game',
      continueRun: 'Continue · round {current}/{total}',
      record: 'Best: {score}',
      scoreLabel: 'points',
      solvedOf: 'recipes crafted',
      accuracyLabel: 'accuracy',
      resultNote: 'Best: {score}. Hints halve round points; streaks multiply them.',
      playAgain: 'Play again',
      chooseMode: 'Choose mode',
      roundMeta: 'Round {current}/{total}',
      pausedPrefix: 'Paused · ',
      assemblePrefix: 'Craft',
      shapeless: 'shapeless',
      difficulties: ['', 'easy', 'medium', 'hard'],
      yieldLabel: 'Output ×{count}',
      gridAria: 'Crafting grid',
      slotAria: 'Slot {index}: {item}',
      empty: 'empty',
      materials: 'Materials',
      materialsHint: 'Pick an item, then fill the grid',
      hintNote: 'Faint overlay is active. This recipe awards half points.',
      shapelessNote: 'Shape does not matter: use matching items and counts.',
      shapedNote: 'Patterns can shift or mirror. Right-click or Delete clears a slot.',
      hintBtn: 'Hint',
      clearBtn: 'Clear',
      craftedBtn: 'Crafted',
      craftBtn: 'Craft',
      skipBtn: 'Skip',
      finishBtn: 'Finish',
      solvedMsg: '+{points}',
      mismatchMsg: 'Recipe does not match yet. Try again.',
      reasons: {
        roundsDone: 'Rounds completed',
        timeUp: 'Time ran out',
        sessionEnded: 'Session finished',
      },
    },
    uk: {
      eyebrow: 'Майстерня Minecraft',
      heading: 'Пригадай кожен рецепт',
      summary: '{count} ігрових рецептів. Завдання без повторів, зростаюча складність і серії відповідей.',
      modeAria: 'Режим гри',
      modeNames: { workshop: 'Майстерня', challenge: 'Випробування', marathon: 'Марафон' },
      modeDescs: { workshop: '20 раундів, без таймера', challenge: '15 раундів за 4 хвилини', marathon: 'Усі {count} рецептів' },
      start: 'Почати гру',
      continueRun: 'Продовжити · раунд {current}/{total}',
      record: 'Рекорд: {score}',
      scoreLabel: 'очок',
      solvedOf: 'рецептів зібрано',
      accuracyLabel: 'точність',
      resultNote: 'Рекорд: {score}. Підказки дають половину очок, а серії множать результат.',
      playAgain: 'Зіграти ще',
      chooseMode: 'Обрати режим',
      roundMeta: 'Раунд {current}/{total}',
      pausedPrefix: 'Пауза · ',
      assemblePrefix: 'Збери',
      shapeless: 'без форми',
      difficulties: ['', 'простий', 'середній', 'складний'],
      yieldLabel: 'Результат ×{count}',
      gridAria: 'Поле крафту',
      slotAria: 'Слот {index}: {item}',
      empty: 'порожньо',
      materials: 'Матеріали',
      materialsHint: 'Обери предмет і заповни сітку',
      hintNote: 'Бліда схема — підказка. За цей рецепт буде половина очок.',
      shapelessNote: 'Форма не важлива: потрібні правильні предмети та кількість.',
      shapedNote: 'Рецепт можна зміщувати й віддзеркалювати. ПКМ або Delete очищає слот.',
      hintBtn: 'Підказка',
      clearBtn: 'Очистити',
      craftedBtn: 'Готово',
      craftBtn: 'Скрафтити',
      skipBtn: 'Пропустити',
      finishBtn: 'Завершити',
      solvedMsg: '+{points}',
      mismatchMsg: 'Рецепт поки не збігається. Спробуй ще раз.',
      reasons: {
        roundsDone: 'Раунди пройдено',
        timeUp: 'Час вийшов',
        sessionEnded: 'Сесію завершено',
      },
    },
    ru: {
      eyebrow: 'Мастерская Minecraft',
      heading: 'Вспомни каждый рецепт',
      summary: '{count} рецептов из игры. Новые задания без повторов, растущая сложность и серии правильных ответов.',
      modeAria: 'Режим игры',
      modeNames: { workshop: 'Мастерская', challenge: 'Испытание', marathon: 'Марафон' },
      modeDescs: { workshop: '20 раундов, без спешки', challenge: '15 раундов за 4 минуты', marathon: 'Все {count} рецептов' },
      start: 'Начать игру',
      continueRun: 'Продолжить · раунд {current}/{total}',
      record: 'Рекорд: {score}',
      scoreLabel: 'очков',
      solvedOf: 'рецептов собрано',
      accuracyLabel: 'точность',
      resultNote: 'Рекорд: {score}. Подсказки помогают учиться, а серии ответов приносят больше очков.',
      playAgain: 'Ещё одна игра',
      chooseMode: 'Выбрать режим',
      roundMeta: 'Раунд {current}/{total}',
      pausedPrefix: 'Пауза · ',
      assemblePrefix: 'Собери',
      shapeless: 'без формы',
      difficulties: ['', 'простой', 'средний', 'сложный'],
      yieldLabel: 'Результат ×{count}',
      gridAria: 'Поле крафта',
      slotAria: 'Слот {index}: {item}',
      empty: 'пусто',
      materials: 'Материалы',
      materialsHint: 'Выбери предмет и заполни сетку',
      hintNote: 'Бледная схема — подсказка. За этот рецепт будет половина очков.',
      shapelessNote: 'Форма не важна: используй верные предметы и количество.',
      shapedNote: 'Рецепт можно сдвигать и зеркалить. ПКМ или Delete очищает слот.',
      hintBtn: 'Подсказка',
      clearBtn: 'Очистить',
      craftedBtn: 'Готово',
      craftBtn: 'Скрафтить',
      skipBtn: 'Пропустить',
      finishBtn: 'Завершить',
      solvedMsg: '+{points}',
      mismatchMsg: 'Рецепт пока не совпадает. Попробуй ещё раз.',
      reasons: {
        roundsDone: 'Раунды пройдены',
        timeUp: 'Время вышло',
        sessionEnded: 'Сессия завершена',
      },
    },
    pl: {
      eyebrow: 'Warsztat Minecraft',
      heading: 'Przypomnij sobie receptury',
      summary: '{count} receptur z gry. Rundy bez powtórzeń, rosnący poziom trudności i serie poprawnych odpowiedzi.',
      modeAria: 'Tryb gry',
      modeNames: { workshop: 'Warsztat', challenge: 'Wyzwanie', marathon: 'Maraton' },
      modeDescs: { workshop: '20 rund, bez limitu czasu', challenge: '15 rund w 4 minuty', marathon: 'Wszystkie {count} receptury' },
      start: 'Rozpocznij grę',
      continueRun: 'Kontynuuj · runda {current}/{total}',
      record: 'Rekord: {score}',
      scoreLabel: 'pkt',
      solvedOf: 'ułożonych receptur',
      accuracyLabel: 'celność',
      resultNote: 'Rekord: {score}. Podpowiedź zmniejsza punkty o połowę, a serie zwiększają wynik.',
      playAgain: 'Zagraj ponownie',
      chooseMode: 'Wybierz tryb',
      roundMeta: 'Runda {current}/{total}',
      pausedPrefix: 'Pauza · ',
      assemblePrefix: 'Ułóż',
      shapeless: 'dowolny układ',
      difficulties: ['', 'łatwy', 'średni', 'trudny'],
      yieldLabel: 'Wynik ×{count}',
      gridAria: 'Siatka craftingu',
      slotAria: 'Pole {index}: {item}',
      empty: 'puste',
      materials: 'Składniki',
      materialsHint: 'Wybierz przedmiot i wypełnij siatkę',
      hintNote: 'Podgląd jest włączony. Ta receptura daje połowę punktów.',
      shapelessNote: 'Układ nie ma znaczenia: liczą się właściwe przedmioty i ich liczba.',
      shapedNote: 'Wzór można przesuwać i odbijać. PPM lub Delete czyści pole.',
      hintBtn: 'Podpowiedź',
      clearBtn: 'Wyczyść',
      craftedBtn: 'Gotowe',
      craftBtn: 'Stwórz',
      skipBtn: 'Pomiń',
      finishBtn: 'Zakończ',
      solvedMsg: '+{points}',
      mismatchMsg: 'Receptura jeszcze nie pasuje. Spróbuj ponownie.',
      reasons: {
        roundsDone: 'Ukończono rundy',
        timeUp: 'Czas minął',
        sessionEnded: 'Sesja zakończona',
      },
    },
    de: {
      eyebrow: 'Minecraft-Werkbank',
      heading: 'Kenne jedes Rezept',
      summary: '{count} Spielrezepte. Runden ohne Wiederholungen, steigender Anspruch und Serienbonus.',
      modeAria: 'Spielmodus',
      modeNames: { workshop: 'Werkbank', challenge: 'Zeitprüfung', marathon: 'Marathon' },
      modeDescs: { workshop: '20 Runden ohne Zeitdruck', challenge: '15 Runden in 4 Minuten', marathon: 'Alle {count} Rezepte' },
      start: 'Spiel starten',
      continueRun: 'Fortsetzen · Runde {current}/{total}',
      record: 'Bestwert: {score}',
      scoreLabel: 'Punkte',
      solvedOf: 'Rezepte gebaut',
      accuracyLabel: 'Genauigkeit',
      resultNote: 'Bestwert: {score}. Hinweise halbieren die Punkte, Serien multiplizieren sie.',
      playAgain: 'Noch eine Runde',
      chooseMode: 'Modus wählen',
      roundMeta: 'Runde {current}/{total}',
      pausedPrefix: 'Pause · ',
      assemblePrefix: 'Baue',
      shapeless: 'formlos',
      difficulties: ['', 'leicht', 'mittel', 'schwer'],
      yieldLabel: 'Ergebnis ×{count}',
      gridAria: 'Handwerksfeld',
      slotAria: 'Feld {index}: {item}',
      empty: 'leer',
      materials: 'Materialien',
      materialsHint: 'Gegenstand wählen und Feld füllen',
      hintNote: 'Vorschau aktiv. Für dieses Rezept gibt es halbe Punktzahl.',
      shapelessNote: 'Form egal: richtige Gegenstände und Anzahl genügen.',
      shapedNote: 'Muster lassen sich verschieben und spiegeln. Rechtsklick oder Entf leert.',
      hintBtn: 'Hinweis',
      clearBtn: 'Leeren',
      craftedBtn: 'Fertig',
      craftBtn: 'Herstellen',
      skipBtn: 'Überspringen',
      finishBtn: 'Beenden',
      solvedMsg: '+{points}',
      mismatchMsg: 'Rezept passt noch nicht. Versuch es erneut.',
      reasons: {
        roundsDone: 'Runden abgeschlossen',
        timeUp: 'Zeit abgelaufen',
        sessionEnded: 'Sitzung beendet',
      },
    },
    es: {
      eyebrow: 'Taller de Minecraft',
      heading: 'Recuerda cada receta',
      summary: '{count} recetas del juego. Rondas sin repetición, dificultad progresiva y rachas de aciertos.',
      modeAria: 'Modo de juego',
      modeNames: { workshop: 'Taller', challenge: 'Contrarreloj', marathon: 'Maratón' },
      modeDescs: { workshop: '20 rondas, sin límite', challenge: '15 rondas en 4 minutos', marathon: 'Las {count} recetas' },
      start: 'Empezar',
      continueRun: 'Continuar · ronda {current}/{total}',
      record: 'Récord: {score}',
      scoreLabel: 'puntos',
      solvedOf: 'recetas completadas',
      accuracyLabel: 'precisión',
      resultNote: 'Récord: {score}. Las pistas otorgan la mitad de puntos; las rachas multiplican el resultado.',
      playAgain: 'Jugar otra vez',
      chooseMode: 'Elegir modo',
      roundMeta: 'Ronda {current}/{total}',
      pausedPrefix: 'Pausa · ',
      assemblePrefix: 'Crea',
      shapeless: 'sin forma',
      difficulties: ['', 'fácil', 'media', 'difícil'],
      yieldLabel: 'Resultado ×{count}',
      gridAria: 'Mesa de crafteo',
      slotAria: 'Casilla {index}: {item}',
      empty: 'vacía',
      materials: 'Materiales',
      materialsHint: 'Elige un objeto y rellena la cuadrícula',
      hintNote: 'Guía activa. Esta receta otorga la mitad de puntos.',
      shapelessNote: 'La forma no importa: usa los objetos y cantidades correctos.',
      shapedNote: 'El patrón puede moverse o invertirse. Clic derecho o Supr vacía una casilla.',
      hintBtn: 'Pista',
      clearBtn: 'Limpiar',
      craftedBtn: 'Listo',
      craftBtn: 'Fabricar',
      skipBtn: 'Saltar',
      finishBtn: 'Terminar',
      solvedMsg: '+{points}',
      mismatchMsg: 'La receta aún no coincide. Inténtalo de nuevo.',
      reasons: {
        roundsDone: 'Rondas completadas',
        timeUp: 'Tiempo agotado',
        sessionEnded: 'Sesión terminada',
      },
    },
  } as const;

  function fmt(template: string, vars: Record<string, string | number>) {
    let out = template;
    for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
    return out;
  }

  function itemLabel(id: string, russianName: string, currentLocale: Locale) {
    if (currentLocale === 'ru') return russianName;
    return id
      .split('_')
      .map((part) =>
        part === 'tnt'
          ? 'TNT'
          : part === 'and'
            ? 'and'
            : part.charAt(0).toUpperCase() + part.slice(1)
      )
      .join(' ');
  }

  let {
    paused = false,
    locale = 'en',
    onsound,
  }: {
    t?: Translator;
    locale?: Locale;
    paused?: boolean;
    onsound?: (event: 'playClick' | 'profileSwitch' | 'error') => void;
  } = $props();
  const l = $derived(CRAFT_I18N[locale] ?? CRAFT_I18N.en);
  const saveKey = 'schema-craft-session-v2';
  let phase = $state<'ready' | 'playing' | 'finished'>('ready');
  let mode = $state<CraftMode>('workshop');
  let saved = $state.raw<CraftSave>();
  let deck = $state.raw<CraftRecipe[]>([]);
  let round = $state(0);
  let grid = $state<(string | null)[]>(Array(9).fill(null));
  let palette = $state.raw<string[]>([]);
  let selected = $state('diamond');
  let score = $state(0),
    streak = $state(0),
    highScore = $state(0);
  let attempts = $state(0),
    solved = $state(0),
    elapsed = $state(0);
  let showHint = $state(false),
    usedHint = $state(false);
  let success = $state(false),
    failure = $state(false);
  let feedbackKind = $state<'' | 'solved' | 'mismatch'>('');
  let feedbackPoints = $state(0);
  let hidden = $state(false);
  let finishReasonKey = $state<'roundsDone' | 'timeUp' | 'sessionEnded'>('roundsDone');
  let feedbackTimer: ReturnType<typeof setTimeout>;
  const feedback = $derived(
    feedbackKind === 'solved'
      ? fmt(l.solvedMsg, { points: feedbackPoints })
      : feedbackKind === 'mismatch'
        ? l.mismatchMsg
        : ''
  );
  const recipe = $derived(deck[round]);
  const seconds = $derived(
    Math.max(0, Math.ceil(CRAFT_MODES[mode].seconds - elapsed / 1000))
  );
  const accuracy = $derived(
    attempts ? Math.round((solved / attempts) * 100) : 0
  );
  const allIngredients = [
    ...new Set(
      CRAFT_RECIPES.flatMap((recipe) =>
        recipe.grid.filter((id): id is string => !!id)
      )
    ),
  ];

  onMount(() => {
    try {
      highScore = Math.max(
        0,
        Math.min(
          100_000_000,
          Number(localStorage.getItem('schema-craft-high-score')) || 0
        )
      );
    } catch {}
    try {
      saved = parseCraftSave(
        JSON.parse(localStorage.getItem(saveKey) ?? 'null')
      );
    } catch {}
    const visibility = () => {
      hidden = document.hidden;
      if (hidden) checkpoint();
    };
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  });
  onDestroy(() => {
    clearTimeout(feedbackTimer);
    checkpoint();
  });
  $effect(() => {
    if (phase !== 'playing' || !CRAFT_MODES[mode].seconds || paused || hidden)
      return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      elapsed += Math.round(now - last);
      last = now;
      if (elapsed >= CRAFT_MODES[mode].seconds * 1000) finish('timeUp');
    }, 250);
    return () => clearInterval(timer);
  });

  function sound(kind: 'click' | 'success' | 'error') {
    if (!paused && !hidden)
      onsound?.(
        kind === 'success'
          ? 'profileSwitch'
          : kind === 'error'
            ? 'error'
            : 'playClick'
      );
  }
  function checkpoint() {
    if (phase !== 'playing') return;
    const index = round + (success ? 1 : 0);
    if (index >= deck.length) {
      try {
        localStorage.removeItem(saveKey);
      } catch {}
      return;
    }
    try {
      localStorage.setItem(
        saveKey,
        JSON.stringify({
          mode,
          recipeIds: deck.map((item) => item.id),
          index,
          score,
          solved,
          attempts,
          streak,
          elapsed,
        } satisfies CraftSave)
      );
    } catch {}
  }
  function prepareRound() {
    clearTimeout(feedbackTimer);
    grid = Array(9).fill(null);
    success = false;
    failure = false;
    showHint = false;
    usedHint = false;
    feedbackKind = '';
    const needed = [
      ...new Set(deck[round].grid.filter((id): id is string => !!id)),
    ];
    const distractors = allIngredients
      .filter((id) => !needed.includes(id))
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);
    palette = [...needed, ...distractors].sort(() => Math.random() - 0.5);
    selected = needed[0];
    checkpoint();
  }
  function start(resume = false) {
    clearTimeout(feedbackTimer);
    if (resume && saved) {
      mode = saved.mode;
      deck = saved.recipeIds.map((id) =>
        CRAFT_RECIPES.find((recipe) => recipe.id === id)!
      );
      round = saved.index;
      score = saved.score;
      solved = saved.solved;
      attempts = saved.attempts;
      streak = saved.streak;
      elapsed = saved.elapsed;
    } else {
      deck = makeCraftDeck(CRAFT_RECIPES, CRAFT_MODES[mode].rounds);
      round = 0;
      score = 0;
      streak = 0;
      solved = 0;
      attempts = 0;
      elapsed = 0;
    }
    phase = 'playing';
    saved = undefined;
    prepareRound();
    sound('click');
  }
  function finish(reason: 'roundsDone' | 'timeUp' | 'sessionEnded') {
    if (phase !== 'playing') return;
    clearTimeout(feedbackTimer);
    phase = 'finished';
    finishReasonKey = reason;
    success = false;
    failure = false;
    saved = undefined;
    try {
      localStorage.removeItem(saveKey);
    } catch {}
  }
  function advance(skip = false) {
    if (phase !== 'playing' || (skip && (success || paused))) return;
    if (skip) {
      attempts++;
      streak = 0;
      sound('click');
    }
    if (round + 1 >= deck.length) finish('roundsDone');
    else {
      round++;
      prepareRound();
    }
  }
  function put(index: number, clear = false) {
    if (phase !== 'playing' || success || paused) return;
    grid[index] = clear || grid[index] === selected ? null : selected;
    failure = false;
    feedbackKind = '';
    sound('click');
  }
  function check() {
    if (phase !== 'playing' || success || failure || paused) return;
    attempts++;
    clearTimeout(feedbackTimer);
    if (matchesCraftRecipe(grid, recipe.grid, recipe.shapeless)) {
      streak++;
      solved++;
      const points = Math.floor(
        100 * Math.min(streak, 5) * (usedHint ? 0.5 : 1)
      );
      score += points;
      success = true;
      feedbackPoints = points;
      feedbackKind = 'solved';
      sound('success');
      if (score > highScore) {
        highScore = score;
        try {
          localStorage.setItem('schema-craft-high-score', String(highScore));
        } catch {}
      }
      checkpoint();
      feedbackTimer = setTimeout(() => advance(), 650);
    } else {
      failure = true;
      streak = 0;
      feedbackKind = 'mismatch';
      sound('error');
      feedbackTimer = setTimeout(() => {
        failure = false;
      }, 450);
    }
  }
  function timeLabel(value: number) {
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  }
</script>

<article class="craft-game" class:success class:failure>
  {#if phase === 'ready'}
    <div class="intro">
      <div class="hero"><MinecraftIcon id="crafting_table" size={70} /></div>
      <span class="eyebrow">{l.eyebrow}</span>
      <h3>{l.heading}</h3>
      <p>
        {fmt(l.summary, { count: CRAFT_RECIPES.length })}
      </p>
      <div class="modes" aria-label={l.modeAria}>
        {#each Object.entries(CRAFT_MODES) as [id]}
          {@const modeKey = id as CraftMode}
          <button
            class:chosen={mode === id}
            aria-pressed={mode === id}
            onclick={() => {
              mode = modeKey;
            }}
            ><strong>{l.modeNames[modeKey]}</strong><span
              >{fmt(l.modeDescs[modeKey], { count: CRAFT_RECIPES.length })}</span
            ></button
          >{/each}
      </div>
      <button class="primary" onclick={() => start()}
        ><Play size={15} /> {l.start}</button
      >
      {#if saved}<button class="secondary" onclick={() => start(true)}
          >{fmt(l.continueRun, {
            current: saved.index + 1,
            total: saved.recipeIds.length,
          })}</button
        >{/if}
      <div class="record"><Trophy size={13} /> {fmt(l.record, { score: highScore })}</div>
    </div>
  {:else if phase === 'finished'}
    <div class="intro results">
      <div class="hero"><Trophy size={42} /></div>
      <span class="eyebrow">{l.modeNames[mode]}</span>
      <h3>{l.reasons[finishReasonKey]}</h3>
      <div class="final-score">{score}<span>{l.scoreLabel}</span></div>
      <div class="result-stats">
        <div>
          <strong>{solved}/{deck.length}</strong><span>{l.solvedOf}</span>
        </div>
        <div><strong>{accuracy}%</strong><span>{l.accuracyLabel}</span></div>
      </div>
      <p>
        {fmt(l.resultNote, { score: highScore })}
      </p>
      <button class="primary" onclick={() => start()}
        ><RotateCcw size={15} /> {l.playAgain}</button
      >
      <button
        class="secondary"
        onclick={() => {
          phase = 'ready';
        }}>{l.chooseMode}</button
      >
    </div>
  {:else}
    <div class="session-meta">
      <span>{fmt(l.roundMeta, { current: round + 1, total: deck.length })}</span><span
        >{#if CRAFT_MODES[mode].seconds}<Clock3 size={12} />
          {paused || hidden ? l.pausedPrefix : ''}{timeLabel(
            seconds
          )}{:else}{l.modeNames[mode]}{/if}</span
      >
    </div>
    <div class="progress" aria-hidden="true">
      <i style:width={`${(round / deck.length) * 100}%`}></i>
    </div>
    <div class="target">
      <MinecraftIcon id={recipe.result} size={36} />
      <div>
        <span class="eyebrow"
          >{l.assemblePrefix} · {recipe.shapeless
            ? l.shapeless
            : l.difficulties[recipe.difficulty]}</span
        ><strong>{itemLabel(recipe.result, recipe.name, locale)}</strong><span class="yield"
          >{fmt(l.yieldLabel, { count: recipe.count })}</span
        >
      </div>
      <span class="score"
        ><Trophy size={12} />{score}{#if streak > 1}<small
            ><Flame size={11} />×{Math.min(streak, 5)}</small
          >{/if}</span
      >
    </div>
    <div class="crafting-board">
      <div class="craft-grid" role="group" aria-label={l.gridAria}>
        {#each grid as cell, index}
          <button
            class="slot"
            class:filled={!!cell}
            title={cell ? itemLabel(cell, MINECRAFT_ITEMS[cell].name, locale) : undefined}
            disabled={success || paused}
            aria-label={fmt(l.slotAria, {
              index: index + 1,
              item: cell ? itemLabel(cell, MINECRAFT_ITEMS[cell].name, locale) : l.empty,
            })}
            onclick={() => put(index)}
            oncontextmenu={(event) => {
              event.preventDefault();
              put(index, true);
            }}
            onkeydown={(event) => {
              if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault();
                put(index, true);
              }
            }}
          >
            {#if cell}<MinecraftIcon
                id={cell}
                size={28}
              />{:else if showHint && recipe.grid[index]}<span class="ghost"
                ><MinecraftIcon id={recipe.grid[index]!} size={28} /></span
              >{/if}
          </button>
        {/each}
      </div>
      <ArrowRight size={19} />
      <div class="result-slot" class:complete={success}>
        <span class:ghost={!success}
          ><MinecraftIcon id={recipe.result} size={38} /></span
        >
      </div>
    </div>
    <div class="palette-heading">
      <span>{l.materials}</span><span>{l.materialsHint}</span>
    </div>
    <div class="palette">
      {#each palette as id}<button
          class:chosen={selected === id}
          aria-pressed={selected === id}
          title={itemLabel(id, MINECRAFT_ITEMS[id].name, locale)}
          aria-label={itemLabel(id, MINECRAFT_ITEMS[id].name, locale)}
          disabled={success || paused}
          onclick={() => {
            selected = id;
            sound('click');
          }}>
          <MinecraftIcon {id} size={24} />
          <span>{itemLabel(id, MINECRAFT_ITEMS[id].name, locale)}</span>
        </button
        >{/each}
    </div>
    <div class="feedback" class:positive={success} role="status">
      {feedback ||
        (showHint
          ? l.hintNote
          : recipe.shapeless
            ? l.shapelessNote
            : l.shapedNote)}
    </div>
    <div class="actions">
      <button
        class="secondary"
        aria-pressed={showHint}
        disabled={success || paused}
        onclick={() => {
          showHint = !showHint;
          if (showHint) usedHint = true;
        }}><CircleHelp size={14} /> {l.hintBtn}</button
      ><button
        class="secondary"
        disabled={success || paused}
        onclick={() => {
          grid = Array(9).fill(null);
          failure = false;
          feedbackKind = '';
        }}><RotateCcw size={14} /> {l.clearBtn}</button
      ><button
        class="primary"
        disabled={success || failure || paused}
        onclick={check}
        ><Wrench size={15} /> {success ? l.craftedBtn : l.craftBtn}</button
      >
    </div>
    <div class="footer-actions">
      <button disabled={success || paused} onclick={() => advance(true)}
        ><SkipForward size={12} /> {l.skipBtn}</button
      ><button onclick={() => finish('sessionEnded')}>{l.finishBtn}</button>
    </div>
  {/if}
</article>

<style>
  .craft-game {
    height: 100%;
    min-height: 380px;
    min-width: 0;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--text);
    font-size: 12px;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .intro {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 13px;
    text-align: center;
    margin: auto 0;
  }
  .hero {
    display: grid;
    place-items: center;
    align-self: center;
    width: 90px;
    height: 90px;
    border-radius: 24px;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .eyebrow {
    color: var(--muted);
    font-size: 11px;
    letter-spacing: 0.01em;
  }
  h3 {
    margin: 0;
    font-size: 19px;
    font-weight: 650;
  }
  p {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
    line-height: 1.65;
  }
  .modes {
    display: grid;
    gap: 6px;
    margin: 4px 0;
  }
  .modes button {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 5px 10px;
    align-items: center;
    text-align: left;
    padding: 10px 12px;
    border-radius: 11px;
    border: 1px solid var(--win-border-soft, var(--border));
    background: color-mix(in srgb, var(--text) 3%, transparent);
    color: var(--text);
  }
  .modes strong {
    font-size: 11px;
    font-weight: 600;
  }
  .modes span {
    color: var(--muted);
    font-size: 10px;
  }
  .modes .chosen,
  .palette .chosen {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 13%, transparent);
  }
  .primary,
  .secondary {
    min-height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 8px 10px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 550;
  }
  .primary {
    background: var(--accent);
    color: var(--accent-contrast, #202329);
    border: 1px solid transparent;
  }
  .secondary {
    background: color-mix(in srgb, var(--text) 4%, transparent);
    color: var(--text);
    border: 1px solid var(--win-border-soft, var(--border));
  }
  .record {
    color: var(--muted);
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 6px;
    font-size: 10px;
  }
  .session-meta,
  .palette-heading,
  .footer-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: 10px;
  }
  .session-meta > span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-variant-numeric: tabular-nums;
  }
  .progress {
    height: 3px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text) 7%, transparent);
    overflow: hidden;
  }
  .progress i {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 200ms ease;
  }
  .target {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 52px;
  }
  .target > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }
  .target strong {
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
  }
  .yield {
    color: var(--muted);
    font-size: 9px;
  }
  .score {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 4px;
    max-width: 65px;
    color: var(--accent);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .score small {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    width: 100%;
    justify-content: flex-end;
  }
  .crafting-board {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 10px;
    padding: 4px 0;
    color: var(--muted);
  }
  .craft-grid {
    display: grid;
    grid-template-columns: repeat(3, 42px);
    gap: 5px;
    padding: 6px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--text) 4%, transparent);
    border: 1px solid var(--win-border-soft, var(--border));
  }
  .slot {
    width: 42px;
    height: 42px;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text) 4%, transparent);
    border: 1px solid color-mix(in srgb, var(--text) 9%, transparent);
  }
  .slot:hover:not(:disabled) {
    border-color: var(--accent);
  }
  .slot.filled {
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }
  .result-slot {
    display: grid;
    place-items: center;
    width: 50px;
    height: 50px;
    border: 1px dashed color-mix(in srgb, var(--accent) 45%, transparent);
    border-radius: 12px;
  }
  .result-slot.complete {
    background: color-mix(in srgb, var(--accent) 15%, transparent);
    border-style: solid;
    border-color: var(--accent);
  }
  .ghost {
    opacity: 0.24;
    pointer-events: none;
  }
  .palette-heading > span + span {
    font-size: 9px;
    text-align: right;
  }
  .palette {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(96px, 100%), 1fr));
    gap: 4px;
  }
  .palette button {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 36px;
    padding: 4px;
    text-align: left;
    overflow-wrap: anywhere;
    font-size: 11px;
    border-radius: 8px;
    border: 1px solid var(--win-border-soft, var(--border));
    background: color-mix(in srgb, var(--text) 3%, transparent);
  }
  .feedback {
    min-height: 36px;
    color: var(--muted);
    font-size: 10px;
    line-height: 1.6;
  }
  .feedback.positive {
    color: var(--accent);
    font-weight: 600;
  }
  .failure .feedback {
    color: var(--danger, var(--accent));
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
    margin-top: auto;
  }
  .actions .primary {
    grid-column: 1 / -1;
  }
  .footer-actions button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: 0;
    padding: 4px 0;
    color: var(--muted);
    background: transparent;
    font-size: 9px;
  }
  .footer-actions button:hover {
    color: var(--text);
  }
  .final-score {
    display: flex;
    flex-direction: column;
    color: var(--accent);
    font-size: 44px;
    font-weight: 650;
    line-height: 1.2;
  }
  .final-score > span {
    font-size: 11px;
    font-weight: 400;
    color: var(--muted);
  }
  .result-stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .result-stats > div {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 12px;
    border-radius: 11px;
    background: color-mix(in srgb, var(--text) 4%, transparent);
  }
  .result-stats strong {
    font-size: 18px;
  }
  .result-stats span {
    color: var(--muted);
    font-size: 10px;
  }
  @media (prefers-reduced-motion: reduce) {
    .progress i {
      transition: none;
    }
  }
</style>
