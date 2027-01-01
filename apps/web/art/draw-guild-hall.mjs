// Source of public/guild/hall.svg. Run from anywhere: node apps/web/art/draw-guild-hall.mjs
// Original OrbiGuild art: every shape is drawn here, pixel by pixel, without other assets.
// See docs/VISUAL_STYLE.md for the palette, grid and lighting rules.
import { writeFile } from 'node:fs/promises';

const WIDTH = 640; // 40 tiles of 16 pixels
const HEIGHT = 176; // 11 tiles
const FLOOR = 112; // first floor row, on a tile boundary

// Each material is a ramp from shadow to highlight. Light moves a pixel along its ramp.
const RAMPS = {
  stone: ['#17110f', '#221a19', '#302523', '#43332e', '#5b453a', '#7a5d48', '#9c7a5a'],
  wood: ['#170e0c', '#281713', '#3e231a', '#5a3522', '#7b4d2d', '#a06c3a', '#c8934f'],
  red: ['#1c0c10', '#330f17', '#52161e', '#762228', '#9c3230', '#c2513a', '#e08052'],
  gold: ['#2a1910', '#4d2e16', '#7b501f', '#a9762a', '#d09c3c', '#eec45f', '#fbe6a0'],
  iron: ['#100d12', '#1a171d', '#27242b', '#3a363d', '#545057', '#777075', '#a0968f'],
  cork: ['#21150f', '#38231a', '#553823', '#775133', '#996d45', '#b98b5b', '#d6ad78'],
  night: ['#0c1222', '#131d35', '#1d2d4c', '#2f4a6e', '#527596', '#8bb0bf', '#d5e6dd'],
  flame: ['#5a1a17', '#96281b', '#cf4a1f', '#ef7f2b', '#fbb540', '#ffdf7c', '#fff6d0'],
};
const EMISSIVE = new Set(['night', 'flame']);

const LIGHTS = [
  { x: 278, y: 100, rx: 112, ry: 64, power: 3.4 },
  { x: 278, y: 128, rx: 84, ry: 26, power: 1.6 },
  { x: 96, y: 54, rx: 54, ry: 44, power: 2 },
  { x: 518, y: 54, rx: 54, ry: 44, power: 2 },
  { x: 592, y: 54, rx: 50, ry: 44, power: 1.8 },
];

const grid = Array.from({ length: HEIGHT }, () => Array.from({ length: WIDTH }, () => ['stone', 0]));

