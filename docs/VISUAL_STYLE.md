# Visual style

OrbiGuild looks like a warm medieval guild hall drawn in pixel art. The interface
around the art stays modern: readable text, plain labels and full keyboard access.
Scope and wording rules come from the [product plan](PRODUCT_PLAN.md) and the
[demo policy](DEMO_POLICY.md).

## Interface palette

The values live as custom properties in `apps/web/src/styles.css`.

| Property | Value | Use | Contrast |
| --- | --- | --- | --- |
| `--hall` | `#170e0c` | Page background | |
| `--timber` | `#3e231a` | Decorative borders | |
| `--text` | `#f6ead0` | Headings and main text | 15.93:1 on hall |
| `--text-soft` | `#d6c3a1` | Secondary text | 11.03:1 on hall |
| `--link` | `#eec45f` | Links | 11.49:1 on hall |
| `--link-hover` | `#fbe6a0` | Hovered links | 15.33:1 on hall |
| `--focus` | `#ffdf7c` | Focus ring | 14.57:1 on hall |
| `--parchment` | `#e6cf9f` | Notice background | |
| `--parchment-edge` | `#b98b5b` | Notice border, decorative | |
| `--ink` | `#2a1910` | Text, buttons and focus ring on parchment | 11.08:1 on parchment |
| `--field` | `#fbf3df` | Text field and saved record background | 15.25:1 under ink |
| `--error` | `#762228` | Field errors on parchment, from the red scene ramp | 6.79:1 on parchment |

Text needs at least 4.5:1 and the focus ring at least 3:1 (WCAG AA). The web tests
compute these ratios. Controls on parchment use ink for borders, filled buttons and the
focus ring. Links sit on the hall background only; parchment needs its own link color.
Never place text over the scene.

## Members and quests

- The roster and the quest board are parchment panels. Each saved record is a lighter
  sheet on them, with its class or draft state as a small parchment label.
- Panels sit side by side from 64rem wide and stack below that. The quest board keeps
  its column even when the roster is not shown.
- Names wrap anywhere and keep the system font. Long text shows four lines and a
  **Show all** button. User text is always plain text.
- A form opens at the top of its panel. Errors use words as well as color, sit next to
  their field and never clear what was typed.
- Ask about deletion inside the record, name the record, and focus the safe choice.
- Show counts of saved records only. Draft quests add nothing to the scene.

## Scene palette

Each material is a seven-step ramp from shadow to highlight, defined once in
`apps/web/art/draw-guild-hall.mjs`.

| Ramp | Darkest | Middle | Lightest | Use |
| --- | --- | --- | --- | --- |
| stone | `#17110f` | `#43332e` | `#9c7a5a` | Walls, hearth, arches |
| wood | `#170e0c` | `#5a3522` | `#c8934f` | Timber, floor, furniture |
| red | `#1c0c10` | `#762228` | `#e08052` | Banners, rug, shingles |
| gold | `#2a1910` | `#a9762a` | `#fbe6a0` | Trim and the guild mark |
| iron | `#100d12` | `#3a363d` | `#a0968f` | Nails, straps, lanterns |
| cork | `#21150f` | `#775133` | `#d6ad78` | Quest board, pottery |
| night | `#0c1222` | `#2f4a6e` | `#d5e6dd` | Window glass, the only cool color |
| flame | `#5a1a17` | `#ef7f2b` | `#fff6d0` | Fire and lantern light only |

Light from the hearth and lanterns moves a pixel along its own ramp. Do not overlay
translucent colors, gradients or blur. Dither only where two light levels meet, in
cells of two by two art pixels.

## Grid and scaling

- One tile is 16 by 16 art pixels. Scene sizes are whole tiles: the hall is 640 by
  176, or 40 by 11 tiles. The floor starts on a tile boundary.
- Objects may sit off the grid, but every edge falls on a whole art pixel.
- `--pixel` sets the scale and is always a whole number of CSS pixels: 2 by default,
  3 from 64rem wide, and 4 above 120rem. Never size the scene with percentages.
- Narrow screens crop the sides equally instead of shrinking the art. Keep the hearth,
  quest board and one table within the middle 188 art pixels, visible at 375px wide.
- Browser zoom or a fractional display scale can still make art pixels slightly
  uneven. That is accepted.

## Type

- **Headings and wordmark:** Pixelify Sans, weight 600, for short text only. Do not
  use it below 24px or for sentences.
- **Everything else:** the system sans-serif stack, at least 14px.
- The font file is a Latin subset. Headings in another script fall back to the system
  font until a matching licensed subset is added.

## Motion and accessibility

- The scene is static and the page declares no animation or transition, so the
  reduced-motion setting changes nothing today. Later motion must reflect real
  events and respect `prefers-reduced-motion`.
- The scene is hidden from assistive technology. Page text carries all meaning.
- Show no characters, notices on the board or other signs of work until real agents
  and running quests exist. Saved members and drafts do not count.
- Keep the focus ring visible on every interactive element.

## Asset provenance

| Asset | Source | License |
| --- | --- | --- |
| `apps/web/public/guild/hall.svg` | Original, drawn for OrbiGuild with Claude by `apps/web/art/draw-guild-hall.mjs` | [MIT](../LICENSE) |
| `apps/web/public/fonts/pixelify-sans-latin-600-normal.woff2` | Pixelify Sans by The Pixelify Sans Project Authors, unmodified from the npm package `@fontsource/pixelify-sans` 6.0.1 | [SIL OFL 1.1](../apps/web/public/fonts/PixelifySans-OFL.txt) |

The scene uses no third-party images and nothing from AgentNest. To change it, edit
the script, then run this from the repository root and commit both files:

```sh
node apps/web/art/draw-guild-hall.mjs
```

Add a row here for every new asset before merging it.
