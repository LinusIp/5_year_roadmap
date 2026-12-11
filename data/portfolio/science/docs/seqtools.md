# seqtools: a tested bioinformatics library and pipeline

**Goal.** Learn the biology behind sequencing by implementing it: 60 Rosalind problems as one tested Python library, then a reproducible pipeline that calls variants on a public bacterial dataset and agrees with a Galaxy reference run.

**Why.** Bioinformatics is where most software engineers first meet biology, and Rosalind turns lectures into problems you can test. Reproducing a result biologists trust, and explaining each difference, shows you understood the science rather than copied commands.

**Scope.** MVP: the MIT 7.016 basics; 60 Rosalind problems with property tests; a Snakemake pipeline from raw reads to annotated variants; a Galaxy comparison. Stretch: a small web page that explains each step with plots. Out of scope: human data, clinical interpretation and novel methods.

**Architecture.** The library has one module per topic (sequences, alignment, assembly, phylogeny) with pure functions and typed inputs. Property tests check invariants such as reverse complement applied twice giving the original. The pipeline is a Snakemake graph of steps whose inputs and tool versions are pinned, so the run is reproducible. A comparison script lines up your variant calls with Galaxy's by position and reports matches and mismatches.

**Stack.** Python, Biopython, NumPy, pytest with Hypothesis, Snakemake, a Galaxy training workflow as the reference, and a public bacterial sequencing dataset.

**Milestones.** Biology basics (10 h) · Rosalind core (22 h) · Pipeline (18 h) · Check against Galaxy (10 h) · Total 60 h.

**Done when.** 60 Rosalind problems are solved by library functions with tests that run in CI. The pipeline reruns from raw reads with one command and records tool versions. Variant calls agree with the Galaxy run, and every disagreement is explained in the README.

**Measure and report.** Rosalind problems solved; test count and coverage; pipeline run time per step; variant-call agreement with Galaxy (precision and recall against its calls) and the reason for each disagreement.

**Pitfalls.** Off-by-one coordinates between 0-based and 1-based formats. Confusing strands. Comparing variant calls made against different reference versions. Solving Rosalind with throwaway scripts instead of a library.

**References.** ocw-mit-7-016-intro-biology-2018, practice-rosalind, tutorial-biopython, training-galaxy, ocw-mit-6-047-computational-biology-2015.

**Write-up.** The agreement table first, then three pieces of biology you only understood once you coded them, and how the pipeline is made reproducible.
