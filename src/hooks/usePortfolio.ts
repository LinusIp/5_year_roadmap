/**
 * The portfolio (ATLAS-PORTFOLIO, ATLAS-SWE, data/portfolio/): its own chunk, loaded on first use and kept, so Plan's
 * rows, the Library's tile, the search group and the screens read one copy. Its sets, NVIDIA first; undefined until it
 * has loaded, empty without the files.
 */
import { useEffect, useState } from 'react';
import { loadPortfolio, peekPortfolio, subscribePortfolio } from '../seed/index.ts';
import type { PortfolioSeed } from '../seed/portfolio.ts';

export function usePortfolio(enabled = true): readonly PortfolioSeed[] | undefined {
  const [portfolio, setPortfolio] = useState<readonly PortfolioSeed[] | undefined>(() => peekPortfolio());
  useEffect(() => {
    if (!enabled || portfolio !== undefined) return;
    const unsubscribe = subscribePortfolio(() => setPortfolio(peekPortfolio()));
    void loadPortfolio().then((loaded) => setPortfolio(loaded));
    return unsubscribe;
  }, [enabled, portfolio]);
  return portfolio;
}
