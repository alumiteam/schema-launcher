export interface PanelModule<T> {
  default: T;
}

export interface PanelLoader<T> {
  (): Promise<PanelModule<T>>;
  /** A resolved module can render immediately when its panel opens again. */
  peek(): PanelModule<T> | undefined;
  /** User intent may warm a chunk without making a failed prefetch visible. */
  preload(): void;
}

/** Share an import across intent previews and panel mounts; failed loads retry. */
export function createPanelLoader<T>(
  importer: () => Promise<PanelModule<T>>
): PanelLoader<T> {
  let pending: Promise<PanelModule<T>> | undefined;
  let resolved: PanelModule<T> | undefined;
  const load = (() => {
    if (!pending) {
      pending = Promise.resolve()
        .then(importer)
        .then((module) => {
          resolved = module;
          return module;
        })
        .catch((error: unknown) => {
          pending = undefined;
          throw error;
        });
    }
    return pending;
  }) as PanelLoader<T>;
  load.peek = () => resolved;
  load.preload = () => {
    void load().catch(() => {});
  };
  return load;
}
