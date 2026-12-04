export const MAX_SCHEMA_SOURCE_BYTES = 262_144;
export const MAX_SCHEMA_NODES = 250;
export const MAX_SCHEMA_DEPTH = 16;
export const MAX_STATE_VARS = 32;
export const MAX_EXPR_OPS = 256;
export const MAX_STRING_VALUE = 1000;

export type SchemaVarType = 'string' | 'number' | 'boolean';
export type SchemaPrimitive = string | number | boolean;

export interface SchemaStateVar {
  name: string;
  type: SchemaVarType;
  initial: SchemaPrimitive;
}

export type SchemaStateValues = Record<string, SchemaPrimitive>;

export interface SchemaSelectOption {
  value: string;
  label: string;
}

export type SchemaNode =
  | {
      kind: 'Stack';
      spacing: number;
      padding: number;
      align: 'stretch' | 'start' | 'center' | 'end';
      children: SchemaNode[];
    }
  | {
      kind: 'Row';
      spacing: number;
      justify: 'start' | 'between' | 'center' | 'end';
      align: 'stretch' | 'start' | 'center' | 'end';
      wrap: boolean;
      children: SchemaNode[];
    }
  | {
      kind: 'Grid';
      columns: number;
      spacing: number;
      children: SchemaNode[];
    }
  | {
      kind: 'Card';
      variant: 'soft' | 'surface' | 'accent';
      padding: number;
      children: SchemaNode[];
    }
  | {
      kind: 'Text';
      text: string;
      variant: 'title' | 'subtitle' | 'body' | 'muted' | 'mono' | 'stat';
      align: 'left' | 'center' | 'right';
      tone: string;
    }
  | {
      kind: 'Badge';
      text: string;
      tone: string;
    }
  | {
      kind: 'KeyValue';
      label: string;
      value: string;
    }
  | {
      kind: 'Progress';
      label: string;
      valueExpr: string;
      maxExpr: string;
      showValue: boolean;
    }
  | {
      kind: 'Divider';
    }
  | {
      kind: 'Button';
      label: string;
      variant: 'primary' | 'secondary' | 'ghost' | 'danger';
      action: 'set' | 'toggle' | 'increment' | 'decrement' | 'reset';
      target: string;
      expr: string;
      step: number;
      disabledExpr: string;
    }
  | {
      kind: 'Switch';
      label: string;
      bind: string;
    }
  | {
      kind: 'Input';
      label: string;
      bind: string;
      placeholder: string;
      maxLength: number;
    }
  | {
      kind: 'Slider';
      label: string;
      bind: string;
      min: number;
      max: number;
      step: number;
      unit: string;
    }
  | {
      kind: 'Select';
      label: string;
      bind: string;
      options: SchemaSelectOption[];
    }
  | {
      kind: 'If';
      conditionExpr: string;
      children: SchemaNode[];
    }
  | {
      kind: 'Tabs';
      bind: string;
      tabs: { id: string; label: string; children: SchemaNode[] }[];
    };

export interface CompiledSchemaWidget {
  title: string;
  subtitle: string;
  padding: number;
  stateVars: SchemaStateVar[];
  children: SchemaNode[];
  nodeCount: number;
}

export interface SchemaCompileError {
  message: string;
  line?: number;
  column?: number;
}

export type SchemaCompileResult =
  | { ok: true; widget: CompiledSchemaWidget }
  | { ok: false; error: SchemaCompileError };

export interface SchemaExample {
  id: string;
  filename: string;
  titles: Record<string, string>;
  descriptions: Record<string, string>;
  code: string;
}

const DISALLOWED_IDENTIFIERS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'window',
  'document',
  'globalThis',
]);

const VALID_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

function isValidIdentifier(name: string): boolean {
  return VALID_IDENTIFIER.test(name) && !DISALLOWED_IDENTIFIERS.has(name);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

interface XmlElement {
  tagName: string;
  attrs: Record<string, string>;
  attrNames: string[];
  children: XmlElement[];
  textContent: string;
  line: number;
  column: number;
  getAttribute(name: string): string | null;
}

class SchemaSyntaxError extends Error {
  line?: number;
  column?: number;
  constructor(message: string, line?: number, column?: number) {
    super(message);
    this.line = line;
    this.column = column;
  }
}

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,
    (full, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const code = entity.startsWith('#x')
            ? parseInt(entity.slice(2), 16)
            : parseInt(entity.slice(1), 10);
          return Number.isFinite(code) && code > 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : full;
        }
      }
    }
  );
}

