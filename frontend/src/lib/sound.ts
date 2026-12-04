import {
  SOUND_EVENTS,
  type SoundEvent,
  type SoundSettings,
} from './experience';
import { SoundSandbox, type SoundNote } from './soundSandbox';

const melodies: Record<SoundEvent, number[]> = {
  playClick: [440, 660],
  gameStarted: [330, 440, 660, 880],
  error: [220, 147],
  profileSwitch: [523, 659],
  welcomeComplete: [523, 659, 784, 1047],
};
const MAX_PLAYBACKS = 4;
// Keep the device warm across ordinary UI interactions instead of restarting it
// between every short effect. Still release the audio thread after inactivity.
const IDLE_DELAY = 5000;
interface Voice {
  oscillator: OscillatorNode;
  gain?: GainNode;
}
interface Playback {
  context?: AudioContext;
  audio?: HTMLAudioElement;
  voices: Set<Voice>;
  timer?: ReturnType<typeof setTimeout>;
  clear: () => void;
}

/** User-gesture initialized audio; imported JS only runs in a network-disabled sandbox worker. */
export class SoundRuntime {
  private context?: AudioContext;
  private suspending?: Promise<void>;
  private resuming?: Promise<void>;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private playbacks = new Set<Playback>();
  private lastPlayed: Partial<Record<SoundEvent, number>> = {};
  private previous?: SoundSettings;
  private disposed = false;
  private sandbox?: SoundSandbox;
  constructor(
    private readonly settings: () => SoundSettings,
    private readonly onScriptStatus?: (status: 'ready' | 'failed') => void,
    private readonly idleDelay = IDLE_DELAY
  ) {}

  /** True when the audio engine has not yet been unlocked by a user gesture. */
  needsGestureUnlock(): boolean {
    const settings = this.settings();
    if (
      this.disposed ||
      !settings.enabled ||
      settings.volume <= 0 ||
      (settings.theme === 'custom' &&
        SOUND_EVENTS.every((event) => !!settings.clips[event]))
    )
      return false;
    return !this.context || this.resuming !== undefined;
  }

  /** Call from a reactive effect so removed sources are released without another play. */
  syncSettings(): void {
    if (this.disposed) return;
    const settings = this.settings();
    const changed =
      this.previous &&
      (this.previous.theme !== settings.theme ||
        this.previous.script !== settings.script ||
        this.previous.stylesheet !== settings.stylesheet ||
        SOUND_EVENTS.some(
          (event) => this.previous!.clips[event] !== settings.clips[event]
        ));
    if (
      !this.previous ||
      changed ||
      this.previous.enabled !== settings.enabled ||
      this.previous.volume !== settings.volume
    ) {
      this.previous = { ...settings, clips: { ...settings.clips } };
    }
    if (changed || !settings.enabled || settings.volume <= 0) {
      for (const playback of this.playbacks) playback.clear();
      this.lastPlayed = {};
    }
    if (
      !settings.enabled ||
      settings.volume <= 0 ||
      settings.theme !== 'custom' ||
      !(settings.script || settings.stylesheet) ||
      !this.sandbox?.matches(settings.script, settings.stylesheet)
    ) {
      this.sandbox?.dispose();
      this.sandbox = undefined;
    }
  }

  private disconnect(voice: Voice, stop = false) {
    voice.oscillator.onended = null;
    if (stop) {
      try {
        voice.oscillator.stop();
      } catch {
        /* A node that has already ended needs only disconnecting. */
      }
    }
    voice.oscillator.disconnect();
    voice.gain?.disconnect();
  }

  private reserve(): Playback | undefined {
    if (this.playbacks.size >= MAX_PLAYBACKS) return;
    const playback: Playback = {
      voices: new Set(),
      clear: () => {
        if (!this.playbacks.delete(playback)) return;
        clearTimeout(playback.timer);
        if (playback.audio) {
          const audio = playback.audio;
          playback.audio = undefined;
          audio.onended = null;
          audio.onerror = null;
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
        }
        for (const voice of playback.voices) this.disconnect(voice, true);
        playback.voices.clear();
        playback.context = undefined;
        this.scheduleIdle();
      },
    };
    this.playbacks.add(playback);
    // Pending resume/startup must not reserve a slot indefinitely either.
    playback.timer = setTimeout(playback.clear, 8000);
    return playback;
  }

