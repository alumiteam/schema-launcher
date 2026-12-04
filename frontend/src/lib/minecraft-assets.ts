import { items, recipes } from './minecraft-assets.json';

export interface MinecraftArt {
  name: string;
  image?: string;
  top?: string;
  side?: string;
  front?: string;
}
export interface CraftRecipe {
  id: string;
  name: string;
  result: string;
  count: number;
  grid: (string | null)[];
  shapeless: boolean;
  difficulty: number;
  source: string;
}
export const MINECRAFT_ITEMS = items as Record<string, MinecraftArt>;
export const CRAFT_RECIPES = recipes as CraftRecipe[];
