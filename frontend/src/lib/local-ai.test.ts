import { beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
  ai,
  changeInstallation,
  clearSavedChats,
  deleteChat,
  deleteCurrentChat,
  hydrateStoredChats,
  isAiReady,
  isExternalApiActive,
  loadModels,
  openChat,
  saveAiApiConfig,
  selectModel,
  sendMessage,
  setSaveHistory,
  startNewChat,
} from './local-ai.svelte';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  Channel: class {},
}));

const store = new Map<string, string>();
const mockStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
  key: () => null,
  length: 0,
};
vi.stubGlobal('window', { localStorage: mockStorage });

function installState(quick: boolean, balanced: boolean) {
  return { supported: true, engineBytes: 0, models: [
    { id: 'quick', name: 'Qwen3.5 2B', bytes: 1_949_063_104, installed: quick },
    { id: 'balanced', name: 'Qwen3-VL-4B Instruct', bytes: 3_333_462_976, installed: balanced },
    { id: 'smart', name: 'Qwen3-VL-8B Instruct', bytes: 6_186_815_904, installed: false },
  ] };
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  store.clear();
  Object.assign(ai, {
    status: null,
    selected: '',
    operation: '',
    workingModel: '',
    progress: null,
    messages: [],
    chats: [],
    activeChatId: '',
    saveHistory: true,
    draft: '',
    error: '',
    searching: false,
  });
});

it('sends image-only prompts locally without persisting the image bytes', async () => {
  ai.selected = 'quick';
  vi.mocked(invoke).mockResolvedValueOnce({ text: 'Blue square', sources: [], searchStatus: null });
  const data = 'data:image/jpeg;base64,example';
  await sendMessage(undefined, 'en', { data, name: 'drawing.png' }, 'Describe this image');
  expect(invoke).toHaveBeenCalledWith('local_ai_chat', expect.objectContaining({ image: data, messages: [{ role: 'user', content: 'Describe this image' }] }));
  expect(ai.messages[0].imageName).toBe('drawing.png');
  expect([...store.values()].join('')).not.toContain(data);
});

it('installs only on request and selects a remaining model after removal', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(installState(false, true));
  await loadModels();
  expect(invoke).toHaveBeenCalledExactlyOnceWith('local_ai_status');
  expect(ai.selected).toBe('balanced');
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockResolvedValueOnce(installState(true, true));
  await changeInstallation('quick', 'download');
  expect(invoke).toHaveBeenCalledWith('local_ai_install', { id: 'quick', progress: expect.any(Object) });
  expect(ai.selected).toBe('quick');
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockResolvedValueOnce(installState(false, true));
  await changeInstallation('quick', 'remove');
  expect(ai.selected).toBe('balanced');
});

it('keeps conversation context and restores a stopped prompt', async () => {
  ai.status = installState(true, true) as typeof ai.status;
  selectModel('quick');
  const reply = { text: 'First reply', sources: [{ title: 'Minecraft', url: 'https://en.wikipedia.org/?curid=1' }], searchStatus: null };
  vi.mocked(invoke).mockResolvedValueOnce(reply).mockRejectedValueOnce('cancelled');
  ai.draft = 'First question';
  await Promise.all([sendMessage('en', 'en'), sendMessage(undefined, 'en')]);
  expect(invoke).toHaveBeenCalledExactlyOnceWith('local_ai_chat', { id: 'quick', searchLocale: 'en', uiLocale: 'en', messages: [
    { role: 'user', content: 'First question' },
  ] });
  expect(ai.messages[1]?.reply).toEqual(reply);
  ai.draft = 'Follow-up';
  await sendMessage(undefined, 'en');
  expect(invoke).toHaveBeenLastCalledWith('local_ai_chat', { id: 'quick', searchLocale: undefined, uiLocale: 'en', messages: [
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'First reply' },
    { role: 'user', content: 'Follow-up' },
  ] });
  expect(ai.draft).toBe('Follow-up');
  expect(ai.error).toBe('');
  selectModel('balanced');
  expect(ai.messages).toHaveLength(0);
});

