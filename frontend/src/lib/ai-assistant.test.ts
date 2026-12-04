import { describe, expect, it } from 'vitest';
import {
  buildCatalogSearchQueries,
  extractConsoleDiagnosticContext,
  extractExclusionTerms,
  getHardwareModelCatalog,
  parseAiSelectedProjects,
} from './ai-assistant';
import type { CatalogProject, GameConsoleEntry } from './native';

function project(
  id: string,
  title: string,
  source: 'modrinth' | 'curseforge' = 'modrinth'
): CatalogProject {
  return {
    id,
    source,
    kind: 'mod',
    title,
    slug: title.toLowerCase().replace(/\s+/g, '-'),
    description: `${title} description`,
    body: '',
    iconURL: '',
    downloads: 1000,
    webURL: `https://modrinth.com/mod/${id}`,
    screenshots: [],
    gameVersions: ['1.21.1'],
    loaders: ['fabric'],
    categories: ['optimization'],
  };
}

describe('AI content curator and console diagnostics helpers', () => {
  it('builds Modrinth and CurseForge search queries for mods, resourcepacks, and shaders', () => {
    const modQueries = buildCatalogSearchQueries(
      'хочу максимальную оптимизацию и высокий FPS',
      'mods'
    );
    expect(modQueries).toContain('sodium');
    expect(modQueries).toContain('lithium');

    const packQueries = buildCatalogSearchQueries(
      'реалистичное средневековье и фэнтези',
      'resourcepacks'
    );
    expect(packQueries).toContain('medieval');

    const shaderQueries = buildCatalogSearchQueries(
      'красивые шейдеры для слабого ПК',
      'shaderpacks'
    );
    expect(shaderQueries).toContain('makeup ultra fast');

    const ruTranslatedQueries = buildCatalogSearchQueries(
      'добавь рюкзаки и мебель для выживания с друзьями',
      'mods'
    );
    expect(ruTranslatedQueries).toContain('sophisticated backpacks');
    expect(ruTranslatedQueries).toContain('handcrafted');
    expect(ruTranslatedQueries).toContain('simple voice chat');
  });

  it('returns the exact 3 hardware-aware local AI models (Qwen3.5 2B, Qwen3-VL-4B, Qwen3-VL-8B)', () => {
    const { models } = getHardwareModelCatalog('uk');
    expect(models.map((m) => m.id)).toEqual(['quick', 'balanced', 'smart']);
    expect(models.map((m) => m.name)).toEqual([
      'Qwen3.5 2B',
      'Qwen3-VL-4B Instruct',
      'Qwen3-VL-8B Instruct',
    ]);
    expect(models.map((m) => m.sizeLabel)).toEqual(['1,95 ГБ', '3,33 ГБ', '6,19 ГБ']);
    expect(models.filter((m) => m.recommended)).toHaveLength(1);
  });

  it('extracts negative exclusion terms from user refinement feedback', () => {
    const excluded = extractExclusionTerms([
      'убери botania и без magic',
      'without create',
    ]);
    expect(excluded).toContain('botania');
    expect(excluded).toContain('magic');
    expect(excluded).toContain('create');
  });

  it('orders AI-selected catalog candidates by referenced [#N] tags and titles', () => {
    const candidates = [
      project('1', 'Sodium', 'modrinth'),
      project('2', 'Lithium', 'curseforge'),
      project('3', 'FerriteCore', 'modrinth'),
    ];
    const picked = parseAiSelectedProjects(
      'Рекомендую [#3] **FerriteCore** для экономии RAM и [#1] **Sodium** для FPS.',
      candidates
    );
    expect(picked.map((p) => p.title)).toEqual(['FerriteCore', 'Sodium']);
  });

  it('extracts key error lines and stack traces from console output', () => {
    const entries: GameConsoleEntry[] = [
      {
        sequence: 1,
        time: '12:00:01',
        stream: 'stdout',
        level: 'info',
        text: 'Starting Minecraft 1.21.1',
      },
      {
        sequence: 2,
        time: '12:00:05',
        stream: 'stderr',
        level: 'error',
        text: 'org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered',
      },
      {
        sequence: 3,
        time: '12:00:06',
        stream: 'stderr',
        level: 'info',
        text: 'Caused by: java.lang.OutOfMemoryError: Java heap space',
      },
    ];
    const context = extractConsoleDiagnosticContext(entries, {
      title: 'Test Pack',
      exitCode: 1,
      phase: 'error',
    });
    expect(context).toContain('Instance: Test Pack');
    expect(context).toContain('Exit code: 1');
    expect(context).toContain('MixinTransformerError');
    expect(context).toContain('OutOfMemoryError: Java heap space');
  });
});
