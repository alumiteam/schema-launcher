import type { BlockIconId } from './block-icons';
import type { Locale } from './i18n';

export const MOJANG_CONTENT_ORIGIN = 'https://launchercontent.mojang.com';
export const MOJANG_NEWS_URL = `${MOJANG_CONTENT_ORIGIN}/v2/news.json`;
export const MOJANG_JAVA_PATCHES_URL = `${MOJANG_CONTENT_ORIGIN}/v2/javaPatchNotes.json`;
const NEWS_CACHE_KEY = 'schema-launcher-mojang-news-v1';
const NEWS_CACHE_TTL = 10 * 60 * 1000;
const NEWS_REFRESH_COOLDOWN = 60 * 1000;

export type NewsCategory = 'all' | 'minecraft' | 'patches';

export interface MojangNewsItem {
  id: string;
  kind: 'article' | 'patch';
  title: string;
  summary: string;
  category: string;
  date: string;
  imageUrl: string;
  readMoreUrl: string;
  version?: string;
  patchType?: 'release' | 'snapshot';
  blockIcon: BlockIconId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveMojangImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const resolved = new URL(trimmed, MOJANG_CONTENT_ORIGIN);
    if (
      resolved.protocol !== 'https:' ||
      resolved.username ||
      resolved.password ||
      resolved.hostname !== 'launchercontent.mojang.com'
    ) {
      return '';
    }
    return resolved.href;
  } catch {
    return '';
  }
}

export function resolveMojangArticleUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const resolved = new URL(trimmed);
    if (
      resolved.protocol !== 'https:' ||
      resolved.username ||
      resolved.password
    ) {
      return '';
    }
    return resolved.href;
  } catch {
    return '';
  }
}

export function stripHtmlToSummary(html: unknown, maxLength = 220): string {
  if (typeof html !== 'string' || !html.trim()) return '';
  const plain = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|h[1-6]|li|div|br)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}

export function parseMojangNewsFeed(
  newsRaw: unknown,
  patchesRaw?: unknown
): MojangNewsItem[] {
  const items: MojangNewsItem[] = [];
  const seen = new Set<string>();

  if (isRecord(newsRaw) && Array.isArray(newsRaw.entries)) {
    for (const entry of newsRaw.entries) {
      if (!isRecord(entry) || typeof entry.title !== 'string') continue;
      const title = entry.title.trim();
      if (!title) continue;
      const id =
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `article:${title}:${String(entry.date ?? '')}`;
      if (seen.has(id)) continue;
      const newsPageImage = isRecord(entry.newsPageImage)
        ? entry.newsPageImage.url
        : '';
      const playPageImage = isRecord(entry.playPageImage)
        ? entry.playPageImage.url
        : '';
      const imageUrl =
        resolveMojangImageUrl(newsPageImage) ||
        resolveMojangImageUrl(playPageImage);
      const readMoreUrl =
        resolveMojangArticleUrl(entry.readMoreLink) ||
        'https://www.minecraft.net/en-us/articles';
      const category =
        typeof entry.category === 'string' && entry.category.trim()
          ? entry.category.trim()
          : 'Minecraft';
      const summary =
        typeof entry.text === 'string' && entry.text.trim()
          ? entry.text.trim()
          : stripHtmlToSummary(entry.articleBody);
      const date = typeof entry.date === 'string' ? entry.date.trim() : '';
      const isJava =
        /java/i.test(category) ||
        (Array.isArray(entry.newsType) &&
          entry.newsType.some(
            (tag) => typeof tag === 'string' && /java/i.test(tag)
          ));
      seen.add(id);
      items.push({
        id,
        kind: 'article',
        title,
        summary,
        category,
        date,
        imageUrl,
        readMoreUrl,
        blockIcon: isJava ? 'grass' : 'craft',
      });
      if (items.length >= 18) break;
    }
  }

  if (isRecord(patchesRaw) && Array.isArray(patchesRaw.entries)) {
    let patchCount = 0;
    for (const entry of patchesRaw.entries) {
      if (!isRecord(entry) || typeof entry.title !== 'string') continue;
      const title = entry.title.trim();
      const version =
        typeof entry.version === 'string' ? entry.version.trim() : '';
      if (!title || !version) continue;
      const id =
        typeof entry.id === 'string' && entry.id.trim()
          ? `patch:${entry.id.trim()}`
          : `patch:${version}`;
      if (seen.has(id)) continue;
      const imageObj = isRecord(entry.image) ? entry.image.url : '';
      const imageUrl = resolveMojangImageUrl(imageObj);
      const patchType: 'release' | 'snapshot' =
        entry.type === 'release' ? 'release' : 'snapshot';
      const summary = stripHtmlToSummary(entry.body, 200);
      const date = typeof entry.date === 'string' ? entry.date.trim() : '';
      seen.add(id);
      items.push({
        id,
        kind: 'patch',
        title,
        summary,
        category:
          patchType === 'release'
            ? 'Minecraft: Java Edition'
            : 'Minecraft Java Snapshot',
        date,
        imageUrl,
        readMoreUrl:
          'https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs',
        version,
        patchType,
        blockIcon: patchType === 'release' ? 'diamond' : 'experiment',
      });
      patchCount++;
      if (patchCount >= 12) break;
    }
  }

  return items.sort((a, b) => {
    const timeA = Date.parse(a.date);
    const timeB = Date.parse(b.date);
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeB - timeA;
    }
    return 0;
  });
}

