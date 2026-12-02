# streampipe: a real-time analytics pipeline

**Goal.** Build a pipeline from app events to live dashboards and a queryable history: Kafka ingest, Flink jobs with event-time windows and watermarks, exactly-once sinks, an Iceberg lakehouse and data-quality checks, tested against late, duplicated and replayed events.

**Why.** Data engineering is one of the largest areas of software work, and streaming correctness is where it gets hard. Showing that your windows match a batch recomputation and that a killed job produces identical output stands out from batch-only portfolios.

**Scope.** MVP: a generator with realistic lateness and duplicates; a schema registry; Kafka topics; sessionisation and per-minute metrics in Flink with watermarks and allowed lateness; checkpoints and transactional sinks; Iceberg history; Trino or DuckDB queries; data-quality checks; one schema change; Grafana dashboards; benchmarks. Stretch: a change-data-capture source from the bookit database. Out of scope: machine-learning features and a managed cloud service.

**Architecture.** Events land in Kafka partitioned by user. Flink reads them, assigns event-time timestamps and watermarks, and keeps per-user session state and per-minute aggregates in its state backend. Checkpoints snapshot state and Kafka offsets together, and sinks commit their output transactionally on checkpoint completion, so a restart replays from the last checkpoint without duplicating results. Aggregates go to a metrics store for Grafana and to Iceberg tables for history, where quality checks run on each new snapshot.

**Stack.** Apache Kafka, Apache Flink in Java or PyFlink, Apache Iceberg, Trino or DuckDB, Great Expectations or Soda, Grafana, Docker Compose, and Python for the generator.

**Milestones.** Ingest and schemas (16 h) · Stream jobs (30 h) · Exactly-once and recovery (20 h) · Lakehouse and quality (20 h) · Dashboards and benchmarks (14 h) · Total 100 h.

**Done when.** A job killed and restarted mid-stream produces the same outputs as an uninterrupted run, checked automatically. Windowed results match a batch recomputation over the same day, with late events counted and explained. End-to-end latency and throughput against parallelism are reported, and the dashboards update live.

**Measure and report.** End-to-end latency from event to dashboard at increasing rates; throughput against parallelism; the share of late events and where they went; differences between streaming and batch results for a day; recovery time and output equality after kills.

**Pitfalls.** Processing-time windows that change when the job restarts. Watermarks that advance too fast and drop data, or too slowly and stall results. Non-transactional sinks that duplicate on recovery. Testing only with in-order data. Schema changes that break old readers.

**References.** paper-dataflow-model, docs-flink-stateful-stream-processing, paper-flink-async-barrier-snapshots, article-flink-end-to-end-exactly-once, docs-kafka-kip-98-eos, docs-iceberg-intro.

**Write-up.** The kill-and-compare result first, then event time and watermarks with a timeline, how exactly-once works end to end, the batch comparison, and the latency curve.
