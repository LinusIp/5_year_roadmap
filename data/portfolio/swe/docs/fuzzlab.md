# fuzzlab: continuous fuzzing for your own code

**Goal.** Threat-model three of your earlier projects, write coverage-guided and structure-aware fuzz targets for their parsers and protocol handlers, run them continuously in CI under sanitizers, and fix and document every bug found. Everything targets code you own.

**Why.** Memory-safety and input-handling bugs remain the most common serious vulnerabilities, and continuous fuzzing is a standard defence at large software companies. Applying it to your own code, with bugs found, fixed and regression-tested, is concrete and ethical evidence of security engineering skill.

**Scope.** MVP: four-question threat models for three projects; libFuzzer and cargo-fuzz targets with seed corpora and dictionaries; structure-aware mutators; ASan and UBSan; crash deduplication and minimisation; fixes with regression tests; ClusterFuzzLite on pull requests and on a schedule; coverage reports; a libFuzzer and AFL++ comparison. Stretch: submit one of your libraries to OSS-Fuzz if it qualifies. Out of scope: testing systems you do not own and writing exploits.

**Architecture.** Each project gets a fuzz directory with one target per entry point: a function that takes bytes and feeds them to the parser or handler. Structured inputs, such as HTTP requests or SSTable files, get a custom mutator that keeps them well formed enough to reach deep code. Builds add sanitizers and coverage instrumentation. In CI, ClusterFuzzLite builds the targets, fuzzes changed code for a few minutes on each pull request, runs longer batches on a schedule, and stores the corpus and coverage between runs.

**Stack.** C, C++ and Rust; libFuzzer, AFL++ and cargo-fuzz; AddressSanitizer and UndefinedBehaviorSanitizer; ClusterFuzzLite; GitHub Actions; llvm-cov.

**Milestones.** Threat models (12 h) · Fuzz targets (22 h) · Sanitizers and triage (16 h) · Continuous fuzzing (14 h) · Comparison (16 h) · Total 80 h.

**Done when.** Three projects have threat models, fuzz targets and continuous fuzzing in CI with stored corpora. Every bug found has a minimised reproducer, a root cause, a fix and a regression test, listed in the write-up. Coverage over time for libFuzzer and AFL++, with and without structure-aware mutation, is reported for each target.

**Measure and report.** Bugs found per target, with severity, root cause and time to find; edge coverage over 24 hours for libFuzzer and AFL++, with and without structure-aware mutation; executions per second; how much each threat model's predictions matched what fuzzing found.

**Pitfalls.** Targets that exit early on malformed input and never reach deep code. Fuzzing without sanitizers, which misses silent corruption. Keeping crashes without minimising and deduplicating them. Fixing a bug without a regression test. Fuzz targets with global state that make crashes unreproducible.

**References.** docs-libfuzzer, tutorial-google-libfuzzer, article-google-structure-aware-fuzzing, repo-aflplusplus, repo-cargo-fuzz, docs-clusterfuzzlite, book-fuzzing-book, paper-shostack-four-question-framework.

**Write-up.** The bugs-found table first, then one threat model, a structure-aware mutator and why it was needed, one bug from crash to root cause to fix, and the coverage comparison.
