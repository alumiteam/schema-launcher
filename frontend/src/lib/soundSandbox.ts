import { SOUND_EVENTS, type SoundEvent } from './experience';

export interface SoundNote {
  frequency: number;
  duration: number;
  type: OscillatorType;
}
const waves = ['sine', 'square', 'sawtooth', 'triangle'];

/** Imported code can only describe a bounded melody; it never receives the AudioContext. */
export function validateSoundNotes(value: unknown): SoundNote[] {
  if (!Array.isArray(value) || value.length > 64) return [];
  const notes: SoundNote[] = [];
  let total = 0;
  for (const item of value) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.frequency !== 'number' ||
      !Number.isFinite(item.frequency) ||
      item.frequency < 20 ||
      item.frequency > 20000 ||
      typeof item.duration !== 'number' ||
      !Number.isFinite(item.duration) ||
      item.duration < 0.005 ||
      item.duration > 2
    )
      continue;
    const duration = Math.min(item.duration, 8 - total);
    if (duration < 0.005) break;
    notes.push({
      frequency: item.frequency,
      duration,
      type: waves.includes(item.type) ? (item.type as OscillatorType) : 'sine',
    });
    total += duration;
  }
  return notes;
}

/** JSON data is escaped before interpolation, including closing-script sequences. */
function inlineJSON(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
export function soundSandboxDocument(
  token: string,
  script: string,
  stylesheet: string
): string {
  const config = inlineJSON({ token, script, stylesheet });
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; media-src data:; img-src data:; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;background:transparent;overflow:hidden;pointer-events:none}.schema-sound-effect{position:fixed;inset:0;pointer-events:none}</style></head><body><script>
  'use strict';
  const config = ${config};
  const style = document.createElement('style'); style.textContent = config.stylesheet; document.head.append(style); style.disabled = true;
  const jobs = new Set(); let effectTimer;
  function hideEffect() { clearTimeout(effectTimer); document.body.textContent = ''; style.disabled = true; }
  const validEvents = ${inlineJSON(SOUND_EVENTS)};
  const workerEnd = '\\n;self.addEventListener("message", async function(message) { try { const api = Object.freeze({ note: (frequency,duration,type="sine") => ({frequency,duration,type}) }); const notes = typeof self.onSchemaSound === "function" ? await self.onSchemaSound(message.data.event, api) : []; self.postMessage({notes: Array.isArray(notes) && notes.length <= 64 ? notes : []}); } catch { self.postMessage({notes: []}); } });';
  window.addEventListener('message', function(message) {
    const data = message.data;
    if (message.source !== parent || !data || data.token !== config.token) return;
    if (data.type === 'hide') { hideEffect(); return; }
    if (data.type !== 'run' || !validEvents.includes(data.event) || !Number.isSafeInteger(data.id)) return;
    hideEffect();
    if (data.visible !== false) {
      style.disabled = false;
      const effect = document.createElement('div'); effect.className = 'schema-sound-effect'; effect.dataset.event = data.event; document.body.append(effect);
      effectTimer = setTimeout(hideEffect, 8000);
    }
    if (!config.script || jobs.size >= 4) { parent.postMessage({type:'notes',token:config.token,id:data.id,notes:[]}, '*'); return; }
    let worker, url, timer, finished = false;
    function finish(notes) {
      if (finished) return; finished = true; clearTimeout(timer); worker?.terminate(); if (url) URL.revokeObjectURL(url); jobs.delete(finish);
      parent.postMessage({type:'notes',token:config.token,id:data.id,notes: Array.isArray(notes) && notes.length <= 64 ? notes : []}, '*');
    }
    jobs.add(finish);
    try {
      url = URL.createObjectURL(new Blob(["'use strict';\\n", config.script, workerEnd], {type:'text/javascript'}));
      worker = new Worker(url); timer = setTimeout(() => finish([]), 250);
      worker.onmessage = result => finish(result.data?.notes); worker.onerror = () => finish([]); worker.postMessage({event:data.event});
    } catch { finish([]); }
  });
  window.addEventListener('pagehide', () => { for (const finish of jobs) finish([]); hideEffect(); });
  parent.postMessage({type:'ready',token:config.token}, '*');
  </script></body></html>`;
}

/** Opaque-origin frame + network-disabled workers contain user JS and CSS away from host window. */
export class SoundSandbox {
  private frame: HTMLIFrameElement;
  private token = crypto.randomUUID();
  private ready: Promise<boolean>;
  private readyResolve!: (ready: boolean) => void;
  private readyTimer: ReturnType<typeof setTimeout>;
  private hideTimer?: ReturnType<typeof setTimeout>;
  private id = 0;
  private inFlight = 0;
  private disposed = false;
  private pending = new Map<
    number,
    {
      resolve: (notes: SoundNote[]) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(
    private readonly script: string,
    private readonly stylesheet: string
  ) {
    this.ready = new Promise((resolve) => {
      this.readyResolve = resolve;
    });
    this.frame = document.createElement('iframe');
    this.frame.setAttribute('sandbox', 'allow-scripts');
    this.frame.setAttribute('aria-hidden', 'true');
    this.frame.tabIndex = -1;
    this.frame.setAttribute('referrerpolicy', 'no-referrer');
    this.frame.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;border:0;pointer-events:none;z-index:40;background:transparent;visibility:hidden';
    this.frame.srcdoc = soundSandboxDocument(this.token, script, stylesheet);
    window.addEventListener('message', this.message);
    document.addEventListener('visibilitychange', this.visibility);
    this.readyTimer = setTimeout(() => this.readyResolve(false), 2000);
    document.body.append(this.frame);
  }
  matches(script: string, stylesheet: string) {
    return this.script === script && this.stylesheet === stylesheet;
  }
  private message = (event: MessageEvent) => {
    const data = event.data;
    if (
      this.disposed ||
      event.source !== this.frame.contentWindow ||
      !data ||
      data.token !== this.token
    )
      return;
    if (data.type === 'ready') {
      clearTimeout(this.readyTimer);
      this.readyResolve(true);
      return;
    }
    if (data.type !== 'notes' || !Number.isSafeInteger(data.id)) return;
    const pending = this.pending.get(data.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(data.id);
    pending.resolve(validateSoundNotes(data.notes));
  };
  private hide = () => {
    clearTimeout(this.hideTimer);
    this.hideTimer = undefined;
    this.frame.style.visibility = 'hidden';
    this.frame.contentWindow?.postMessage(
      { token: this.token, type: 'hide' },
      '*'
    );
  };
  private visibility = () => {
    if (document.hidden) this.hide();
  };
  async run(event: SoundEvent): Promise<SoundNote[]> {
    if (this.disposed || this.inFlight >= 4) return [];
    this.inFlight++;
    try {
      if (!(await this.ready) || this.disposed) return [];
      const id = ++this.id;
      const visible = !document.hidden;
      if (visible) {
        this.frame.style.visibility = 'visible';
        clearTimeout(this.hideTimer);
        this.hideTimer = setTimeout(this.hide, 8000);
      } else this.hide();
      return await new Promise<SoundNote[]>((resolve) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          resolve([]);
        }, 1000);
        this.pending.set(id, { resolve, timer });
        try {
          if (!this.frame.contentWindow) throw new Error('Missing sound frame');
          this.frame.contentWindow.postMessage(
            { token: this.token, type: 'run', id, event, visible },
            '*'
          );
        } catch {
          clearTimeout(timer);
          this.pending.delete(id);
          resolve([]);
        }
      });
    } finally {
      this.inFlight--;
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.readyTimer);
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.readyResolve(false);
    window.removeEventListener('message', this.message);
    document.removeEventListener('visibilitychange', this.visibility);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve([]);
    }
    this.pending.clear();
    this.frame.remove();
  }
}
