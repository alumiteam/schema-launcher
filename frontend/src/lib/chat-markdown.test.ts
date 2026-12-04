import { expect, it } from 'vitest';
import { renderChatMarkdown } from './chat-markdown';

it('formats replies without activating markup, links or images from the model', () => {
  const html = renderChatMarkdown('**Minecraft**\n\n- first\n- second\n\n`code`\n\n<img src="https://example.com/image">\n\n![image](https://example.com/tracker)\n\n[site](https://example.com)');
  expect(html).toContain('<strong>Minecraft</strong>');
  expect(html).toContain('<li>first</li>');
  expect(html).toContain('<code>code</code>');
  expect(html).toContain('&lt;img');
  expect(html).not.toMatch(/<(img|a)\b/);
  expect(renderChatMarkdown('**Майнкрафт - это больше, чем просто игра.** Это')).toContain('<strong>Майнкрафт - это больше, чем просто игра.</strong> Это');
});

it('fixes LLM bold spacing quirks, avoids widget h3 collisions and strips think tags', () => {
  expect(renderChatMarkdown('✅ **1.1. **OptiMint')).toContain('<strong>1.1.</strong> OptiMint');
  expect(renderChatMarkdown('**Описание: **Мод')).toContain('<strong>Описание:</strong> Мод');
  expect(renderChatMarkdown('**Текст.**Слово')).toContain('<strong>Текст.</strong> Слово');
  const heading = renderChatMarkdown('### 🔍 **1. Оптимизированные моды**');
  expect(heading).toContain('class="md-heading"');
  expect(heading).toContain('<strong>1. Оптимизированные моды</strong>');
  expect(heading).not.toContain('<h3');
  expect(renderChatMarkdown('`**1.1. **keep`')).toContain('<code>**1.1. **keep</code>');
  expect(renderChatMarkdown('<think>draft</think>\nГотово')).not.toContain('draft');
  expect(renderChatMarkdown('<think>draft</think>\nГотово')).toContain('Готово');
});
