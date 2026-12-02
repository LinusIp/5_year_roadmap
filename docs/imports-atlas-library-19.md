# The Atlas Library import, nineteenth file: library v29 and v30 (ATLAS-SWE)

The 7,776-row `atlas-resources.jsonl` is the 7,740-row file of the coverage pass plus two rounds:

- **v29, the NVIDIA-prep and portfolio pass (2026-12-01):** 18 new verified 4★ rows (the PMPP book's lecture channel,
  the TensorRT docs, Lift-Splat-Shoot, NeMo Relay, Helix and Fabric, COCO, HOTA, TrackEval, BrowserGym, MiniWoB++, the
  Playwright for Python and Next.js docs, NLLB, FLORES+, sacreBLEU, COMET, KEDA), and the PMPP book in its 5th
  edition under `pmpp-book`, the id the Library already gives that book. The deprecated NeMo Agent Toolkit is not added:
  it reaches end of life at the end of 2026, and Relay, Helix and Fabric are its successors.
- **v30, the SWE-catalogue pass (2026-12-02):** 18 new verified rows (3 at 5★, 15 at 4★) for the reading lists of the
  SWE 2027–28 portfolio catalogue: WCAG 2.2, axe-core, Storybook, React Native, Expo, Android's offline-first guide,
  HdrHistogram, the Redis RESP spec, memtier_benchmark, Dragonfly, "The LMAX Architecture", Bazel's Build Basics,
  "Build systems à la carte", Feast, Evidently, kind, the Kubebuilder Book and ClusterFuzzLite.

`scratch/import-atlas-19.ts` wrote the 36 new rows to `data/resources/library-atlas-19.yaml`, with the earlier imports'
mapping (`video-course` → lectures, `docs` → article, `inference` → the AI track with the inference tag, `beginner` →
intro; `why` → summary, `year` → fromYear, `hours` → estHours; priority, quality and roadmap from the file). None
shares an id or a normalised URL with a row the Library holds, so nothing merged. Each row's `after` names a Library
row (its `after: [id]`) wherever one exists; four did by another name ("React: Learn" is `docs-react-learn`, "WAI-ARIA
APG" `docs-wai-aria-apg`, "libFuzzer" `docs-libfuzzer`, "PMPP 5th ed" `pmpp-book`).

## Changed and removed rows

| Row | What happened |
|---|---|
| `pmpp-book` (`ai.yaml`) | Title "Programming Massively Parallel Processors: A Hands-on Approach (5th ed.)", provider Hwu, Kirk and El Hajj (Morgan Kaufmann, 2026), the file's `why` as its summary, quality 5, priority 1. Its URL was already the 5th edition's and is unchanged. |
| `book-pmpp-4e` (`library-atlas-10.yaml`) | Removed: the 4th edition, replaced by `pmpp-book`. |
| `cmu-10-714` (`ai.yaml`) | Removed: a curated duplicate of `cmu-10-414` (`inference.yaml`) with no link. Nothing referenced it. |
| `nvidia-dli-cuda` (`inference.yaml`) | Removed: a curated duplicate of `cert-dli-cuda-cpp` with no link. The plan design `inf-cuda-streams-overlap` now names `cert-dli-cuda-cpp` in its learn list (the plan's design loader does not read aliases). |

The three old ids map to their targets in `data/library-aliases.json`, and `src/db/moved-ids.ts` moves a device's
progress on them (status, notes, units, an edit, logged time) to the target at start-up, unless the target has
progress of its own, in which case the old state stays under its old id like that of any removed row. The synced data
(`LinusIp/atlas-data`, `state/items.json` and the logs, at 5a28d84) holds nothing under the three ids, so on the
user's devices nothing moved.

## Counts

Resources: 7,751 to 7,784 (36 added, 3 removed).

| Shelf | Before | After |
|---|---|---|
| Courses | 815 | 814 |
| Books | 765 | 764 |
| Papers | 2,227 | 2,232 |
| Articles (with docs and tutorials) | 2,470 | 2,487 |
| Blogs | 210 | 210 |
| Tools | 40 | 40 |
| Practice | 1,224 | 1,237 |

By track: AI 2,691 to 2,703, architecture 575 to 583, DevOps 255 to 262, systems 1,051 to 1,055, robotics 259 to 260;
the others are unchanged. By roadmap: software-architect 1,089 to 1,103, ai-engineer 1,785 to 1,794, ai-agents 222 to
227, inference-engineering 709 to 710, none 3,227 to 3,231; game-developer is unchanged at 719. Paid rows: 304 to 302
(the 4th edition and the paid DLI duplicate left).

## Links

The container cannot resolve the hosts, so the pull request's CI ran `npm run check:links -- --in
data/resources/library-atlas-19.yaml` in a one-off `links-atlas-19` job, removed before the merge (run 46876530678):
36 URLs, 35 ok, 0 failed, 1 to check by hand. That one is WCAG 2.2 (`https://www.w3.org/TR/WCAG22/`), which answered
the runner with a 403 bot check ("Just a moment..."): a host that turns scripts away, never counted as broken. Three
redirected to a newer page of the same site (KEDA's docs to 2.21, Android's offline-first guide, memtier_benchmark to
the redis organisation). Every URL is the file's; none was changed.
