import { Marked } from 'marked';

function escapeText(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const trailingPunct = /[\p{P}\p{S}]$/u;
const wordStart = /^[\p{L}\p{N}]/u;

// Small local models often put spaces inside **...** (e.g. "**1.1. **Title"),
// which CommonMark leaves unparsed. Move outer whitespace outside paired markers.
function fixBoldSegment(segment: string) {
  const marks: number[] = [];
  for (let i = 0; i < segment.length - 1; i++) {
    if (segment[i] === '*' && segment[i + 1] === '*' && segment[i - 1] !== '*' && segment[i + 2] !== '*') {
      marks.push(i);
      i++;
    }
  }
  if (marks.length < 2) return segment;
  let out = '';
  let cursor = 0;
  for (let p = 0; p + 1 < marks.length; p += 2) {
    const open = marks[p];
    const close = marks[p + 1];
    const inner = segment.slice(open + 2, close);
    const trimmed = inner.trim();
    if (!trimmed) continue;
    const lead = inner.slice(0, inner.length - inner.trimStart().length);
    const trail = inner.slice(inner.trimEnd().length);
    const after = segment.slice(close + 2);
    const padAfter = !trail && trailingPunct.test(trimmed) && wordStart.test(after) ? ' ' : trail;
    out += segment.slice(cursor, open) + lead + '**' + trimmed + '**' + padAfter;
    cursor = close + 2;
  }
  return out + segment.slice(cursor);
}

function normalizeReply(text: string) {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/\r\n?/g, '\n').trim();
  let fence = '';
  return cleaned
    .split('\n')
    .map((line) => {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!fence) fence = marker;
        else if (fence === marker) fence = '';
        return line;
      }
      if (fence || !line.includes('**')) return line;
      return line
        .split(/(`+[^`]+`+)/)
        .map((part, idx) => (idx % 2 === 1 ? part : fixBoldSegment(part)))
        .join('');
    })
    .join('\n');
}

// Responses cannot load media or add active links to the launcher.
// Headings render as neutral blocks so launcher .widget h3 rules cannot hijack reply layout.
const markdown = new Marked({
  breaks: true,
  renderer: {
    html: ({ text }) => escapeText(text),
    image: ({ text }) => escapeText(text),
    link({ tokens }) { return this.parser.parseInline(tokens); },
    heading({ tokens, depth }) {
      const level = Math.min(6, depth + 3);
      return `<div class="md-heading" role="heading" aria-level="${level}">${this.parser.parseInline(tokens)}</div>\n`;
    },
  },
});

export function renderChatMarkdown(text: string) {
  return markdown.parse(normalizeReply(text), { async: false });
}
