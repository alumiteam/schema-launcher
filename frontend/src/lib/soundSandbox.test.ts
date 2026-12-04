import { afterEach, describe, expect, it, vi } from 'vitest';
import { Script, createContext } from 'node:vm';
import {
  createDefaultExperience,
  normalizeExperience,
  SOUND_EVENTS,
  soundSource,
  SOUND_SCRIPT_MAX_BYTES,
  SOUND_STYLE_MAX_BYTES,
} from './experience';
import {
  SoundSandbox,
  soundSandboxDocument,
  validateSoundNotes,
} from './soundSandbox';
import { parsePreset, serializePreset, builtinPresets } from './presets';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
describe('imported CSS/JS sound sources', () => {
  it('bounds UTF-8 sources and recovers old themes without scripts', () => {
    expect(createDefaultExperience().sound.script).toBe('');
    expect(createDefaultExperience().sound.stylesheet).toBe('');
    expect(
      soundSource('a'.repeat(SOUND_SCRIPT_MAX_BYTES), 'script')
    ).toHaveLength(SOUND_SCRIPT_MAX_BYTES);
    expect(soundSource('界'.repeat(SOUND_SCRIPT_MAX_BYTES / 2), 'script')).toBe(
      ''
    );
    expect(
      soundSource('a'.repeat(SOUND_STYLE_MAX_BYTES + 1), 'stylesheet')
    ).toBe('');
    expect(soundSource({ toString: () => 'code' }, 'script')).toBe('');
    expect(
      normalizeExperience({ sound: { script: 8, stylesheet: null } }).sound
        .script
    ).toBe('');
  });
  it('exports the sound source but excludes launcher state from shared presets', () => {
    const experience = createDefaultExperience();
    experience.sound.script =
      'self.onSchemaSound = () => [{frequency:440,duration:0.1}];';
    experience.sound.stylesheet = '.schema-sound-effect {opacity:.5}';
    const json = serializePreset('script theme', {
      ...builtinPresets[0].appearance,
      experience,
    });
    const theme = parsePreset(json);
    expect(theme.appearance.experience.sound.script).toBe(
      experience.sound.script
    );
    expect(theme.appearance.experience.sound.stylesheet).toBe(
      experience.sound.stylesheet
    );
  });
  it('keeps user source inside data instead of allowing srcdoc markup breakout', () => {
    const source = '</script><script>parent.compromised = true</script>\u2028';
    const css = '</style><script>bad()</script><style>';
    const document = soundSandboxDocument('token', source, css);
    expect(document.match(/<script>/g)).toHaveLength(1);
    expect(document.match(/<\/script>/g)).toHaveLength(1);
    expect(document).toContain('\\u003c/script>');
    expect(document).toContain("connect-src 'none'");
    expect(document).toContain('worker-src blob:');
    expect(document).not.toContain('allow-same-origin');
    const code = document.match(/<script>([\s\S]*)<\/script>/)![1];
    expect(() => new Script(code)).not.toThrow();
  });
});

describe('validated worker notes', () => {
  it('filters invalid frequencies, nonfinite durations and executable properties', () => {
    expect(
      validateSoundNotes([
        { frequency: 440, duration: 0.08, type: 'triangle', command: 'exec' },
        { frequency: 0, duration: 0.1 },
        { frequency: Infinity, duration: 0.1 },
        { frequency: 20100, duration: 0.1 },
        { frequency: 440, duration: NaN },
        { frequency: 440, duration: 4 },
        { frequency: '440', duration: 0.1 },
        { frequency: 660, duration: 0.1, type: 'malicious' },
        null,
      ])
    ).toEqual([
      { frequency: 440, duration: 0.08, type: 'triangle' },
      { frequency: 660, duration: 0.1, type: 'sine' },
    ]);
    expect(validateSoundNotes({ frequency: 440, duration: 0.1 })).toEqual([]);
  });
  it('rejects more than 64 notes and limits total playback to 8 seconds', () => {
    const note = { frequency: 440, duration: 2, type: 'sine' };
    expect(validateSoundNotes(Array(65).fill(note))).toEqual([]);
    const notes = validateSoundNotes(Array(64).fill(note));
    expect(notes).toHaveLength(4);
    expect(notes.reduce((n, note) => n + note.duration, 0)).toBe(8);
    expect(
      validateSoundNotes([
        { frequency: 20, duration: 0.005 },
        { frequency: 20000, duration: 2 },
      ])
    ).toHaveLength(2);
  });
});

