# alloc: a fast, thread-safe memory allocator

**Goal.** Write a malloc replacement in C with size classes, per-thread caches, sharded free lists and memory return to the OS, and show on real programs how it compares with glibc, jemalloc and mimalloc in speed and memory.

**Why.** Allocators sit under every program, and their trade-offs are classic systems interview material: speed against fragmentation, thread caches against memory use, locality against simplicity. Running real multi-threaded programs on your allocator is a demanding test that unit tests cannot fake.

**Scope.** MVP: malloc, free, calloc, realloc and aligned allocation; size classes and slabs; large allocations from mmap; per-thread caches; sharded free lists; lock-free remote frees; delayed decommit; statistics; sanitizer and stress testing; benchmarks on micro and real workloads. Stretch: a heap-profiling mode that samples allocation sites. Out of scope: garbage collection and hardware memory tagging.

**Architecture.** Memory comes from the OS in large aligned segments, split into pages, and each page serves one size class. A thread allocates from its own page's local free list with no locks; frees from the owning thread go back to that list, and frees from other threads go to the page's atomic remote list, collected later. Small sizes round up to classes with bounded waste. Pages that stay empty are decommitted after a delay, so memory returns to the OS without churning.

**Stack.** C, mmap and madvise, pthreads and thread-local storage, LD_PRELOAD, AddressSanitizer and ThreadSanitizer, glibc, jemalloc and mimalloc as baselines, and perf.

**Milestones.** Single-threaded allocator (18 h) · Thread caches and sharding (22 h) · Returning memory (12 h) · Testing (12 h) · Benchmarks (16 h) · Total 80 h.

**Done when.** Three real programs run correctly with the allocator preloaded, including a multi-threaded one. Throughput and peak resident memory are reported against glibc, jemalloc and mimalloc on four workloads. The randomised stress test runs for an hour across 16 threads with no corruption.

**Measure and report.** Operations per second and peak resident memory against the three baselines on four workloads (single-thread churn, producer-consumer, a compiler build and a key-value server); fragmentation against requested bytes; scaling from 1 to 16 threads; time spent in the allocator from perf.

**Pitfalls.** Recursion when your malloc calls something that allocates. Alignment bugs that only show with SIMD code. Memory that never returns because one live object pins each page. Thread caches that hold gigabytes on idle threads. Micro-benchmarks that flatter a design real programs punish.

**References.** csapp-labs, paper-mimalloc, paper-jemalloc, paper-slab-allocator, ostep, docs-clang-addresssanitizer.

**Write-up.** The real-program table first, then the page and size-class layout, how remote frees work without a global lock, a fragmentation case you fixed, and where you lose to mimalloc.