function px(x, y, ramp, level) {
  if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) grid[y][x] = [ramp, level];
}
function box(x, y, w, h, ramp, level) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px(i, j, ramp, level);
}
// Darken or lighten what is already there, for shadows and ambient occlusion.
function shade(x, y, w, h, change) {
  for (let j = Math.max(0, y); j < Math.min(HEIGHT, y + h); j++) {
    for (let i = Math.max(0, x); i < Math.min(WIDTH, x + w); i++) {
      const [ramp, level] = grid[j][i];
      grid[j][i] = [ramp, level + change];
    }
  }
}
// A raised block: lit top and left edge, shadowed bottom and right edge.
function bevel(x, y, w, h, ramp, level) {
  box(x, y, w, h, ramp, level);
  box(x, y, w, 1, ramp, level + 1);
  box(x, y + h - 1, w, 1, ramp, level - 1);
  box(x + w - 1, y + 1, 1, h - 1, ramp, level - 1);
}
// Small repeatable variation, so the drawing is identical on every run.
function hash(a, b) {
  let n = Math.imul(a + 11, 374761393) ^ Math.imul(b + 7, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function sprite(x, y, rows, key) {
  rows.forEach((row, j) => [...row].forEach((char, i) => {
    const pixel = key[char];
    if (pixel) px(x + i, y + j, ...pixel);
  }));
}

function wall() {
  for (let row = 0; row * 8 < FLOOR; row++) {
    const offset = row % 2 ? -8 : 0;
    for (let col = 0; col * 16 + offset < WIDTH; col++) {
      const x = col * 16 + offset;
      const y = row * 8;
      const tone = hash(col, row);
      const level = tone > 0.86 ? 3 : tone < 0.16 ? 1 : 2;
      box(x, y, 16, 8, 'stone', 0);
      box(x, y, 15, 7, 'stone', level);
      box(x, y, 14, 1, 'stone', level + 1);
      if (hash(col, row + 40) > 0.8) {
        box(x + 4, y + 4, 3, 1, 'stone', level - 1);
        px(x + 6, y + 5, 'stone', level - 1);
      }
    }
  }
  shade(0, 12, WIDTH, 10, -1);
  // Timber wainscot, one board per 8 pixels.
  for (let x = 0; x < WIDTH; x += 8) {
    box(x, 88, 8, 24, 'wood', 2);
    box(x, 90, 1, 20, 'wood', 0);
    box(x + 1, 90, 1, 20, 'wood', 3);
    if (hash(x, 3) > 0.6) box(x + 4, 96 + Math.floor(hash(x, 4) * 8), 1, 4, 'wood', 1);
  }
  bevel(0, 85, WIDTH, 4, 'wood', 3);
  box(0, 89, WIDTH, 1, 'wood', 0);
  box(0, 108, WIDTH, 4, 'wood', 1);
  box(0, 108, WIDTH, 1, 'wood', 3);
}

function floor() {
  const rows = [6, 7, 9, 12, 14, 16];
  let y = FLOOR;
  rows.forEach((height, row) => {
    const length = 48 + row * 12;
    const start = -Math.floor(hash(row, 9) * length);
    for (let x = start, n = 0; x < WIDTH; x += length, n++) {
      const tone = hash(n, row + 70);
      const level = tone > 0.66 ? 3 : 2;
      box(x, y, length, height, 'wood', level);
      box(x, y, length, 1, 'wood', level + 1);
      box(x, y + height - 1, length, 1, 'wood', 0);
      box(x, y, 1, height, 'wood', 0);
      px(x + 3, y + Math.floor(height / 2), 'iron', 3);
      px(x + length - 3, y + Math.floor(height / 2), 'iron', 3);
      // Grain lines and the occasional knot.
      for (let g = 0; g < 3; g++) {
        const gx = x + 8 + Math.floor(hash(n * 3 + g, row) * (length - 30));
        const gy = y + 2 + Math.floor(hash(n * 3 + g, row + 20) * (height - 4));
        box(gx, gy, 8 + Math.floor(hash(g, n + row) * 12), 1, 'wood', level - 1);
      }
      if (tone < 0.25) {
        const kx = x + Math.floor(length / 2);
        box(kx, y + 2, 3, 2, 'wood', level - 2);
      }
    }
    y += height;
  });
  shade(0, FLOOR, WIDTH, 3, -1);
}

function post(x) {
  shade(x - 2, 12, 16, FLOOR - 12, -1);
  box(x, 8, 12, FLOOR - 8, 'wood', 2);
  box(x, 8, 2, FLOOR - 8, 'wood', 4);
  box(x + 10, 8, 2, FLOOR - 8, 'wood', 1);
  box(x + 5, 30, 1, 22, 'wood', 1);
  box(x + 7, 60, 1, 18, 'wood', 1);
  // Diagonal braces up to the ceiling beam.
  for (let i = 0; i < 20; i++) {
    box(x - 20 + i, 13 + i, 1, 5, 'wood', 2);
    px(x - 20 + i, 13 + i, 'wood', 4);
    px(x - 20 + i, 17 + i, 'wood', 0);
    box(x + 31 - i, 13 + i, 1, 5, 'wood', 2);
    px(x + 31 - i, 13 + i, 'wood', 3);
    px(x + 31 - i, 17 + i, 'wood', 0);
  }
  bevel(x - 2, 104, 16, 8, 'stone', 4);
  bevel(x - 1, 32, 14, 3, 'iron', 3);
}

function ceiling() {
  box(0, 0, WIDTH, 5, 'wood', 0);
  for (let x = 4; x < WIDTH; x += 20) {
    bevel(x, 0, 8, 6, 'wood', 1);
  }
  box(0, 5, WIDTH, 9, 'wood', 2);
  box(0, 5, WIDTH, 1, 'wood', 4);
  box(0, 9, WIDTH, 1, 'wood', 1);
  box(0, 13, WIDTH, 1, 'wood', 0);
}

function lantern(x) {
  box(x + 4, 30, 1, 12, 'iron', 3);
  sprite(x, 40, [
    '...iii...',
    '..i...i..',
    '.iiiiiii.',
    '.IooooIi.',
    '.IoyyoIi.',
    '.IyWWyIi.',
    '.IyWWyIi.',
    '.IoyyoIi.',
    '.IooooIi.',
    '.iiiiiii.',
    '...iii...',
  ], {
    i: ['iron', 2], I: ['iron', 4], o: ['flame', 3], y: ['flame', 4], W: ['flame', 6],
  });
  bevel(x + 2, 28, 5, 3, 'iron', 4);
}

function windowArch(x, y) {
  const w = 36;
  const h = 48;
  const inside = (i, j, pad) => {
    const cx = (w - 1) / 2;
    const r = w / 2 - pad;
    if (i < pad || i >= w - pad || j >= h - pad) return false;
    if (j >= w / 2) return true;
    return (i - cx) ** 2 + (j - w / 2 + 0.5) ** 2 <= r * r;
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!inside(i, j, 0)) continue;
      if (!inside(i, j, 5)) {
        const edge = !inside(i, j, 1);
        const joint = (j >= 18 && j % 8 === 0) || (j < 18 && (i + j) % 11 === 0);
        px(x + i, y + j, 'stone', edge ? 1 : joint ? 2 : i < w / 2 ? 4 : 3);
      } else if (!inside(i, j, 6)) {
        px(x + i, y + j, 'iron', 0);
      } else {
        px(x + i, y + j, 'night', j < 16 ? 1 : j < 30 ? 2 : 3);
      }
    }
  }
  // Night sky, a crescent moon and distant hills seen through leaded glass.
  [[11, 20], [24, 12], [14, 12], [26, 26], [9, 29]].forEach(([i, j]) => px(x + i, y + j, 'night', 5));
  sprite(x + 20, y + 15, ['.mm.', 'mm..', 'm...', 'mm..', '.mm.'], { m: ['night', 6] });
  for (let i = 6; i < 30; i++) {
    const hill = 35 + Math.round(2 * Math.sin(i / 3.2));
    for (let j = hill; j < 42; j++) px(x + i, y + j, 'night', 0);
  }
  for (let j = 6; j < 42; j++) if (inside(17, j, 6)) box(x + 17, y + j, 2, 1, 'iron', 2);
  for (const j of [18, 30]) box(x + 6, y + j, 24, 1, 'iron', 2);
  bevel(x - 3, y + h - 3, w + 6, 5, 'stone', 4);
  shade(x - 2, y + h + 2, w + 4, 2, -1);
}

