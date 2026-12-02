# lsmkv: an LSM-tree storage engine

**Goal.** Build a crash-safe LSM-tree key-value engine in Rust, with a write-ahead log, memtable, SSTables, Bloom filters, leveled compaction and snapshots, prove with crash tests that it never loses an acknowledged write, and benchmark it honestly against RocksDB.

**Why.** LSM trees sit under RocksDB, Cassandra, ScyllaDB and most modern databases. Building one with crash tests and an honest comparison shows storage and database teams that you understand durability, amplification and compaction, not just the diagram.

**Scope.** MVP: WAL with checksums and group commit; skip-list memtable; SSTables with block index, Bloom filters and a block cache; gets and range scans; leveled compaction with a manifest; tombstones; snapshots; crash tests; benchmarks against RocksDB. Stretch: key-value separation as in WiscKey, or tiered compaction for comparison. Out of scope: transactions, replication and a SQL layer.

**Architecture.** A write goes to the WAL, then the memtable. A full memtable becomes immutable and is flushed to a level-0 SSTable. A background thread compacts overlapping files into the next level, writing new files and recording the change in a manifest, so a crash leaves either the old files or the new ones. A read checks the memtables, then each level, using Bloom filters to skip files that cannot hold the key. Every record carries a sequence number, which gives snapshots for free.

**Stack.** Rust, crossbeam, criterion for micro-benchmarks, a db_bench-style driver for workloads, RocksDB as the baseline and perf for profiling.

**Milestones.** WAL and memtable (20 h) · SSTables and reads (24 h) · Compaction (26 h) · Crash tests and snapshots (20 h) · Benchmarks (20 h) · Total 110 h.

**Done when.** The crash test kills the engine 1,000 times mid-workload and finds no lost acknowledged write and no corruption. Throughput and p99 latency for four workloads are reported next to RocksDB with the same memory and durability settings. Write amplification and space amplification are measured and explained for two compaction settings.

**Measure and report.** Throughput and p99 for fill, random read, range scan and a mixed workload against RocksDB; write, read and space amplification; Bloom filter false-positive rate against bits per key; recovery time after a crash; crash runs and failures.

**Pitfalls.** Acknowledging a write before the WAL is synced. Renaming files without syncing the directory. A manifest update that is not atomic. Benchmarks that fit in the page cache. Comparing against RocksDB with different sync or cache settings.

**References.** paper-oneil-lsm-tree, repo-mini-lsm, docs-leveldb-impl, docs-rocksdb-wiki, paper-wisckey, article-samwho-bloom-filters, paper-lsm-storage-survey, paper-monkey-lsm, repo-leveldb.

**Write-up.** The crash-test result and the RocksDB table first, then the write path and why each fsync is there, compaction and its amplification numbers, and the hottest path in the flame graph.
