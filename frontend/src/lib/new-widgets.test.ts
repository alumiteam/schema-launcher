import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchesCraftRecipe } from './crafting-game';
import { randomMinecraftSeed } from './world-seeds';
import { DEFAULT_COLUMN_WIDTHS } from './instance-desktop-layout';

afterEach(() => vi.unstubAllGlobals());

describe('new widgets', () => {
  it('accepts shifted and mirrored crafts but rejects extra ingredients', () => {
    const sword = [
      null,
      'diamond',
      null,
      null,
      'diamond',
      null,
      null,
      'stick',
      null,
    ];
    expect(
      matchesCraftRecipe(
        ['diamond', null, null, 'diamond', null, null, 'stick', null, null],
        sword
      )
    ).toBe(true);
    const axe = [
      'iron',
      'iron',
      null,
      'iron',
      'stick',
      null,
      null,
      'stick',
      null,
    ];
    expect(
      matchesCraftRecipe(
        [null, 'iron', 'iron', null, 'stick', 'iron', null, 'stick', null],
        axe
      )
    ).toBe(true);
    expect(
      matchesCraftRecipe(
        ['gold', 'diamond', null, null, 'diamond', null, null, 'stick', null],
        sword
      )
    ).toBe(false);
    expect(matchesCraftRecipe(Array(9).fill(null), sword)).toBe(false);
  });
  it('generates exact signed 64-bit seeds, including both range boundaries', () => {
    for (const [words, expected] of [
      [[0, 0], '0'],
      [[0x7fffffff, 0xffffffff], '9223372036854775807'],
      [[0x80000000, 0], '-9223372036854775808'],
      [[0xffffffff, 0xffffffff], '-1'],
    ] as const) {
      vi.stubGlobal('crypto', {
        getRandomValues: () => new Uint32Array(words),
      });
      expect(randomMinecraftSeed()).toBe(expected);
    }
  });
  it('registers topservers widget in default desktop column widths and floors', () => {
    expect(DEFAULT_COLUMN_WIDTHS.topservers).toBe(440);
  });
});
