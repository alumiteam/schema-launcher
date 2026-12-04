import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MINECRAFT_ITEMS, CRAFT_RECIPES } from './minecraft-assets';
import {
  CRAFT_MODES,
  makeCraftDeck,
  matchesCraftRecipe,
  parseCraftSave,
  type CraftSave,
} from './crafting-game';

const publicRoot = resolve('public');
const artRoot = resolve(publicRoot, 'game/mojang');
const sources = JSON.parse(
  readFileSync(resolve(artRoot, 'SOURCES.json'), 'utf8')
);

describe('official Minecraft assets', () => {
  it('does not bundle soundtrack album covers or their downloader', () => {
    expect(existsSync(resolve(publicRoot, 'game/albums'))).toBe(false);
    expect(existsSync(resolve('../build/fetch-soundtrack-covers.ps1'))).toBe(false);
  });
  it('ships exactly the verified resources and resolves every item texture locally', () => {
    for (const key of [
      'manifestUrl',
      'metadataUrl',
      'clientUrl',
      'languageUrl',
    ]) {
      const url = new URL(sources[key]);
      expect(url.protocol).toBe('https:');
      expect([
        'piston-meta.mojang.com',
        'piston-data.mojang.com',
        'resources.download.minecraft.net',
      ]).toContain(url.hostname);
    }
    const files = Object.keys(sources.files);
    expect(
      readdirSync(artRoot, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.png'))
        .map((name) => name.replace(/\\/g, '/'))
        .sort()
    ).toEqual(files.sort());
    for (const [file, record] of Object.entries(sources.files) as [
      string,
      { sha256: string; source: string },
    ][]) {
      expect(relative(artRoot, resolve(artRoot, file)).startsWith('..')).toBe(
        false
      );
      expect(
        createHash('sha256')
          .update(readFileSync(resolve(artRoot, file)))
          .digest('hex')
      ).toBe(record.sha256);
      expect(
        record.source === 'pack.png' ||
          record.source.startsWith('assets/minecraft/')
      ).toBe(true);
    }
    for (const art of Object.values(MINECRAFT_ITEMS)) {
      expect(art.name).toBeTruthy();
      const paths = art.image ? [art.image] : [art.top!, art.side!, art.front!];
      for (const path of paths) {
        expect(path.startsWith('/game/mojang/')).toBe(true);
        expect(files).toContain(path.slice('/game/mojang/'.length));
      }
    }
  });
});

describe('crafting sessions', () => {
  it('uses complete game recipes, shuffled once with a gradual difficulty increase', () => {
    expect(CRAFT_RECIPES).toHaveLength(53);
    expect(new Set(CRAFT_RECIPES.map((recipe) => recipe.id)).size).toBe(53);
    for (const recipe of CRAFT_RECIPES) {
      expect(recipe.grid).toHaveLength(9);
      expect(recipe.source).toBe(`data/minecraft/recipe/${recipe.id}.json`);
      expect(recipe.count).toBeGreaterThan(0);
      for (const id of [recipe.result, ...recipe.grid.filter(Boolean)])
        expect(MINECRAFT_ITEMS[id!]).toBeDefined();
      expect(
        matchesCraftRecipe(recipe.grid, recipe.grid, recipe.shapeless)
      ).toBe(true);
    }
    const before = CRAFT_RECIPES.map((recipe) => recipe.id);
    for (const mode of Object.values(CRAFT_MODES)) {
      const deck = makeCraftDeck(CRAFT_RECIPES, mode.rounds);
      expect(deck).toHaveLength(mode.rounds);
      expect(new Set(deck.map((recipe) => recipe.id)).size).toBe(mode.rounds);
      expect(deck.map((recipe) => recipe.difficulty)).toEqual(
        deck.map((recipe) => recipe.difficulty).sort()
      );
    }
    expect(CRAFT_RECIPES.map((recipe) => recipe.id)).toEqual(before);
  });
  it('counts shapeless ingredients and rejects malformed or unknown saved rounds', () => {
    const recipe = [
      'iron_ingot',
      'flint',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    expect(
      matchesCraftRecipe(
        [null, null, null, null, 'flint', null, null, null, 'iron_ingot'],
        recipe,
        true
      )
    ).toBe(true);
    expect(
      matchesCraftRecipe(
        ['flint', 'flint', null, null, null, null, null, null, null],
        recipe,
        true
      )
    ).toBe(false);
    const save: CraftSave = {
      mode: 'workshop',
      recipeIds: CRAFT_RECIPES.slice(0, 20).map((recipe) => recipe.id),
      index: 2,
      score: 300,
      solved: 2,
      attempts: 3,
      streak: 2,
      elapsed: 1000,
    };
    expect(parseCraftSave(save)).toEqual(save);
    for (const corrupt of [
      null,
      {},
      { ...save, mode: '__proto__' },
      { ...save, index: 20 },
      { ...save, recipeIds: ['unknown'] },
      { ...save, recipeIds: [save.recipeIds[0], save.recipeIds[0]] },
      { ...save, solved: 3 },
      { ...save, attempts: 1 },
      { ...save, elapsed: -1 },
      { ...save, score: Infinity },
    ])
      expect(parseCraftSave(corrupt)).toBeUndefined();
  });
});
