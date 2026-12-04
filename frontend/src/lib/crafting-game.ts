import { CRAFT_RECIPES, type CraftRecipe } from './minecraft-assets';

export const CRAFT_MODES = {
  workshop: {
    name: 'Мастерская',
    description: '20 раундов, без спешки',
    rounds: 20,
    seconds: 0,
  },
  challenge: {
    name: 'Испытание',
    description: '15 раундов за 4 минуты',
    rounds: 15,
    seconds: 240,
  },
  marathon: {
    name: 'Марафон',
    description: `Все ${CRAFT_RECIPES.length} рецепта`,
    rounds: CRAFT_RECIPES.length,
    seconds: 0,
  },
} as const;
export type CraftMode = keyof typeof CRAFT_MODES;
export interface CraftSave {
  mode: CraftMode;
  recipeIds: string[];
  index: number;
  score: number;
  solved: number;
  attempts: number;
  streak: number;
  elapsed: number;
}

export function makeCraftDeck(
  recipes: readonly CraftRecipe[],
  count: number
): CraftRecipe[] {
  const pool = [...recipes];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool
    .slice(0, Math.max(0, Math.min(count, pool.length)))
    .sort((a, b) => a.difficulty - b.difficulty);
}

export function parseCraftSave(value: unknown): CraftSave | undefined {
  if (!value || typeof value !== 'object') return;
  const save = value as CraftSave;
  if (
    typeof save.mode !== 'string' ||
    !Object.prototype.hasOwnProperty.call(CRAFT_MODES, save.mode) ||
    !Array.isArray(save.recipeIds) ||
    !save.recipeIds.length ||
    save.recipeIds.length > CRAFT_RECIPES.length
  )
    return;
  const known = new Set(CRAFT_RECIPES.map((recipe) => recipe.id));
  if (
    !save.recipeIds.every((id) => known.has(id)) ||
    new Set(save.recipeIds).size !== save.recipeIds.length
  )
    return;
  for (const number of [
    save.index,
    save.score,
    save.solved,
    save.attempts,
    save.streak,
    save.elapsed,
  ]) {
    if (!Number.isSafeInteger(number) || number < 0 || number > 100_000_000)
      return;
  }
  if (
    save.index >= save.recipeIds.length ||
    save.solved > save.index ||
    save.streak > save.solved ||
    save.attempts < save.solved
  )
    return;
  return save;
}

export function matchesCraftRecipe(
  grid: readonly (string | null)[],
  recipe: readonly (string | null)[],
  shapeless = false
): boolean {
  if (grid.length !== 9 || recipe.length !== 9) return false;
  if (shapeless) {
    const actual = grid.filter(Boolean).sort(),
      expected = recipe.filter(Boolean).sort();
    return (
      actual.length > 0 &&
      actual.length === expected.length &&
      actual.every((item, i) => item === expected[i])
    );
  }
  const trim = (cells: readonly (string | null)[]) => {
    const occupied = cells.flatMap((cell, i) => (cell ? [i] : []));
    if (!occupied.length) return [];
    const rows = occupied.map((i) => Math.floor(i / 3));
    const cols = occupied.map((i) => i % 3);
    const top = Math.min(...rows),
      bottom = Math.max(...rows),
      left = Math.min(...cols),
      right = Math.max(...cols);
    return Array.from({ length: bottom - top + 1 }, (_, row) =>
      cells.slice((top + row) * 3 + left, (top + row) * 3 + right + 1)
    );
  };
  const actual = trim(grid),
    expected = trim(recipe);
  if (
    !actual.length ||
    actual.length !== expected.length ||
    actual[0].length !== expected[0].length
  )
    return false;
  return [false, true].some((mirror) =>
    expected.every((row, y) =>
      row.every(
        (cell, x) => cell === actual[y][mirror ? row.length - x - 1 : x]
      )
    )
  );
}
