# simharness: deterministic simulation testing

**Goal.** Build a deterministic simulation harness in Rust that runs a whole distributed system in one thread with simulated time, network and disk, injects faults from a seed, checks invariants and linearisability, and replays any failure exactly, then use it to find real bugs in your earlier systems.

**Why.** Deterministic simulation testing is how FoundationDB and TigerBeetle reach their reliability, and harness engineering is valued at every infrastructure company. Finding real bugs in your own Raft store and log, each with a seed that reproduces it, is a story interviewers remember.

**Scope.** MVP: a single-threaded executor; simulated time and randomness; a narrow interface the system must use for IO; a simulated network with delay, loss, duplication, reordering and partitions; a faulty disk; crashes and restarts; invariant and linearisability checkers; seed minimisation; ports of your Raft store and part of streamlog; an evaluation. Stretch: coverage-guided choice of fault schedules. Out of scope: simulating real kernels or unmodified binaries.

**Architecture.** The system under test is written against traits for time, network, disk and spawning. In production those call the operating system; under test they call the simulator. The simulator keeps a queue of events ordered by simulated time and pops one at a time, so every run is a pure function of the seed. A fault plan drawn from the seed decides delays, drops, partitions, crashes and disk faults. After each step invariants are checked, and at the end the client history goes to a linearisability checker.

**Stack.** Rust, a simulated executor, clock, network and disk, a seeded PRNG, a Porcupine-style linearisability checker, your Raft store and streamlog as systems under test, and shuttle for comparison.

**Milestones.** Deterministic runtime (30 h) · Simulated network and disk (28 h) · Checkers (26 h) · Port a real system (32 h) · Evaluation (24 h) · Total 140 h.

**Done when.** Any failing seed replays to the identical failure, step for step, on any machine. The harness finds at least three real bugs in your earlier systems, each with a seed, a minimal trace and a fix. Bug-finding speed and simulation speed are reported against randomised testing on real threads.

**Measure and report.** Seeds per minute and simulated hours per wall-clock minute; bugs found and the seed count to find each; the same systems under randomised tests on real threads and under plain fault injection, with time to first bug.

**Pitfalls.** Any hidden source of nondeterminism (hash-map iteration order, real time, thread scheduling) breaks replay. Fault rates so high nothing makes progress, or so low nothing breaks. Checkers that only look at the end state. Systems tested only in simulation that then fail on real IO.

**References.** docs-fdb-testing, foundationdb-sigmod21, docs-tigerbeetle-vopr, paper-simple-testing-failures, repo-shuttle, repo-maelstrom, docs-jepsen-consistency-models.

**Write-up.** The bugs-found table first, then the architecture and the IO boundary, one bug traced from seed to fix, and the comparison with other testing methods.