let memoryCache: { items: MojangNewsItem[]; savedAt: number } | null = null;
let inFlightFeed: Promise<MojangNewsItem[]> | null = null;

function readStorageCache(): { items: MojangNewsItem[]; savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(NEWS_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      typeof parsed.savedAt === 'number' &&
      Array.isArray(parsed.items) &&
      parsed.items.length > 0
    ) {
      return {
        items: parsed.items as MojangNewsItem[],
        savedAt: parsed.savedAt,
      };
    }
  } catch {
    /* Ignore storage access errors. */
  }
  return null;
}

export function peekMojangNewsCache(): MojangNewsItem[] {
  if (memoryCache) return memoryCache.items;
  const stored = readStorageCache();
  if (stored) {
    memoryCache = stored;
    return stored.items;
  }
  return [];
}

export async function fetchMojangNewsFeed(
  force = false,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MojangNewsItem[]> {
  if (!memoryCache) {
    memoryCache = readStorageCache();
  }
  const age = memoryCache ? Date.now() - memoryCache.savedAt : Infinity;
  if (memoryCache && (age < NEWS_REFRESH_COOLDOWN || (!force && age < NEWS_CACHE_TTL))) {
    return memoryCache.items;
  }
  if (inFlightFeed && !signal) {
    return inFlightFeed;
  }

  const run = async (): Promise<MojangNewsItem[]> => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, 15000);
    try {
      const [newsRes, patchesRes] = await Promise.allSettled([
        fetcher(MOJANG_NEWS_URL, { signal: controller.signal }),
        fetcher(MOJANG_JAVA_PATCHES_URL, { signal: controller.signal }),
      ]);

      const newsJson =
        newsRes.status === 'fulfilled' && newsRes.value.ok
          ? ((await newsRes.value.json()) as unknown)
          : null;
      const patchesJson =
        patchesRes.status === 'fulfilled' && patchesRes.value.ok
          ? ((await patchesRes.value.json()) as unknown)
          : null;

      const items = parseMojangNewsFeed(newsJson, patchesJson);
      if (!items.length) throw new Error('news.unavailable');

      const savedAt = Date.now();
      memoryCache = { items, savedAt };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            NEWS_CACHE_KEY,
            JSON.stringify({ savedAt, items })
          );
        } catch {
          /* Ignore quota errors. */
        }
      }
      return items;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  };

  if (signal) return run();
  inFlightFeed = run().finally(() => {
    inFlightFeed = null;
  });
  return inFlightFeed;
}

export function filterMojangNews(
  items: readonly MojangNewsItem[],
  category: NewsCategory,
  query = ''
): MojangNewsItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category === 'minecraft' && item.kind !== 'article') return false;
    if (category === 'patches' && item.kind !== 'patch') return false;
    if (!normalizedQuery) return true;
    const haystack = [
      item.title,
      item.summary,
      item.category,
      item.version ?? '',
      item.date,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

const dateFormats = new Map<Locale, Intl.DateTimeFormat>();

export function formatNewsDate(isoDate: string, locale: Locale): string {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return isoDate;
  try {
    let format = dateFormats.get(locale);
    if (!format) {
      format = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' });
      dateFormats.set(locale, format);
    }
    return format.format(parsed);
  } catch {
    return new Date(parsed).toISOString().slice(0, 10);
  }
}