function banner(x, y) {
  box(x - 2, y, 24, 2, 'gold', 3);
  box(x - 3, y, 1, 2, 'gold', 5);
  box(x + 22, y, 1, 2, 'gold', 5);
  for (let i = 0; i < 20; i++) {
    const drop = 44 - Math.abs(Math.round(i - 9.5)) + (i === 9 || i === 10 ? 0 : 1);
    const fold = [3, 4, 4, 3, 3, 4, 4, 4, 3, 3, 4, 4, 3, 3, 3, 4, 3, 3, 2, 2][i];
    box(x + i, y + 2, 1, drop, 'red', fold);
    box(x + i, y + drop - 1, 1, 2, 'gold', 3);
    px(x + i, y + drop + 1, 'gold', 2);
  }
  box(x, y + 2, 20, 1, 'red', 1);
  box(x + 1, y + 3, 1, 32, 'gold', 3);
  box(x + 18, y + 3, 1, 32, 'gold', 2);
  // The guild mark: one orb inside a ring.
  sprite(x + 4, y + 12, [
    '....gggg....',
    '..gg....gg..',
    '.g........g.',
    '.g...oo...g.',
    'g...oOOo...g',
    'g..oOOOoo..g',
    'g..ooOooo..g',
    'g...oooo...g',
    '.g...oo...g.',
    '.g........g.',
    '..gg....gg..',
    '....gggg....',
  ], { g: ['gold', 4], o: ['gold', 3], O: ['gold', 6] });
}

