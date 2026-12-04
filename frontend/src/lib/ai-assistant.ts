import { invoke } from '@tauri-apps/api/core';
import type { Locale } from './i18n';
import type { Instance } from './model';
import { searchProjects } from './mods-api';
import type {
  CatalogKind,
  CatalogProject,
  CatalogSource,
  GameConsoleEntry,
  InstanceContentItem,
  InstanceContentKind,
  NativeApp,
} from './native';
import { ai, isExternalApiActive, loadModels } from './local-ai.svelte';

export type AiModelId = 'quick' | 'balanced' | 'smart';

export interface HardwareModelOption {
  id: AiModelId;
  tierLabel: string;
  name: string;
  sizeLabel: string;
  ramLabel: string;
  installed: boolean;
  recommended: boolean;
}

type LocalAiReply = {
  text: string;
  sources: { title: string; url: string }[];
  searchStatus: 'noResults' | 'searchFailed' | null;
};

export interface CuratedCatalogResponse {
  explanation: string;
  projects: CatalogProject[];
  sourcesQueried: CatalogSource[];
}

export interface ContentIntentRule {
  pattern: RegExp;
  queries: string[];
}

const MOD_INTENT_RULES: ContentIntentRule[] = [
  {
    pattern: /оптимиз|фпс|fps|лаг|тормоз|производит|слаб|быстр|память|озу|optimiz|perform|boost|lag|memory/i,
    queries: ['sodium', 'lithium', 'ferritecore', 'immediatelyfast', 'entityculling', 'modernfix'],
  },
  {
    pattern: /шейдер|свет|освещ|тени|график|визуал|красив|shader|iris|oculus|lighting|visual|graphic/i,
    queries: ['iris', 'sodium', 'continuity', 'distant horizons', 'visuality', 'falling leaves'],
  },
  {
    pattern: /маги|колдов|заклинан|чар|таум|алхим|magic|spell|wizard|arcane|mana|alchemy/i,
    queries: ['irons spells', 'ars nouveau', 'botania', 'wizards', 'hex casting', 'bewitchment'],
  },
  {
    pattern: /рпг|босс|данж|приключ|квест|прокач|навык|rpg|boss|dungeon|adventure|quest|skill/i,
    queries: ['bosses of mass destruction', 'cataclysm', 'when dungeons arise', 'better combat', 'artifacts', 'yungs better dungeons'],
  },
  {
    pattern: /оружи|меч|лук|пвп|бой|боевк|брон|щит|weapon|sword|combat|armor|fight|pvp/i,
    queries: ['better combat', 'simply swords', 'epic fight', 'mythic metals', 'artifacts', 'shield'],
  },
  {
    pattern: /руд|шахт|копан|пещер|кирк|инструмент|ore|mine|mining|cave|tool|hammer/i,
    queries: ['mythic metals', 'yungs better mineshafts', 'yungs better caves', 'veinminer', 'spelunkery'],
  },
  {
    pattern: /техн|механизм|завод|автомат|энерги|машин|электр|индустр|поезд|tech|automat|factory|create|machine|train|industrial/i,
    queries: ['create', 'mekanism', 'applied energistics 2', 'immersive engineering', 'tech reborn', 'industrial foregoing'],
  },
  {
    pattern: /транспорт|машин|авто|самолет|корабл|лодк|полет|vehicl|car|plane|aircraft|ship|boat/i,
    queries: ['immersive aircraft', 'automobility', 'small ships', 'create'],
  },
  {
    pattern: /космос|планет|лун|ракет|space|planet|moon|rocket|astra/i,
    queries: ['ad astra', 'space', 'planets'],
  },
  {
    pattern: /карт|миникарт|вейпоинт|координат|телепорт|map|minimap|waypoint|xaero|journeymap|teleport/i,
    queries: ['xaeros minimap', 'xaeros world map', 'journeymap', 'waystones'],
  },
  {
    pattern: /инвентар|рюкзак|сундук|хранен|склад|сортиров|inventory|backpack|storage|chest|drawer/i,
    queries: ['sophisticated backpacks', 'travelers backpack', 'toms simple storage', 'storage drawers', 'inventory profiles next'],
  },
  {
    pattern: /рецепт|крафт|интерфейс|худы|удобств|полезн|qol|hud|recipe|jei|rei|emi|appleskin|jade/i,
    queries: ['jei', 'rei', 'emi', 'jade', 'appleskin', 'mouse tweaks'],
  },
  {
    pattern: /еда|ферм|готовк|кулин|урожай|рыбалк|food|farm|cook|harvest|delight|fishing/i,
    queries: ['farmers delight', 'croptopia', ' aquaculture', 'pam harvestcraft', 'cooking for blockheads'],
  },
  {
    pattern: /мебел|декор|строит|блок|интерьер|дом|крыш|двер|furnitur|decor|build|chisel|macaw|house/i,
    queries: ['handcrafted', 'supplementaries', 'macaws furniture', 'another furniture', 'chisels and bits', 'amendments'],
  },
  {
    pattern: /биом|мир|генерац|природ|дерев|структур|измерен|портал|biome|worldgen|terrain|structure|terralith|dimension/i,
    queries: ['terralith', 'biomes o plenty', 'regions unexplored', 'towns and towers', 'yungs better structures', 'aether'],
  },
  {
    pattern: /деревн|жител|нпс|торгов|города|villag|npc|town|guard/i,
    queries: ['towns and towers', 'guard villagers', 'mca reborn', 'more villagers', 'villager names'],
  },
  {
    pattern: /друг|друз|мультиплеер|кооп|сервер|голос|войс|чат|эмоц|friend|multiplayer|coop|voice|emotes/i,
    queries: ['simple voice chat', 'plasmo voice', 'emotecraft', 'lootr', 'waystones', 'essential'],
  },
  {
    pattern: /животн|питомц|дракон|существ|моб|монстр|покемон|animal|pet|dragon|creature|mob|alex|cobblemon/i,
    queries: ['alexs mobs', 'naturalist', 'ice and fire', 'mowzies mobs', 'cobblemon', 'critters and companions'],
  },
  {
    pattern: /звук|аудио|атмосфер|анимац|камер|реализ|сезон|выживан|хардкор|хоррор|зомби|sound|audio|ambient|animat|camera|realis|season|survival|horror|zombie/i,
    queries: ['sound physics remastered', 'presence footsteps', 'ambient sounds', 'not enough animations', 'first person model', 'serene seasons'],
  },
  {
    pattern: /необычн|уникальн|оригинальн|удиви|свеж|нестандарт|придума|креатив|интересн|эксперимент|unusual|unique|creative|original|surprise|fresh/i,
    queries: ['origins', 'immersive portals', 'valkyrien skies', 'bumblezone', 'twilight forest', 'artifacts'],
  },
];