function parseStrictXmlRoot(source: string): XmlElement {
  const input = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  let pos = 0;

  function locAt(index: number): { line: number; column: number } {
    let line = 1;
    let lastNl = -1;
    for (let i = 0; i < index; i++) {
      if (input.charCodeAt(i) === 10) {
        line++;
        lastNl = i;
      }
    }
    return { line, column: index - lastNl };
  }

  function fail(message: string, index = pos): never {
    const { line, column } = locAt(Math.min(index, input.length));
    throw new SchemaSyntaxError(message, line, column);
  }

  function skipWs(): void {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  }

  function skipTrivia(): void {
    while (pos < input.length) {
      skipWs();
      if (input.startsWith('<!--', pos)) {
        const end = input.indexOf('-->', pos + 4);
        if (end === -1) fail('Unterminated XML comment');
        pos = end + 3;
        continue;
      }
      if (input.startsWith('<?', pos)) {
        const start = pos;
        const end = input.indexOf('?>', pos + 2);
        if (end === -1) fail('Unterminated XML declaration', start);
        const body = input.slice(pos + 2, end).trim();
        if (!/^xml(?:\s|$)/i.test(body)) {
          fail('Processing instructions are disallowed in sandbox', start);
        }
        pos = end + 2;
        continue;
      }
      if (input.startsWith('<!', pos)) {
        fail('DOCTYPE and entity declarations are disallowed in sandbox');
      }
      break;
    }
  }

  function readName(): string {
    const start = pos;
    if (pos >= input.length || !/[A-Za-z_]/.test(input[pos])) {
      fail('Expected valid XML tag or attribute name');
    }
    while (pos < input.length && /[A-Za-z0-9_.:-]/.test(input[pos])) {
      pos++;
    }
    return input.slice(start, pos);
  }

  let parsedNodes = 0;

  function parseElement(depth: number): XmlElement {
    if (depth > MAX_SCHEMA_DEPTH + 4) {
      fail(`Nesting depth exceeds ${MAX_SCHEMA_DEPTH} levels`);
    }
    parsedNodes++;
    if (parsedNodes > MAX_SCHEMA_NODES + 8) {
      fail(`Widget exceeds maximum of ${MAX_SCHEMA_NODES} elements`);
    }

    const startIdx = pos;
    const { line, column } = locAt(startIdx);
    pos++; // '<'
    const tagName = readName();
    const attrs: Record<string, string> = Object.create(null);
    const attrNames: string[] = [];

    while (pos < input.length) {
      skipWs();
      if (input.startsWith('/>', pos)) {
        pos += 2;
        return {
          tagName,
          attrs,
          attrNames,
          children: [],
          textContent: '',
          line,
          column,
          getAttribute: (name: string) =>
            Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
        };
      }
      if (input[pos] === '>') {
        pos++;
        break;
      }
      const attrLoc = pos;
      const attrName = readName();
      if (Object.prototype.hasOwnProperty.call(attrs, attrName)) {
        fail(`Duplicate attribute "${attrName}" on <${tagName}>`, attrLoc);
      }
      skipWs();
      if (input[pos] !== '=') {
        fail(`Expected "=" after attribute "${attrName}" on <${tagName}>`, attrLoc);
      }
      pos++;
      skipWs();
      const quote = input[pos];
      if (quote !== '"' && quote !== "'") {
        fail(`Attribute "${attrName}" value must be quoted`, attrLoc);
      }
      pos++;
      const valStart = pos;
      const closeIdx = input.indexOf(quote, pos);
      if (closeIdx === -1) {
        fail(`Unterminated attribute value for "${attrName}"`, attrLoc);
      }
      const rawVal = input.slice(valStart, closeIdx);
      if (rawVal.includes('<')) {
        fail(`Unescaped "<" inside attribute "${attrName}"`, valStart);
      }
      attrs[attrName] = decodeXmlEntities(rawVal);
      attrNames.push(attrName);
      pos = closeIdx + 1;
    }

    const children: XmlElement[] = [];
    let textContent = '';
    while (pos < input.length) {
      if (input.startsWith('<!--', pos)) {
        const end = input.indexOf('-->', pos + 4);
        if (end === -1) fail('Unterminated XML comment');
        pos = end + 3;
        continue;
      }
      if (input.startsWith('</', pos)) {
        const closePos = pos;
        pos += 2;
        const closeTag = readName();
        skipWs();
        if (input[pos] !== '>') {
          fail(`Expected ">" in closing tag </${closeTag}>`, closePos);
        }
        pos++;
        if (closeTag !== tagName) {
          fail(
            `Mismatched closing tag </${closeTag}> (expected </${tagName}> from ${line}:${column})`,
            closePos
          );
        }
        return {
          tagName,
          attrs,
          attrNames,
          children,
          textContent,
          line,
          column,
          getAttribute: (name: string) =>
            Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null,
        };
      }
      if (input.startsWith('<!', pos) || input.startsWith('<?', pos)) {
        fail('XML declarations/DOCTYPE are not allowed inside elements');
      }
      if (input[pos] === '<') {
        children.push(parseElement(depth + 1));
        continue;
      }
      const nextLt = input.indexOf('<', pos);
      const chunk = nextLt === -1 ? input.slice(pos) : input.slice(pos, nextLt);
      textContent += decodeXmlEntities(chunk);
      pos = nextLt === -1 ? input.length : nextLt;
    }

    fail(`Unclosed tag <${tagName}>`, startIdx);
  }

  skipTrivia();
  if (pos >= input.length || input[pos] !== '<') {
    fail('Expected root XML element <Widget>');
  }
  const root = parseElement(0);
  skipTrivia();
  if (pos < input.length) {
    fail('Unexpected content after root </' + root.tagName + '> element');
  }
  return root;
}

