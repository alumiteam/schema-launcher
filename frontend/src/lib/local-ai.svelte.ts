import { Channel, invoke } from '@tauri-apps/api/core';

type ModelId = 'quick' | 'balanced' | 'smart';
type Model = { id: ModelId; name: string; bytes: number; installed: boolean };
export type AiApiPresetId =
  | 'openai'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'deepseek'
  | 'ollama'
  | 'custom';
export type AiApiStatus = {
  mode: 'local' | 'api';
  preset: AiApiPresetId;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyHint: string;
  ready: boolean;
};
export const AI_API_PRESETS: readonly {
  id: AiApiPresetId;
  label: string;
  baseUrl: string;
  model: string;
  requiresKey: boolean;
}[] = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', requiresKey: true },
  { id: 'gemini', label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', requiresKey: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', requiresKey: true },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', requiresKey: true },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', requiresKey: true },
  { id: 'ollama', label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', requiresKey: false },
  { id: 'custom', label: 'Custom', baseUrl: '', model: '', requiresKey: true },
];
type Status = {
  supported: boolean;
  engineBytes: number;
  totalRamGb?: number;
  recommendedId?: ModelId;
  models: Model[];
  api?: AiApiStatus;
};
type Progress = { bytes: number; total: number };
type Reply = {
  text: string;
  sources: { title: string; url: string }[];
  searchStatus: 'noResults' | 'searchFailed' | null;
};
type Message = { role: 'user' | 'assistant'; content: string; imageName?: string; reply?: Reply };
export type ChatSession = {
  id: string;
  title: string;
  modelId: ModelId;
  messages: Message[];
  updatedAt: number;
};

const PREFS_KEY = 'schema-local-ai-prefs';
const CHATS_KEY = 'schema-local-ai-chats';
const MAX_CHATS = 20;
const MAX_MESSAGES = 40;
const MODEL_IDS = new Set<ModelId>(['quick', 'balanced', 'smart']);

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isModelId(value: unknown): value is ModelId {
  return typeof value === 'string' && MODEL_IDS.has(value as ModelId);
}

