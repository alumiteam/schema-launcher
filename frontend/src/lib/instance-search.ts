import { translateInstanceName, type Locale } from './i18n';
import type { Instance } from './model';

/** Build once per library/locale change, then reuse while the user types. */
export function createInstanceSearchIndex(
  instances: Instance[],
  locale: Locale
): string[] {
  return instances.map((item) =>
    `${translateInstanceName(item, locale)} ${item.version} ${item.loader}`.toLocaleLowerCase(
      locale
    )
  );
}
