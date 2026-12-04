import { describe, expect, it, vi } from 'vitest';
import { readBoundedResponse } from './bounded-response';
import { audioPollIntervals, startVisiblePolling } from './performance';

describe('catalog response limits', () => {
  it('decodes UTF-8 split between chunks without retaining duplicate byte buffers', async () => {
    const bytes = new TextEncoder().encode('{"name":"Схема"}');
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, 10));
          controller.enqueue(bytes.slice(10));
          controller.close();
        },
      })
    );
    expect(await readBoundedResponse(response, 100, 'limit')).toBe(
      '{"name":"Схема"}'
    );
  });
  it('cancels streaming data when actual bytes exceed the limit without a Content-Length', async () => {
    const cancel = vi.fn();
    let reads = 0;
    const response = new Response(
      new ReadableStream({
        pull(controller) {
          reads++;
          controller.enqueue(new Uint8Array(4));
        },
        cancel,
      })
    );
    await expect(
      readBoundedResponse(response, 5, 'catalog.response')
    ).rejects.toThrow('catalog.response');
    expect(cancel).toHaveBeenCalledOnce();
    expect(reads).toBeLessThanOrEqual(3);
  });
  it('rejects an oversized declared body before reading it', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }), {
      headers: { 'content-length': '1000000' },
    });
    await expect(
      readBoundedResponse(response, 10, 'catalog.invalid')
    ).rejects.toThrow('catalog.invalid');
    expect(cancel).toHaveBeenCalledOnce();
  });
});

it('limits media polling to one request per second and reduces economy spectrum reads', async () => {
  vi.useFakeTimers();
  const task = vi.fn(async () => {});
  const visibility = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
  const intervals = audioPollIntervals(false);
  expect(intervals.spectrum).toBe(250);
  expect(audioPollIntervals(true).spectrum).toBe(50);
  const stop = startVisiblePolling(task, intervals.media, visibility);
  try {
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).toHaveBeenCalledTimes(11);
  } finally {
    stop();
    vi.useRealTimers();
  }
});