const RESOURCEPACK_INTENT_RULES: ContentIntentRule[] = [
  {
    pattern: /оптимиз|фпс|fps|пвп|pvp|легк|прост|чист|clean|short sword|low fire/i,
    queries: ['bare bones', 'low fire', 'pvp', 'sodiumtranslations', 'fast better grass'],
  },
  {
    pattern: /ванил|классик|улучш|текстур|faithful|32x|vanilla|default|stay true/i,
    queries: ['faithful 32x', 'stay true', 'vanilla tweaks', 'reimagined', 'default dark mode'],
  },
  {
    pattern: /средневек|фэнтези|рпг|дарк|готик|medieval|fantasy|rpg|dark|rustic/i,
    queries: ['excalibur', 'conquest', 'medieval', 'fantasy', 'Mizunos 16 Craft'],
  },
  {
    pattern: /реализ|реалист|hd|64x|128x|realis|modern|photo/i,
    queries: ['patrix', 'faithful 64x', 'modern', 'realistic', 'dramatic skies'],
  },
  {
    pattern: /анимац|моб|жив|свеж|animat|mob|fresh|eyes/i,
    queries: ['fresh animations', 'fresh moves', 'reimagined', 'animated items'],
  },
  {
    pattern: /интерфейс|меню|темн|инвентар|gui|ui|hud|dark|containers/i,
    queries: ['default dark mode', 'mandalas gui', 'colourful containers', 'dark gui', 'icons'],
  },
  {
    pattern: /3d|объем|модел|оружи|инструмент|models|items|weapons/i,
    queries: ['3d', 'reimagined', 'crops 3d', '3d items', 'low shield'],
  },
];

const SHADER_INTENT_RULES: ContentIntentRule[] = [
  {
    pattern: /слаб|фпс|fps|легк|оптимиз|быстр|ноут|potato|low|lite|fast|performance/i,
    queries: ['makeup ultra fast', 'sildurs enhanced default', 'miniature shader', 'tea shader', 'super duper vanilla'],
  },
  {
    pattern: /реализ|реалист|красив|кино|ультра|тени|вода|облак|лучи|realis|cinematic|ultra|water|clouds|ray/i,
    queries: ['complementary unbound', 'bsl', 'bliss', 'solas', 'photon'],
  },
  {
    pattern: /ванил|мягк|атмосфер|стиль|vanilla|reimagined|soft|stylized/i,
    queries: ['complementary reimagined', 'super duper vanilla', 'sildurs vibrant', 'nostalgia', 'rethinking voxels'],
  },
  {
    pattern: /страшн|хоррор|туман|мрачн|темн|horror|fog|spooky|dark|insanity/i,
    queries: ['insanity', 'hysteria', 'spooky', 'complementary unbound'],
  },
];

// Translates common Russian/Ukrainian terms into English catalog keywords when no preset regex matched.
const KEYWORD_TRANSLATIONS: [RegExp, string][] = [
  [/выживан|виживан/i, 'survival'],
  [/друз|кооп|мультиплеер/i, 'multiplayer'],
  [/оптимиз|фпс|лаг/i, 'optimization'],
  [/маги|заклинан|чар/i, 'magic'],
  [/техн|механизм|завод|автомат/i, 'create'],
  [/босс|данж|рпг/i, 'dungeon'],
  [/оружи|меч|боевк/i, 'combat'],
  [/брон/i, 'armor'],
  [/руд|шахт|пещер/i, 'mining'],
  [/карт|миникарт/i, 'minimap'],
  [/рюкзак/i, 'backpack'],
  [/сундук|хранен|склад/i, 'storage'],
  [/еда|ферм|готовк/i, 'farmers delight'],
  [/мебел|декор|интерьер/i, 'furniture'],
  [/строит|блок/i, 'building'],
  [/биом|генерац|природ/i, 'biomes'],
  [/деревн|жител/i, 'villagers'],
  [/животн|моб|существ/i, 'mobs'],
  [/дракон/i, 'dragons'],
  [/космос|планет/i, 'space'],
  [/машин|самолет|транспорт/i, 'aircraft'],
  [/поезд/i, 'create'],
  [/звук|атмосфер/i, 'sound'],
  [/анимац/i, 'animations'],
  [/шейдер/i, 'complementary'],
  [/текстур|ванил/i, 'faithful'],
  [/хоррор|страшн|зомби/i, 'horror'],
];

