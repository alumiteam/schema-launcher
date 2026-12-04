import { items, recipes } from './minecraft-assets.json';

export interface CraftRecipe {
  id: string;
  name: string;
  result: string;
  count: number;
  grid: (string | null)[];
  shapeless: boolean;
  difficulty: number;
}
export const MINECRAFT_ITEMS = items as Record<string, { name: string }>;
export const CRAFT_RECIPES = recipes as CraftRecipe[];