function clampNumber(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function enumAttr<const T extends readonly string[]>(
  el: XmlElement,
  attr: string,
  allowed: T,
  fallback: T[number]
): T[number] {
  const raw = el.getAttribute(attr);
  if (raw === null) return fallback;
  return (allowed as readonly string[]).includes(raw) ? raw : fallback;
}

function boolAttr(el: XmlElement, attr: string, fallback: boolean): boolean {
  const raw = el.getAttribute(attr);
  if (raw === null) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return fallback;
}

function assertAllowedAttributes(el: XmlElement, allowed: string[]): void {
  const allowSet = new Set(allowed);
  for (const attrName of el.attrNames) {
    if (/^on/i.test(attrName)) {
      throw new SchemaSyntaxError(
        `Event handler attribute "${attrName}" is forbidden in sandbox`,
        el.line,
        el.column
      );
    }
    if (!allowSet.has(attrName)) {
      throw new SchemaSyntaxError(
        `Unknown attribute "${attrName}" on <${el.tagName}>`,
        el.line,
        el.column
      );
    }
  }
}

function parseStateValue(type: SchemaVarType, raw: string | null): SchemaPrimitive {
  if (type === 'number') {
    const n = raw !== null && raw.trim() !== '' ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
  }
  if (type === 'boolean') {
    const normalized = (raw ?? 'false').trim().toLowerCase();
    return normalized === 'true' || normalized === '1';
  }
  return (raw ?? '').slice(0, MAX_STRING_VALUE);
}

function parseSelectOptions(raw: string): SchemaSelectOption[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((item) => {
      const idx = item.indexOf(':');
      if (idx === -1) return { value: item, label: item };
      const value = item.slice(0, idx).trim();
      const label = item.slice(idx + 1).trim() || value;
      return { value, label };
    });
}

function unwrapBraces(exprOrTemplate: string): string {
  const trimmed = exprOrTemplate.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function createInitialSchemaState(widget: CompiledSchemaWidget): SchemaStateValues {
  const state: SchemaStateValues = Object.create(null);
  for (const v of widget.stateVars) {
    state[v.name] = v.initial;
  }
  return state;
}

export function compileSchemaWidget(source: string): SchemaCompileResult {
  if (typeof source !== 'string' || !source.trim()) {
    return { ok: false, error: { message: 'Widget XAML source is empty' } };
  }
  if (byteLength(source) > MAX_SCHEMA_SOURCE_BYTES) {
    return {
      ok: false,
      error: {
        message: `Widget source exceeds ${Math.round(MAX_SCHEMA_SOURCE_BYTES / 1024)} KB limit`,
      },
    };
  }

  try {
    const root = parseStrictXmlRoot(source);
    if (root.tagName !== 'Widget' && root.tagName !== 'SchemaWidget') {
      return {
        ok: false,
        error: {
          message: `Root element must be <Widget> or <SchemaWidget> (got <${root.tagName}>)`,
          line: root.line,
          column: root.column,
        },
      };
    }

    assertAllowedAttributes(root, ['title', 'subtitle', 'padding']);

    const title = (root.getAttribute('title') ?? 'Schema Widget').trim().slice(0, 60) || 'Schema Widget';
    const subtitle = (root.getAttribute('subtitle') ?? '').trim().slice(0, 80);
    const padding = clampNumber(root.getAttribute('padding'), 14, 0, 32);

    const stateVars: SchemaStateVar[] = [];
    const varNames = new Set<string>();
    let nodeCount = 0;

    function nextNode(el: XmlElement): void {
      nodeCount++;
      if (nodeCount > MAX_SCHEMA_NODES) {
        throw new SchemaSyntaxError(
          `Widget exceeds maximum of ${MAX_SCHEMA_NODES} elements`,
          el.line,
          el.column
        );
      }
    }

    function parseStateElement(stateEl: XmlElement): void {
      assertAllowedAttributes(stateEl, []);
      for (const child of stateEl.children) {
        if (child.tagName !== 'Var') {
          throw new SchemaSyntaxError(
            `Only <Var> is allowed inside <${stateEl.tagName}>`,
            child.line,
            child.column
          );
        }
        if (stateVars.length >= MAX_STATE_VARS) {
          throw new SchemaSyntaxError(
            `Maximum of ${MAX_STATE_VARS} state variables exceeded`,
            child.line,
            child.column
          );
        }
        assertAllowedAttributes(child, ['name', 'type', 'value']);
        const name = (child.getAttribute('name') ?? '').trim();
        if (!isValidIdentifier(name)) {
          throw new SchemaSyntaxError(
            `Invalid state variable name "${name}"`,
            child.line,
            child.column
          );
        }
        if (varNames.has(name)) {
          throw new SchemaSyntaxError(
            `Duplicate state variable "${name}"`,
            child.line,
            child.column
          );
        }
        const type = enumAttr(child, 'type', ['string', 'number', 'boolean'] as const, 'string');
        const initial = parseStateValue(type, child.getAttribute('value'));
        varNames.add(name);
        stateVars.push({ name, type, initial });
      }
    }

    function requireBoundVar(el: XmlElement, attr: string, expectedType?: SchemaVarType): string {
      const raw = (el.getAttribute(attr) ?? '').trim();
      const name = unwrapBraces(raw);
      if (!name || !isValidIdentifier(name)) {
        throw new SchemaSyntaxError(
          `<${el.tagName}> requires a valid ${attr} state variable name`,
          el.line,
          el.column
        );
      }
      if (!varNames.has(name)) {
        throw new SchemaSyntaxError(
          `<${el.tagName}> references undeclared variable "${name}"`,
          el.line,
          el.column
        );
      }
      if (expectedType) {
        const decl = stateVars.find((v) => v.name === name);
        if (decl && decl.type !== expectedType) {
          throw new SchemaSyntaxError(
            `<${el.tagName}> expects "${name}" to have type="${expectedType}" (got "${decl.type}")`,
            el.line,
            el.column
          );
        }
      }
      return name;
    }

    function compileNode(el: XmlElement, depth: number): SchemaNode {
      if (depth > MAX_SCHEMA_DEPTH) {
        throw new SchemaSyntaxError(
          `Nesting depth exceeds ${MAX_SCHEMA_DEPTH} levels`,
          el.line,
          el.column
        );
      }
      nextNode(el);
      const tag = el.tagName;

      switch (tag) {
        case 'Stack': {
          assertAllowedAttributes(el, ['spacing', 'padding', 'align']);
          return {
            kind: 'Stack',
            spacing: clampNumber(el.getAttribute('spacing'), 10, 0, 32),
            padding: clampNumber(el.getAttribute('padding'), 0, 0, 32),
            align: enumAttr(el, 'align', ['stretch', 'start', 'center', 'end'] as const, 'stretch'),
            children: Array.from(el.children).map((c) => compileNode(c, depth + 1)),
          };
        }
        case 'Row': {
          assertAllowedAttributes(el, ['spacing', 'justify', 'align', 'wrap']);
          return {
            kind: 'Row',
            spacing: clampNumber(el.getAttribute('spacing'), 8, 0, 32),
            justify: enumAttr(el, 'justify', ['start', 'between', 'center', 'end'] as const, 'start'),
            align: enumAttr(el, 'align', ['stretch', 'start', 'center', 'end'] as const, 'center'),
            wrap: boolAttr(el, 'wrap', true),
            children: Array.from(el.children).map((c) => compileNode(c, depth + 1)),
          };
        }
        case 'Grid': {
          assertAllowedAttributes(el, ['columns', 'spacing']);
          return {
            kind: 'Grid',
            columns: Math.round(clampNumber(el.getAttribute('columns'), 2, 1, 4)),
            spacing: clampNumber(el.getAttribute('spacing'), 8, 0, 32),
            children: Array.from(el.children).map((c) => compileNode(c, depth + 1)),
          };
        }
        case 'Card': {
          assertAllowedAttributes(el, ['variant', 'padding']);
          return {
            kind: 'Card',
            variant: enumAttr(el, 'variant', ['soft', 'surface', 'accent'] as const, 'soft'),
            padding: clampNumber(el.getAttribute('padding'), 12, 0, 32),
            children: Array.from(el.children).map((c) => compileNode(c, depth + 1)),
          };
        }
        case 'Text': {
          assertAllowedAttributes(el, ['text', 'variant', 'align', 'tone']);
          const attrText = el.getAttribute('text');
          const contentText = attrText !== null ? attrText : (el.textContent ?? '').trim();
          const rawTone = (el.getAttribute('tone') ?? 'default').trim();
          const tone = rawTone.startsWith('{')
            ? rawTone
            : enumAttr(el, 'tone', ['default', 'accent', 'danger'] as const, 'default');
          return {
            kind: 'Text',
            text: contentText.slice(0, MAX_STRING_VALUE),
            variant: enumAttr(
              el,
              'variant',
              ['title', 'subtitle', 'body', 'muted', 'mono', 'stat'] as const,
              'body'
            ),
            align: enumAttr(el, 'align', ['left', 'center', 'right'] as const, 'left'),
            tone,
          };
        }
        case 'Badge': {
          assertAllowedAttributes(el, ['text', 'tone']);
          const rawTone = (el.getAttribute('tone') ?? 'accent').trim();
          const tone = rawTone.startsWith('{')
            ? rawTone
            : enumAttr(el, 'tone', ['neutral', 'accent', 'success', 'danger'] as const, 'accent');
          return {
            kind: 'Badge',
            text: (el.getAttribute('text') ?? el.textContent ?? '').trim().slice(0, 120),
            tone,
          };
        }
        case 'KeyValue': {
          assertAllowedAttributes(el, ['label', 'value']);
          return {
            kind: 'KeyValue',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            value: (el.getAttribute('value') ?? '').slice(0, 240),
          };
        }
        case 'Progress': {
          assertAllowedAttributes(el, ['label', 'value', 'max', 'showValue']);
          return {
            kind: 'Progress',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            valueExpr: unwrapBraces(el.getAttribute('value') ?? '0'),
            maxExpr: unwrapBraces(el.getAttribute('max') ?? '100'),
            showValue: boolAttr(el, 'showValue', true),
          };
        }
        case 'Divider': {
          assertAllowedAttributes(el, []);
          return { kind: 'Divider' };
        }
        case 'Button': {
          assertAllowedAttributes(el, ['label', 'variant', 'action', 'target', 'expr', 'step', 'disabled']);
          const action = enumAttr(
            el,
            'action',
            ['set', 'toggle', 'increment', 'decrement', 'reset'] as const,
            'set'
          );
          let target = (el.getAttribute('target') ?? '').trim();
          if (action !== 'reset' || target !== '') {
            target = requireBoundVar(
              el,
              'target',
              action === 'toggle'
                ? 'boolean'
                : action === 'increment' || action === 'decrement'
                  ? 'number'
                  : undefined
            );
          }
          const expr = unwrapBraces(el.getAttribute('expr') ?? '');
          if (action === 'set' && expr) {
            const initialState: SchemaStateValues = Object.create(null);
            for (const { name, initial } of stateVars) initialState[name] = initial;
            try {
              evaluateSchemaExpression(expr, initialState);
            } catch (error) {
              throw new SchemaSyntaxError(
                error instanceof Error ? error.message : String(error),
                el.line,
                el.column
              );
            }
          }
          return {
            kind: 'Button',
            label: (el.getAttribute('label') ?? el.textContent ?? 'Action').trim().slice(0, 80),
            variant: enumAttr(el, 'variant', ['primary', 'secondary', 'ghost', 'danger'] as const, 'primary'),
            action,
            target,
            expr,
            step: clampNumber(el.getAttribute('step'), 1, 0.01, 100_000),
            disabledExpr: unwrapBraces(el.getAttribute('disabled') ?? ''),
          };
        }
        case 'Switch': {
          assertAllowedAttributes(el, ['label', 'bind']);
          return {
            kind: 'Switch',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            bind: requireBoundVar(el, 'bind', 'boolean'),
          };
        }
        case 'Input': {
          assertAllowedAttributes(el, ['label', 'bind', 'placeholder', 'maxLength']);
          return {
            kind: 'Input',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            bind: requireBoundVar(el, 'bind', 'string'),
            placeholder: (el.getAttribute('placeholder') ?? '').slice(0, 120),
            maxLength: Math.round(clampNumber(el.getAttribute('maxLength'), 120, 1, MAX_STRING_VALUE)),
          };
        }
        case 'Slider': {
          assertAllowedAttributes(el, ['label', 'bind', 'min', 'max', 'step', 'unit']);
          const min = clampNumber(el.getAttribute('min'), 0, -1_000_000, 1_000_000);
          const max = Math.max(min + 1, clampNumber(el.getAttribute('max'), 100, -1_000_000, 1_000_000));
          return {
            kind: 'Slider',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            bind: requireBoundVar(el, 'bind', 'number'),
            min,
            max,
            step: clampNumber(el.getAttribute('step'), 1, 0.01, max - min),
            unit: (el.getAttribute('unit') ?? '').slice(0, 16),
          };
        }
        case 'Select': {
          assertAllowedAttributes(el, ['label', 'bind', 'options']);
          const options = parseSelectOptions(el.getAttribute('options') ?? '');
          if (!options.length) {
            throw new Error('<Select> requires non-empty options="a:Label A,b:Label B"');
          }
          return {
            kind: 'Select',
            label: (el.getAttribute('label') ?? '').slice(0, 120),
            bind: requireBoundVar(el, 'bind', 'string'),
            options,
          };
        }
        case 'If': {
          assertAllowedAttributes(el, ['condition']);
          const conditionExpr = unwrapBraces(el.getAttribute('condition') ?? '');
          if (!conditionExpr) {
            throw new Error('<If> requires a condition="..." expression');
          }
          return {
            kind: 'If',
            conditionExpr,
            children: Array.from(el.children).map((c) => compileNode(c, depth + 1)),
          };
        }
        case 'Tabs': {
          assertAllowedAttributes(el, ['bind']);
          const bind = requireBoundVar(el, 'bind', 'string');
          const tabs = tabListChildren(el).map((tabEl) => {
            if (tabEl.tagName !== 'Tab') {
              throw new SchemaSyntaxError(
                `Only <Tab> elements are allowed inside <Tabs> (got <${tabEl.tagName}>)`,
                tabEl.line,
                tabEl.column
              );
            }
            nextNode(tabEl);
            assertAllowedAttributes(tabEl, ['id', 'label']);
            const id = (tabEl.getAttribute('id') ?? '').trim().slice(0, 40);
            const label = (tabEl.getAttribute('label') ?? id).trim().slice(0, 60);
            if (!id) throw new SchemaSyntaxError('<Tab> requires an id="..." attribute', tabEl.line, tabEl.column);
            return {
              id,
              label,
              children: tabEl.children.map((c) => compileNode(c, depth + 2)),
            };
          });
          if (!tabs.length) throw new SchemaSyntaxError('<Tabs> requires at least one <Tab>', el.line, el.column);
          return { kind: 'Tabs', bind, tabs };
        }
        default:
          throw new SchemaSyntaxError(`Disallowed or unknown element <${tag}>`, el.line, el.column);
      }
    }

    function tabListChildren(el: XmlElement): XmlElement[] {
      return el.children;
    }

    const bodyChildren: XmlElement[] = [];
    for (const child of root.children) {
      if (
        child.tagName === 'Widget.State' ||
        child.tagName === 'SchemaWidget.State' ||
        child.tagName === 'State'
      ) {
        parseStateElement(child);
      } else {
        bodyChildren.push(child);
      }
    }

    const children = bodyChildren.map((child) => compileNode(child, 1));

    return {
      ok: true,
      widget: { title, subtitle, padding, stateVars, children, nodeCount },
    };
  } catch (err) {
    const syntax = err instanceof SchemaSyntaxError ? err : undefined;
    return {
      ok: false,
      error: {
        message: err instanceof Error ? err.message : 'Invalid Schema XAML widget',
        ...(syntax?.line !== undefined ? { line: syntax.line, column: syntax.column } : {}),
      },
    };
  }
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'boolean'; value: boolean }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' }
  | { type: 'question' }
  | { type: 'colon' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'question' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon' });
      i++;
      continue;
    }
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      i++;
      let str = '';
      while (i < expr.length && expr[i] !== quote) {
        if (expr[i] === '\\' && i + 1 < expr.length) {
          i++;
        }
        str += expr[i++];
      }
      if (i >= expr.length) throw new Error('Unterminated string literal');
      i++;
      tokens.push({ type: 'string', value: str.slice(0, MAX_STRING_VALUE) });
      continue;
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(expr[i + 1] ?? ''))) {
      let numStr = '';
      while (i < expr.length && /[\d.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const num = Number(numStr);
      if (!Number.isFinite(num)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'number', value: num });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (['+', '-', '*', '/', '%', '<', '>', '!'].includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: 'boolean', value: ident === 'true' });
      } else {
        tokens.push({ type: 'ident', value: ident });
      }
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression`);
  }
  return tokens;
}

export function evaluateSchemaExpression(
  expr: string,
  state: SchemaStateValues
): SchemaPrimitive {
  const trimmed = expr.trim();
  if (!trimmed) return '';
  if (trimmed.length > 500) throw new Error('Expression too long');

  const tokens = tokenize(trimmed);
  let pos = 0;
  let ops = 0;

  function step(): void {
    ops++;
    if (ops > MAX_EXPR_OPS) throw new Error('Expression complexity limit exceeded');
  }

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token {
    step();
    const tok = tokens[pos++];
    if (!tok) throw new Error('Unexpected end of expression');
    return tok;
  }

  function peekOp(): string | null {
    const tok = peek();
    return tok?.type === 'op' ? tok.value : null;
  }

  function peekParen(expected: '(' | ')'): boolean {
    const tok = peek();
    return tok?.type === 'paren' && tok.value === expected;
  }

  function parseTernary(): SchemaPrimitive {
    const cond = parseOr();
    if (peek()?.type === 'question') {
      consume();
      const truthy = parseTernary();
      if (consume().type !== 'colon') throw new Error('Expected ":" in ternary expression');
      const falsy = parseTernary();
      return cond ? truthy : falsy;
    }
    return cond;
  }

  function parseOr(): SchemaPrimitive {
    let left = parseAnd();
    while (peekOp() === '||') {
      consume();
      const right = parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  function parseAnd(): SchemaPrimitive {
    let left = parseEquality();
    while (peekOp() === '&&') {
      consume();
      const right = parseEquality();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  function parseEquality(): SchemaPrimitive {
    let left = parseComparison();
    while (peekOp() === '==' || peekOp() === '!=') {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseComparison();
      left = op === '==' ? left === right : left !== right;
    }
    return left;
  }

  function parseComparison(): SchemaPrimitive {
    let left = parseAdditive();
    while (['<', '<=', '>', '>='].includes(peekOp() ?? '')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseAdditive();
      const a = Number(left);
      const b = Number(right);
      if (op === '<') left = a < b;
      else if (op === '<=') left = a <= b;
      else if (op === '>') left = a > b;
      else left = a >= b;
    }
    return left;
  }

  function parseAdditive(): SchemaPrimitive {
    let left = parseMultiplicative();
    while (peekOp() === '+' || peekOp() === '-') {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseMultiplicative();
      if (op === '+') {
        left =
          typeof left === 'string' || typeof right === 'string'
            ? `${left}${right}`.slice(0, MAX_STRING_VALUE)
            : Number(left) + Number(right);
      } else {
        left = Number(left) - Number(right);
      }
    }
    return left;
  }

  function parseMultiplicative(): SchemaPrimitive {
    let left = parseUnary();
    while (['*', '/', '%'].includes(peekOp() ?? '')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseUnary();
      const a = Number(left);
      const b = Number(right);
      if (op === '*') left = a * b;
      else if (op === '/') left = b === 0 ? 0 : a / b;
      else left = b === 0 ? 0 : a % b;
    }
    return left;
  }

  function parseUnary(): SchemaPrimitive {
    const unaryOp = peekOp();
    if (unaryOp === '!' || unaryOp === '-') {
      consume();
      const val = parseUnary();
      return unaryOp === '!' ? !val : -Number(val);
    }
    return parsePrimary();
  }

  function callSafeHelper(name: string, args: SchemaPrimitive[]): SchemaPrimitive {
    const nums = args.map((v) => Number(v) || 0);
    switch (name) {
      case 'min':
        return nums.length ? Math.min(...nums) : 0;
      case 'max':
        return nums.length ? Math.max(...nums) : 0;
      case 'clamp': {
        const [v = 0, lo = 0, hi = 100] = nums;
        return Math.min(hi, Math.max(lo, v));
      }
      case 'round':
        return Math.round(nums[0] ?? 0);
      case 'floor':
        return Math.floor(nums[0] ?? 0);
      case 'ceil':
        return Math.ceil(nums[0] ?? 0);
      case 'len':
        return String(args[0] ?? '').length;
      default:
        throw new Error(`Function "${name}" is not available in sandbox`);
    }
  }

  function parsePrimary(): SchemaPrimitive {
    const tok = consume();
    if (tok.type === 'number' || tok.type === 'string' || tok.type === 'boolean') {
      return tok.value;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      const val = parseTernary();
      const close = consume();
      if (close.type !== 'paren' || close.value !== ')') {
        throw new Error('Expected ")"');
      }
      return val;
    }
    if (tok.type === 'ident') {
      if (DISALLOWED_IDENTIFIERS.has(tok.value)) {
        throw new Error(`Identifier "${tok.value}" is forbidden`);
      }
      if (peekParen('(')) {
        consume();
        const args: SchemaPrimitive[] = [];
        if (!peekParen(')')) {
          while (true) {
            args.push(parseTernary());
            if (peek()?.type === 'comma') consume();
            else break;
          }
        }
        const close = consume();
        if (close.type !== 'paren' || close.value !== ')') {
          throw new Error('Expected ")" after function arguments');
        }
        return callSafeHelper(tok.value, args);
      }
      return Object.prototype.hasOwnProperty.call(state, tok.value)
        ? state[tok.value]
        : '';
    }
    throw new Error('Invalid expression syntax');
  }

  const result = parseTernary();
  if (pos !== tokens.length) {
    throw new Error('Unexpected trailing tokens in expression');
  }
  return result;
}

export function interpolateSchemaText(
  template: string,
  state: SchemaStateValues
): string {
  if (!template.includes('{')) return template;
  return template.replace(/\{([^{}]+)\}/g, (_match, inner: string) => {
    try {
      const val = evaluateSchemaExpression(inner, state);
      return String(val);
    } catch {
      return `{${inner}}`;
    }
  });
}

export function resolveSchemaTone<const T extends readonly string[]>(
  tone: string,
  allowed: T,
  fallback: T[number],
  state: SchemaStateValues
): T[number] {
  const value = tone.startsWith('{') ? interpolateSchemaText(tone, state) : tone;
  return (allowed as readonly string[]).includes(value) ? value : fallback;
}

export function applySchemaButtonAction(
  node: Extract<SchemaNode, { kind: 'Button' }>,
  state: SchemaStateValues,
  widget: CompiledSchemaWidget
): SchemaStateValues {
  const next: SchemaStateValues = Object.assign(Object.create(null), state);
  if (node.action === 'reset' && !node.target) {
    return createInitialSchemaState(widget);
  }
  const target = node.target;
  const decl = widget.stateVars.find((v) => v.name === target);
  if (!decl) return next;

  if (node.action === 'reset') {
    next[target] = decl.initial;
    return next;
  }
  if (node.action === 'toggle') {
    next[target] = !Boolean(next[target]);
    return next;
  }
  if (node.action === 'increment') {
    next[target] = (Number(next[target]) || 0) + node.step;
    return next;
  }
  if (node.action === 'decrement') {
    next[target] = (Number(next[target]) || 0) - node.step;
    return next;
  }
  if (node.expr) {
    const raw = evaluateSchemaExpression(node.expr, state);
    if (decl.type === 'number') {
      const n = Number(raw);
      next[target] = Number.isFinite(n) ? n : 0;
    } else if (decl.type === 'boolean') {
      next[target] = Boolean(raw);
    } else {
      next[target] = String(raw).slice(0, MAX_STRING_VALUE);
    }
  }
  return next;
}

export const SCHEMA_XAML_EXAMPLES: SchemaExample[] = [
  {
    id: 'server-monitor',
    filename: 'server-monitor.sxml',
    titles: {
      en: 'Server Monitor',
      uk: 'Монітор сервера',
      ru: 'Монитор сервера',
      pl: 'Monitor serwera',
      de: 'Server-Monitor',
      es: 'Monitor del servidor',
    },
    descriptions: {
      en: 'Counters, badges, progress bar & toggle in launcher style',
      uk: 'Лічильник, індикатори, прогрес-бар і перемикач у стилі лаунчера',
      ru: 'Счётчик, бейджи, прогресс и переключатель в стиле лаунчера',
      pl: 'Liczniki, odznaki, pasek postępu i przełącznik',
      de: 'Zähler, Badges, Fortschrittsbalken und Schalter',
      es: 'Contadores, insignias, barra de progreso e interruptor',
    },
    code: `<Widget title="Server Monitor" subtitle="Schema XAML v1">
  <Widget.State>
    <Var name="players" type="number" value="7" />
    <Var name="maxPlayers" type="number" value="20" />
    <Var name="online" type="boolean" value="true" />
    <Var name="note" type="string" value="Survival SMP 1.21.4" />
  </Widget.State>

  <Stack spacing="10">
    <Card variant="soft" padding="12">
      <Row justify="between" align="center">
        <Stack spacing="2">
          <Text variant="title" text="{note}" />
          <Text variant="muted" text="Players connected right now" />
        </Stack>
        <Badge tone="{online ? 'success' : 'danger'}" text="{online ? 'ONLINE' : 'PAUSED'}" />
      </Row>
    </Card>

    <Progress label="Lobby capacity" value="{players}" max="{maxPlayers}" showValue="true" />

    <Grid columns="2" spacing="8">
      <Card variant="surface" padding="10">
        <KeyValue label="Online" value="{players} / {maxPlayers}" />
      </Card>
      <Card variant="surface" padding="10">
        <KeyValue label="Load" value="{round((players * 100) / maxPlayers)}%" />
      </Card>
    </Grid>

    <Switch label="Auto ping server" bind="online" />
    <Input label="Server label" bind="note" placeholder="Enter server name..." />

    <Row spacing="8">
      <Button variant="primary" label="+1 Player" action="set" target="players" expr="min(maxPlayers, players + 1)" />
      <Button variant="secondary" label="-1" action="set" target="players" expr="max(0, players - 1)" />
      <Button variant="ghost" label="Reset" action="reset" />
    </Row>
  </Stack>