const STOP_WORDS = new Set([
  'для', 'мне', 'мой', 'моя', 'мои', 'чтобы', 'или', 'как', 'так', 'вот', 'еще',
  'ещё', 'подбери', 'найди', 'хочу', 'нужны', 'нужен', 'моды', 'мод', 'паки',
  'ресурспаки', 'ресурспак', 'шейдеры', 'шейдер', 'текстуры', 'майнкрафт',
  'minecraft', 'mods', 'mod', 'pack', 'packs', 'resourcepack', 'resourcepacks',
  'shader', 'shaders', 'please', 'find', 'recommend', 'with', 'and', 'the',
  'for', 'that', 'make', 'more', 'less', 'very', 'good', 'best', 'top',
  'мені', 'щоб', 'або', 'підбери', 'знайди', 'моди', 'шейдери', 'текстури',
  'игры', 'игру', 'играть', 'крутые', 'лучшие', 'нормальные', 'хорошие',
]);

export function toCatalogKind(kind: InstanceContentKind): CatalogKind {
  if (kind === 'resourcepacks') return 'resourcepack';
  if (kind === 'shaderpacks') return 'shader';
  return 'mod';
}

function defaultQueriesForKind(kind: InstanceContentKind): string[] {
  if (kind === 'resourcepacks') {
    return ['faithful 32x', 'fresh animations', 'stay true', 'bare bones', 'default dark mode'];
  }
  if (kind === 'shaderpacks') {
    return ['complementary reimagined', 'complementary unbound', 'bsl', 'makeup ultra fast', 'sildurs'];
  }
  return ['sodium', 'lithium', 'jei', 'waystones', 'farmers delight', 'sophisticated backpacks'];
}

export function extractExclusionTerms(texts: readonly string[]): string[] {
  const excluded: string[] = [];
  const patterns = [
    /(?:без|убери|исключи|не\s+надо|не\s+хочу|кроме|прибери|крім|without|exclude|remove|no)\s+([a-zA-Z0-9\u0400-\u04FF_-]{3,28})/gi,
  ];
  for (const text of texts) {
    for (const regex of patterns) {
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text)) !== null) {
        const term = match[1]?.trim().toLowerCase();
        if (term && !STOP_WORDS.has(term)) {
          excluded.push(term);
          for (const [ruPattern, enWord] of KEYWORD_TRANSLATIONS) {
            if (ruPattern.test(term)) excluded.push(enWord);
          }
        }
      }
    }
  }
  return [...new Set(excluded)];
}

export function buildCatalogSearchQueries(
  prompt: string,
  kind: InstanceContentKind,
  feedbackHistory: readonly string[] = []
): string[] {
  const combined = [prompt, ...feedbackHistory].join(' ').trim();
  const rules =
    kind === 'resourcepacks'
      ? RESOURCEPACK_INTENT_RULES
      : kind === 'shaderpacks'
        ? SHADER_INTENT_RULES
        : MOD_INTENT_RULES;
  const matchedRuleLists = rules
    .filter((rule) => rule.pattern.test(combined))
    .map((rule) => rule.queries);
  const matched: string[] = [];
  const maxRuleDepth = matchedRuleLists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let depth = 0; depth < maxRuleDepth; depth++) {
    for (const list of matchedRuleLists) {
      const q = list[depth];
      if (q && !matched.includes(q)) {
        matched.push(q);
      }
    }
  }

  for (const [ruPattern, enWord] of KEYWORD_TRANSLATIONS) {
    if (ruPattern.test(combined) && !matched.includes(enWord)) {
      matched.push(enWord);
    }
  }

  // Keep any direct Latin mod names typed by the user (e.g. "create", "iris", "cobblemon").
  const latinTokens = combined
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  if (latinTokens.length > 0) {
    const directPhrase = latinTokens.slice(0, 3).join(' ');
    if (directPhrase && !matched.includes(directPhrase)) {
      matched.unshift(directPhrase);
    }
  }

  const exclusions = new Set(extractExclusionTerms([prompt, ...feedbackHistory]));
  const filtered = matched.filter(
    (q) => ![...exclusions].some((ex) => q.toLowerCase().includes(ex))
  );

  if (filtered.length === 0) {
    return defaultQueriesForKind(kind);
  }

  return filtered.slice(0, 6);
}

function normalizeProjectKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function scoreVerifiedProject(
  project: CatalogProject,
  queries: readonly string[]
): number {
  const titleNorm = normalizeProjectKey(project.title);
  const slugNorm = normalizeProjectKey(project.slug);
  let matchScore = 0;
  for (let i = 0; i < queries.length; i++) {
    const qNorm = normalizeProjectKey(queries[i]);
    if (!qNorm) continue;
    const rankWeight = Math.max(1, 6 - i);
    if (titleNorm === qNorm || slugNorm === qNorm) {
      matchScore += 30 * rankWeight;
    } else if (titleNorm.includes(qNorm) || slugNorm.includes(qNorm)) {
      matchScore += 18 * rankWeight;
    } else if (project.description.toLowerCase().includes(queries[i].toLowerCase())) {
      matchScore += 6 * rankWeight;
    }
  }
  const downloadScore = Math.log10(Math.max(10, project.downloads)) * 12;
  const verifiedBonus =
    project.downloads >= 50_000
      ? 35
      : project.downloads >= 10_000
        ? 22
        : project.downloads >= 2_500
          ? 10
          : -25;
  return matchScore + downloadScore + verifiedBonus;
}