function sanitizeMessage(raw: unknown): Message | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if ((item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') return null;
  const content = item.content.trim();
  if (!content) return null;
  let reply: Reply | undefined;
  if (item.role === 'assistant' && item.reply && typeof item.reply === 'object') {
    const r = item.reply as Record<string, unknown>;
    const sources = Array.isArray(r.sources)
      ? r.sources
        .filter((s): s is { title: string; url: string } =>
          !!s && typeof s === 'object'
          && typeof (s as Record<string, unknown>).title === 'string'
          && typeof (s as Record<string, unknown>).url === 'string'
          && ((s as Record<string, unknown>).url as string).startsWith('https://'))
        .slice(0, 6)
        .map(({ title, url }) => ({ title: title.slice(0, 140), url }))
      : [];
    const searchStatus = r.searchStatus === 'noResults' || r.searchStatus === 'searchFailed'
      ? r.searchStatus
      : null;
    reply = { text: typeof r.text === 'string' ? r.text : content, sources, searchStatus };
  }
  const imageName = item.role === 'user' && typeof item.imageName === 'string' ? item.imageName.slice(0, 200) : undefined;
  return { role: item.role, content, ...(reply && { reply }), ...(imageName && { imageName }) };
}

function readChats(): ChatSession[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(CHATS_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
      .map((entry) => {
        const messages = Array.isArray(entry.messages)
          ? entry.messages.map(sanitizeMessage).filter((m): m is Message => m !== null).slice(-MAX_MESSAGES)
          : [];
        if (typeof entry.id !== 'string' || !entry.id || !messages.length) return null;
        const modelId: ModelId = isModelId(entry.modelId) ? entry.modelId : 'balanced';
        const title = typeof entry.title === 'string' && entry.title.trim()
          ? entry.title.trim().slice(0, 80)
          : chatTitle(messages);
        const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
          ? entry.updatedAt
          : 0;
        return { id: entry.id, title, modelId, messages, updatedAt };
      })
      .filter((chat): chat is ChatSession => chat !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CHATS);
  } catch {
    return [];
  }
}

function readPrefs(): { saveHistory: boolean; selected: ModelId | ''; activeChatId: string } {
  const store = storage();
  if (!store) return { saveHistory: true, selected: '', activeChatId: '' };
  try {
    const raw = JSON.parse(store.getItem(PREFS_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { saveHistory: true, selected: '', activeChatId: '' };
    const obj = raw as Record<string, unknown>;
    return {
      saveHistory: obj.saveHistory !== false,
      selected: isModelId(obj.selected) ? obj.selected : '',
      activeChatId: typeof obj.activeChatId === 'string' ? obj.activeChatId : '',
    };
  } catch {
    return { saveHistory: true, selected: '', activeChatId: '' };
  }
}

function chatTitle(messages: Message[]) {
  const first = messages.find(m => m.role === 'user')?.content ?? messages[0]?.content ?? '';
  return first.replace(/\s+/g, ' ').trim().slice(0, 60);
}

function newChatId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const ai = $state({
  status: null as Status | null,
  selected: '' as ModelId | '',
  operation: '' as '' | 'checking' | 'download' | 'remove' | 'generate',
  workingModel: '' as ModelId | '',
  progress: null as Progress | null,
  messages: [] as Message[],
  chats: [] as ChatSession[],
  activeChatId: '',
  saveHistory: true,
  draft: '',
  error: '',
  searching: false,
});

function persistPrefs() {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(PREFS_KEY, JSON.stringify({
      saveHistory: ai.saveHistory,
      selected: ai.selected,
      activeChatId: ai.saveHistory ? ai.activeChatId : '',
    }));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function persistChats() {
  const store = storage();
  if (!store) return;
  try {
    if (ai.chats.length) {
      store.setItem(CHATS_KEY, JSON.stringify(ai.chats.slice(0, MAX_CHATS)));
    } else {
      store.removeItem(CHATS_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function hydrateStoredChats() {
  const prefs = readPrefs();
  const chats = readChats();
  ai.saveHistory = prefs.saveHistory;
  ai.chats = chats;
  ai.selected = prefs.selected;
  if (prefs.saveHistory && prefs.activeChatId) {
    const current = chats.find(c => c.id === prefs.activeChatId);
    if (current) {
      ai.activeChatId = current.id;
      ai.messages = [...current.messages];
      if (!ai.selected) ai.selected = current.modelId;
      return;
    }
  }
  ai.activeChatId = '';
  ai.messages = [];
}

hydrateStoredChats();

function saveActiveChat() {
  const chatModel: ModelId = ai.selected || 'balanced';
  if (!ai.saveHistory || (!ai.selected && !isExternalApiActive()) || !ai.messages.length) return;
  const id = ai.activeChatId || newChatId();
  const existing = ai.chats.find(c => c.id === id);
  const updated: ChatSession = {
    id,
    title: existing?.title || chatTitle(ai.messages),
    modelId: chatModel,
    messages: ai.messages.slice(-MAX_MESSAGES),
    updatedAt: Date.now(),
  };
  ai.activeChatId = id;
  ai.chats = [updated, ...ai.chats.filter(c => c.id !== id)].slice(0, MAX_CHATS);
  persistChats();
  persistPrefs();
}

let pendingLoad: Promise<void> | null = null;

export function isExternalApiActive(): boolean {
  return ai.status?.api?.mode === 'api' && ai.status?.api?.ready === true;
}

export function hasInstalledLocalModel(): boolean {
  return !!ai.status?.models.some(m => m.installed);
}

export function isAiReady(): boolean {
  return isExternalApiActive() || hasInstalledLocalModel();
}

export async function refreshModels() {
  ai.status = await invoke<Status>('local_ai_status');
  if (!ai.status.models.some(m => m.id === ai.selected && m.installed)) {
    const activeChat = ai.chats.find(c => c.id === ai.activeChatId);
    const recommended = ai.status.recommendedId;
    const preferred = activeChat && ai.status.models.some(m => m.id === activeChat.modelId && m.installed)
      ? activeChat.modelId
      : recommended && ai.status.models.some(m => m.id === recommended && m.installed)
        ? recommended
        : (ai.status.models.find(m => m.installed)?.id ?? '');
    ai.selected = preferred;
    if (!preferred && !isExternalApiActive()) {
      ai.activeChatId = '';
      ai.messages = [];
    }
    persistPrefs();
  }
}

export async function loadModels() {
  if (pendingLoad) return pendingLoad;
  if (ai.operation) return;
  ai.operation = 'checking';
  ai.error = '';
  pendingLoad = (async () => {
    try {
      await refreshModels();
    } catch (error) {
      ai.error = String(error);
    } finally {
      ai.operation = '';
      pendingLoad = null;
    }
  })();
  return pendingLoad;
}

export async function saveAiApiConfig(input: {
  mode: 'local' | 'api';
  preset: AiApiPresetId;
  baseUrl: string;
  model: string;
  apiKey?: string;
}): Promise<AiApiStatus> {
  const apiStatus = await invoke<AiApiStatus>('ai_api_save_config', {
    mode: input.mode,
    preset: input.preset,
    baseUrl: input.baseUrl,
    model: input.model,
    ...(input.apiKey !== undefined ? { apiKey: input.apiKey } : {}),
  });
  if (ai.status) {
    ai.status = { ...ai.status, api: apiStatus };
  } else {
    await refreshModels().catch(() => {});
  }
  ai.error = '';
  return apiStatus;
}

export async function testAiApiConnection(input: {
  baseUrl: string;
  model: string;
  apiKey?: string;
}): Promise<number> {
  return invoke<number>('ai_api_test', {
    baseUrl: input.baseUrl,
    model: input.model,
    ...(input.apiKey !== undefined && input.apiKey.trim() !== '' ? { apiKey: input.apiKey } : {}),
  });
}

export function selectModel(id: ModelId) {
  if (!ai.status?.models.some(m => m.id === id && m.installed) || id === ai.selected) return;
  ai.selected = id;
  ai.activeChatId = '';
  ai.messages = [];
  ai.error = '';
  persistPrefs();
}

export function startNewChat() {
  if (ai.operation === 'generate') return;
  ai.activeChatId = '';
  ai.messages = [];
  ai.error = '';
  persistPrefs();
}

export function openChat(id: string) {
  if (ai.operation === 'generate') return;
  const chat = ai.chats.find(c => c.id === id);
  if (!chat) return;
  ai.activeChatId = chat.id;
  ai.messages = [...chat.messages];
  ai.error = '';
  if (ai.status?.models.some(m => m.id === chat.modelId && m.installed)) {
    ai.selected = chat.modelId;
  }
  persistPrefs();
}

export function deleteChat(id: string) {
  if (ai.operation === 'generate' && id === ai.activeChatId) return;
  ai.chats = ai.chats.filter(c => c.id !== id);
  if (ai.activeChatId === id) {
    ai.activeChatId = '';
    ai.messages = [];
    ai.error = '';
  }
  persistChats();
  persistPrefs();
}

export function deleteCurrentChat() {
  if (ai.operation === 'generate') return;
  if (ai.activeChatId && ai.chats.some(c => c.id === ai.activeChatId)) {
    deleteChat(ai.activeChatId);
    return;
  }
  ai.activeChatId = '';
  ai.messages = [];
  ai.error = '';
  persistPrefs();
}

export function clearSavedChats() {
  if (ai.operation === 'generate') return;
  if (ai.activeChatId && ai.chats.some(c => c.id === ai.activeChatId)) {
    ai.activeChatId = '';
    ai.messages = [];
    ai.error = '';
  }
  ai.chats = [];
  persistChats();
  persistPrefs();
}

export function setSaveHistory(enabled: boolean) {
  ai.saveHistory = enabled;
  if (enabled) {
    if (ai.messages.length) saveActiveChat();
    else persistPrefs();
  } else {
    ai.activeChatId = '';
    persistPrefs();
  }
}

export async function changeInstallation(id: ModelId, action: 'download' | 'remove') {
  if (pendingLoad) await pendingLoad;
  if (ai.operation) return false;
  ai.operation = action;
  ai.workingModel = id;
  ai.error = '';
  ai.progress = null;
  try {
    if (action === 'download') {
      const progress = new Channel<Progress>();
      progress.onmessage = value => { ai.progress = value; };
      await invoke('local_ai_install', { id, progress });
    } else {
      await invoke('local_ai_remove', { id });
    }
    await refreshModels();
    if (action === 'download') {
      selectModel(id);
      return !!ai.status?.models.some(m => m.id === id && m.installed);
    }
    return true;
  } catch (error) {
    await refreshModels().catch(() => {});
    if (error !== 'cancelled') ai.error = String(error);
    return false;
  } finally {
    ai.operation = '';
    ai.workingModel = '';
    ai.progress = null;
  }
}

export async function stopOperation() {
  try {
    await invoke('local_ai_cancel');
  } catch (error) {
    ai.error = String(error);
  }
}

export async function sendMessage(searchLocale?: string, uiLocale?: string, attachment?: { data: string; name: string }, imagePrompt = '') {
  const originalDraft = ai.draft;
  const content = originalDraft.trim() || (attachment ? imagePrompt : '');
  const targetId = isExternalApiActive() ? 'api' : ai.selected;
  if (!targetId || !content || ai.operation || content.length > 2000) return;
  ai.operation = 'generate';
  ai.searching = !!searchLocale;
  ai.error = '';
  const messages: Message[] = [...ai.messages, { role: 'user', content, ...(attachment && { imageName: attachment.name }) }];
  ai.messages = messages;
  ai.draft = '';
  try {
    const context = messages.slice(-13).map(({ role, content }) => ({ role, content }));
    const bytes = new TextEncoder();
    let size = context.reduce((sum, m) => sum + bytes.encode(m.content).length, 0);
    while (size > (searchLocale ? 6400 : 8000) && context.length > 1) {
      for (const old of context.splice(0, 2)) size -= bytes.encode(old.content).length;
    }
    const reply = await invoke<Reply>('local_ai_chat', {
      id: targetId,
      messages: context,
      ...(attachment && { image: attachment.data }),
      searchLocale,
      uiLocale,
    });
    ai.messages = [...messages.slice(-(MAX_MESSAGES - 1)), { role: 'assistant', content: reply.text, reply }];
    saveActiveChat();
    return true;
  } catch (error) {
    ai.messages = messages.slice(0, -1);
    ai.draft = originalDraft;
    if (error !== 'cancelled') ai.error = String(error);
  } finally {
    ai.operation = '';
    ai.searching = false;
  }
}