</Widget>`,
  },
  {
    id: 'ram-profile',
    filename: 'ram-profile.sxml',
    titles: {
      en: 'Memory & Profile',
      uk: 'Памʼять і профіль',
      ru: 'Память и профиль',
      pl: 'Pamięć i profil',
      de: 'Speicher & Profil',
      es: 'Memoria y perfil',
    },
    descriptions: {
      en: 'Slider, dropdown selector & conditional cards',
      uk: 'Повзунок, вибір режиму та умовні картки',
      ru: 'Ползунок, выбор режима и условные карточки',
      pl: 'Suwak, lista wyboru i sekcje warunkowe',
      de: 'Schieberegler, Auswahlfeld und bedingte Karten',
      es: 'Deslizador, selector y bloques condicionales',
    },
    code: `<Widget title="JVM Profile Tuning" subtitle="Zero-overhead declarative card">
  <Widget.State>
    <Var name="ram" type="number" value="4096" />
    <Var name="preset" type="string" value="balanced" />
    <Var name="gcLogs" type="boolean" value="false" />
  </Widget.State>

  <Stack spacing="10">
    <Select
      label="Allocation preset"
      bind="preset"
      options="light:Vanilla Light,balanced:Modpack Balanced,heavy:Heavy Shaders"
    />

    <Slider label="Heap Memory" bind="ram" min="2048" max="16384" step="512" unit="MB" />

    <Card variant="accent" padding="10">
      <Row justify="between">
        <Text variant="subtitle" text="Profile: {preset}" />
        <Text variant="stat" tone="accent" text="{ram} MB" />
      </Row>
    </Card>

    <Switch label="Show GC recommendations" bind="gcLogs" />

    <If condition="{gcLogs}">
      <Card variant="surface" padding="10">
        <Text variant="muted" text="Recommended G1GC target for {ram} MB: MaxGCPauseMillis=35" />
      </Card>
    </If>
  </Stack>
