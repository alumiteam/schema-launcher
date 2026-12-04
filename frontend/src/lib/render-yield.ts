/** Give a pending UI update a paint opportunity before synchronous work starts. */
export function yieldToPaint(): Promise<void> {
  if (
    typeof document === 'undefined' ||
    document.hidden ||
    typeof requestAnimationFrame !== 'function'
  )
    return Promise.resolve();

  return new Promise((resolve) => {
    let finished = false;
    let frame: number | undefined;
    let taskTimer: ReturnType<typeof setTimeout> | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(taskTimer);
      clearTimeout(fallbackTimer);
      resolve();
    };
    // A minimized WebView can suspend animation frames after the call starts.
    fallbackTimer = setTimeout(finish, 100);
    frame = requestAnimationFrame(() => {
      if (finished) return;
      frame = undefined;
      // Resolving inside the frame would resume work before that frame paints.
      taskTimer = setTimeout(finish, 0);
    });
  });
}
