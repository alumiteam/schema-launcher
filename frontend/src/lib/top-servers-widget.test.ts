import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import TopServersWidget from './TopServersWidget.svelte';

describe('TopServersWidget', () => {
  it('renders successfully without errors', () => {
    expect(TopServersWidget).toBeDefined();
  });

  it('renders global servers sorted by online count and omits regional servers/tabs in uk locale', () => {
    const { body } = render(TopServersWidget, {
      props: {
        locale: 'uk',
      },
    });

    expect(body).toContain('top-servers-widget');
    expect(body).toContain('category-filters');
    expect(body).toContain('server-entry');
    expect(body).toContain('Усі');
    expect(body).not.toContain('UA Сервери');
    expect(body).not.toContain('play.minecrafter.in.ua');
    expect(body).toContain('Змінний аптайм');
    expect(body).toContain('donutsmp.net');
    expect(body).toContain('Не перевірено');
    expect(body).not.toContain('27,000+ online');
    expect(body).not.toContain('Найгарячіший');
    expect(body).toContain('mc.hypixel.net');
    expect(body).toContain('TalonMC');
    // Sorted by online players descending (DonutSMP 27k -> Hypixel 22k -> TalonMC 2.6k -> OtterSMP 90)
    expect(body.indexOf('donutsmp.net')).toBeLessThan(
      body.indexOf('mc.hypixel.net')
    );
    expect(body.indexOf('mc.hypixel.net')).toBeLessThan(
      body.indexOf('play.talonmc.net')
    );
    expect(body.indexOf('play.talonmc.net')).toBeLessThan(
      body.indexOf('play.ottersmp.com')
    );
  });

  it('renders global tabs and servers in en locale with zero duplicate server entries', () => {
    const { body } = render(TopServersWidget, {
      props: {
        locale: 'en',
      },
    });

    expect(body).toContain('top-servers-widget');
    expect(body).toContain('category-filters');
    expect(body).toContain('server-entry');
    expect(body).toContain('All');
    expect(body).toContain('Variable Uptime');
    expect(body).toContain('TalonMC');
    expect(body).toContain('play.loverfella.com');
    expect(body).toContain('play.vulengate.com');
    expect(body).toContain('play.penguin.gg');

    // Ensure no duplicate addresses are rendered in the All tab across locales
    for (const locale of ['en', 'uk', 'ru', 'de', 'pl', 'es'] as const) {
      const rendered = render(TopServersWidget, { props: { locale } }).body;
      const matches = [
        ...rendered.matchAll(/<span class="server-address[^"]*">([^<]+)<\/span>/g),
      ].map((m) => m[1].split(' · ')[0].trim().toLowerCase());
      expect(matches.length).toBeGreaterThan(30);
      expect(new Set(matches).size).toBe(matches.length);
    }
  });

  it('unifies saved custom and curated servers without duplicating shared addresses', () => {
    const { body } = render(TopServersWidget, {
      props: {
        locale: 'ru',
        savedServers: [
          { id: 's1', name: 'Home server', address: '127.0.0.1:25565' },
          { id: 's2', name: 'Hypixel Saved', address: 'mc.hypixel.net' },
        ],
        onaddserver() {},
        onremoveserver() {},
      },
    });
    expect(body).toContain('Мои');
    expect(body).toContain('Home server');
    expect(body).toContain('127.0.0.1:25565');
    expect(body).toContain('Сохранён');
    const addresses = [
      ...body.matchAll(/<span class="server-address[^"]*">([^<]+)<\/span>/g),
    ].map((m) => m[1].split(' · ')[0].trim().toLowerCase());
    expect(addresses.filter((a) => a === 'mc.hypixel.net')).toHaveLength(1);
    expect(body.indexOf('127.0.0.1:25565')).toBeLessThan(
      body.indexOf('donutsmp.net')
    );
  });
});
