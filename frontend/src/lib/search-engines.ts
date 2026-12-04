export const searchEngines = {
  duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/' },
  google: { label: 'Google', url: 'https://www.google.com/search' },
  bing: { label: 'Bing', url: 'https://www.bing.com/search' },
  brave: { label: 'Brave Search', url: 'https://search.brave.com/search' },
  ecosia: { label: 'Ecosia', url: 'https://www.ecosia.org/search' },
  qwant: { label: 'Qwant', url: 'https://www.qwant.com/' },
} as const;

export type SearchEngine = keyof typeof searchEngines;
export const searchEngineOptions = Object.entries(searchEngines).map(([value, { label }]) => ({ value, label }));

export function normalizeSearchEngine(value: unknown): SearchEngine {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(searchEngines, value) ? value as SearchEngine : 'duckduckgo';
}
