import type { Locale } from './i18n';

export function aiSettingsText(locale: Locale) {
  if (locale === 'ru') {
    return {
      label: 'Отключить AI-функции',
      help: 'Скрывает AI-подбор модов, ресурспаков, шейдеров, AI-диагностику в консоли и виджет локального AI-чата.',
    };
  }
  if (locale === 'uk') {
    return {
      label: 'Вимкнути AI-функції',
      help: 'Приховує AI-підбір модів, ресурспаків, шейдерів, AI-діагностику в консолі та віджет локального AI-чату.',
    };
  }
  return {
    label: 'Disable AI features',
    help: 'Hides AI curation in mods, resource packs, and shaders, AI console diagnostics, and the local AI chat widget.',
  };
}

export function aiApiSettingsText(locale: Locale) {
  if (locale === 'ru') {
    return {
      sectionTitle: 'AI-провайдер и внешний API',
      sectionHelp: 'Используйте локальную модель офлайн или подключите любой OpenAI-совместимый API (OpenAI, Gemini, OpenRouter, Groq, DeepSeek, Ollama). Ключ шифруется через Windows DPAPI.',
      modeLocal: 'Локальная модель',
      modeApi: 'Внешний API',
      presetsLabel: 'Провайдер',
      baseUrlLabel: 'URL эндпоинта (OpenAI-совместимый)',
      baseUrlPlaceholder: 'https://api.openai.com/v1',
      modelLabel: 'Модель',
      modelPlaceholder: 'gpt-4o-mini',
      apiKeyLabel: 'API-ключ',
      apiKeyPlaceholder: 'sk-...',
      apiKeyOptional: 'Для локального Ollama ключ не нужен',
      apiKeySaved: 'Ключ сохранён',
      apiKeyClear: 'Удалить ключ',
      showKey: 'Показать ключ',
      hideKey: 'Скрыть ключ',
      saveBtn: 'Сохранить',
      savedOk: 'Настройки API сохранены',
      testBtn: 'Проверить',
      testing: 'Проверка…',
      testOk: 'Подключено',
      msUnit: 'мс',
      switchToApiHint: 'Или подключите внешний API, если не хотите скачивать локальную модель',
      recommendedShort: 'Рекомендуется',
      installedLabel: 'Установлена',
      cancelBtn: 'Отмена',
      settingsBtn: 'Настройки AI',
    };
  }
  if (locale === 'uk') {
    return {
      sectionTitle: 'AI-провайдер і зовнішній API',
      sectionHelp: 'Використовуйте локальну модель офлайн або підключіть будь-який OpenAI-сумісний API (OpenAI, Gemini, OpenRouter, Groq, DeepSeek, Ollama). Ключ шифрується через Windows DPAPI.',
      modeLocal: 'Локальна модель',
      modeApi: 'Зовнішній API',
      presetsLabel: 'Провайдер',
      baseUrlLabel: 'URL ендпоїнта (OpenAI-сумісний)',
      baseUrlPlaceholder: 'https://api.openai.com/v1',
      modelLabel: 'Модель',
      modelPlaceholder: 'gpt-4o-mini',
      apiKeyLabel: 'API-ключ',
      apiKeyPlaceholder: 'sk-...',
      apiKeyOptional: 'Для локального Ollama ключ не потрібен',
      apiKeySaved: 'Ключ збережено',
      apiKeyClear: 'Видалити ключ',
      showKey: 'Показати ключ',
      hideKey: 'Приховати ключ',
      saveBtn: 'Зберегти',
      savedOk: 'Налаштування API збережено',
      testBtn: 'Перевірити',
      testing: 'Перевірка…',
      testOk: 'Підключено',
      msUnit: 'мс',
      switchToApiHint: 'Або підключіть зовнішній API, якщо не хочете завантажувати локальну модель',
      recommendedShort: 'Рекомендовано',
      installedLabel: 'Встановлено',
      cancelBtn: 'Скасувати',
      settingsBtn: 'Налаштування AI',
    };
  }
  return {
    sectionTitle: 'AI provider and external API',
    sectionHelp: 'Use a local offline model or connect any OpenAI-compatible API (OpenAI, Gemini, OpenRouter, Groq, DeepSeek, Ollama). Keys are encrypted with Windows DPAPI.',
    modeLocal: 'Local model',
    modeApi: 'External API',
    presetsLabel: 'Provider',
    baseUrlLabel: 'Base URL (OpenAI-compatible)',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
    modelLabel: 'Model',
    modelPlaceholder: 'gpt-4o-mini',
    apiKeyLabel: 'API key',
    apiKeyPlaceholder: 'sk-...',
    apiKeyOptional: 'Not required for local Ollama',
    apiKeySaved: 'Key saved',
    apiKeyClear: 'Clear key',
    showKey: 'Show API key',
    hideKey: 'Hide API key',
    saveBtn: 'Save',
    savedOk: 'API settings saved',
    testBtn: 'Test connection',
    testing: 'Testing…',
    testOk: 'Connected',
    msUnit: 'ms',
    switchToApiHint: 'Or connect an external API if you prefer not to download a local model',
    recommendedShort: 'Recommended',
    installedLabel: 'Installed',
    cancelBtn: 'Cancel',
    settingsBtn: 'AI provider',
  };
}