</Widget>`,
  },
  {
    id: 'checklist-tabs',
    filename: 'launch-checklist.sxml',
    titles: {
      en: 'Pre-launch Tabs',
      uk: 'Чекліст у вкладках',
      ru: 'Чеклист во вкладках',
      pl: 'Lista w kartach',
      de: 'Checkliste mit Tabs',
      es: 'Lista con pestañas',
    },
    descriptions: {
      en: 'Tabbed layout with live completion score',
      uk: 'Інтерфейс із вкладками та підрахунком готовності',
      ru: 'Вкладки и подсчёт готовности перед запуском',
      pl: 'Karty oraz pasek ukończenia',
      de: 'Tabs und Fortschrittsberechnung',
      es: 'Pestañas y progreso calculado',
    },
    code: `<Widget title="Launch Checklist">
  <Widget.State>
    <Var name="tab" type="string" value="checks" />
    <Var name="javaOk" type="boolean" value="true" />
    <Var name="modsOk" type="boolean" value="true" />
    <Var name="backupOk" type="boolean" value="false" />
  </Widget.State>

  <Stack spacing="10">
    <Progress
      label="Ready checks"
      value="{(javaOk ? 1 : 0) + (modsOk ? 1 : 0) + (backupOk ? 1 : 0)}"
      max="3"
      showValue="true"
    />

    <Tabs bind="tab">
      <Tab id="checks" label="Checklist">
        <Stack spacing="8">
          <Switch label="Java 21 runtime verified" bind="javaOk" />
          <Switch label="Mods dependency tree clean" bind="modsOk" />
          <Switch label="World backup created" bind="backupOk" />
        </Stack>
      </Tab>
      <Tab id="summary" label="Summary">
        <Card variant="soft" padding="10">
          <Stack spacing="6">
            <KeyValue label="Java" value="{javaOk ? 'OK' : 'Pending'}" />
            <KeyValue label="Mods" value="{modsOk ? 'OK' : 'Pending'}" />
            <KeyValue label="Backup" value="{backupOk ? 'OK' : 'Pending'}" />
          </Stack>
        </Card>
      </Tab>
    </Tabs>
  </Stack>
</Widget>`,
  },
];
