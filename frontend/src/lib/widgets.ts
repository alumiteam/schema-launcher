export interface ServerEntry {
  id: string;
  name: string;
  address: string;
}
export interface DiscordSettings {
  enabled: boolean;
  applicationId: string;
  details: string;
  state: string;
  largeImage: string;
  largeText: string;
  smallImage: string;
  smallText: string;
  buttons: { label: string; url: string }[];
}

export function parseServerAddress(input: string): string | null {
  const value = input.trim();
  if (
    !value ||
    value.length > 320 ||
    /[\s\u0000-\u001f\u007f-\u009f/@?#\\%]/.test(value)
  )
    return null;
  let host: string,
    port = '';
  if (value.startsWith('[') || (value.match(/:/g)?.length ?? 0) > 1) {
    const match = value.startsWith('[')
      ? /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(value)
      : [value, value, ''];
    if (!match || !match[1].includes(':')) return null;
    // URL's IPv6 parser validates compressed and full addresses without DNS.
    try {
      host = new URL(`http://[${match[1]}]/`).hostname;
    } catch {
      return null;
    }
    port = match[2] ?? '';
    const mapped = /^\[::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})\]$/i.exec(host);
    if (mapped) {
      const high = parseInt(mapped[1], 16),
        low = parseInt(mapped[2], 16);
      host = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
    }
    if (!port) port = '25565';
  } else {
    const match = /^([^:\[\]]+)(?::(\d{1,5}))?$/u.exec(value);
    if (!match) return null;
    const originalHost = match[1].replace(/\.$/, '');
    if (
      /^[\d.]+$/.test(originalHost) &&
      (originalHost.split('.').length !== 4 ||
        originalHost
          .split('.')
          .some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255))
    )
      return null;
    const normalizedHost = /^[\d.]+$/.test(originalHost)
      ? originalHost.split('.').map(Number).join('.')
      : originalHost;
    try {
      host = new URL(`http://${normalizedHost}/`).hostname;
    } catch {
      return null;
    }
    if (
      host.length > 253 ||
      !/^[a-z0-9.-]+$/i.test(host) ||
      host
        .split('.')
        .some(
          (label) =>
            !label ||
            label.length > 63 ||
            label.startsWith('-') ||
            label.endsWith('-')
        )
    )
      return null;
    port = match[2] ?? '';
    if (/^[\d.]+$/.test(host) && !port) port = '25565';
  }
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
  return host + (port ? `:${Number(port)}` : '');
}

export function readServers(value: unknown): ServerEntry[] {
  if (!Array.isArray(value)) return [];
  const result: ServerEntry[] = [];
  for (const item of value.slice(0, 24)) {
    if (!item || typeof item !== 'object') continue;
    const address =
      typeof item.address === 'string'
        ? parseServerAddress(item.address)
        : null;
    if (
      !address ||
      typeof item.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) ||
      result.some((s) => s.id === item.id || s.address === address)
    )
      continue;
    result.push({
      id: item.id,
      name:
        typeof item.name === 'string'
          ? item.name.trim().slice(0, 60) || address
          : address,
      address,
    });
  }
  return result;
}

export function normalizeDiscord(value: unknown): DiscordSettings {
  const source =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const text = (key: string, max = 128) =>
    typeof source[key] === 'string'
      ? Array.from(
          (source[key] as string)
            .trim()
            .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
        )
          .slice(0, max)
          .join('')
      : '';
  const image = (key: string) => {
    const result = text(key, 512);
    if (/^[a-zA-Z0-9_.-]{0,256}$/.test(result)) return result;
    try {
      const url = new URL(result);
      return url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        url.href.length <= 256
        ? url.href
        : '';
    } catch {
      return '';
    }
  };
  const id = text('applicationId', 24);
  return {
    enabled: source.enabled === true,
    applicationId:
      /^\d{16,20}$/.test(id) &&
      BigInt(id) > 0n &&
      BigInt(id) <= 18446744073709551615n
        ? id
        : '',
    details: text('details'),
    state: text('state'),
    largeImage: image('largeImage'),
    largeText: text('largeText'),
    smallImage: image('smallImage'),
    smallText: text('smallText'),
    buttons: Array.isArray(source.buttons)
      ? source.buttons.slice(0, 2).flatMap((button) => {
          if (
            !button ||
            typeof button.label !== 'string' ||
            typeof button.url !== 'string'
          )
            return [];
          const label = Array.from(
            button.label.trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
          )
            .slice(0, 32)
            .join('');
          try {
            const url = new URL(button.url.trim());
            return label &&
              url.protocol === 'https:' &&
              !url.username &&
              !url.password &&
              url.href.length <= 512
              ? [{ label, url: url.href }]
              : [];
          } catch {
            return [];
          }
        })
      : [],
  };
}