  private scheduleIdle() {
    const context = this.context;
    if (
      this.disposed ||
      !context ||
      context.state === 'closed' ||
      [...this.playbacks].some((playback) => playback.context === context)
    )
      return;
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      if (
        this.disposed ||
        this.context !== context ||
        context.state !== 'running' ||
        [...this.playbacks].some((playback) => playback.context === context)
      )
        return;
      // A new play waits for this transition before resuming the same context.
      const suspending = context.suspend().catch(() => {});
      this.suspending = suspending;
      void suspending.then(() => {
        if (this.suspending === suspending) this.suspending = undefined;
      });
    }, this.idleDelay);
  }

  /** Unlock audio during a pointer/key gesture, before rendering or async work. */
  prepare(): void {
    const settings = this.settings();
    if (
      this.disposed ||
      !settings.enabled ||
      settings.volume <= 0 ||
      (typeof navigator !== 'undefined' &&
        navigator.userActivation &&
        !navigator.userActivation.isActive) ||
      (this.context?.state === 'running' && !this.suspending) ||
      (settings.theme === 'custom' &&
        SOUND_EVENTS.every((event) => !!settings.clips[event]))
    )
      return;
    // An earlier automatic event can leave resume pending behind autoplay.
    // Retry in this gesture instead of waiting on that blocked attempt.
    void this.awake(undefined, true)
      .catch(() => {})
      .finally(() => this.scheduleIdle());
  }

  private async awake(
    playback?: Playback,
    gesture = false
  ): Promise<AudioContext | undefined> {
    const context = (this.context ??= new AudioContext({
      latencyHint: 'interactive',
    }));
    if (playback) playback.context = context;
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    if (this.suspending) await this.suspending;
    if ((playback && !this.playbacks.has(playback)) || this.disposed) {
      this.scheduleIdle();
      return;
    }
    if (context.state !== 'running') {
      const resuming = (this.resuming = gesture
        ? context.resume()
        : (this.resuming ?? context.resume()));
      try {
        await resuming;
      } finally {
        if (this.resuming === resuming) this.resuming = undefined;
      }
    }
    if (
      (playback && !this.playbacks.has(playback)) ||
      this.disposed ||
      context.state !== 'running'
    ) {
      this.scheduleIdle();
      return;
    }
    return context;
  }

  async play(event: SoundEvent): Promise<void> {
    if (this.disposed) return;
    this.syncSettings();
    const settings = this.settings();
    if (this.disposed || !settings.enabled || settings.volume <= 0) return;
    const now = Date.now();
    if (now - (this.lastPlayed[event] ?? -Infinity) < 150) return;
    const playback = this.reserve();
    if (!playback) return;
    this.lastPlayed[event] = now;
    try {
      const clip = settings.theme === 'custom' && settings.clips[event];
      let customNotes: SoundNote[] | undefined;
      let context: AudioContext | undefined;
      if (
        settings.theme === 'custom' &&
        (settings.script || settings.stylesheet)
      ) {
        this.sandbox ??= new SoundSandbox(settings.script, settings.stylesheet);
        if (!clip && settings.script) {
          // Start resuming during the user gesture, in parallel with worker startup.
          [context, customNotes] = await Promise.all([
            this.awake(playback),
            this.sandbox.run(event),
          ]);
          this.syncSettings();
          if (!this.playbacks.has(playback)) return;
          this.onScriptStatus?.(customNotes.length ? 'ready' : 'failed');
        } else void this.sandbox.run(event);
      }
      if (clip) {
        const audio = new Audio(clip);
        playback.audio = audio;
        audio.volume = settings.volume;
        audio.onended = playback.clear;
        audio.onerror = playback.clear;
        // Install the limit before play(), including a play promise that never settles.
        clearTimeout(playback.timer);
        playback.timer = setTimeout(playback.clear, 8000);
        await audio.play();
        return;
      }
      context ??= await this.awake(playback);
      this.syncSettings();
      if (!context || !this.playbacks.has(playback)) return;
      if (customNotes && !customNotes.length) {
        playback.clear();
        return;
      }
      const start = context.currentTime + 0.01,
        duration = settings.theme === 'futuristic' ? 0.1 : 0.065;
      const notes =
        customNotes ??
        melodies[event].map(
          (frequency) =>
            ({
              frequency,
              duration,
              type: settings.theme === 'futuristic' ? 'sine' : 'square',
            }) as SoundNote
        );
      let offset = 0;
      for (const note of notes) {
        const noteStart = start + offset,
          noteEnd = noteStart + note.duration;
        offset += note.duration;
        const voice: Voice = { oscillator: context.createOscillator() };
        playback.voices.add(voice);
        const oscillator = voice.oscillator,
          gain = (voice.gain = context.createGain());
        oscillator.type = note.type;
        oscillator.frequency.setValueAtTime(note.frequency, noteStart);
        if (!customNotes && settings.theme === 'futuristic')
          oscillator.frequency.exponentialRampToValueAtTime(
            note.frequency * 1.3,
            noteEnd
          );
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.exponentialRampToValueAtTime(
          settings.volume * 0.15,
          noteStart + Math.min(0.008, note.duration / 3)
        );
        gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => {
          this.disconnect(voice);
          playback.voices.delete(voice);
          if (!playback.voices.size) playback.clear();
        };
        oscillator.start(noteStart);
        oscillator.stop(noteEnd);
      }
      // Release nodes even when a device fails to deliver ended events.
      clearTimeout(playback.timer);
      playback.timer = setTimeout(playback.clear, offset * 1000 + 250);
    } catch {
      const current = this.playbacks.has(playback);
      playback.clear();
      if (
        current &&
        settings.theme === 'custom' &&
        settings.script &&
        !settings.clips[event]
      )
        this.onScriptStatus?.('failed');
      /* A muted or unsupported audio device must never prevent launching. */
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.sandbox?.dispose();
    this.sandbox = undefined;
    for (const playback of this.playbacks) playback.clear();
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.previous = undefined;
    this.lastPlayed = {};
    const context = this.context;
    this.context = undefined;
    this.suspending = undefined;
    this.resuming = undefined;
    void context?.close().catch(() => {});
  }
}
