# Atlas design: quiet photo, with a route

Chosen in January 2027 from two directions (`docs/ui-pass/`). The day's photo gives Atlas its colours and then steps back. Cards are flat, one button leads each screen, and the day is drawn as a route with stops.

Every value here is a token in `src/index.css`. Components use the tokens, never a hex colour or a size of their own.

## Colour

The photo of the day sets the palette (`src/lib/scenes.ts`), in light and dark. With daily photos off, the fixed palette in `src/index.css` applies.

| Token | Use |
|---|---|
| `--bg` | The ground behind everything |
| `--card` | Cards, the tab bar, neutral buttons |
| `--sunk` | Fields, progress tracks, the segmented track, code |
| `--rule` | Hairlines between rows and around neutral buttons |
| `--outline` | The outline of a field, an empty checkbox, a switch that is off (3:1) |
| `--ink`, `--ink2` | Text, quiet text |
| `--l0` with `--on-lane` | The accent: the main button, the route, the chosen filter |
| `--x0` on `--t0` | Accent text, and the tint under it |
| `--l1…4`, `--t1…4`, `--x1…4` | The other study lanes: a block's icon and its progress |
| `--under` | What a fade or a ring blends into: set by the card or track it sits in |

- Text is at least 4.5:1 on whatever it sits on. `tests/unit/scenes.test.ts` checks every photo in both themes.
- Colour means something: the main action, the chosen state, or a lane. Neutral is the default.
- White text on a photo always has `.photo-shade` under it.

## Type

Nunito, in six sizes: 12, 14, 16, 18, 24 and 32 px.

| Size | Token | Use |
|---|---|---|
| 12 | `small` | Tab names, weekday names |
| 14 | `meta`, `label` | Quiet lines, labels, chips, segments |
| 16 | `body`, `chip`, `button` | Text, row titles, buttons |
| 18 | `lead` | Card headings, the main button |
| 24 | `card`, `headline` | Page titles, the block that is on now |
| 32 | `big`, `hero` | One number a screen is about |

Weights: 600 text, 700 row titles, 800 labels and buttons, 900 titles and numbers. Sentence case everywhere, never capitals. Text wraps to two lines before it is cut.

## Space and shape

- Steps of 4 px. 20 px at the sides, 16 px between cards, 16 to 20 px inside a card.
- Radius: 24 cards and sheets, 16 buttons, fields and icon buttons, full for chips, segments and progress.
- Touch targets are at least 44 px. The main button is 56.
- One column, at most 640 px wide.

## Surfaces

- `.tile`, a card: flat, no border, no shadow. A card inside a card takes the ground colour.
- `.well`, set in: fields and tracks.
- `.knob`, `.btn-fill`, `.btn-tint`, raised: a 2 px edge below. **Only what can be tapped is raised.** A row or card that opens something has a chevron or says what it does.

## Components

- **Button** (`src/ui/Button.tsx`): `filled` once per screen, for what the screen is for. `ice` and `quiet` for the rest. `size="lg"` for the main action.
- **Row and RowList**: every list. Hairlines between rows; no boxes inside.
- **Chips**: neutral until chosen, then the accent. Counts are in full-strength text.
- **TextField, SearchField**: a visible label, an outline, 48 px.
- **Header and BackKnob**: one title size, one back button.
- **RouteStop** (`src/screens/parts/Route.tsx`): a time, a line, a stop. Filled means done, ringed means not finished or to come, large means now. Solid behind, dashed ahead.
- **Sheet**: for a choice or a detail, from the bottom edge.

## Navigation

The bar is docked at the bottom with five places: the first four tabs chosen in Settings, then **More**. More lists everything that has no tab, so nothing is reachable only from the end of another screen.

## Motion

- A press goes down 2 px at once and comes back in 120 ms.
- A chevron turns in 150 ms. A new photo's colours fade in 300 ms.
- Only `transform`, `opacity` and colour move. With reduced motion, nothing does.

## Words

Buttons start with a verb. An empty place says what to do first instead of showing a zero. Errors say what happened and how to go on.