export async function searchMultiSourceCatalog(options: {
  queries: readonly string[];
  kind: InstanceContentKind;
  gameVersion: string;
  loader: string;
  installedItems: readonly InstanceContentItem[];
  excludedKeys?: Iterable<string>;
  feedbackTexts?: readonly string[];
  native?: NativeApp;
  signal?: AbortSignal;
}): Promise<{ projects: CatalogProject[]; sourcesQueried: CatalogSource[] }> {
  const catalogKind = toCatalogKind(options.kind);
  const loaderFilter =
    catalogKind === 'mod' && options.loader && options.loader !== 'Vanilla'
      ? options.loader
      : '';
  const installedKeys = new Set<string>();
  for (const item of options.installedItems) {
    installedKeys.add(normalizeProjectKey(item.displayName));
    installedKeys.add(normalizeProjectKey(item.fileName.replace(/\.(jar|zip)(\.disabled)?$/i, '')));
  }
  const excluded = new Set<string>(
    Array.from(options.excludedKeys ?? [], (k) => normalizeProjectKey(k))
  );
  const textExclusions = extractExclusionTerms(options.feedbackTexts ?? []);

  const sources: CatalogSource[] = ['modrinth', 'curseforge'];
  const activeQueries = options.queries.slice(0, 5);
  const successfulSources = new Set<CatalogSource>();
  const collected: CatalogProject[] = [];

  await Promise.allSettled(
    activeQueries.flatMap((query) =>
      sources.map(async (source) => {
        if (!options.native && source === 'curseforge') return;
        const res = await searchProjects(
          {
            source,
            kind: catalogKind,
            query,
            gameVersion: options.gameVersion,
            loader: loaderFilter,
            offset: 0,
            limit: 6,
          },
          options.native,
          options.signal
        );
        if (res.projects?.length) {
          successfulSources.add(source);
          collected.push(...res.projects);
        }
      })
    )
  );

  if (collected.length < 4) {
    await Promise.allSettled(
      sources.map(async (source) => {
        if (!options.native && source === 'curseforge') return;
        const res = await searchProjects(
          {
            source,
            kind: catalogKind,
            query: '',
            gameVersion: options.gameVersion,
            loader: loaderFilter,
            offset: 0,
            limit: 10,
          },
          options.native,
          options.signal
        );
        if (res.projects?.length) {
          successfulSources.add(source);
          collected.push(...res.projects);
        }
      })
    );
  }

  const seen = new Set<string>();
  const candidates: CatalogProject[] = [];
  for (const project of collected) {
    const titleKey = normalizeProjectKey(project.title);
    const slugKey = normalizeProjectKey(project.slug);
    const idKey = `${project.source}:${project.id}`;
    if (!titleKey || seen.has(titleKey) || seen.has(slugKey) || seen.has(idKey)) continue;
    if (installedKeys.has(titleKey) || installedKeys.has(slugKey)) continue;
    if (excluded.has(titleKey) || excluded.has(slugKey) || excluded.has(normalizeProjectKey(idKey))) continue;
    const hay = `${project.title} ${project.description} ${(project.categories ?? []).join(' ')}`.toLowerCase();
    if (textExclusions.some((term) => hay.includes(term))) continue;
    seen.add(titleKey);
    seen.add(slugKey);
    seen.add(idKey);
    candidates.push(project);
  }

  // Prefer verified projects (>= 1,500 downloads) and sort by verification + relevance score
  const verifiedOnly = candidates.filter((p) => p.downloads >= 1_500);
  const pool = verifiedOnly.length >= 3 ? verifiedOnly : candidates;
  pool.sort(
    (a, b) =>
      scoreVerifiedProject(b, activeQueries) -
      scoreVerifiedProject(a, activeQueries)
  );

  return {
    projects: pool.slice(0, 10),
    sourcesQueried: successfulSources.size > 0 ? [...successfulSources] : ['modrinth'],
  };
}

