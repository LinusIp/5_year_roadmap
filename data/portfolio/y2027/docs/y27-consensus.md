# consensus: a replicated, sharded key-value store proven under simulation and chaos

**Goal.** Build a distributed key-value store in Rust on February's storage engine: Raft with leader election, log replication, snapshots and membership change, linearisable reads and writes, and sharding with live rebalancing. Prove it with a deterministic simulator and Jepsen-style chaos tests judged by your own linearisability checker.

**Why.** Training clusters, inference fleets and the databases behind them must agree on state while machines fail. Consensus teaches the senior habits of separating safety from liveness, writing invariants down and building the test harness before the feature, so that a one-in-a-million bug becomes a seed you can replay.

**Scope.** Prerequisites: comfortable Rust with traits and ownership, February's storage engine and its crash tests, and January's measurement habits; async Rust and Tokio are taught this month. MVP: a seeded simulator, Raft with persistence, per-shard client sessions, ReadIndex reads, snapshots, single-server membership change, range sharding across Raft groups with shard migration, a chaos harness and a linearisability checker. Stretch: leader leases with a clock-drift bound, joint consensus, PreVote, and a TLA+ model of shard migration. Out of scope: cross-shard transactions, Byzantine faults and geo-replication.

**Architecture.** Each node is a deterministic state machine: it takes messages and ticks in and returns messages, disk writes and timers out, and never reads the clock or the network itself. In simulation one thread drives every node from a seeded random generator; in production a thin Tokio runtime, which you learn to write this month, drives the same code over TCP and fsyncs before it sends. A Raft group replicates a log of commands that is applied to a key-value state machine stored in the February engine. A configuration group maps key ranges to groups and orders shard moves. Clients find the leader, retry with a session id and sequence number, and record every call for the checker.

**Stack.** Rust, Tokio, serde, your February storage engine, a Porcupine-style linearisability checker written in Rust, and Linux tc and iptables for fault injection.

**Milestones.** Deterministic simulator (20 h) · Raft core (34 h) · Linearisable KV and membership change (24 h) · Sharding and rebalancing (22 h) · Tokio runtime, chaos testing and checker (30 h) · Total 130 h.

**Done when.** 10,000 seeded simulation runs with random crashes, partitions and message loss finish with zero invariant violations, and a failing seed replays to an identical trace twice in a row. The linearisability checker accepts the histories of at least 50 chaos runs against a 5-node cluster and rejects all 3 deliberately planted bugs. A shard moves between two Raft groups under steady load with 0 lost or duplicated acknowledged writes and its write-unavailability window reported, and throughput and p50 and p99 latency are reported for 3 and 5 replicas.

**Measure and report.** Simulated runs per second and bugs found per thousand seeds; time to elect a new leader after a crash; write throughput and p50 and p99 latency against replica count and fsync policy; unavailability window during a shard move; checker run time against history length.

**Pitfalls.** Reading the wall clock or using a hash map with random iteration order inside node code, which breaks replay. Forgetting to fsync the term and vote before answering. Committing entries from an earlier term by counting replicas. Serving reads from a leader that has been deposed. Retried writes applied twice. Checker histories that miss timed-out calls. Trusting `kill -9` to test fsync, when the page cache survives it.

**References.** paper-raft, ongaro-raft-dissertation, students-guide-to-raft, paper-time-clocks, paper-linearizability, docs-jepsen-consistency-models, athalye-testing-linearizability, porcupine, docs-tigerbeetle-vopr, docs-fdb-testing, book-ddia-2e.

**Write-up.** The invariants first, then the three hardest bugs the simulator found with their seeds and how each was fixed, then the chaos results and latency curves, and what you would change before running it in production.
