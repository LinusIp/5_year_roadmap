# coedit: a collaborative editor that works offline

**Goal.** Build a browser rich-text editor where several people edit one document live or offline and every copy converges, on a sequence CRDT you write yourself, with randomised tests that prove convergence and a comparison against Yjs and Automerge.

**Why.** Collaboration is in every modern product, and it is where front end meets distributed systems. Writing the CRDT yourself and testing it with randomised concurrent edits is what separates this from a demo built on a library, and it teaches the ordering and identity problems that come up across systems work.

**Scope.** MVP: a sequence CRDT with Lamport-clock ids; property tests over random concurrent sessions; an editor with bold, headings and lists; WebSocket sync through a relay; remote cursors; IndexedDB persistence; offline editing; snapshots; benchmarks on a real editing trace. Stretch: formatting spans that merge as Peritext describes. Out of scope: access control, comments and end-to-end encryption.

**Architecture.** Every character carries a unique id made of a replica id and a counter, and an insert names the character it follows. The CRDT orders concurrent inserts at the same place by id, so every replica that has seen the same operations shows the same text. The editor turns key presses into CRDT operations and applies remote ones as editor transactions. A relay server only stores and forwards operations; the browser keeps the document and an outbox in IndexedDB, so offline edits merge on reconnect.

**Stack.** TypeScript, React, ProseMirror or your own editor view, WebSockets, a Node.js relay, IndexedDB, fast-check for property tests, Playwright, and Yjs and Automerge as baselines.

**Milestones.** Sequence CRDT (28 h) · Convergence tests (18 h) · Editor and sync (26 h) · Offline and storage (16 h) · Benchmarks (12 h) · Total 100 h.

**Done when.** The property test runs 10,000 random concurrent sessions in CI with no divergence. Two browsers edit offline, reconnect and converge to the same document, shown in a Playwright test and a short video. Memory, encoded size and merge time on the editing trace are reported next to Yjs and Automerge.

**Measure and report.** Random sessions tested and divergences found (zero); memory and encoded size after replaying a real editing trace; time to merge a day of offline edits; the same numbers for Yjs and Automerge.

**Pitfalls.** Ordering concurrent inserts by wall-clock time. Interleaving: two users typing words at the same spot get their letters mixed. Tests that only deliver operations in order. Tombstones that grow forever. Remote cursors drifting after a merge.

**References.** video-kleppmann-crdts-hard-parts, article-local-first-software, paper-crdts-shapiro, article-peritext, repo-y-crdt, repo-automerge, article-prosemirror-collab-editing, docs-crdt-tech.

**Write-up.** The convergence test first, then the id and ordering scheme, one interleaving bug and its fix, the offline merge, and how your CRDT compares with Yjs and Automerge.