function hearth() {
  const x = 236; // 84 wide, centred on 278
  shade(x - 3, 14, 90, FLOOR - 14, -1);
  // Chimney breast tapering towards the ceiling.
  for (let y = 14; y < 56; y++) {
    const inset = y < 40 ? 16 : Math.max(4, 16 - Math.floor((y - 40) * 0.8));
    const row = Math.floor(y / 7);
    for (let i = inset; i < 84 - inset; i++) {
      const joint = y % 7 === 6 || (i + (row % 2) * 7) % 14 === 0;
      const tone = hash(Math.floor((i + (row % 2) * 7) / 14), row + 90);
      px(x + i, y, 'stone', joint ? 1 : y % 7 === 0 ? 4 : tone > 0.6 ? 3 : 2);
    }
    px(x + inset, y, 'stone', 4);
    px(x + 83 - inset, y, 'stone', 0);
  }
  // Jambs of large dressed stones.
  for (let n = 0; n < 6; n++) {
    const y = 64 + n * 8;
    const wide = n % 2 ? 14 : 18;
    box(x + 2, y, 18, 8, 'stone', 1);
    box(x + 64, y, 18, 8, 'stone', 1);
    bevel(x + 2, y, wide, 8, 'stone', 3);
    bevel(x + 82 - wide, y, wide, 8, 'stone', 3);
  }
  // Firebox with an arched opening.
  for (let j = 64; j < FLOOR; j++) {
    const d = 72 - j;
    const inset = d > 0 ? Math.round(d * d * 0.14) : 0;
    for (let i = 20 + inset; i < 64 - inset; i++) {
      const brick = j % 6 === 0 || (i + (Math.floor(j / 6) % 2) * 5) % 10 === 0;
      px(x + i, j, 'red', brick ? -3 : -2);
    }
    for (let i = 20; i < 20 + inset; i++) px(x + i, j, 'stone', 3);
    for (let i = 64 - inset; i < 64; i++) px(x + i, j, 'stone', 3);
  }
  bevel(x + 38, 63, 8, 7, 'stone', 4);
  // Oak mantel; it holds two plain jugs and nothing that suggests activity.
  bevel(x - 3, 56, 90, 7, 'wood', 3);
  box(x - 3, 56, 90, 1, 'wood', 5);
  box(x + 8, 59, 30, 1, 'wood', 2);
  box(x + 50, 60, 26, 1, 'wood', 2);
  box(x, 63, 84, 1, 'wood', 0);
  sprite(x + 3, 46, ['.kkkkkk.', '.kCccbk.', '..kcbk..', '.kCccbk.', 'kCCcccbk', 'kCccccbk', 'kCccccbk', 'kccccbbk', '.kccbbk.', '.kkkkkk.'],
    { c: ['cork', 3], C: ['cork', 5], b: ['cork', 2], k: ['wood', -2] });
  sprite(x + 71, 49, ['.iii..', '.Iii..', 'Iiiiii', 'Iiii.i', 'Iiiiii', 'iiii..', '.iii..'],
    { i: ['gold', 2], I: ['gold', 4] });
  fire(x + 42, 106);
  // Hearthstone in front of the opening.
  bevel(x - 4, FLOOR - 4, 92, 8, 'stone', 3);
  box(x - 4, FLOOR - 4, 92, 1, 'stone', 5);
  for (const i of [18, 40, 62, 80]) box(x - 4 + i, FLOOR - 3, 1, 6, 'stone', 1);
}

