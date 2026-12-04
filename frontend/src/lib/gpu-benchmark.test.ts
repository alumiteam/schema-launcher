import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGPUBenchmark } from './gpu-benchmark';

function gpuEnvironment(renderer = 'ANGLE (Intel UHD Graphics)') {
  let elapsed = 0;
  const canvas = new EventTarget();
  const visibility = new EventTarget() as EventTarget & { hidden: boolean };
  visibility.hidden = false;
  const loseContext = vi.fn();
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    RENDERER: 0x1f01,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    RENDERBUFFER: 0x8d41,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    RGBA4: 0x8056,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    TRIANGLES: 0x0004,
    NO_ERROR: 0,
    getExtension: vi.fn((name: string) =>
      name === 'WEBGL_lose_context'
        ? { loseContext }
        : { UNMASKED_RENDERER_WEBGL: 0x9246 }
    ),
    getParameter: vi.fn(() => renderer),
    isContextLost: vi.fn(() => false),
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    createProgram: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    createFramebuffer: vi.fn(() => ({})),
    createRenderbuffer: vi.fn(() => ({})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    useProgram: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    getUniformLocation: vi.fn(() => ({})),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    bindRenderbuffer: vi.fn(),
    renderbufferStorage: vi.fn(),
    bindFramebuffer: vi.fn(),
    framebufferRenderbuffer: vi.fn(),
    checkFramebufferStatus: vi.fn(() => 0x8cd5),
    viewport: vi.fn(),
    uniform1f: vi.fn(),
    drawArrays: vi.fn(),
    finish: vi.fn(() => {
      elapsed += 6;
    }),
    getError: vi.fn(() => 0),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteFramebuffer: vi.fn(),
    deleteRenderbuffer: vi.fn(),
  };
  const getContext = vi.fn((): typeof gl | null => gl);
  const createElement = vi.fn(() => Object.assign(canvas, { getContext }));
  vi.stubGlobal('document', Object.assign(visibility, { createElement }));
  vi.stubGlobal('performance', { now: () => elapsed });
  return {
    gl,
    canvas,
    visibility,
    getContext,
    createElement,
    loseContext,
    elapsed: () => elapsed,
    advance: (ms: number) => {
      elapsed += ms;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('bounded WebView GPU benchmark', () => {
  it('times completed GPU work, yields between frames and frees every allocation', async () => {
    vi.useFakeTimers();
    const env = gpuEnvironment();
    const sample = runGPUBenchmark();
    // Only warm-up and one frame may run before yielding to the launcher.
    expect(env.gl.finish).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    expect(await sample).toEqual({
      gpuName: 'ANGLE (Intel UHD Graphics)',
      gpuFrameMs: 6,
      gpuStatus: 'measured',
    });
    expect(env.elapsed()).toBeGreaterThanOrEqual(500);
    expect(env.elapsed()).toBeLessThan(1000);
    expect(env.gl.finish.mock.calls.length).toBeLessThanOrEqual(129);
    expect(env.gl.deleteShader).toHaveBeenCalledTimes(2);
    expect(env.gl.deleteProgram).toHaveBeenCalledOnce();
    expect(env.gl.deleteBuffer).toHaveBeenCalledOnce();
    expect(env.gl.deleteFramebuffer).toHaveBeenCalledOnce();
    expect(env.gl.deleteRenderbuffer).toHaveBeenCalledOnce();
    expect(env.loseContext).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('skips hidden windows and unavailable WebGL without manufacturing a score', async () => {
    const env = gpuEnvironment();
    env.visibility.hidden = true;
    expect((await runGPUBenchmark()).gpuStatus).toBe('unavailable');
    expect(env.createElement).not.toHaveBeenCalled();
    env.visibility.hidden = false;
    env.getContext.mockReturnValue(null);
    expect(await runGPUBenchmark()).toEqual({
      gpuName: '',
      gpuFrameMs: 0,
      gpuStatus: 'unavailable',
    });
    expect(env.gl.drawArrays).not.toHaveBeenCalled();
  });

  it('identifies software rendering before running any stress work', async () => {
    const env = gpuEnvironment('ANGLE (Google SwiftShader)');
    expect(await runGPUBenchmark()).toEqual({
      gpuName: 'ANGLE (Google SwiftShader)',
      gpuFrameMs: 0,
      gpuStatus: 'software',
    });
    expect(env.gl.createShader).not.toHaveBeenCalled();
    expect(env.gl.drawArrays).not.toHaveBeenCalled();
    expect(env.loseContext).toHaveBeenCalledOnce();
  });

  it.each(['visibilitychange', 'webglcontextlost'])(
    'discards incomplete measurements after %s',
    async (event) => {
      vi.useFakeTimers();
      const env = gpuEnvironment();
      const sample = runGPUBenchmark();
      const frames = env.gl.drawArrays.mock.calls.length;
      if (event === 'visibilitychange') {
        env.visibility.hidden = true;
        env.visibility.dispatchEvent(new Event(event));
        // A quick hide/show still invalidates the interrupted measurement.
        env.visibility.hidden = false;
      } else {
        env.canvas.dispatchEvent(new Event(event));
      }
      await vi.runAllTimersAsync();
      expect(await sample).toMatchObject({
        gpuFrameMs: 0,
        gpuStatus: 'unavailable',
      });
      expect(env.gl.drawArrays).toHaveBeenCalledTimes(frames);
      expect(env.loseContext).toHaveBeenCalledOnce();
    }
  );

  it('stops scheduling GPU work after the deadline even when a driver stalls', async () => {
    vi.useFakeTimers();
    const env = gpuEnvironment();
    const sample = runGPUBenchmark();
    const frames = env.gl.drawArrays.mock.calls.length;
    env.advance(1000);
    await vi.runAllTimersAsync();
    expect(await sample).toMatchObject({
      gpuFrameMs: 0,
      gpuStatus: 'unavailable',
    });
    expect(env.gl.drawArrays).toHaveBeenCalledTimes(frames);
    expect(env.loseContext).toHaveBeenCalledOnce();
  });

  it('rejects zero or nonfinite timing instead of reporting false GPU performance', async () => {
    vi.useFakeTimers();
    const env = gpuEnvironment();
    env.gl.finish.mockImplementation(() => {});
    const zeroSample = runGPUBenchmark();
    await vi.runAllTimersAsync();
    expect(await zeroSample).toMatchObject({
      gpuFrameMs: 0,
      gpuStatus: 'unavailable',
    });
    expect(env.gl.drawArrays.mock.calls.length).toBeLessThanOrEqual(129);
    env.gl.finish.mockImplementation(() => env.advance(Number.NaN));
    expect(await runGPUBenchmark()).toMatchObject({
      gpuFrameMs: 0,
      gpuStatus: 'unavailable',
    });
  });

  it('cleans up after shader failures and allows a fresh run after completion', async () => {
    vi.useFakeTimers();
    const env = gpuEnvironment();
    env.gl.getShaderParameter.mockReturnValue(false);
    expect((await runGPUBenchmark()).gpuStatus).toBe('unavailable');
    expect(env.gl.deleteShader).toHaveBeenCalledOnce();
    expect(env.loseContext).toHaveBeenCalledOnce();
    env.gl.getShaderParameter.mockReturnValue(true);
    const sample = runGPUBenchmark();
    expect(runGPUBenchmark()).toBe(sample);
    expect(env.createElement).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    expect((await sample).gpuStatus).toBe('measured');
  });
});
