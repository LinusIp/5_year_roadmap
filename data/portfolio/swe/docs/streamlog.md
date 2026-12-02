# streamlog: a replicated, partitioned log

**Goal.** Build a Kafka-style log in Go with partitions, Raft replication per partition, consumer groups and idempotent producers, and prove with Maelstrom and Jepsen-style fault injection that no acknowledged message is ever lost or reordered.

**Why.** Logs are the backbone of data infrastructure, and replication is the core of distributed-systems interviews. A log whose guarantees survive partitions, pauses and crashes in an automated test is far more convincing than a whiteboard answer.

**Scope.** MVP: topics and partitions on segmented files; produce and fetch over gRPC; retention; a Raft group per partition; majority acknowledgements; consumer groups with committed offsets; idempotent producers; Maelstrom workloads; a nemesis and checker; benchmarks. Stretch: tiered storage of old segments in object storage. Out of scope: transactions across partitions, a Kafka wire-compatible API and schemas.

**Architecture.** A broker hosts replicas of many partitions. Each partition is a Raft group: the leader appends a batch to its log, replicates it, and acknowledges the producer once a majority has it. Producers carry an id and a sequence number per partition, so the leader drops a retried batch it has already written. Consumers in a group are assigned partitions by a coordinator and commit offsets to an internal partition. A nemesis injects faults while clients log every acknowledged write and every read for the checker.

**Stack.** Go, your Raft from the 6.5840 labs, gRPC, Maelstrom, Elle for history checking, Prometheus, Docker Compose, and tc and iptables for fault injection.

**Milestones.** Single-node log (18 h) · Raft replication (30 h) · Consumers and exactly-once (22 h) · Fault testing (24 h) · Benchmarks (16 h) · Total 110 h.

**Done when.** Under partitions, pauses and kills, the checker finds no lost acknowledged message and no reordering within a partition over 100 runs. A retried producer send is never written twice, shown by a test that drops acknowledgements. Throughput and p99 latency are reported for replication factors 1 and 3 and for several batch sizes, with leader-failover time.

**Measure and report.** Fault runs and anomalies found, by fault type; throughput and p99 produce latency against partitions, replication factor and batch size; leader-failover time; consumer lag during failover.

**Pitfalls.** Acknowledging before the batch is committed by a majority. Reading from a deposed leader. Treating a timeout as a failure, which duplicates writes without idempotent producers. Checkers that only count messages and miss reordering. Benchmarks with fsync silently off.

**References.** docs-kafka-design, mit-65840-lab-raft, repo-maelstrom, gossip-glomers, blog-jepsen-analyses, docs-jepsen-consistency-models, repo-jepsen-elle, book-kafka-definitive-guide.

**Write-up.** The fault-testing results first, then the replication path, one bug the nemesis found and its fix, how idempotent producers work, and the throughput curves.
