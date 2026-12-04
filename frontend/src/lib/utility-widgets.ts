export interface WidgetLink {
  id: string;
  label: string;
  url: string;
}
export interface WidgetTimer {
  minutes: number;
  remaining: number;
  endsAt: number | null;
}
export interface WidgetImageData {
  url: string;
  fit: 'contain' | 'cover';
  caption: string;
  linkUrl?: string;
}
export interface WidgetBrowserData {
  url: string;
  homeUrl: string;
}
export interface CustomWidgetDef {
  id: string;
  title: string;
  type: 'note' | 'embed' | 'image' | 'schema' | 'html';
  content: string;
  fit?: 'contain' | 'cover';
}
export interface UtilityWidgetData {
  timer: WidgetTimer;
  tasks?: { id: string; text: string; done: boolean }[];
  links: WidgetLink[];
  image?: WidgetImageData;
  browser?: WidgetBrowserData;
  customWidgets?: CustomWidgetDef[];
}

export function defaultWidgetImage(): WidgetImageData {
  return {
    url: '',
    fit: 'cover',
    caption: '',
    linkUrl: '',
  };
}

export function defaultWidgetBrowser(): WidgetBrowserData {
  return {
    url: 'https://ru.minecraft.wiki',
    homeUrl: 'https://ru.minecraft.wiki',
  };
}

export function normalizeWidgetImage(value: unknown): WidgetImageData {
  const source =
    value && typeof value === 'object'
      ? (value as Partial<WidgetImageData>)
      : {};
  const rawUrl = typeof source.url === 'string' ? source.url.trim() : '';
  let url = '';
  if (
    rawUrl.startsWith('data:image/') ||
    rawUrl.startsWith('/') ||
    rawUrl.startsWith('file:///')
  ) {
    url = rawUrl;
  } else if (rawUrl) {
    url = widgetLinkURL(rawUrl) ?? '';
  }
  const fit = source.fit === 'contain' ? 'contain' : 'cover';
  const caption =
    typeof source.caption === 'string'
      ? source.caption.trim().slice(0, 120)
      : '';
  const linkUrl =
    typeof source.linkUrl === 'string'
      ? (widgetLinkURL(source.linkUrl) ?? '')
      : '';
  return { url, fit, caption, linkUrl };
}

export function normalizeWidgetBrowser(value: unknown): WidgetBrowserData {
  const source =
    value && typeof value === 'object'
      ? (value as Partial<WidgetBrowserData>)
      : {};
  let rawUrl =
    typeof source.url === 'string' ? widgetLinkURL(source.url) : null;
  if (
    !rawUrl ||
    rawUrl === 'https://modrinth.com' ||
    rawUrl === 'https://modrinth.com/'
  ) {
    rawUrl = 'https://ru.minecraft.wiki';
  }
  const url = rawUrl;
  const homeUrl =
    (typeof source.homeUrl === 'string'
      ? widgetLinkURL(source.homeUrl)
      : null) ?? url;
  return { url, homeUrl };
}

export const MAX_CUSTOM_WIDGETS = 24;

