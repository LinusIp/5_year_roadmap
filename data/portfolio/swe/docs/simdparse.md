# simdparse: parsing at gigabytes per second

**Goal.** Write a CSV and JSON-lines parser in C++ that uses SIMD on x86 and ARM to classify structural characters 64 bytes at a time, validates UTF-8 and parses numbers without branches, and explain its speed against simdjson with performance counters.

**Why.** Performance engineering is valued from databases to trading to GPU teams, and SIMD parsing is a well-known, measurable benchmark. Explaining your numbers with instruction tables and counters, not guesses, is exactly the skill those teams test.

**Scope.** MVP: a scalar baseline; a test corpus and differential tests; SIMD structural classification on AVX2, AVX-512 and NEON with quoted regions; SIMD UTF-8 validation; correctly rounded number parsing; fuzzing; benchmarks and counter analysis against simdjson. Stretch: a Python package that loads CSV into NumPy columns. Out of scope: a full JSON DOM and streaming over sockets.

**Architecture.** The parser works in two stages. Stage one reads 64 bytes at a time, compares them against quotes, delimiters, newlines and backslashes with SIMD, and turns the results into 64-bit masks; a prefix XOR over the quote mask marks quoted regions, so delimiters inside quotes are ignored without branches. Stage two walks the set bits of the structural mask to find field boundaries and converts fields to values. Each instruction set has its own kernel behind one interface, chosen at run time.

**Stack.** C++20, AVX2, AVX-512 and NEON intrinsics, Google Benchmark, perf and uops.info, libFuzzer, simdjson as the baseline, and nanobind for the optional Python bindings.

**Milestones.** Scalar baseline and tests (16 h) · Structural classification (34 h) · Validation and numbers (26 h) · Profiling (26 h) · Stretch: Python package (18 h) · Total 120 h.

**Done when.** The differential test and 24 hours of libFuzzer find no mismatch with the reference parser. GB/s and instructions per byte for the scalar, AVX2, AVX-512 and NEON versions are reported on three files, next to simdjson for JSON lines. The README explains the main bottleneck with performance-counter evidence.

**Measure and report.** GB/s per stage and overall for scalar, AVX2, AVX-512 and NEON on three files (numeric CSV, text-heavy CSV and JSON lines); instructions per byte, IPC, branch misses and L1 misses; simdjson on the same JSON lines; number-parsing speed against the standard library.

**Pitfalls.** Benchmarking files small enough to stay in cache without saying so. Measuring only on one CPU. Quote handling that breaks on escaped quotes. Float parsing that is fast but rounds wrongly. Frequency drops on AVX-512 that make it slower on some chips.

**References.** paper-simdjson-parsing-gigabytes, repo-simdjson, docs-intel-intrinsics-guide, docs-uops-info, book-algorithmica-hpc, article-brendan-gregg-perf-examples, docs-agner-instruction-tables.

**Write-up.** The GB/s table first, then the two-stage design with a worked 64-byte example, the prefix-XOR trick, the counter analysis of the bottleneck, and what was different on ARM.
