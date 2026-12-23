import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  palettesFor,
  pickStartingPaletteIndex,
} from '../src/palettes';

const HEX = /^#[0-9a-f]{6}$/i;

test('light and dark palettes are complete and distinct', () => {
  assert.equal(LIGHT_PALETTES.length, 4);
  assert.equal(DARK_PALETTES.length, 4);
  assert.equal(palettesFor('light'), LIGHT_PALETTES);
  assert.equal(palettesFor('dark'), DARK_PALETTES);

  const ids = [...LIGHT_PALETTES, ...DARK_PALETTES].map((palette) => palette.id);
  assert.equal(new Set(ids).size, ids.length);

  for (const palette of LIGHT_PALETTES) {
    assert.equal(palette.tone, 'light');
    assert.ok(palette.name.length > 0);
    for (const color of [palette.base, palette.base2, palette.accent, palette.c1, palette.c2, palette.c3]) {
      assert.match(color, HEX);
    }
  }
  for (const palette of DARK_PALETTES) {
    assert.equal(palette.tone, 'dark');
    assert.ok(palette.name.length > 0);
    for (const color of [palette.base, palette.base2, palette.accent, palette.c1, palette.c2, palette.c3]) {
      assert.match(color, HEX);
    }
  }

  assert.notDeepEqual(
    LIGHT_PALETTES.map((palette) => [palette.base, palette.c1, palette.c2, palette.c3]),
    DARK_PALETTES.map((palette) => [palette.base, palette.c1, palette.c2, palette.c3]),
  );
});

test('pickStartingPaletteIndex follows morning, midday, dusk, and night', () => {
  const cases: Array<[number, number]> = [
    [0, 3],
    [4, 3],
    [5, 0],
    [10, 0],
    [11, 1],
    [15, 1],
    [16, 2],
    [19, 2],
    [20, 3],
    [23, 3],
  ];
  for (const [hour, expected] of cases) {
    assert.equal(pickStartingPaletteIndex(hour, 4), expected, `hour ${hour}`);
  }
  assert.equal(pickStartingPaletteIndex(20, 3), 2);
  assert.equal(pickStartingPaletteIndex(20, 1), 0);
});
