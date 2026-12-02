# fastcache: a thread-per-core Redis-compatible cache

**Goal.** Build a Redis-compatible cache in Rust with a shared-nothing thread-per-core design, io_uring networking, its own hash table and eviction, and benchmark it with memtier against Redis and Dragonfly, explaining every difference.

**Why.** High-performance infrastructure roles want proof that you can reason about cores, cache lines and syscalls. Speaking RESP lets you use the standard client and benchmark tools and compare directly with Redis and Dragonfly, so every claim is checkable.

**Scope.** MVP: RESP2; GET, SET with expiry, DEL, INCR, MGET and pipelining; a locked multi-threaded baseline; thread-per-core shards with message passing; io_uring and epoll backends; an open-addressing hash table; a memory limit with eviction; expiry; benchmarks. Stretch: RESP3 and client-side caching, or a persistence snapshot. Out of scope: clustering, replication and Lua.

**Architecture.** Each core runs one thread with its own listener (SO_REUSEPORT), its own shard of the keyspace and its own io_uring ring. A connection is served on the core that accepted it; a key that belongs to another shard is sent as a message over a lock-free queue and the reply comes back the same way. Pipelined commands are parsed and answered in batches, so one submission carries many replies. Memory is counted per shard, and eviction samples keys to approximate LRU.

**Stack.** Rust, an io_uring runtime (tokio-uring, glommio or monoio), RESP, memtier_benchmark, HdrHistogram, Redis and Dragonfly as baselines, and perf.

**Milestones.** RESP server (20 h) · Thread-per-core (30 h) · io_uring networking (22 h) · Memory and eviction (20 h) · Benchmarks (18 h) · Total 110 h.

**Done when.** redis-cli and memtier_benchmark work against the server unchanged. Throughput and p99 latency are reported against Redis and Dragonfly for 1, 4 and all cores, three value sizes and two pipelining depths. The io_uring and epoll versions are compared on the same workload, with syscalls per request measured.

**Measure and report.** Operations per second and p99 and p99.9 against Redis and Dragonfly for 1, 4 and all cores, 32 B, 1 KB and 16 KB values, and pipelining depths 1 and 16; syscalls and context switches per request; the share of cross-shard requests; hit rate under eviction against true LRU.

**Pitfalls.** Benchmarks where memtier and the server share cores. Measuring only throughput. False sharing between per-core counters. Comparing a single-threaded Redis against all your cores without saying so. Cross-shard traffic that silently dominates.

**References.** docs-redis-resp, build-your-own-redis, tutorial-lord-of-the-io-uring, paper-axboe-io-uring, tutorial-seastar, repo-dragonfly, repo-memtier-benchmark, repo-hdrhistogram, repo-redis.

**Write-up.** The comparison table first, then the thread-per-core design and why it removes locks, what io_uring saved, the eviction policy's hit rate, and the flame graph of the hot path.
