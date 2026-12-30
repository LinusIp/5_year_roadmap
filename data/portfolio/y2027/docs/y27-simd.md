# simd: hand-optimised CPU kernels with a roofline

**Goal.** Build a small C++ math library of hand-optimised CPU kernels: reductions, softmax, single-precision GEMM and 2D convolution, each vectorised with AVX2 or NEON and split across threads. A benchmark harness measures every kernel against OpenBLAS and oneDNN on the same machine, and a roofline model built from measured peaks explains each number.

**Why.** Every later project this year is limited by the same few things: how fast data moves through the memory hierarchy and how much work a core does per cycle. Taking GEMM from a naive triple loop to within reach of OpenBLAS teaches the habit that matters most in performance work: model what the hardware can do, predict, measure, then optimise. February's storage engine reuses the cache and measurement thinking; March's GPU kernels reuse the same tiling and roofline ideas one level up.

**Scope.** Prerequisites: basic programming in any language, loops, arrays and functions, and matrix multiplication; the C++ itself is learned in week one from the book and learncpp. MVP: aligned buffers, reference kernels and tests, a benchmark harness, measured machine peaks, vectorised and threaded reductions and softmax, a packed and blocked SGEMM with a register microkernel, im2col and direct convolution, a roofline plot and a written report. Stretch: a NEON or Highway port with the same tests, an int8 dot-product GEMM, and online softmax fused into a tiny attention. Out of scope: GPUs (March), autograd, AVX-512 tuning and double precision.

**Architecture.** A buffer type owns aligned memory and exposes spans. Each kernel has a plain reference version and an optimised version behind the same signature. A fixed thread pool splits work into contiguous chunks so threads never write to the same cache line. GEMM follows the BLIS structure: loops over blocks sized for L3, L2 and L1, packing of A and B into contiguous panels, and a 6x16 microkernel that keeps twelve accumulators in vector registers. Convolution either lowers to GEMM through im2col or runs a direct 3x3 loop. The harness runs every kernel and baseline on the same inputs, pinned to cores, and writes CSV that a script turns into tables and the roofline.

**Stack.** C++20, CMake, AVX2 and FMA intrinsics (NEON on Arm), std::thread pool, GoogleTest and Google Benchmark, Linux perf, OpenBLAS (baseline), oneDNN (baseline).

**Milestones.** C++ foundations and harness (18 h) · Vectorised reductions and softmax (18 h) · Blocked and packed GEMM (32 h) · Convolution (14 h) · Roofline and write-up (18 h) · Total 100 h.

**Done when.** Every kernel passes randomised correctness tests against a double-precision reference, including awkward shapes, and runs clean under AddressSanitizer and ThreadSanitizer. Single-threaded SGEMM at 2048 cubed reaches at least 70% of OpenBLAS single-threaded GFLOP/s on the same machine, and the threaded result is reported next to OpenBLAS. A roofline from measured peaks places every kernel, and threaded reductions and softmax reach at least 70% of measured all-core bandwidth on arrays far larger than the last-level cache.

**Measure and report.** GFLOP/s and GB/s per kernel and size, median and spread over repeated runs; percentage of measured peak and of OpenBLAS or oneDNN; speed-up against thread count; cycles, instructions and cache misses from perf for the GEMM steps; CPU model, frequency policy and compiler flags with every table.

**Pitfalls.** Comparing against a multithreaded baseline by accident. Benchmarks the compiler optimises away. Turbo and thermal throttling hiding real changes. Testing only sizes that divide evenly by the block size. False sharing between threads. Chasing a percentage without knowing whether the kernel is compute-bound or memory-bound.

**References.** learncpp, book-algorithmica-hpc, paper-drepper-memory, repo-how-to-optimize-gemm, repo-blis, roofline, course-aalto-programming-parallel-computers, docs-intel-intrinsics-guide, book-perf-analysis-modern-cpus, docs-google-benchmark-user-guide.

**Write-up.** The GEMM ladder first, one row per optimisation with GFLOP/s and the reason it helped, then the roofline with every kernel on it, then what you would do next and what carries over to the GPU in March.
