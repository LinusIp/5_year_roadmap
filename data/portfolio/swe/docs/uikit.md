# uikit: an accessible component library

**Goal.** Build and publish a React component library of twelve components, from a button to a combobox and a data table, that meets WCAG 2.2 AA, follows the WAI-ARIA patterns for keyboard and focus, and is tested, documented and versioned like a real design system.

**Why.** Front-end interviews test whether you understand the browser, not just a framework. Keyboard support, focus management and screen readers are where most components fail, and a library that passes automated and manual accessibility checks is rare in a student portfolio.

**Scope.** MVP: design tokens with light and dark themes; five primitives; dialog, menu, tabs, tooltip, combobox and a sortable data table; Testing Library and Playwright tests; axe in every story; a manual screen-reader pass; Storybook docs; npm releases with a bundle-size budget. Stretch: a virtualised table. Out of scope: a date picker, animation libraries and server components.

**Architecture.** Tokens live as CSS custom properties, so themes switch without JavaScript. Each widget is a set of small hooks that own state, roles and keyboard handling, with thin components on top, so behaviour is tested apart from styling. Focus is managed explicitly: the dialog traps and restores focus, the menu and tabs use roving tabindex, and the combobox uses active-descendant. Storybook renders every state, and the same stories feed the axe and Playwright tests.

**Stack.** TypeScript, React, CSS custom properties, Vite library mode, Storybook, Vitest with Testing Library, Playwright, axe-core and npm.

**Milestones.** Tokens and primitives (12 h) · Composite widgets (20 h) · Tests and accessibility (16 h) · Docs and release (8 h) · Stretch: virtualised table (4 h) · Total 60 h.

**Done when.** Every component has stories for each state and passes axe with no violations in CI. Each composite widget's keyboard behaviour matches its WAI-ARIA pattern, checked by a Playwright test per key. The package installs from npm, tree-shakes, and stays within its bundle-size budget in CI.

**Measure and report.** axe violations per component (zero is the bar); the keyboard test matrix per widget; the screen-reader checklist with the reader and browser used; bundle size per component, gzipped; interaction latency of the data table at 1,000 and 100,000 rows.

**Pitfalls.** Divs with click handlers instead of buttons. ARIA roles without the keyboard behaviour they promise. Focus lost when a dialog closes. Tooltips that only work on hover. Trusting axe alone, which catches perhaps a third of issues. Colour contrast checked in one theme only.

**References.** docs-wai-aria-apg, docs-wcag-22, repo-axe-core, docs-storybook, docs-react-learn, article-webdev-how-browsers-work, article-webdev-web-vitals.

**Write-up.** The keyboard and screen-reader results first, then how the combobox works, what axe missed and a manual test caught, and the bundle-size budget.
