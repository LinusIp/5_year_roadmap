/**
 * Colour in soft clay (CLAY-STYLE.md): only blue and ice. A block is told apart by its icon, not its colour; its
 * icon is blue or ice. The heatmap uses the ramp, a chart's series their own hues.
 */
import type { BlockId } from '../seed/schema.ts';

export type Tone = 'blue' | 'ice';

/** Graphics and projects are ice; languages, the core track and maths are blue. */
const BLOCK_TONE: Record<string, Tone> = { A: 'ice', B: 'blue', C: 'blue', D: 'ice', E: 'blue', H: 'ice' };

export function blockTone(id: BlockId | string | undefined): Tone {
  return BLOCK_TONE[id ?? ''] ?? 'blue';
}

/** The text and icon colour of a tone: blue-deep or ice-deep, 4.5:1 or better on the background. */
export function toneInk(tone: Tone): string {
  return tone === 'ice' ? 'var(--ice-deep)' : 'var(--blue-deep)';
}

/**
 * Categorical series in a chart (hours per track): eight hues of their own, in a fixed order, told apart by colour-blind
 * readers too. They do not follow the day's photo, whose palette has too few different colours for a legend.
 */
export const SERIES_COLOURS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)', 'var(--series-7)', 'var(--series-8)'] as const;

export function seriesColour(index: number): string {
  return SERIES_COLOURS[index % SERIES_COLOURS.length]!;
}