it('persists chats across restarts, supports disabling save, and deletes chats', async () => {
  ai.status = installState(true, true) as typeof ai.status;
  selectModel('quick');
  vi.mocked(invoke).mockResolvedValueOnce({ text: 'Use Sodium', sources: [], searchStatus: null });
  ai.draft = 'Best optimization mods';
  await sendMessage();
  expect(ai.chats).toHaveLength(1);
  const firstId = ai.activeChatId;
  expect(firstId).toBeTruthy();

  // Simulate app restart.
  ai.messages = [];
  ai.chats = [];
  ai.activeChatId = '';
  ai.selected = '';
  hydrateStoredChats();
  expect(ai.selected).toBe('quick');
  expect(ai.activeChatId).toBe(firstId);
  expect(ai.messages).toHaveLength(2);
  expect(ai.chats).toHaveLength(1);

  // Disable saving: new messages stay only in memory and are gone after restart.
  setSaveHistory(false);
  startNewChat();
  vi.mocked(invoke).mockResolvedValueOnce({ text: 'Temporary reply', sources: [], searchStatus: null });
  ai.draft = 'Private question';
  await sendMessage();
  expect(ai.messages).toHaveLength(2);
  expect(ai.chats).toHaveLength(1);

  hydrateStoredChats();
  expect(ai.saveHistory).toBe(false);
  expect(ai.messages).toHaveLength(0);
  expect(ai.chats).toHaveLength(1);

  // Reopen saved chat and delete it.
  openChat(firstId);
  expect(ai.messages).toHaveLength(2);
  deleteCurrentChat();
  expect(ai.chats).toHaveLength(0);
  expect(ai.messages).toHaveLength(0);

  // Re-enable saving, save two chats, delete one and clear the rest.
  setSaveHistory(true);
  ai.status = installState(true, true) as typeof ai.status;
  ai.selected = 'quick';
  vi.mocked(invoke)
    .mockResolvedValueOnce({ text: 'Reply 1', sources: [], searchStatus: null })
    .mockResolvedValueOnce({ text: 'Reply 2', sources: [], searchStatus: null });
  ai.draft = 'Chat 1';
  await sendMessage();
  const chat1 = ai.activeChatId;
  startNewChat();
  ai.draft = 'Chat 2';
  await sendMessage();
  expect(ai.chats).toHaveLength(2);
  deleteChat(chat1);
  expect(ai.chats).toHaveLength(1);
  clearSavedChats();
  expect(ai.chats).toHaveLength(0);
  expect(ai.messages).toHaveLength(0);
});

it('deduplicates concurrent loadModels calls and routes messages through external API when enabled', async () => {
  vi.mocked(invoke).mockResolvedValueOnce(installState(false, false));
  await Promise.all([loadModels(), loadModels()]);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(isAiReady()).toBe(false);

  const apiStatus = {
    mode: 'api' as const,
    preset: 'openai' as const,
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hasKey: true,
    keyHint: 'sk-t…1234',
    ready: true,
  };
  vi.mocked(invoke).mockResolvedValueOnce(apiStatus);
  await saveAiApiConfig({
    mode: 'api',
    preset: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: 'sk-test-1234',
  });
  expect(isExternalApiActive()).toBe(true);
  expect(isAiReady()).toBe(true);

  vi.mocked(invoke).mockResolvedValueOnce({ text: 'API reply', sources: [], searchStatus: null });
  ai.draft = 'Best shaders?';
  await sendMessage(undefined, 'ru');
  expect(invoke).toHaveBeenLastCalledWith('local_ai_chat', {
    id: 'api',
    searchLocale: undefined,
    uiLocale: 'ru',
    messages: [{ role: 'user', content: 'Best shaders?' }],
  });
  expect(ai.messages[1]?.content).toBe('API reply');
});
