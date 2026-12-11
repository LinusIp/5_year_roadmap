# The Atlas Library import, twentieth file: library v31 (ATLAS-SCIENCE)

The 7,813-row `atlas-resources.jsonl` is the 7,776-row file of the SWE pass plus one round:

- **v31, the Science pass (2026-12-11):** 37 new verified rows (18 at 5★, 19 at 4★) for the reading lists of the
  Science 2027–28 portfolio set: biology and bioinformatics (MIT 7.016 and 6.047, Rosalind, the Biopython tutorial,
  Scanpy, the Galaxy Training Network, PDB-101), medicine (MIT 6.S897, MONAI, nnU-Net, MIMIC-IV, CheXpert, fastMRI,
  TotalSegmentator, 3D Slicer, Med-PaLM), neuroscience (Neuronal Dynamics, Hodgkin and Huxley 1952, Hubel and Wiesel
  1962, snnTorch, Lava), biology applied to computing (Essentials of Metaheuristics, NEAT and neat-python, the CMA-ES
  tutorial and pycma, evolution strategies for RL, Growing Neural Cellular Automata, Turing 1952, DNA Fountain,
  Forrest's "A Sense of Self for Unix Processes"), epidemics in computing ("How to 0wn the Internet", epidemic
  spreading on scale-free networks) and the physics of computation (Bennett's notes on Landauer's principle, The
  Datacenter as a Computer, 3rd edition), and one chemistry course, MIT 5.111SC.

`scratch/import-atlas-20.ts` wrote 36 new rows to `data/resources/library-atlas-20.yaml`, with the earlier imports'
mapping (`video-course` → lectures, `docs` → article, `inference` → the AI track, `beginner` → intro; `why` → summary,
`year` → fromYear, `hours` → estHours; priority, quality and roadmap from the file).

**One merge.** The file's `ocw-mit-5-111sc-chemistry-2014` is MIT 5.111SC, Fall 2014, which the Library already holds
as `mit-5-111` (`physics.yaml`, the same URL). It is not added again: `data/library-aliases.json` maps the file's id to
`mit-5-111`, so the molprop project's reading list resolves there and no Library id changes. Resources: 7,784 → 7,820
(the prompt's 7,821 less the merged row).

**`after`.** The file names a row's soft prerequisite by its display name; each resolves to a row: "MIT 7.016 Intro
Biology" → `ocw-mit-7-016-intro-biology-2018`, "U-Net" → `paper-unet` (a reading-queue paper), "nnU-Net" →
`paper-nnunet`, "nnU-Net (code)" → `repo-nnunet`, "ML for Healthcare" → `ocw-mit-6-s897-ml-healthcare-2019`,
"Neuromatch Academy" → `repo-neuromatch-compneuro`, and the rest by their short titles.

**Links.** `check:links --in data/resources/library-atlas-20.yaml` from the build environment: 5 of 36 answered 200
(the three MIT OCW courses, PDB-101, Rosalind); the other 31 hosts (arXiv, bioRxiv, PubMed Central, web.mit.edu,
GitHub and the project sites) are not reachable from that environment's network, so they are unchecked there, not
broken. Every row carries the file's own check, `lastVerified: 2026-12-11`, and no URL was changed.