function fire(cx, base) {
  const tongues = [[-13, 10, 4], [-7, 20, 5], [0, 29, 6], [7, 23, 5], [13, 12, 4]];
  const layers = [[1, 2], [0.8, 3], [0.6, 4], [0.38, 5], [0.2, 6]];
  for (const [scale, level] of layers) {
    for (const [dx, height, half] of tongues) {
      const tall = Math.round(height * (0.35 + scale * 0.65));
      for (let j = 0; j < tall; j++) {
        const t = j / tall;
        const body = Math.sin(Math.PI * Math.min(1, 0.32 + t * 0.68)) ** 0.8;
        const reach = half * scale * body;
        const sway = Math.round(Math.sin(t * 3.4 + dx) * 2 * t);
        for (let i = -Math.round(reach); i <= Math.round(reach); i++) {
          px(cx + dx + sway + i, base - j, 'flame', level);
        }
      }
    }
  }
  [[-10, 27], [5, 36], [-4, 34], [14, 20]].forEach(([i, j]) => px(cx + i, base - j, 'flame', 4));
  // Logs across an iron grate.
  for (const [lx, ly, w] of [[-17, 0, 30], [-11, -4, 28]]) {
    box(cx + lx, base + ly - 1, w, 4, 'wood', -1);
    box(cx + lx, base + ly - 1, w, 1, 'flame', 2);
    for (let i = 3; i < w - 3; i += 7) box(cx + lx + i, base + ly + 1, 3, 1, 'flame', 1);
    box(cx + lx + w - 3, base + ly - 1, 3, 4, 'cork', 2);
  }
}

// An empty quest board: bare cork, iron nails and no notices.
function questBoard(x, y) {
  const w = 62;
  const h = 46;
  shade(x + 2, y + 3, w + 2, h + 3, -1);
  box(x + 5, y + h, 5, 110 - y - h, 'wood', 3);
  box(x + w - 10, y + h, 5, 110 - y - h, 'wood', 2);
  box(x + 5, y + h, 1, 110 - y - h, 'wood', 4);
  // Shingled roof.
  for (let j = 0; j < 9; j++) {
    const inset = 8 - j;
    for (let i = inset - 4; i < w + 4 - inset; i++) {
      const seam = j % 3 === 2 || (i + Math.floor(j / 3) * 3) % 6 === 0;
      px(x + i, y - 8 + j, 'red', seam ? 1 : j % 3 === 0 ? 4 : 3);
    }
  }
  box(x - 4, y + 1, w + 8, 1, 'wood', 0);
  bevel(x, y + 2, w, h - 2, 'wood', 4);
  box(x + 4, y + 6, w - 8, h - 10, 'cork', 3);
  box(x + 4, y + 6, w - 8, 2, 'cork', 1);
  box(x + 4, y + 6, 1, h - 10, 'cork', 1);
  for (let n = 0; n < 26; n++) {
    const i = Math.floor(hash(n, 200) * (w - 12));
    const j = Math.floor(hash(n, 201) * (h - 15));
    box(x + 6 + i, y + 9 + j, 1 + (n % 2), 1, 'cork', n % 3 ? 2 : 4);
  }
  for (const [i, j] of [[13, 13], [31, 12], [48, 14], [14, 29], [32, 30], [49, 28]]) {
    px(x + i, y + j, 'iron', 5);
    px(x + i, y + j + 1, 'cork', 1);
  }
  for (const [i, j] of [[1, 3], [w - 3, 3], [1, h - 3], [w - 3, h - 3]]) box(x + i, y + j, 2, 2, 'iron', 4);
}