export function parseAiSelectedProjects(
  replyText: string,
  candidates: readonly CatalogProject[]
): CatalogProject[] {
  if (candidates.length === 0) return [];
  const chosen: CatalogProject[] = [];
  const chosenIds = new Set<string>();

  const indexRegex = /(?:\[#?(\d+)\]|(?:^|\s)#(\d+)\b)/g;
  let match: RegExpExecArray | null;
  while ((match = indexRegex.exec(replyText)) !== null) {
    const idx = Number.parseInt(match[1] ?? match[2] ?? '', 10) - 1;
    const candidate = candidates[idx];
    if (candidate && !chosenIds.has(candidate.id)) {
      chosenIds.add(candidate.id);
      chosen.push(candidate);
    }
  }

  const lowerReply = replyText.toLowerCase();
  for (const candidate of candidates) {
    if (chosenIds.has(candidate.id)) continue;
    const title = candidate.title.trim().toLowerCase();
    if (title.length >= 3 && lowerReply.includes(title)) {
      chosenIds.add(candidate.id);
      chosen.push(candidate);
    }
  }

  if (chosen.length >= 2) return chosen.slice(0, 8);
  for (const candidate of candidates) {
    if (chosen.length >= 6) break;
    if (!chosenIds.has(candidate.id)) {
      chosenIds.add(candidate.id);
      chosen.push(candidate);
    }
  }
  return chosen;
}

export function getHardwareModelCatalog(locale: Locale): {
  totalRamGb: number;
  gbUnit: string;
  recommendedId: AiModelId;
  models: HardwareModelOption[];
} {
  const totalRamGb = ai.status?.totalRamGb ?? 16;
  const recommendedId: AiModelId =
    ai.status?.recommendedId ??
    (totalRamGb >= 22 ? 'smart' : totalRamGb >= 14 ? 'balanced' : 'quick');
  const statusModels = ai.status?.models ?? [];
  const isInstalled = (id: AiModelId) =>
    statusModels.some((m) => m.id === id && m.installed);

  const isUk = locale === 'uk';
  const isRu = locale === 'ru';
  const gbUnit = isUk || isRu ? 'ГБ' : 'GB';
  const ramUnit = isUk ? 'ГБ ОЗП' : isRu ? 'ГБ ОЗУ' : 'GB RAM';

  const specs: {
    id: AiModelId;
    tierLabel: string;
    name: string;
    sizeNum: string;
    ramNum: string;
  }[] = [
    {
      id: 'quick',
      tierLabel: isUk ? 'Базова' : isRu ? 'Базовая' : 'Basic',
      name: 'Qwen3.5 2B',
      sizeNum: isUk || isRu ? '1,95' : '1.95',
      ramNum: '8',
    },
    {
      id: 'balanced',
      tierLabel: isUk || isRu ? 'Баланс' : 'Balanced',
      name: 'Qwen3-VL-4B Instruct',
      sizeNum: isUk || isRu ? '3,33' : '3.33',
      ramNum: '16',
    },
    {
      id: 'smart',
      tierLabel: isUk ? 'Розширена' : isRu ? 'Расширенная' : 'Advanced',
      name: 'Qwen3-VL-8B Instruct',
      sizeNum: isUk || isRu ? '6,19' : '6.19',
      ramNum: '16–32',
    },
  ];

  return {
    totalRamGb,
    gbUnit,
    recommendedId,
    models: specs.map((s) => ({
      id: s.id,
      tierLabel: s.tierLabel,
      name: s.name,
      sizeLabel: `${s.sizeNum} ${gbUnit}`,
      ramLabel: `${s.ramNum} ${ramUnit}`,
      installed: isInstalled(s.id),
      recommended: s.id === recommendedId,
    })),
  };
}

export function getInstalledLocalModelId(): AiModelId | null {
  const models = ai.status?.models ?? [];
  if (ai.selected && models.some((m) => m.id === ai.selected && m.installed)) {
    return ai.selected;
  }
  const rec = ai.status?.recommendedId;
  if (rec && models.some((m) => m.id === rec && m.installed)) {
    return rec;
  }
  const installed = models.find((m) => m.installed);
  return installed ? installed.id : null;
}

export async function ensureInstalledAiModel(): Promise<AiModelId | 'api' | null> {
  if (!ai.status) {
    await loadModels();
  }
  if (isExternalApiActive()) {
    return 'api';
  }
  return getInstalledLocalModelId();
}

export async function runLocalAiPrompt(
  messages: { role: 'user' | 'assistant'; content: string }[],
  uiLocale: Locale
): Promise<string> {
  const modelId = await ensureInstalledAiModel();
  if (!modelId) throw new Error('ai.modelNotInstalled');
  const reply = await invoke<LocalAiReply>('local_ai_chat', {
    id: modelId,
    messages,
    uiLocale,
  });
  return reply.text.trim();
}

function resolvePromptLanguage(text: string, locale: Locale): 'ru' | 'uk' | 'en' {
  const lower = text.toLowerCase();
  const hasCyrillic = /[\u0400-\u04FF]/.test(lower);
  if (hasCyrillic) {
    if (/[іїєґ]/.test(lower) || locale === 'uk') return 'uk';
    return 'ru';
  }
  if (locale === 'uk') return 'uk';
  if (locale === 'ru') return 'ru';
  return 'en';
}

export async function curateCatalogWithLocalAi(options: {
  prompt: string;
  feedbackHistory: readonly string[];
  kind: InstanceContentKind;
  instance: Instance;
  installedItems: readonly InstanceContentItem[];
  excludedKeys?: Iterable<string>;
  locale: Locale;
  native?: NativeApp;
  signal?: AbortSignal;
}): Promise<CuratedCatalogResponse> {
  const queries = buildCatalogSearchQueries(
    options.prompt,
    options.kind,
    options.feedbackHistory
  );
  const { projects: candidates, sourcesQueried } = await searchMultiSourceCatalog({
    queries,
    kind: options.kind,
    gameVersion: options.instance.version,
    loader: options.instance.loader,
    installedItems: options.installedItems,
    excludedKeys: options.excludedKeys,
    feedbackTexts: [options.prompt, ...options.feedbackHistory],
    native: options.native,
    signal: options.signal,
  });

  if (candidates.length === 0) {
    return {
      explanation: '',
      projects: [],
      sourcesQueried,
    };
  }

  const lang = resolvePromptLanguage(
    [options.prompt, ...options.feedbackHistory].join(' '),
    options.locale
  );
  const catalogBlock = candidates
    .map(
      (p, i) =>
        `[#${i + 1}] ${p.title} (${p.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}, ${p.downloads.toLocaleString()} DL) — ${p.description.slice(0, 150)}`
    )
    .join('\n');
  const installedList = options.installedItems
    .slice(0, 12)
    .map((item) => item.displayName)
    .join(', ');

  let userMessage: string;
  if (lang === 'ru') {
    const feedbackBlock =
      options.feedbackHistory.length > 0
        ? `\nУточнения и замечания игрока (обязательно учти их):\n- ${options.feedbackHistory.join('\n- ')}`
        : '';
    userMessage = `Подбери лучшие проверенные проекты для Minecraft ${options.instance.version} (${options.instance.loader}) из списка Modrinth и CurseForge ниже.
Запрос игрока: «${options.prompt}»${feedbackBlock}
Уже установлено: ${installedList || 'нет'}

Проверенные кандидаты из каталога:
${catalogBlock}

Требования к ответу:
1. Отвечай СТРОГО на русском языке (переведи суть каждого выбранного мода/пака на русский, сохранив оригинальное название).
2. Выбери от 3 до 6 лучших проектов из списка выше, укажи их номер [#1], [#2] и жирный заголовок. Пиши живо и по-разному под запрос игрока: объясни, как именно эти проекты раскроются вместе в игре, вместо сухих шаблонных описаний.
3. Используй только проекты из списка выше.`;
  } else if (lang === 'uk') {
    const feedbackBlock =
      options.feedbackHistory.length > 0
        ? `\nУточнення та зауваження гравця (обов'язково врахуй їх):\n- ${options.feedbackHistory.join('\n- ')}`
        : '';
    userMessage = `Підбери найкращі перевірені проєкти для Minecraft ${options.instance.version} (${options.instance.loader}) зі списку Modrinth і CurseForge нижче.
Запит гравця: «${options.prompt}»${feedbackBlock}
Вже встановлено: ${installedList || 'немає'}

Перевірені кандидати з каталогу:
${catalogBlock}

Вимоги до відповіді:
1. Відповідай СТРОГО українською мовою (переклади суть кожного вибраного проєкту українською, зберігши оригінальну назву).
2. Обери від 3 до 6 найкращих проєктів зі списку вище, вкажи їхній номер [#1], [#2] і жирний заголовок. Пиши живо й нешаблонно: поясни, як саме ці проєкти поєднаються в грі під ідею гравця.
3. Використовуй лише проєкти зі списку вище.`;
  } else {
    const feedbackBlock =
      options.feedbackHistory.length > 0
        ? `\nPlayer refinement feedback:\n- ${options.feedbackHistory.join('\n- ')}`
        : '';
    userMessage = `Curate the best verified projects for Minecraft ${options.instance.version} (${options.instance.loader}) from the Modrinth & CurseForge candidates below.
Player request: "${options.prompt}"${feedbackBlock}
Already installed: ${installedList || 'none'}

Verified catalog candidates:
${catalogBlock}

Instructions:
1. Pick 3 to 6 best matching items from the list above, reference each with [#1], [#2] and bold title, and explain in a fresh, natural way how they play together for the player's idea rather than repeating generic blurbs.
2. Only pick items from the list above.`;
  }

  const explanation = await runLocalAiPrompt(
    [{ role: 'user', content: userMessage }],
    lang
  );

  const selectedProjects = parseAiSelectedProjects(explanation, candidates);
  return {
    explanation,
    projects: selectedProjects,
    sourcesQueried,
  };
}

export function extractConsoleDiagnosticContext(
  entries: readonly GameConsoleEntry[],
  options: {
    title?: string;
    launchError?: string;
    exitCode?: number | null;
    phase?: string;
  }
): string {
  const parts: string[] = [];
  if (options.title) parts.push(`Instance: ${options.title}`);
  if (options.phase) parts.push(`State: ${options.phase}`);
  if (options.exitCode !== null && options.exitCode !== undefined) {
    parts.push(`Exit code: ${options.exitCode}`);
  }
  if (options.launchError?.trim()) {
    parts.push(`Launcher error: ${options.launchError.trim()}`);
  }

  const errorPattern =
    /exception|error|caused by:|mixin|crash|fatal|failed|conflict|outofmemory|glfw|opengl|shader|unsupportedclassversion|nosuchmethod|classnotfound/i;
  const importantIndexes = new Set<number>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (
      entry.level === 'error' ||
      entry.level === 'warn' ||
      errorPattern.test(entry.text)
    ) {
      for (let j = Math.max(0, i - 1); j <= Math.min(entries.length - 1, i + 3); j++) {
        importantIndexes.add(j);
      }
    }
  }

  const selectedIndices = [...importantIndexes].sort((a, b) => a - b).slice(-28);
  const chosenEntries =
    selectedIndices.length > 0
      ? selectedIndices.map((idx) => entries[idx])
      : entries.slice(-20);

  if (chosenEntries.length > 0) {
    const lines = chosenEntries
      .map((e) => `[${e.level.toUpperCase()}] ${e.text.slice(0, 260)}`)
      .join('\n');
    parts.push(`Console log excerpt:\n${lines.slice(-2200)}`);
  }

  return parts.join('\n').slice(0, 2600);
}

export async function diagnoseConsoleWithLocalAi(options: {
  entries: readonly GameConsoleEntry[];
  title?: string;
  launchError?: string;
  exitCode?: number | null;
  phase?: string;
  followUpQuestion?: string;
  previousAnalysis?: string;
  locale: Locale;
}): Promise<string> {
  const context = extractConsoleDiagnosticContext(options.entries, options);
  const lang = resolvePromptLanguage(options.followUpQuestion ?? '', options.locale);
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];

  const initialPrompt =
    lang === 'ru'
      ? `Проанализируй этот лог консоли Minecraft и объясни строго на русском языке:
1. **Причина ошибки**: Что именно вызвало сбой, ошибку или предупреждение (укажи конкретный мод, версию/флаг Java, драйвер OpenGL, шейдер или нехватку памяти).
2. **Как исправить**: Чёткие шаги, что нужно сделать игроку в лаунчере для исправления.

${context}`
      : lang === 'uk'
        ? `Проаналізуй цей лог консолі Minecraft і поясни строго українською мовою:
1. **Причина помилки**: Що саме викликало збій, помилку чи попередження (вкажи конкретний мод, версію/прапорець Java, драйвер OpenGL, шейдер або нестачу пам'яті).
2. **Як виправити**: Чіткі кроки, що потрібно зробити гравцеві в лаунчері для виправлення.

${context}`
        : `Analyze this Minecraft game console / launch log and explain in English:
1. **Root Cause**: What exactly caused the error, warning, or crash (specific mod, Java version/flag, OpenGL/GPU driver, shader, or memory issue).
2. **How to Fix**: Clear step-by-step actions the player should take in the launcher to fix it.

${context}`;

  if (options.previousAnalysis && options.followUpQuestion?.trim()) {
    messages.push({ role: 'user', content: initialPrompt });
    messages.push({ role: 'assistant', content: options.previousAnalysis });
    messages.push({
      role: 'user',
      content: options.followUpQuestion.trim(),
    });
  } else if (options.followUpQuestion?.trim()) {
    messages.push({
      role: 'user',
      content: `${initialPrompt}\n\nВопрос игрока: ${options.followUpQuestion.trim()}`,
    });
  } else {
    messages.push({ role: 'user', content: initialPrompt });
  }

  return runLocalAiPrompt(messages, lang);
}

