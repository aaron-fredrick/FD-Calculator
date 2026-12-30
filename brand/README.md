# FD Cal brand system

This directory is the canonical source for shared visual identity tokens used by the web application and documentation site.

## Source of truth

- `tokens.css` — canonical colors, semantic roles, font stacks, and shared design primitives.
- `report-tokens.js` — generated copy of the dark and light token blocks embedded into standalone HTML reports. Do not edit it by hand; regenerate with `npm run build:report-tokens` and verify with `npm run check:report-tokens`.
- `src/web/styles.css` — web-app component/layout styling. It should consume brand tokens rather than redefine brand values.
- `docs/.vitepress/theme/custom.css` — VitePress theme mapping. It imports the same token file and maps VitePress variables to FD Cal tokens.

Do not introduce a second palette or independently select brand typography in either surface. Add or change a token here, then consume it from the relevant component stylesheet.

## Color palette

| Token | Dark | Light | Role |
|---|---|---|---|
| `--fd-color-bg` | `#0b0e13` | `#f3f6f9` | Main page background |
| `--fd-color-bg-raised` | `#10151d` | `#ffffff` | Header and floating surfaces |
| `--fd-color-panel` | `#131923` | `#ffffff` | Primary panel |
| `--fd-color-panel-raised` | `#192230` | `#eaf0f5` | Secondary panel / hover surface |
| `--fd-color-panel-inset` | `#0e141d` | `#ffffff` | Inputs and inset controls |
| `--fd-color-border` | `#293445` | `#d3dce5` | Standard borders and dividers |
| `--fd-color-border-strong` | `#344256` | `#b3c0cd` | Emphasised borders |
| `--fd-color-control-border` | `#6b7d95` | `#74859a` | Input and control outlines (3:1 or better) |
| `--fd-color-text` | `#e8edf5` | `#15202c` | Primary text |
| `--fd-color-text-muted` | `#9ba8b8` | `#4d5d6f` | Secondary text |
| `--fd-color-text-subtle` | `#738195` | `#5d6d7f` | Low-emphasis text |
| `--fd-color-text-soft` | `#c4d0df` | `#33424f` | Soft/high-contrast secondary text |
| `--fd-color-accent` | `#56b4e9` | `#1c6596` | Links, focus and active states |
| `--fd-color-accent-strong` | `#28577a` | `#1c6596` | Strong accent |
| `--fd-color-accent-border` | `#3e789f` | `#5b93b8` | Accent outlines |
| `--fd-color-accent-hover` | `#326b93` | `#154f77` | Accent hover state |
| `--fd-color-accent-surface` | `#172433` | `#dcebf6` | Accent-tinted surfaces |
| `--fd-color-positive` | `#55c99a` | `#1a7449` | Success and positive results |
| `--fd-color-danger` | `#ef7777` | `#b3322f` | Errors and destructive states |
| `--fd-color-warning` | `#e9ad58` | `#8a5300` | Warnings |
| `--fd-color-strategy` | `#bd93f9` | `#6b3fb5` | Strategy-specific emphasis |
| `--fd-color-danger-surface` | `#21171c` | `#fbeceb` | Behind errors and remove buttons |
| `--fd-color-action` | `#56b4e9` | `#1c6596` | Main action button |
| `--fd-color-action-hover` | `#7cc6ef` | `#154f77` | Main action button on hover |
| `--fd-color-on-action` | `#08131c` | `#ffffff` | Text on the main action button |
| `--fd-color-series-1` | `#56b4e9` | `#2b7bb0` | Account 1 in deposit charts |
| `--fd-color-series-2` | `#e9ad58` | `#b57010` | Account 2 in deposit charts |
| `--fd-color-series-3` | `#55c99a` | `#2a8a60` | Account 3 in deposit charts |
| `--fd-color-series-4` | `#bd93f9` | `#8257c9` | Account 4 in deposit charts |
| `--fd-color-series-5` | `#ef7777` | `#c24a46` | Account 5 in deposit charts |
| `--fd-color-series-6` | `#9ba8b8` | `#66778a` | Account 6 in deposit charts |
| `--fd-color-overlay` | `#05080dcc` | `#15202c99` | Behind dialogs |

Dark is the default. A page switches to light by setting `data-theme="light"` on `<html>`; `src/web/theme.js` does this for the web app from the visitor’s choice or device setting.

## Typography

- Sans-serif: `--fd-font-sans` — Inter first, then platform system UI fallbacks.
- Monospace: `--fd-font-mono` — SF Mono / Consolas / Liberation Mono fallbacks.
- Keep body copy readable and preserve the web app's responsive type scale.
- Do not add a remote font dependency without an explicit performance and licensing review.

## Usage rules

1. Use semantic tokens (for example, positive/danger/accent) rather than raw hex values for brand-level styling.
2. Component-specific shades may remain local only when they are genuinely structural details; shared surface, text, border, and status colors belong here.
3. Give every color token a value in both themes, and check both. Never put a raw color in a component stylesheet.
4. Maintain accessible contrast and visible keyboard focus states.
5. When changing a token, regenerate the report token module, then check `/web/`, `/docs/` and a newly generated standalone report at desktop and mobile widths. The report embeds the token block; it never fetches `tokens.css` when opened.