// A bare table seen slightly from above, with a bench before it.
function table(x, y, w) {
  const top = 12;
  shade(x - 2, y + top + 12, w + 6, 8, -1);
  shade(x + 2, y + top + 20, w - 2, 2, -1);
  box(x + 8, y + top, w - 16, 9, 'wood', 0);
  for (const lx of [x + 5, x + w - 12]) {
    box(lx, y + top, 7, 18, 'wood', 2);
    box(lx, y + top, 2, 18, 'wood', 4);
    box(lx - 1, y + top + 15, 9, 3, 'wood', 3);
  }
  box(x + 12, y + top + 8, w - 24, 3, 'wood', 2);
  for (let j = 0; j < top; j++) {
    const inset = Math.max(0, Math.ceil((top - 4 - j) / 2));
    const line = j === 4 || j === 8;
    box(x + inset, y + j, w - inset * 2, 1, 'wood', j === 0 ? 5 : line ? 3 : 4);
  }
  for (let n = 0; n < w / 12; n++) {
    box(x + 6 + Math.floor(hash(n, x) * (w - 24)), y + 2 + (n % 4) * 2, 8, 1, 'wood', 3);
  }
  box(x, y + top - 1, w, 1, 'wood', 5);
  box(x, y + top, w, 3, 'wood', 3);
  box(x, y + top + 3, w, 1, 'wood', 0);
  // Bench.
  const by = y + top + 13;
  shade(x + 8, by + 9, w - 14, 3, -1);
  for (const lx of [x + 14, x + w - 19]) {
    box(lx, by + 4, 5, 7, 'wood', 2);
    box(lx, by + 4, 1, 7, 'wood', 4);
  }
  box(x + 8, by, w - 16, 3, 'wood', 4);
  box(x + 8, by, w - 16, 1, 'wood', 5);
  box(x + 8, by + 3, w - 16, 2, 'wood', 2);
}

function rug() {
  for (let j = 0; j < 20; j++) {
    const half = 44 + Math.floor(j * 0.7);
    for (let i = -half; i < half; i++) {
      const fromEdge = Math.min(half - Math.abs(i + 0.5), (j + 0.5) * 1.6, (19.5 - j) * 1.6);
      const diamond = (Math.abs(((i + 800) % 16) - 8) + Math.abs(j - 10)) < 4;
      const band = fromEdge > 3 && fromEdge < 5.2;
      if (band) px(278 + i, 120 + j, 'gold', 2);
      else if (fromEdge > 6 && diamond) px(278 + i, 120 + j, 'gold', 1);
      else px(278 + i, 120 + j, 'red', 2);
    }
    if (j % 2) {
      px(278 - half - 1, 120 + j, 'gold', 2);
      px(278 + half, 120 + j, 'gold', 2);
    }
  }
}

function barrel(x, y) {
  shade(x - 1, y + 26, 26, 4, -1);
  const profile = [4, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 4];
  profile.forEach((inset, j) => {
    for (let i = inset; i < 22 - inset; i++) {
      const stave = i % 5 === 0;
      const round = i < 4 ? 0 : i < 9 ? 1 : i < 15 ? 0 : -1;
      const hoop = j === 6 || j === 7 || j === 20 || j === 21;
      px(x + i, y + j, hoop ? 'iron' : 'wood', hoop ? 3 + round : (stave ? 2 : 3) + round);
    }
  });
  box(x + 4, y, 14, 1, 'wood', 5);
  box(x + 3, y + 1, 16, 2, 'wood', 2);
}

function crate(x, y, size) {
  shade(x - 1, y + size - 1, size + 4, 3, -1);
  box(x, y, size, size, 'wood', 2);
  for (let i = 4; i < size; i += 5) box(x + i, y, 1, size, 'wood', 1);
  for (let i = 2; i < size - 2; i++) box(x + i, y + size - 1 - i, 2, 2, 'wood', 3);
  bevel(x, y, size, 4, 'wood', 4);
  bevel(x, y + size - 4, size, 4, 'wood', 3);
  box(x, y, 3, size, 'wood', 4);
  box(x + size - 3, y, 3, size, 'wood', 2);
}

function door(x) {
  const w = 50;
  for (let j = 0; j < 72; j++) {
    const d = 25 - j;
    const curve = d > 0 ? Math.round(25 - Math.sqrt(625 - d * d)) : 0;
    for (let i = curve; i < w - curve; i++) {
      const inner = i >= curve + 5 && i < w - curve - 5 && j > 5;
      const y = 40 + j;
      if (!inner) px(x + i, y, 'stone', j % 9 === 8 || i === curve ? 1 : i < w / 2 ? 4 : 3);
      else if (i === curve + 5 || i === w - curve - 6 || j === 6) px(x + i, y, 'wood', 0);
      else px(x + i, y, 'wood', i % 8 === 1 ? 1 : i % 8 === 2 ? 4 : 3);
    }
  }
  for (const y of [66, 92]) {
    box(x + 6, y, 30, 3, 'iron', 2);
    box(x + 6, y, 30, 1, 'iron', 4);
    for (let i = 9; i < 34; i += 6) px(x + i, y + 1, 'iron', 6);
  }
  sprite(x + 36, 80, ['.ii.', 'i..i', 'i..i', '.ii.'], { i: ['gold', 4] });
}

