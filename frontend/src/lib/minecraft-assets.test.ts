import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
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
describe('bundled artwork', () => {
  it('ships the Schema avatar without extracted Minecraft resources', () => {
    expect(existsSync(resolve(publicRoot, 'schema-avatar.png'))).toBe(true);
    expect(existsSync(resolve(publicRoot, 'game/mojang'))).toBe(false);
    expect(existsSync(resolve(publicRoot, 'game/albums'))).toBe(false);
  });
});

describe('crafting sessions', () => {
  it('uses complete game recipes, shuffled once with a gradual difficulty increase', () => {
    expect(CRAFT_RECIPES).toHaveLength(53);
    expect(new Set(CRAFT_RECIPES.map((recipe) => recipe.id)).size).toBe(53);
    for (const recipe of CRAFT_RECIPES) {
      expect(recipe.grid).toHaveLength(9);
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
