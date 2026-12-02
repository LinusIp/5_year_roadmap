# matchbook: a low-latency matching engine

**Goal.** Build a limit-order-book matching engine in C++ with price-time priority, a single-threaded core between lock-free ring buffers, a journal that replays to identical output, and per-stage latency measured from p50 to p99.99 without coordinated omission.

**Why.** Trading firms and low-latency infrastructure teams hire for exactly this, and its techniques carry over to inference servers, storage and networking: cache-friendly data, no allocation or locks on the hot path, deterministic replay and honest tail measurement. It is the hardest systems project on the path.

**Scope.** MVP: limit and market orders, cancel and modify; price-time priority; a pooled, array-based book; property tests against a reference book; UDP gateway, matching core and publisher on SPSC ring buffers; a journal and replay; a market simulator; per-stage HdrHistograms; a tuning pass. Stretch: kernel-bypass networking or multiple instruments sharded across cores. Out of scope: risk checks, clearing and a FIX gateway.

**Architecture.** The gateway thread decodes fixed-size binary messages from UDP and writes them into a ring buffer. The matching thread reads each event, appends it to the journal buffer, matches it against the book and writes the resulting fills and book updates to an output ring. A publisher thread sends them out and flushes the journal. The book keeps price levels in arrays indexed by tick and orders in intrusive lists from a pool, so matching never allocates. Because the core is single-threaded and deterministic, replaying the journal rebuilds the same state.

**Stack.** C++20, lock-free SPSC ring buffers, UDP with a binary protocol, HdrHistogram, Google Benchmark, perf, and Python for the market simulator and analysis.

**Milestones.** Order book (30 h) · Pipeline (30 h) · Journal and replay (24 h) · Latency measurement (32 h) · Tuning (24 h) · Total 140 h.

**Done when.** The engine matches 10 million simulated orders with output identical to the reference book, and replaying the journal reproduces it exactly. End-to-end and per-stage latency from p50 to p99.99 is reported at three message rates, with coordinated omission corrected. The tuning table shows each optimisation's effect on p99 and p99.99, with perf evidence.

**Measure and report.** Per-stage and end-to-end latency from p50 to p99.99 at three message rates, measured open-loop with coordinated omission corrected; throughput at saturation; the effect of each tuning step on p99 and p99.99; replay time for 10 million events.

**Pitfalls.** Averages instead of percentiles. A load generator that waits for responses. Timestamps from a slow clock call. Allocation hidden in a standard container. False sharing between ring-buffer indexes. Frequency scaling or turbo changing between runs.

**References.** article-fowler-lmax, repo-lmax-disruptor, repo-hdrhistogram, talk-gil-tene-how-not-to-measure-latency, article-preshing-lockfree-intro, talk-carruth-efficiency-algorithms-data-structures, rust-atomics-and-locks.

**Write-up.** The latency distribution first, then the pipeline, the book's data structures, the replay check, and the tuning table with what each change did to the tail.