function shelf(x, y) {
  for (const sy of [y, y + 22]) {
    bevel(x, sy, 52, 4, 'wood', 4);
    shade(x, sy + 4, 52, 2, -1);
    box(x + 5, sy + 4, 3, 5, 'wood', 2);
    box(x + 44, sy + 4, 3, 5, 'wood', 2);
  }
  const jar = (jx, base, w, h, ramp) => {
    box(jx, base - h, w, h, ramp, 3);
    box(jx + 1, base - h, 1, h, ramp, 5);
    box(jx + w - 1, base - h, 1, h, ramp, 1);
    box(jx + 1, base - h - 2, w - 2, 2, ramp, 2);
  };
  jar(x + 4, y, 7, 9, 'cork');
  jar(x + 13, y, 6, 6, 'iron');
  jar(x + 31, y, 8, 11, 'red');
  jar(x + 41, y, 7, 7, 'cork');
  jar(x + 6, y + 22, 8, 8, 'red');
  jar(x + 24, y + 22, 6, 10, 'cork');
  jar(x + 32, y + 22, 6, 7, 'cork');
}

wall();
floor();
windowArch(174, 30);
windowArch(470, 30);
shelf(28, 44);
door(530);
for (const x of [120, 408, 608]) post(x);
post(8);
ceiling();
hearth();
banner(214, 24);
banner(436, 24);
questBoard(336, 42);
for (const x of [92, 514, 588]) lantern(x);
rug();
barrel(24, 94);
barrel(50, 98);
crate(78, 98, 24);
crate(586, 96, 26);
table(330, 128, 78);
table(116, 126, 96);
table(444, 128, 100);

// Light the scene, then merge equal pixels into rectangles and write one path per colour.
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const colours = grid.map((row, y) => row.map(([ramp, level], x) => {
  let value = level;
  if (!EMISSIVE.has(ramp)) {
    // Cork stays evenly lit, so the blank quest board reads clearly.
    const glow = ramp === 'cork' ? 1 : LIGHTS.reduce((sum, light) => {
      const distance = Math.hypot((x - light.x) / light.rx, (y - light.y) / light.ry);
      return sum + light.power * Math.max(0, 1 - distance);
    }, 0);
    // Two-pixel dither cells keep the transitions chunky.
    const dither = (BAYER[(y >> 1) % 4][(x >> 1) % 4] / 16 - 0.5) * 0.3;
    value += Math.round(Math.min(2, glow) - 0.7 + dither);
  }
  return RAMPS[ramp][Math.max(0, Math.min(6, value))];
}));

const paths = new Map();
const done = colours.map((row) => row.map(() => false));
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    if (done[y][x]) continue;
    const colour = colours[y][x];
    const free = (i, j) => !done[j][i] && colours[j][i] === colour;
    let w = 1;
    while (x + w < WIDTH && free(x + w, y)) w++;
    let h = 1;
    while (y + h < HEIGHT && Array.from({ length: w }, (_, i) => free(x + i, y + h)).every(Boolean)) h++;
    for (let j = y; j < y + h; j++) done[j].fill(true, x, x + w);
    // After z the pen is back at the previous corner, so moves can be relative and short.
    const last = paths.get(colour) ?? { d: '', x: 0, y: 0 };
    const dx = x - last.x;
    const move = last.d ? `m${dx}${y < last.y ? '' : ' '}${y - last.y}` : `M${x} ${y}`;
    paths.set(colour, { d: `${last.d}${move}h${w}v${h}h-${w}z`, x, y });
  }
}
const body = [...paths].map(([colour, { d }]) => `<path fill="${colour}" d="${d}"/>`).join('\n');
await writeFile(
  new URL('../public/guild/hall.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" shape-rendering="crispEdges">\n${body}\n</svg>\n`,
);
