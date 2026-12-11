# aligner: a fast short-read aligner

**Goal.** Write a short-read DNA aligner in Rust with an FM-index, seed-and-extend and SIMD banded Smith-Waterman, and measure its accuracy and speed on simulated reads with known truth against BWA-MEM and minimap2.

**Why.** Aligners are the first step of nearly every genomics pipeline and run on huge clusters, so speed and accuracy both matter. The project carries your systems skills (succinct indexes, SIMD, profiling) into biology, and GPU genomics is an NVIDIA product area.

**Scope.** MVP: suffix array, BWT and FM-index; exact seeds and chaining; scalar and SIMD banded Smith-Waterman; paired-end reads; mapping qualities; SAM output; simulated-read evaluation; benchmarks. Stretch: a CUDA extension kernel compared with SIMD. Out of scope: long reads, spliced RNA alignment and variant calling.

**Architecture.** The index is built once: a suffix array of the reference gives the BWT, and sampled occurrence counts make backward search fast. Each read is cut into seeds that are found exactly with backward search; nearby seeds are chained into candidate locations. Each candidate is extended with banded Smith-Waterman, vectorised so one instruction scores many cells at once. The best and second-best scores give a mapping quality, and pairs are rescued using the insert-size distribution.

**Stack.** Rust, an FM-index you write, AVX2 and NEON intrinsics, a read simulator, SAM output, BWA-MEM and minimap2 as baselines, and perf.

**Milestones.** Index (26 h) · Seeding and extension (30 h) · Pairs and mapping quality (20 h) · Accuracy and speed (34 h) · Total 110 h.

**Done when.** Accuracy curves (recall against wrong mappings by mapping quality) are reported next to BWA-MEM and minimap2 on the same simulated reads. Reads per second and index memory are reported for one chromosome, with the SIMD speed-up over scalar extension. The SAM output passes a standard validator and loads in a genome viewer.

**Measure and report.** Recall against wrong mappings at each mapping-quality threshold for 0.1%, 1% and 5% error rates; reads per second per thread; index size and build time; the SIMD speed-up; time per stage from a profile.

**Pitfalls.** Mapping qualities that are not calibrated, so downstream tools trust wrong hits. Repetitive regions that explode the number of seeds. Benchmarks on reads too easy to separate the tools. Comparing against baselines with different thread counts.

**References.** ocw-mit-6-047-computational-biology-2015, practice-rosalind, docs-intel-intrinsics-guide, book-algorithmica-hpc.

**Write-up.** The accuracy curves first, then how backward search works on a small example, the SIMD scoring trick, and where you lose to BWA-MEM.
