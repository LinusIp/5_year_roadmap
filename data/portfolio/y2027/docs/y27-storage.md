# storage: a crash-safe B+tree engine with WAL and MVCC in Rust

**Goal.** Build a single-node storage engine in Rust: a page file, a buffer pool, a B+tree, a write-ahead log with ARIES-style recovery, snapshot-isolated MVCC transactions and a tiny SQL front end. Prove it is crash-safe with kill-and-recover tests, fault injection, property tests and fuzzing, and benchmark it against SQLite and RocksDB.

**Why.** Every database, queue and checkpoint store rests on pages, logs, recovery and isolation. Building them teaches the senior habit of writing invariants down first and then attacking your own code until it stops breaking. It also makes you fluent in the Rust you will reuse in June, when this engine becomes the state machine under your replicated key-value store.

**Scope.** Prerequisites: one language and the command line; basic Rust (ownership, borrowing, Result, traits), reachable with Rustlings and the Rust book in week one; binary search and trees; January's benchmark habits (warm-up, repeated runs, percentiles). MVP: 4 KiB pages with checksums, a buffer pool with clock eviction, a B+tree with splits and range scans, a WAL with group commit, checkpoints and redo and undo on restart, snapshot isolation, and a SQL subset (CREATE TABLE, INSERT, SELECT on the key, UPDATE, DELETE). Stretch: an LSM-tree backend behind the same trait, B+tree node merges, serializable snapshot isolation. Out of scope: joins, a query optimiser, concurrent B+tree latching beyond one tree-wide write latch, replication (June).

**Architecture.** A SQL statement is parsed into a small plan and runs inside a transaction. The transaction layer stores versioned keys in the B+tree and reads only versions visible to its snapshot. The B+tree asks the buffer pool for pages; the buffer pool reads them through the pager and may only write a dirty page after the log records covering it are durable. Every change is appended to the write-ahead log first, and commit returns after an fsync. On restart, recovery scans the log from the last checkpoint, redoes history and undoes losers.

**Stack.** Rust, cargo test and proptest, cargo-fuzz (libFuzzer), criterion, SQLite via rusqlite (baseline), RocksDB via the rocksdb crate (baseline), Linux fsync and O_DIRECT.

**Milestones.** Rust ramp-up and page file (18 h) · Buffer pool and B+tree (26 h) · Write-ahead log and recovery (24 h) · MVCC transactions and tiny SQL (24 h) · Crash, fuzz and baseline benchmarks (18 h) · Total 110 h.

**Done when.** A crash harness runs at least 1,000 kill-and-recover cycles with injected torn and lost writes, and after every recovery all acknowledged commits are present and no uncommitted write is visible: 0 failures. Property tests match a BTreeMap model over at least 10,000 random sequences, and each fuzz target runs an hour with no failures. Throughput and p50 and p99 latency for durable inserts, point reads and range scans on 1 million keys are published next to SQLite and RocksDB on the same machine.

**Measure and report.** Commits per second against group-commit batch size; fsyncs per commit; p50 and p99 latency per operation; buffer pool hit rate; write amplification (bytes written to disk per byte of user data); recovery time against log length; crash-test and fuzz hours run.

**Pitfalls.** Trusting write() without fsync, or forgetting to fsync the directory after creating a file. Benchmarking on tmpfs or with sync turned off in one engine but not the other. Testing recovery only after clean shutdowns. Letting a pinned page leak, which shows up only under eviction pressure.

**References.** rust-book, rustlings, cmu-15-445, book-database-internals, docs-sqlite-wal, docs-sqlite-how-tested, paper-all-file-systems-not-equal, paper-critique-ansi-sql-isolation, repo-toydb, repo-mini-lsm, docs-rocksdb-wiki, repo-cargo-fuzz.

**Write-up.** Lead with the crash-test results and the invariants they check, then the benchmark table next to SQLite and RocksDB, then one bug each test layer found and what it taught you.
