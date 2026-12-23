export type Tone = 'light' | 'dark';

export interface Palette {
  id: string;
  name: string;
  tone: Tone;
  base: string;
  base2: string;
  accent: string;
  c1: string;
  c2: string;
  c3: string;
}

/**
 * Four built-in "moods" per tone. They are ordered for a day:
 * morning -> midday -> dusk -> night. The cursor then keeps cycling through
 * them, so the homepage never falls into a static state.
 */
export const LIGHT_PALETTES: readonly Palette[] = Object.freeze([
  {
    id: 'dawn-mist',
    name: '晨雾',
    tone: 'light',
    base: '#f8f4ed',
    base2: '#eaf3f6',
    accent: '#c97752',
    c1: '#f4c5a9',
    c2: '#b6ddd5',
    c3: '#c3cdf0',
  },
  {
    id: 'celadon-breeze',
    name: '青岚',
    tone: 'light',
    base: '#f1f7ef',
    base2: '#e6f2f3',
    accent: '#3c8a7c',
    c1: '#a7dec9',
    c2: '#acd4ec',
    c3: '#e8e2a8',
  },
  {
    id: 'dusk-clouds',
    name: '暮云',
    tone: 'light',
    base: '#f9f0ea',
    base2: '#f1eaf7',
    accent: '#b76c7c',
    c1: '#f3b8a3',
    c2: '#d7bce8',
    c3: '#f4dcae',
  },
  {
    id: 'moon-white',
    name: '月白',
    tone: 'light',
    base: '#f0f3f8',
    base2: '#eceef5',
    accent: '#6179a8',
    c1: '#bfd1eb',
    c2: '#d8dff4',
    c3: '#f3e3cf',
  },
]);

export const DARK_PALETTES: readonly Palette[] = Object.freeze([
  {
    id: 'night-voyage',
    name: '夜航',
    tone: 'dark',
    base: '#0f1728',
    base2: '#18223a',
    accent: '#efb38d',
    c1: '#35578c',
    c2: '#584b8e',
    c3: '#225b71',
  },
  {
    id: 'pine-ink',
    name: '松墨',
    tone: 'dark',
    base: '#0f1917',
    base2: '#172923',
    accent: '#a6d6bd',
    c1: '#2f6154',
    c2: '#2d5970',
    c3: '#476f5f',
  },
  {
    id: 'plum-dusk',
    name: '暮紫',
    tone: 'dark',
    base: '#181423',
    base2: '#241b30',
    accent: '#e4b0c9',
    c1: '#5c3f7b',
    c2: '#774c6d',
    c3: '#3d5084',
  },
  {
    id: 'deep-sea',
    name: '深海',
    tone: 'dark',
    base: '#0c1a21',
    base2: '#122a32',
    accent: '#8bd1d0',
    c1: '#1f5e70',
    c2: '#2b5d7c',
    c3: '#315b7c',
  },
]);

export function palettesFor(tone: Tone): readonly Palette[] {
  return tone === 'dark' ? DARK_PALETTES : LIGHT_PALETTES;
}

/**
 * Choose where the cycle starts so the first view suits the local hour.
 * Morning: 05-10, midday: 11-15, dusk: 16-19, night: otherwise.
 */
export function pickStartingPaletteIndex(hour: number, length = 4): number {
  const safeLength = Math.max(1, Math.floor(length));
  let slot: number;
  if (hour >= 5 && hour < 11) slot = 0;
  else if (hour >= 11 && hour < 16) slot = 1;
  else if (hour >= 16 && hour < 20) slot = 2;
  else slot = 3;
  return Math.min(slot, safeLength - 1);
}