describe('opaque sound frame bridge', () => {
  it('routes every declared event including Welcome completion through the frame allowlist', () => {
    vi.useFakeTimers();
    const handlers = new Map<string, (event: unknown) => void>();
    const parent = { postMessage: vi.fn() },
      append = vi.fn();
    const context = createContext({
      window: {
        addEventListener: (name: string, handler: (event: unknown) => void) =>
          handlers.set(name, handler),
      },
      document: {
        head: { append: vi.fn() },
        body: { textContent: '', append },
        createElement: () => ({ textContent: '', className: '', dataset: {} }),
      },
      parent,
      setTimeout,
      clearTimeout,
    });
    const html = soundSandboxDocument('token', '', '');
    new Script(html.match(/<script>([\s\S]*)<\/script>/)![1]).runInContext(
      context
    );
    const run = (event: string, id: number) =>
      handlers.get('message')!({
        source: parent,
        data: { type: 'run', token: 'token', event, id, visible: true },
      });
    SOUND_EVENTS.forEach((event, index) => {
      run(event, index + 1);
      expect(append.mock.lastCall?.[0].dataset.event).toBe(event);
      expect(parent.postMessage).toHaveBeenLastCalledWith(
        { type: 'notes', token: 'token', id: index + 1, notes: [] },
        '*'
      );
    });
    run('unsupported-event', SOUND_EVENTS.length + 1);
    expect(append).toHaveBeenCalledTimes(SOUND_EVENTS.length);
    handlers.get('pagehide')!({});
    expect(vi.getTimerCount()).toBe(0);
  });

  function fixture() {
    const listeners = new Map<string, (event: MessageEvent) => void>();
    const visibilityListeners = new Map<string, () => void>();
    const frame = {
      attributes: new Map<string, string>(),
      tabIndex: 0,
      style: { cssText: '', visibility: '' },
      srcdoc: '',
      contentWindow: { postMessage: vi.fn() },
      remove: vi.fn(),
      setAttribute(key: string, value: string) {
        this.attributes.set(key, value);
      },
    };
    const removeEventListener = vi.fn((name: string) => listeners.delete(name));
    vi.stubGlobal('crypto', { randomUUID: () => 'test-token' });
    vi.stubGlobal('window', {
      addEventListener: (name: string, cb: (event: MessageEvent) => void) =>
        listeners.set(name, cb),
      removeEventListener,
    });
    const document = {
      hidden: false,
      createElement: () => frame,
      body: { append: vi.fn() },
      addEventListener: (name: string, cb: () => void) =>
        visibilityListeners.set(name, cb),
      removeEventListener: vi.fn((name: string) =>
        visibilityListeners.delete(name)
      ),
    };
    vi.stubGlobal('document', document);
    const send = (data: unknown, source: unknown = frame.contentWindow) =>
      listeners.get('message')?.({ data, source } as MessageEvent);
    const ready = () => send({ type: 'ready', token: 'test-token' });
    const hide = () => {
      document.hidden = true;
      visibilityListeners.get('visibilitychange')?.();
    };
    return { frame, send, ready, removeEventListener, document, hide };
  }
  it('accepts replies only from its frame with its token and request id', async () => {
    vi.useFakeTimers();
    const f = fixture();
    const sandbox = new SoundSandbox('code', 'css');
    expect(f.frame.attributes.get('sandbox')).toBe('allow-scripts');
    expect(f.frame.attributes.get('aria-hidden')).toBe('true');
    f.ready();
    const result = sandbox.run('playClick');
    await Promise.resolve();
    const id = f.frame.contentWindow.postMessage.mock.calls[0][0].id;
    f.send(
      {
        type: 'notes',
        token: 'test-token',
        id,
        notes: [{ frequency: 999, duration: 0.1 }],
      },
      {}
    );
    f.send({
      type: 'notes',
      token: 'wrong',
      id,
      notes: [{ frequency: 888, duration: 0.1 }],
    });
    f.send({
      type: 'notes',
      token: 'test-token',
      id: id + 1,
      notes: [{ frequency: 777, duration: 0.1 }],
    });
    f.send({
      type: 'notes',
      token: 'test-token',
      id,
      notes: [{ frequency: 440, duration: 0.1 }],
    });
    expect(await result).toEqual([
      { frequency: 440, duration: 0.1, type: 'sine' },
    ]);
    sandbox.dispose();
    expect(f.frame.remove).toHaveBeenCalledOnce();
    expect(f.removeEventListener).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('resolves pending work and removes timers when disposed', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      sandbox = new SoundSandbox('code', 'css');
    f.ready();
    const result = sandbox.run('error');
    await Promise.resolve();
    sandbox.dispose();
    expect(await result).toEqual([]);
    expect(await sandbox.run('error')).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('fails quietly if the frame cannot initialize', async () => {
    vi.useFakeTimers();
    fixture();
    const sandbox = new SoundSandbox('code', 'css');
    const result = sandbox.run('error');
    await vi.advanceTimersByTimeAsync(2001);
    expect(await result).toEqual([]);
    sandbox.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('bounds queued startup requests and pending frame jobs', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      sandbox = new SoundSandbox('code', 'css');
    const accepted = Array.from({ length: 4 }, () => sandbox.run('playClick'));
    expect(await sandbox.run('error')).toEqual([]);
    f.ready();
    await Promise.resolve();
    expect(f.frame.contentWindow.postMessage).toHaveBeenCalledTimes(4);
    expect(await sandbox.run('error')).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await Promise.all(accepted)).toEqual([[], [], [], []]);
    const next = sandbox.run('error');
    await Promise.resolve();
    expect(f.frame.contentWindow.postMessage).toHaveBeenCalledTimes(5);
    sandbox.dispose();
    expect(await next).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('hides expired effects and immediately cancels visuals when the document is hidden', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      sandbox = new SoundSandbox('code', 'css');
    f.ready();
    const first = sandbox.run('playClick');
    await Promise.resolve();
    expect(f.frame.style.visibility).toBe('visible');
    await vi.advanceTimersByTimeAsync(8000);
    await first;
    expect(f.frame.style.visibility).toBe('hidden');
    expect(f.frame.contentWindow.postMessage).toHaveBeenLastCalledWith(
      { token: 'test-token', type: 'hide' },
      '*'
    );
    const second = sandbox.run('error');
    await Promise.resolve();
    f.hide();
    expect(f.frame.style.visibility).toBe('hidden');
    expect(f.frame.contentWindow.postMessage).toHaveBeenLastCalledWith(
      { token: 'test-token', type: 'hide' },
      '*'
    );
    const hidden = sandbox.run('gameStarted');
    await Promise.resolve();
    expect(f.frame.contentWindow.postMessage.mock.lastCall?.[0].visible).toBe(
      false
    );
    expect(f.frame.style.visibility).toBe('hidden');
    sandbox.dispose();
    await Promise.all([second, hidden]);
    expect(f.document.removeEventListener).toHaveBeenCalledWith(
      'visibilitychange',
      expect.any(Function)
    );
    expect(vi.getTimerCount()).toBe(0);
  });
  it('disables imported styles between effects, including animations on html and body', async () => {
    vi.useFakeTimers();
    const handlers = new Map<string, (event: unknown) => void>();
    const parent = { postMessage: vi.fn() },
      style = { textContent: '', disabled: false },
      body = { textContent: '', append: vi.fn() };
    const context = createContext({
      window: {
        addEventListener: (name: string, cb: (event: unknown) => void) =>
          handlers.set(name, cb),
      },
      document: {
        head: { append: vi.fn() },
        body,
        createElement: (tag: string) =>
          tag === 'style' ? style : { className: '', dataset: {} },
      },
      parent,
      setTimeout,
      clearTimeout,
    });
    const html = soundSandboxDocument(
      'token',
      '',
      'body {animation:pulse 1s infinite}'
    );
    new Script(html.match(/<script>([\s\S]*)<\/script>/)![1]).runInContext(
      context
    );
    expect(style.disabled).toBe(true);
    const run = (visible = true) =>
      handlers.get('message')!({
        source: parent,
        data: {
          type: 'run',
          token: 'token',
          event: 'playClick',
          id: 1,
          visible,
        },
      });
    run();
    expect(style.disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(8000);
    expect(style.disabled).toBe(true);
    run();
    handlers.get('message')!({
      source: parent,
      data: { type: 'hide', token: 'token' },
    });
    expect(style.disabled).toBe(true);
    run(false);
    expect(style.disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('terminates a nonresponding worker after 250 ms and revokes its source', async () => {
    vi.useFakeTimers();
    const handlers = new Map<string, (event: unknown) => void>();
    const parent = { postMessage: vi.fn() },
      terminate = vi.fn(),
      revokeObjectURL = vi.fn();
    let workerCode = '';
    const context = createContext({
      window: {
        addEventListener: (name: string, handler: (event: unknown) => void) =>
          handlers.set(name, handler),
      },
      document: {
        head: { append: vi.fn() },
        body: { textContent: '', append: vi.fn() },
        createElement: () => ({
          textContent: '',
          className: '',
          dataset: {},
          remove: vi.fn(),
        }),
      },
      parent,
      setTimeout,
      clearTimeout,
      Blob: class {
        constructor(parts: string[]) {
          workerCode = parts.join('');
        }
      },
      URL: { createObjectURL: () => 'blob:null/worker', revokeObjectURL },
      Worker: class {
        onmessage?: unknown;
        onerror?: unknown;
        postMessage = vi.fn();
        terminate = terminate;
      },
    });
    const html = soundSandboxDocument(
      'token',
      'self.onSchemaSound = () => [];',
      ''
    );
    new Script(html.match(/<script>([\s\S]*)<\/script>/)![1]).runInContext(
      context
    );
    handlers.get('message')!({
      source: parent,
      data: { token: 'token', type: 'run', event: 'playClick', id: 1 },
    });
    expect(() => new Script(workerCode)).not.toThrow();
    await vi.advanceTimersByTimeAsync(251);
    expect(terminate).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:null/worker');
    expect(parent.postMessage).toHaveBeenLastCalledWith(
      { type: 'notes', token: 'token', id: 1, notes: [] },
      '*'
    );
    handlers.get('pagehide')!({});
    expect(vi.getTimerCount()).toBe(0);
  });
});
