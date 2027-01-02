/** The Filters sheet's topics, times and presets. */
import { describe, expect, it } from 'vitest';
import { loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { quickFilterOf } from '../../src/lib/quick-filters.ts';
import { inTime, PRESETS, TIMES, timeFrom, TOPICS, topicsFrom, topicsOf } from '../../src/lib/smart-filters.ts';

const of = (title: string, tags?: string[]): string[] => [...topicsOf({ title, tags })];

describe('topics', () => {
  it('come from tags, and from whole words in the title', () => {
    expect(of('Anything', ['react'])).toEqual(['react']);
    expect(of('Programming: Principles and Practice Using C++')).toContain('c-cpp');
    expect(of('C# in depth')).toEqual(['csharp']);
    expect(of('Learn .NET (free course)')).toContain('csharp');
    expect(of('TCP/IP Illustrated')).toContain('networking');
    expect(of('Machine Learning, Simply.')).toContain('machine-learning');
  });
  it('do not fire on part of a word', () => {
    expect(of('JavaScript: The Good Parts')).not.toContain('java');
    expect(of('Reaction kinetics')).not.toContain('react');
    expect(of('Trusted computing')).not.toContain('rust');
    expect(of('Capital markets')).not.toContain('api-design');
    expect(of('Digital circuits')).not.toContain('git');
  });
  it('each has a name of its own and real resources behind it', () => {
    expect(new Set(TOPICS.map((x) => x.key)).size).toBe(TOPICS.length);
    expect(new Set(TOPICS.map((x) => x.label)).size).toBe(TOPICS.length);
    const n = new Map<string, number>();
    for (const r of loadSeedOrThrow().resources) for (const k of topicsOf(r)) n.set(k, (n.get(k) ?? 0) + 1);
    expect(TOPICS.filter((x) => (n.get(x.key) ?? 0) < 3).map((x) => x.key)).toEqual([]);
  });
  it('from the URL are known ones, once each', () => expect(topicsFrom('react,nope,react,testing')).toEqual(['react', 'testing']));
});

it('puts every length in exactly one time', () => {
  for (const h of [0, 0.5, 2, 2.5, 10, 11, 40, 41, 900]) expect(TIMES.filter((x) => inTime(h, x.key)), String(h)).toHaveLength(1);
  expect(timeFrom('nope')).toBeNull();
});

it('has presets that set only filters that exist', () => {
  for (const p of PRESETS) {
    expect(Object.keys(p.set).every((k) => ['lvl', 'time', 'cost', 'type', 'rating', 'pick'].includes(k))).toBe(true);
    if (p.set.pick) expect(quickFilterOf(p.set.pick)).toBeDefined();
    if (p.set.time) expect(timeFrom(p.set.time)).not.toBeNull();
  }
});
