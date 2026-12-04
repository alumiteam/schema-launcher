import { describe, expect, it } from 'vitest';
import { createLegacyWorkspace } from './test-fixtures';
import { normalizeDiscord, parseServerAddress, readServers } from './widgets';
import { normalizeState, parseConfig, serializeConfig } from './model';

describe('favorite Java server addresses', () => {
  it('canonicalizes ports, IDNA, IPv4 and IPv6 while keeping hostname SRV lookup enabled', () => {
    const cases = {
      ' Play.Example.org. ': 'play.example.org',
      'play.example.org:025570': null,
      'play.example.org:25570': 'play.example.org:25570',
      'münchen.example': 'xn--mnchen-3ya.example',
      '127.0.0.1': '127.0.0.1:25565',
      '010.0.0.1': '10.0.0.1:25565',
      '[2001:0db8::1]': '[2001:db8::1]:25565',
      '2001:db8::1': '[2001:db8::1]:25565',
      '[::1]:25570': '[::1]:25570',
      '[::ffff:127.0.0.1]': '127.0.0.1:25565',
    };
    for (const [input, expected] of Object.entries(cases))
      expect(parseServerAddress(input)).toBe(expected);
  });

  it('rejects URLs, credentials, controls and addresses unsupported by the native validator', () => {
    const inputs = [
      '',
      'https://example.org',
      'player@example.org',
      'example.org/path',
      'example.org:0',
      'example.org:65536',
      'example.org:abc',
      'example.org:',
      'bad host',
      'bad\u0000.example',
      'host_unsupported.example',
      'bad.-label.example',
      'bad.label-.example',
      '.example',
      'bad..example',
      '[abcd]',
      '[::gg]',
      '[::1]:',
      '1.2.3',
      '256.0.0.1',
      'a'.repeat(64) + '.example',
    ];
    for (const input of inputs)
      expect(parseServerAddress(input), input).toBeNull();
  });

  it('recovers bounded favorites without duplicates and normalizes names', () => {
    const servers = readServers([
      { id: 'a', name: '  My server  ', address: 'PLAY.EXAMPLE.ORG' },
      { id: 'b', name: 'Duplicate address', address: 'play.example.org' },
      { id: 'a', name: 'Duplicate ID', address: 'another.example.org' },
      { id: 'invalid/id', address: 'other.example.org' },
      null,
      { id: 'c', name: ' ', address: '[::1]' },
    ]);
    expect(servers).toEqual([
      { id: 'a', name: 'My server', address: 'play.example.org' },
      { id: 'c', name: '[::1]:25565', address: '[::1]:25565' },
    ]);
    expect(
      readServers(
        Array.from({ length: 40 }, (_, i) => ({
          id: `s-${i}`,
          name: 'n'.repeat(80),
          address: `server-${i}.example`,
        }))
      )
    ).toHaveLength(24);
    expect(readServers({ servers })).toEqual([]);
  });
});

describe('native-compatible Discord preferences', () => {
  it('retains supported asset keys and HTTPS images, sanitizes status text', () => {
    const settings = normalizeDiscord({
      enabled: true,
      applicationId: '123456789012345678',
      details: 'Playing\u0000 Minecraft',
      state: '⭐'.repeat(150),
      largeImage: 'minecraft.grass-block',
      smallImage: 'https://example.org/image.png',
      largeText: '  Schema  ',
    });
    expect(settings.applicationId).toBe('123456789012345678');
    expect(settings.details).toBe('Playing Minecraft');
    expect(Array.from(settings.state)).toHaveLength(128);
    expect(settings.largeImage).toBe('minecraft.grass-block');
    expect(settings.smallImage).toBe('https://example.org/image.png');
    expect(settings.largeText).toBe('Schema');
  });

  it('drops IDs and image URLs rejected by the native IPC request validator', () => {
    for (const id of [
      '1234',
      '0'.repeat(18),
      '18446744073709551616',
      '123456789012345678901',
    ])
      expect(normalizeDiscord({ applicationId: id }).applicationId).toBe('');
    for (const image of [
      'http://example.org/image.png',
      'javascript:alert(1)',
      'https://user:password@example.org/image.png',
      'https://example.org/' + 'x'.repeat(260),
    ])
      expect(normalizeDiscord({ largeImage: image }).largeImage).toBe('');
  });
});

describe('advanced workspace configuration migration', () => {
  it('round-trips widget IDs, migrates legacy servers to topservers and retains favorites', () => {
    const state = createLegacyWorkspace();
    state.widgets = ['audio', 'resources', 'servers', 'screenshots'];
    state.servers = [
      {
        id: 'favorite',
        name: 'Modded survival',
        address: 'play.example.net:25570',
      },
    ];
    state.activeProfileId = 'modded-profile';
    state.settings.discord = {
      ...state.settings.discord,
      enabled: true,
      applicationId: '123456789012345678',
      largeImage: 'schema.fabric',
      buttons: [{ label: 'Community', url: 'https://discord.gg/schema' }],
    };
    const restored = parseConfig(serializeConfig(state));
    expect(restored.widgets).toEqual([
      'audio',
      'resources',
      'topservers',
      'screenshots',
    ]);
    expect(restored.servers).toEqual(state.servers);
    expect(restored.settings.discord).toEqual(state.settings.discord);
    const profile = restored.profiles.find(
      (p) => p.id === restored.activeProfileId
    );
    expect(profile?.instanceId).toBe('fabric-1-20');
    expect(
      restored.instances.find((i) => i.id === profile?.instanceId)?.loader
    ).toBe('Fabric');
    expect(
      normalizeState({
        ...state,
        widgets: [
          ...state.widgets,
          'minigame',
          'worldseed',
          'resources',
          'discord',
          'unknown',
        ],
      }).widgets
    ).toEqual([
      'audio',
      'resources',
      'topservers',
      'screenshots',
      'minigame',
      'worldseed',
    ]);
  });
});