export function aiCuratorText(locale: Locale, kind: InstanceContentKind) {
  const isRu = locale === 'ru';
  const isUk = locale === 'uk';
  const kindWord = isRu
    ? kind === 'resourcepacks'
      ? 'ресурспаков'
      : kind === 'shaderpacks'
        ? 'шейдеров'
        : 'модов'
    : isUk
      ? kind === 'resourcepacks'
        ? 'ресурспаків'
        : kind === 'shaderpacks'
          ? 'шейдерів'
          : 'модів'
      : kind === 'resourcepacks'
        ? 'resource packs'
        : kind === 'shaderpacks'
          ? 'shaders'
          : 'mods';

  if (isRu) {
    return {
      buttonLabel: `AI-подбор ${kindWord}`,
      title: `AI-подбор ${kindWord} (Modrinth & CurseForge)`,
      subtitle:
        'Локальная модель подбирает только проверенные популярные проекты под вашу версию без автоскачивания — вы сами решаете, что установить',
      placeholder:
        kind === 'resourcepacks'
          ? 'Опишите, какие текстуры нужны (например: реалистичное средневековье, тёмный интерфейс, больше FPS)...'
          : kind === 'shaderpacks'
            ? 'Опишите, какие шейдеры нужны (например: красивые тени для слабого ПК, реалистичная вода, ванильный стиль)...'
            : 'Опишите, какие моды нужны (например: максимальный FPS, магия и боссы для игры с другом, механизмы)...',
      findBtn: 'Подобрать',
      searching: 'Поиск проверенных проектов на Modrinth и CurseForge и анализ локальной AI-моделью...',
      refinePlaceholder:
        'Что не понравилось или что изменить? (например: слишком тяжёлые, убери магию, хочу больше автоматизации)...',
      refineBtn: 'Переподобрать',
      installBtn: 'Установить',
      installingBtn: 'Установка...',
      installedBadge: 'Установлено',
      detailsBtn: 'Подробнее',
      hideDetailsBtn: 'Свернуть',
      dismissTip: 'Скрыть из подборки',
      openWeb: 'Открыть страницу',
      noResults:
        'По этому запросу не найдено совместимых проектов. Попробуйте уточнить описание.',
      needModel:
        'Выберите и скачайте локальную AI-модель (лаунчер определил оптимальный вариант под ваше железо):',
      hwRecommendedBadge: 'Рекомендуется для вашего ПК',
      downloadBtn: 'Загрузить',
      installingModel: 'Загрузка локальной AI-модели...',
      presets:
        kind === 'resourcepacks'
          ? [
              'Улучшенная ванилла и анимации мобов',
              'Максимальный FPS и чистый PvP',
              'Средневековье и RPG атмосфера',
              'Тёмный минималистичный интерфейс',
            ]
          : kind === 'shaderpacks'
            ? [
                'Красивые шейдеры для слабого ПК (высокий FPS)',
                'Кинематографичный реализм, вода и облака',
                'Мягкий ванильный стиль (Reimagined)',
                'Мрачная хоррор-атмосфера с туманом',
              ]
            : [
                'Максимальная оптимизация и высокий FPS',
                'Приключения, данжи и боссы для игры с другом',
                'Удобный интерфейс, миникарта, рюкзаки и рецепты',
                'Механизмы, автоматизация и техника (Create)',
              ],
    };
  }

  if (isUk) {
    return {
      buttonLabel: `AI-підбір ${kindWord}`,
      title: `AI-підбір ${kindWord} (Modrinth & CurseForge)`,
      subtitle:
        'Локальна модель підбирає лише перевірені популярні проєкти під вашу версію без автозавантаження — ви самі обираєте, що встановити',
      placeholder:
        kind === 'resourcepacks'
          ? 'Опишіть, які текстури потрібні (наприклад: середньовіччя, темний інтерфейс, більше FPS)...'
          : kind === 'shaderpacks'
            ? 'Опишіть, які шейдери потрібні (наприклад: гарні тіні для слабкого ПК, реалістична вода, ванільний стиль)...'
            : 'Опишіть, які моди потрібні (наприклад: максимальний FPS, магія та боси для гри з другом, механізми)...',
      findBtn: 'Підібрати',
      searching: 'Пошук перевірених проєктів на Modrinth і CurseForge та аналіз локальною AI-моделлю...',
      refinePlaceholder:
        'Що не сподобалося або що змінити? (наприклад: занадто важкі, прибери магію, хочу більше техніки)...',
      refineBtn: 'Перепідібрати',
      installBtn: 'Встановити',
      installingBtn: 'Встановлення...',
      installedBadge: 'Встановлено',
      detailsBtn: 'Детальніше',
      hideDetailsBtn: 'Згорнути',
      dismissTip: 'Приховати з добірки',
      openWeb: 'Відкрити сторінку',
      noResults:
        'За цим запитом не знайдено сумісних проєктів. Спробуйте уточнити опис.',
      needModel:
        'Оберіть та завантажте локальну AI-модель (лаунчер визначив оптимальний варіант під ваше залізо):',
      hwRecommendedBadge: 'Рекомендовано для вашого ПК',
      downloadBtn: 'Завантажити',
      installingModel: 'Завантаження локальної AI-моделі...',
      presets:
        kind === 'resourcepacks'
          ? [
              'Покращена ванілла та анімації мобів',
              'Максимальний FPS і чистий PvP',
              'Середньовіччя та RPG атмосфера',
              'Темний мінімалістичний інтерфейс',
            ]
          : kind === 'shaderpacks'
            ? [
                'Гарні шейдери для слабкого ПК (високий FPS)',
                'Кінематографічний реалізм, вода та хмари',
                'М’який ванільний стиль (Reimagined)',
                'Похмура хорор-атмосфера з туманом',
              ]
            : [
                'Максимальна оптимізація та високий FPS',
                'Пригоди, данжі та боси для гри з другом',
                'Зручний інтерфейс, мінікарта, рюкзаки та рецепти',
                'Механізми, автоматизація та техніка (Create)',
              ],
    };
  }

  return {
    buttonLabel: `AI ${kindWord} picker`,
    title: `AI ${kindWord} curator (Modrinth & CurseForge)`,
    subtitle:
      'Your local AI searches and verifies reputable projects without auto-downloading — review them and install only what you like',
    placeholder: `Describe what ${kindWord} you need (e.g. high FPS optimization, coop RPG bosses, lightweight shaders)...`,
    findBtn: 'Curate',
    searching: 'Searching verified Modrinth & CurseForge projects and analyzing with local AI...',
    refinePlaceholder:
      'Not quite right? Tell AI what you disliked or want changed (e.g. too heavy, no magic, more tech)...',
    refineBtn: 'Refine selection',
    installBtn: 'Install',
    installingBtn: 'Installing...',
    installedBadge: 'Installed',
    detailsBtn: 'Details',
    hideDetailsBtn: 'Hide details',
    dismissTip: 'Dismiss from list',
    openWeb: 'Open page',
    noResults: 'No compatible projects matched your request. Try a different description.',
    needModel: 'Choose and download a local AI model (recommended based on your hardware):',
    hwRecommendedBadge: 'Recommended for your PC',
    downloadBtn: 'Download',
    installingModel: 'Downloading local AI model...',
    presets:
      kind === 'resourcepacks'
        ? [
            'Enhanced vanilla & fresh mob animations',
            'Maximum FPS & clean PvP textures',
            'Medieval & fantasy RPG atmosphere',
            'Dark minimalist GUI & containers',
          ]
        : kind === 'shaderpacks'
          ? [
              'High-FPS shaders for low-end PCs',
              'Cinematic realism, water & volumetric clouds',
              'Soft vanilla-plus style (Reimagined)',
              'Dark atmospheric fog & horror mood',
            ]
          : [
              'Maximum FPS & performance optimization',
              'Co-op dungeons, bosses & RPG adventure',
              'QoL HUD, minimap, backpacks & recipes',
              'Tech, machines & automation (Create)',
            ],
  };
}

