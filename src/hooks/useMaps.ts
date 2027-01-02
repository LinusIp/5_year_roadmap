/** The clickable roadmaps (data/maps/, their own chunk) with the person's own first; undefined until both are read. */
import { useEffect, useMemo, useState } from 'react';
import { useOwnMaps } from '../db/maps.ts';
import { loadMaps, peekMaps } from '../seed/index.ts';
import type { RoadmapTree } from '../seed/maps.ts';

export function useMaps(): { own: readonly RoadmapTree[]; atlas: readonly RoadmapTree[] } | undefined {
  const [atlas, setAtlas] = useState(() => peekMaps());
  const own = useOwnMaps();
  useEffect(() => {
    if (atlas) return undefined;
    let live = true;
    void loadMaps().then((m) => live && setAtlas(m));
    return () => {
      live = false;
    };
  }, [atlas]);
  return useMemo(() => (atlas && own ? { own, atlas } : undefined), [atlas, own]);
}
