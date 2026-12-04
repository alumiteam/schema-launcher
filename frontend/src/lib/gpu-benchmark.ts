export type GPUBenchmarkSample = {
  gpuName: string;
  gpuFrameMs: number;
  gpuStatus: 'measured' | 'unavailable' | 'software';
};

const FRAMEBUFFER_SIZE = 256;
const TARGET_DURATION_MS = 500;
const MAX_DURATION_MS = 1000;
const MAX_FRAMES = 128;
const SOFTWARE_RENDERER =
  /swiftshader|llvmpipe|softpipe|software|swrast|microsoft basic render|gdi generic|\bwarp\b/i;

const VERTEX_SHADER = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform float seed;
  void main() {
    vec3 state = vec3(gl_FragCoord.xy / 256.0, seed);
    for (int i = 0; i < 32; i++) {
      state = fract(sin(state.zxy * 1.017 +
        vec3(float(i) * 0.113, 0.017, 0.131)) * 13.37);
    }
    gl_FragColor = vec4(state, 1.0);
  }
`;

let pendingBenchmark: Promise<GPUBenchmarkSample> | undefined;

/**
 * Measures a small, fixed WebView/browser WebGL workload. gpuFrameMs includes
 * driver submission and gl.finish() synchronization; it is not Minecraft FPS
 * and does not establish which adapter Java will use on a multi-GPU computer.
 * Unavailable/software results deliberately have no synthetic CPU-based score.
 */
export function runGPUBenchmark(): Promise<GPUBenchmarkSample> {
  pendingBenchmark ??= measureGPU().finally(() => {
    pendingBenchmark = undefined;
  });
  return pendingBenchmark;
}

async function measureGPU(): Promise<GPUBenchmarkSample> {
  let gpuName = '';
  const unavailable = (): GPUBenchmarkSample => ({
    gpuName,
    gpuFrameMs: 0,
    gpuStatus: 'unavailable',
  });
  if (typeof document === 'undefined' || document.hidden) return unavailable();

  let canvas: HTMLCanvasElement | undefined;
  let gl: WebGLRenderingContext | null = null;
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let framebuffer: WebGLFramebuffer | null = null;
  let renderbuffer: WebGLRenderbuffer | null = null;
  let interrupted = false;
  const onVisibility = () => {
    if (document.hidden) interrupted = true;
  };
  const onContextLost = () => {
    interrupted = true;
  };

  try {
    const startedAt = performance.now();
    // An unattached canvas never appears in the launcher or triggers compositing.
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = FRAMEBUFFER_SIZE;
    canvas.addEventListener('webglcontextlost', onContextLost);
    document.addEventListener('visibilitychange', onVisibility);
    gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: true,
      powerPreference: 'high-performance',
    });
    if (!gl || gl.isContextLost()) return unavailable();

    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(
      rendererInfo ? rendererInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER
    );
    gpuName = typeof renderer === 'string' ? renderer.trim().slice(0, 256) : '';
    if (SOFTWARE_RENDERER.test(gpuName))
      return { gpuName, gpuFrameMs: 0, gpuStatus: 'software' };

    const active = () =>
      !interrupted && !document.hidden && !gl!.isContextLost();
    const withinDeadline = () =>
      performance.now() - startedAt < MAX_DURATION_MS;
    const compile = (kind: number, source: string): WebGLShader => {
      const shader = gl!.createShader(kind);
      if (!shader) throw new Error('GPU shader allocation failed');
      shaders.push(shader);
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS))
        throw new Error('GPU shader compilation failed');
      return shader;
    };

    if (!active() || !withinDeadline()) return unavailable();
    const vertexShader = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    if (!active() || !withinDeadline()) return unavailable();
    const fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!active() || !withinDeadline()) return unavailable();
    program = gl.createProgram();
    buffer = gl.createBuffer();
    framebuffer = gl.createFramebuffer();
    renderbuffer = gl.createRenderbuffer();
    if (!program || !buffer || !framebuffer || !renderbuffer)
      return unavailable();

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return unavailable();
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, 'position');
    const seed = gl.getUniformLocation(program, 'seed');
    if (position < 0 || seed === null) return unavailable();
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
    gl.renderbufferStorage(
      gl.RENDERBUFFER,
      gl.RGBA4,
      FRAMEBUFFER_SIZE,
      FRAMEBUFFER_SIZE
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER,
      renderbuffer
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      return unavailable();
    gl.viewport(0, 0, FRAMEBUFFER_SIZE, FRAMEBUFFER_SIZE);
    if (!active() || !withinDeadline() || gl.getError() !== gl.NO_ERROR)
      return unavailable();

    const draw = (value: number) => {
      gl!.uniform1f(seed, value);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      gl!.finish();
    };
    // Exclude shader warm-up and deferred driver work from the reported sample.
    draw(0.125);
    if (!active() || !withinDeadline() || gl.getError() !== gl.NO_ERROR)
      return unavailable();

    const samples: number[] = [];
    for (let frame = 0; frame < MAX_FRAMES; frame++) {
      if (!active() || !withinDeadline()) return unavailable();
      const frameStart = performance.now();
      draw((frame + 1) / MAX_FRAMES);
      const duration = performance.now() - frameStart;
      if (
        !active() ||
        !withinDeadline() ||
        gl.getError() !== gl.NO_ERROR ||
        !Number.isFinite(duration) ||
        duration < 0
      )
        return unavailable();
      // Coarse privacy timers can report zero; never invent a positive score.
      if (duration > 0) samples.push(duration);
      if (performance.now() - startedAt >= TARGET_DURATION_MS) break;
      // Let input, visibility changes and other launcher tasks run between frames.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    if (!active() || !withinDeadline() || samples.length < 3)
      return unavailable();
    samples.sort((a, b) => a - b);
    const middle = Math.floor(samples.length / 2);
    const gpuFrameMs =
      samples.length % 2
        ? samples[middle]
        : (samples[middle - 1] + samples[middle]) / 2;
    return { gpuName, gpuFrameMs, gpuStatus: 'measured' };
  } catch {
    // WebGL may be disabled by policy or rejected by a driver. No CPU fallback.
    return unavailable();
  } finally {
    document.removeEventListener('visibilitychange', onVisibility);
    canvas?.removeEventListener('webglcontextlost', onContextLost);
    if (gl) {
      const cleanup = (release: () => void) => {
        try {
          release();
        } catch {
          // Still release the remaining resources after an individual failure.
        }
      };
      for (const shader of shaders) cleanup(() => gl!.deleteShader(shader));
      if (program) cleanup(() => gl!.deleteProgram(program));
      if (buffer) cleanup(() => gl!.deleteBuffer(buffer));
      if (framebuffer) cleanup(() => gl!.deleteFramebuffer(framebuffer));
      if (renderbuffer) cleanup(() => gl!.deleteRenderbuffer(renderbuffer));
      cleanup(() => gl!.getExtension('WEBGL_lose_context')?.loseContext());
    }
  }
}