export function normalizeCustomWidgets(value: unknown): CustomWidgetDef[] {
  if (!Array.isArray(value)) return [];
  const result: CustomWidgetDef[] = [];
  const seen = new Set<string>();
  for (const item of value.slice(0, MAX_CUSTOM_WIDGETS)) {
    if (!item || typeof item !== 'object') continue;
    const id =
      typeof item.id === 'string' && /^[\w-]{1,80}$/.test(item.id)
        ? item.id
        : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title =
      typeof item.title === 'string' && item.title.trim()
        ? item.title.trim().slice(0, 60)
        : 'Widget';
    const type = ['note', 'embed', 'image', 'schema', 'html'].includes(item.type)
      ? item.type
      : 'note';
    let content =
      typeof item.content === 'string'
        ? type === 'schema' || type === 'html'
          ? item.content.slice(0, 500000)
          : item.content.trim().slice(0, 4096)
        : '';
    if (type === 'embed' && content && !widgetLinkURL(content)) {
      content = 'https://' + content.replace(/^[a-z]+:\/\//i, '');
      if (!widgetLinkURL(content)) content = '';
    }
    const fit = item.fit === 'contain' ? 'contain' : 'cover';
    result.push({ id, title, type, content, fit });
  }
  return result;
}

export function getWidgetImage(data: UtilityWidgetData): WidgetImageData {
  return data.image ? normalizeWidgetImage(data.image) : defaultWidgetImage();
}

export function getWidgetBrowser(data: UtilityWidgetData): WidgetBrowserData {
  return data.browser
    ? normalizeWidgetBrowser(data.browser)
    : defaultWidgetBrowser();
}

export function getCustomWidgets(data: UtilityWidgetData): CustomWidgetDef[] {
  return data.customWidgets ? normalizeCustomWidgets(data.customWidgets) : [];
}

export function widgetLinkURL(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    return null;
  try {
    const url = new URL(value.trim());
    return ['https:', 'http:'].includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// Imported widgets may display web resources, but local files and launcher URLs are private.
export function customWidgetURL(value: string, image = false): string {
  if (image && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=]+$/i.test(value))
    return value;
  const href = widgetLinkURL(value);
  if (!href) return '';
  const host = new URL(href).hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') ||
      /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host)) return '';
  return href;
}

export function normalizeUtilityWidgets(value: unknown): UtilityWidgetData {
  const source =
    value && typeof value === 'object'
      ? (value as Partial<UtilityWidgetData>)
      : {};
  const timer = source.timer;
  const minutes =
    typeof timer?.minutes === 'number' &&
    Number.isInteger(timer.minutes) &&
    timer.minutes >= 1 &&
    timer.minutes <= 180
      ? timer.minutes
      : 25;
  const seen = new Set<string>();
  const validID = (id: unknown): id is string => {
    if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) || seen.has(id))
      return false;
    seen.add(id);
    return true;
  };
  const links: WidgetLink[] = [];
  for (const link of Array.isArray(source.links)
    ? source.links.slice(0, 12)
    : []) {
    const url = widgetLinkURL(link?.url);
    if (
      link &&
      url &&
      typeof link.label === 'string' &&
      link.label.trim() &&
      validID(link.id)
    )
      links.push({ id: link.id, label: link.label.trim().slice(0, 60), url });
  }
  const result: UtilityWidgetData = {
    timer: {
      minutes,
      remaining:
        typeof timer?.remaining === 'number' &&
        Number.isFinite(timer.remaining) &&
        timer.remaining >= 0 &&
        timer.remaining <= 10800
          ? Math.ceil(timer.remaining)
          : minutes * 60,
      endsAt:
        typeof timer?.endsAt === 'number' &&
        Number.isSafeInteger(timer.endsAt) &&
        timer.endsAt > 0 &&
        timer.endsAt <= Date.now() + 10800000
          ? timer.endsAt
          : null,
    },
    links,
  };
  if (Array.isArray(source.tasks)) {
    seen.clear();
    result.tasks = [];
    for (const task of source.tasks.slice(0, 50)) {
      if (typeof task?.text === 'string' && task.text.trim() && validID(task.id)) {
        result.tasks.push({
          id: task.id,
          text: task.text.trim().slice(0, 200),
          done: task.done === true,
        });
      }
    }
  }
  if (source.image !== undefined) {
    result.image = normalizeWidgetImage(source.image);
  }
  if (source.browser !== undefined) {
    result.browser = normalizeWidgetBrowser(source.browser);
  }
  if (source.customWidgets !== undefined) {
    result.customWidgets = normalizeCustomWidgets(source.customWidgets);
  }
  return result;
}

export function timerRemaining(timer: WidgetTimer, now: number): number {
  return timer.endsAt === null
    ? timer.remaining
    : Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}
