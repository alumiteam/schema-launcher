/** Stop oversized catalog responses while streaming, before decoding the full body. */
export async function readBoundedResponse(
  response: Response,
  limit: number,
  errorCode: string
): Promise<string> {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => {});
    throw new Error(errorCode);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error(errorCode);
  const decoder = new TextDecoder();
  let bytes = 0,
    text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(errorCode);
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