export function aiConsoleText(locale: Locale) {
  if (locale === 'ru') {
    return {
      buttonLabel: 'AI-разбор ошибок',
      title: 'AI-диагностика консоли и ошибок',
      subtitle:
        'Локальная модель анализирует стек-трейсы, коды выхода, ошибки Java, шейдеров, OpenGL и модов и объясняет причину и решение',
      analyzeBtn: 'Проверить лог',
      reanalyzeBtn: 'Обновить разбор',
      analyzing: 'Локальная AI-модель анализирует логи консоли...',
      askPlaceholder: 'Уточнить у AI по этой ошибке или логу...',
      askBtn: 'Спросить',
      needModel:
        'Выберите и скачайте локальную AI-модель (определено по вашему железу):',
      hwRecommendedBadge: 'Рекомендуется для вашего ПК',
      downloadBtn: 'Загрузить',
      installingModel: 'Загрузка локальной AI-модели...',
      emptyLog: 'В консоли пока нет ошибок или записей для анализа.',
    };
  }
  if (locale === 'uk') {
    return {
      buttonLabel: 'AI-розбір помилок',
      title: 'AI-діагностика консолі та помилок',
      subtitle:
        'Локальна модель аналізує стек-трейси, коди виходу, помилки Java, шейдерів, OpenGL і модів та пояснює причину й рішення',
      analyzeBtn: 'Перевірити лог',
      reanalyzeBtn: 'Оновити розбір',
      analyzing: 'Локальна AI-модель аналізує логи консолі...',
      askPlaceholder: 'Уточнити в AI щодо цієї помилки або логу...',
      askBtn: 'Запитати',
      needModel:
        'Оберіть та завантажте локальну AI-модель (визначено за вашим залізом):',
      hwRecommendedBadge: 'Рекомендовано для вашого ПК',
      downloadBtn: 'Завантажити',
      installingModel: 'Завантаження локальної AI-моделі...',
      emptyLog: 'У консолі поки немає помилок або записів для аналізу.',
    };
  }
  return {
    buttonLabel: 'AI Error Diagnosis',
    title: 'AI Console & Error Diagnostics',
    subtitle:
      'Local AI analyzes stack traces, exit codes, Java, OpenGL, shader, and mod runtime errors to explain the root cause and fix',
    analyzeBtn: 'Analyze log',
    reanalyzeBtn: 'Re-analyze',
    analyzing: 'Local AI model is analyzing console logs...',
    askPlaceholder: 'Ask a follow-up question about this error...',
    askBtn: 'Ask AI',
    needModel: 'Choose and download a local AI model (recommended for your hardware):',
    hwRecommendedBadge: 'Recommended for your PC',
    downloadBtn: 'Download',
    installingModel: 'Downloading local AI model...',
    emptyLog: 'No console output or error entries available to analyze yet.',
  };
}
