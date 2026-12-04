import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultExperience, SOUND_EVENTS } from './experience';
import { SoundRuntime } from './sound';

const sandbox = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }));
vi.mock('./soundSandbox', () => ({
  SoundSandbox: class {
    constructor(
      private script: string,
      private stylesheet: string
    ) {}
    matches(script: string, stylesheet: string) {
      return script === this.script && stylesheet === this.stylesheet;
    }
    run = sandbox.run;
    dispose = sandbox.dispose;
  },
}));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}
function fixture(
  options: {
    play?: () => Promise<void>;
    resume?: () => Promise<void>;
    suspend?: () => Promise<void>;
    failGain?: boolean;
  } = {}
) {
  const settings = createDefaultExperience().sound;
  settings.enabled = true;
  const clips: TestAudio[] = [],
    contexts: TestContext[] = [];
  class TestAudio {
    src: string;
    volume = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn(() => options.play?.() ?? Promise.resolve());
    pause = vi.fn();
    load = vi.fn();
    removeAttribute = vi.fn(() => (this.src = ''));
    constructor(src: string) {
      this.src = src;
      clips.push(this);
    }
  }
  const parameter = () => ({
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  class TestOscillator {
    type = 'sine';
    frequency = parameter();
    onended: (() => void) | null = null;
    connect = vi.fn();
    disconnect = vi.fn();
    start = vi.fn();
    stop = vi.fn();
  }
  class TestGain {
    gain = parameter();
    connect = vi.fn();
    disconnect = vi.fn();
  }
  class TestContext {
    state = 'suspended';
    currentTime = 0;
    destination = {};
    oscillators: TestOscillator[] = [];
    gains: TestGain[] = [];
    resume = vi.fn(async () => {
      await options.resume?.();
      this.state = 'running';
    });
    suspend = vi.fn(async () => {
      await options.suspend?.();
      this.state = 'suspended';
    });
    close = vi.fn(async () => {
      this.state = 'closed';
    });
    createOscillator = vi.fn(() => {
      const oscillator = new TestOscillator();
      this.oscillators.push(oscillator);
      return oscillator;
    });
    createGain = vi.fn(() => {
      if (options.failGain) throw new Error('Device failed');
      const gain = new TestGain();
      this.gains.push(gain);
      return gain;
    });
    constructor() {
      contexts.push(this);
    }
  }
  vi.stubGlobal('Audio', TestAudio);
  vi.stubGlobal('AudioContext', TestContext);
  const status = vi.fn();
  const runtime = new SoundRuntime(() => settings, status);
  return { settings, clips, contexts, runtime, status };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  sandbox.run.mockReset().mockResolvedValue([]);
  sandbox.dispose.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('sound runtime resource ownership', () => {
  it.each(['futuristic', 'retro'] as const)(
    'plays a short Welcome completion chime with the %s theme',
    async (theme) => {
      const f = fixture();
      f.settings.theme = theme;
      await f.runtime.play('welcomeComplete');
      const context = f.contexts[0];
      expect(
        context.oscillators.map(
          (oscillator) => oscillator.frequency.setValueAtTime.mock.calls[0][0]
        )
      ).toEqual([523, 659, 784, 1047]);
      const duration = theme === 'futuristic' ? 0.1 : 0.065;
      context.oscillators.forEach((oscillator, index) => {
        expect(oscillator.type).toBe(
          theme === 'futuristic' ? 'sine' : 'square'
        );
        expect(oscillator.start.mock.calls[0][0]).toBeCloseTo(
          0.01 + duration * index
        );
        expect(oscillator.stop.mock.calls[0][0]).toBeCloseTo(
          0.01 + duration * (index + 1)
        );
      });
      expect(
        context.gains[0].gain.exponentialRampToValueAtTime
      ).toHaveBeenCalledWith(f.settings.volume * 0.15, expect.any(Number));
      f.runtime.dispose();
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it.each(['disabled', 'zero-volume'] as const)(
    'keeps Welcome completion silent with %s sound settings',
    async (preference) => {
      const f = fixture();
      f.settings.theme = 'custom';
      f.settings.script = 'custom melody';
      f.settings.clips.welcomeComplete = 'data:audio/wav;base64,AAAA';
      if (preference === 'disabled') f.settings.enabled = false;
      else f.settings.volume = 0;
      f.runtime.prepare();
      await f.runtime.play('welcomeComplete');
      expect(f.contexts).toHaveLength(0);
      expect(f.clips).toHaveLength(0);
      expect(sandbox.run).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      f.runtime.dispose();
    }
  );

  it('plays a custom Welcome completion clip at the saved volume', async () => {
    const f = fixture();
    f.settings.theme = 'custom';
    f.settings.volume = 0.23;
    f.settings.clips.welcomeComplete = 'data:audio/wav;base64,AAAA';
    await f.runtime.play('welcomeComplete');
    expect(f.clips[0].src).toBe(f.settings.clips.welcomeComplete);
    expect(f.clips[0].volume).toBe(0.23);
    expect(f.clips[0].play).toHaveBeenCalledOnce();
    expect(f.contexts).toHaveLength(0);
    f.runtime.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases rejected clips and their timers across repeated playback', async () => {
    const f = fixture({ play: () => Promise.reject(new Error('No device')) });
    f.settings.theme = 'custom';
    f.settings.clips.playClick = 'data:audio/wav;base64,AAAA';
    for (let i = 0; i < 50; i++) {
      await f.runtime.play('playClick');
      expect(vi.getTimerCount()).toBe(0);
      vi.setSystemTime((i + 1) * 151);
    }
    expect(f.clips).toHaveLength(50);
    for (const clip of f.clips) {
      expect(clip.src).toBe('');
      expect(clip.onended).toBeNull();
      expect(clip.onerror).toBeNull();
      expect(clip.pause).toHaveBeenCalledOnce();
      expect(clip.load).toHaveBeenCalledOnce();
    }
    expect(f.contexts).toHaveLength(0);
    f.runtime.dispose();
  });

  it.each(['onended', 'onerror'] as const)(
    'clears a clip on %s even before its play promise settles',
    async (event) => {
      const playing = deferred(),
        f = fixture({ play: () => playing.promise });
      f.settings.theme = 'custom';
      f.settings.clips.error = 'data:audio/wav;base64,AAAA';
      const play = f.runtime.play('error');
      f.clips[0][event]?.();
      expect(vi.getTimerCount()).toBe(0);
      playing.resolve();
      await play;
      expect(vi.getTimerCount()).toBe(0);
      expect(f.clips[0].src).toBe('');
      f.runtime.dispose();
    }
  );

  it('bounds clips with hanging play promises and releases them on timeout or disposal', async () => {
    const playing = deferred(),
      f = fixture({ play: () => playing.promise });
    f.settings.theme = 'custom';
    for (const event of SOUND_EVENTS)
      f.settings.clips[event] = 'data:audio/wav;base64,AAAA';
    const plays = SOUND_EVENTS.map((event) => f.runtime.play(event));
    vi.setSystemTime(151);
    await f.runtime.play('playClick');
    expect(f.clips).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(4);
    await vi.advanceTimersByTimeAsync(8000);
    expect(f.clips.every((clip) => !clip.src)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const next = f.runtime.play('playClick');
    expect(f.clips).toHaveLength(5);
    f.runtime.dispose();
    expect(vi.getTimerCount()).toBe(0);
    playing.resolve();
    await Promise.all([...plays, next]);
    expect(vi.getTimerCount()).toBe(0);
    await f.runtime.play('error');
    expect(f.clips).toHaveLength(5);
  });

  it('disconnects ended nodes, suspends the idle engine and resumes it for the next gesture', async () => {
    const f = fixture();
    await f.runtime.play('playClick');
    const context = f.contexts[0];
    expect(context.oscillators).toHaveLength(2);
    for (const oscillator of context.oscillators) oscillator.onended?.();
    for (const oscillator of context.oscillators) {
      expect(oscillator.disconnect).toHaveBeenCalledOnce();
      expect(oscillator.onended).toBeNull();
    }
    expect(
      context.gains.every((gain) => gain.disconnect.mock.calls.length === 1)
    ).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(context.suspend).toHaveBeenCalledOnce();
    expect(context.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    await f.runtime.play('error');
    expect(f.contexts).toHaveLength(1);
    expect(context.resume).toHaveBeenCalledTimes(2);
    f.runtime.dispose();
    f.runtime.dispose();
    expect(context.close).toHaveBeenCalledOnce();
    expect(
      context.oscillators
        .slice(2)
        .every((oscillator) => oscillator.onended === null)
    ).toBe(true);
    expect(
      context.gains.every((gain) => gain.disconnect.mock.calls.length === 1)
    ).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds overlapping custom melodies and cleans nodes if ended events never arrive', async () => {
    const f = fixture();
    f.settings.theme = 'custom';
    f.settings.script = 'custom melody';
    sandbox.run.mockResolvedValue(
      Array.from({ length: 64 }, () => ({
        frequency: 440,
        duration: 0.005,
        type: 'sine',
      }))
    );
    await Promise.all(SOUND_EVENTS.map((event) => f.runtime.play(event)));
    vi.setSystemTime(151);
    await f.runtime.play('playClick');
    const context = f.contexts[0];
    expect(context.oscillators).toHaveLength(256);
    expect(sandbox.run).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(6000);
    expect(
      context.oscillators.every(
        (oscillator) => oscillator.disconnect.mock.calls.length === 1
      )
    ).toBe(true);
    expect(
      context.gains.every((gain) => gain.disconnect.mock.calls.length === 1)
    ).toBe(true);
    expect(context.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    f.runtime.dispose();
  });

  it('does not create nodes after disposal while resume is pending', async () => {
    const resuming = deferred(),
      f = fixture({ resume: () => resuming.promise });
    const play = f.runtime.play('playClick');
    f.runtime.dispose();
    resuming.resolve();
    await play;
    expect(f.contexts[0].createOscillator).not.toHaveBeenCalled();
    expect(f.contexts[0].close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases reservations if resume never settles and ignores its eventual late result', async () => {
    const resuming = deferred(),
      f = fixture({ resume: () => resuming.promise });
    const plays = SOUND_EVENTS.map((event) => f.runtime.play(event));
    expect(vi.getTimerCount()).toBe(4);
    await vi.advanceTimersByTimeAsync(13000);
    expect(vi.getTimerCount()).toBe(0);
    resuming.resolve();
    await Promise.all(plays);
    expect(f.contexts[0].oscillators).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.contexts[0].state).toBe('suspended');
    await f.runtime.play('playClick');
    expect(f.contexts[0].oscillators).toHaveLength(2);
    f.runtime.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('invalidates pending scripts and releases the sandbox immediately on a setting change', async () => {
    let resolve!: (notes: unknown[]) => void;
    sandbox.run.mockReturnValue(new Promise((done) => (resolve = done)));
    const f = fixture();
    f.settings.theme = 'custom';
    f.settings.script = 'old source';
    const play = f.runtime.play('playClick');
    f.settings.script = 'new source';
    f.runtime.syncSettings();
    expect(sandbox.dispose).toHaveBeenCalledOnce();
    resolve([{ frequency: 440, duration: 0.1, type: 'sine' }]);
    await play;
    expect(f.contexts[0].createOscillator).not.toHaveBeenCalled();
    expect(f.status).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.contexts[0].state).toBe('suspended');
    f.runtime.dispose();
  });

  it('releases an active clip when sounds are disabled without another playback', async () => {
    const f = fixture();
    f.settings.theme = 'custom';
    f.settings.clips.error = 'data:audio/wav;base64,AAAA';
    await f.runtime.play('error');
    f.settings.enabled = false;
    f.runtime.syncSettings();
    expect(f.clips[0].src).toBe('');
    expect(vi.getTimerCount()).toBe(0);
    f.runtime.dispose();
  });

  it('waits for an idle suspend in progress before resuming new audio', async () => {
    const suspending = deferred(),
      f = fixture({ suspend: () => suspending.promise });
    await f.runtime.play('playClick');
    const context = f.contexts[0];
    for (const oscillator of context.oscillators) oscillator.onended?.();
    await vi.advanceTimersByTimeAsync(5000);
    const play = f.runtime.play('error');
    await Promise.resolve();
    expect(context.oscillators).toHaveLength(2);
    suspending.resolve();
    await play;
    expect(context.resume).toHaveBeenCalledTimes(2);
    expect(context.state).toBe('running');
    expect(context.oscillators).toHaveLength(4);
    f.runtime.dispose();
  });

  it('cleans a partially allocated voice when the audio device fails', async () => {
    const f = fixture({ failGain: true });
    await f.runtime.play('error');
    const context = f.contexts[0];
    expect(context.oscillators[0].disconnect).toHaveBeenCalledOnce();
    expect(context.oscillators[0].stop).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5000);
    expect(context.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    f.runtime.dispose();
  });

  it('keeps audio warm between normal clicks and suspends after inactivity', async () => {
    const f = fixture();
    await f.runtime.play('profileSwitch');
    const context = f.contexts[0];
    for (const oscillator of context.oscillators) oscillator.onended?.();
    await vi.advanceTimersByTimeAsync(1000);
    expect(context.suspend).not.toHaveBeenCalled();
    await f.runtime.play('profileSwitch');
    expect(f.contexts).toHaveLength(1);
    expect(context.resume).toHaveBeenCalledOnce();
    for (const oscillator of context.oscillators.slice(2))
      oscillator.onended?.();
    await vi.advanceTimersByTimeAsync(4999);
    expect(context.suspend).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(context.suspend).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    f.runtime.dispose();
  });

  it('unlocks on a gesture and shares a pending resume with concurrent effects', async () => {
    const resuming = deferred(),
      f = fixture({ resume: () => resuming.promise });
    f.runtime.prepare();
    const context = f.contexts[0];
    expect(context.resume).toHaveBeenCalledOnce();
    const plays = [f.runtime.play('profileSwitch'), f.runtime.play('error')];
    expect(context.resume).toHaveBeenCalledOnce();
    resuming.resolve();
    await Promise.all(plays);
    expect(context.oscillators).toHaveLength(4);
    expect(context.suspend).not.toHaveBeenCalled();
    f.runtime.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases a prepared engine without a sound and respects mute preferences', async () => {
    const f = fixture();
    f.settings.enabled = false;
    f.runtime.prepare();
    expect(f.contexts).toHaveLength(0);
    f.settings.enabled = true;
    f.settings.volume = 0;
    f.runtime.prepare();
    expect(f.contexts).toHaveLength(0);
    f.settings.volume = 0.35;
    f.runtime.prepare();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.contexts[0].oscillators).toHaveLength(0);
    expect(f.contexts[0].state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    f.runtime.dispose();
  });

  it('retries an autoplay-blocked resume in an active user gesture', async () => {
    const blocked = deferred();
    let attempts = 0;
    const f = fixture({
      resume: () => (++attempts === 1 ? blocked.promise : Promise.resolve()),
    });
    const activation = { isActive: false };
    vi.stubGlobal('navigator', { userActivation: activation });
    f.runtime.prepare();
    expect(f.contexts).toHaveLength(0);
    const earlyError = f.runtime.play('error');
    expect(f.contexts[0].resume).toHaveBeenCalledOnce();
    activation.isActive = true;
    f.runtime.prepare();
    await f.runtime.play('profileSwitch');
    expect(f.contexts[0].resume).toHaveBeenCalledTimes(2);
    expect(f.contexts[0].oscillators).toHaveLength(2);
    blocked.resolve();
    await earlyError;
    expect(f.contexts[0].oscillators).toHaveLength(4);
    f.runtime.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
