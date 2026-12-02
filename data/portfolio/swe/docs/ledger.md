# ledger: a double-entry payments API in Rust

**Goal.** An HTTP API in Rust that records transfers between accounts with double-entry bookkeeping, accepts retries safely through idempotency keys, publishes every transfer as an event through an outbox, and proves with property tests, fault injection and a load test that no money is created, lost or moved twice.

**Why.** Payments-style backends are where transactions, isolation levels, idempotency and retries stop being theory. Few student projects test that no money is created or lost when a process dies mid-request; this one does, and imagegen and studio use it for credits.

**Scope.** MVP: accounts, transfers and entries in PostgreSQL; idempotency keys; a locking strategy that cannot deadlock; the outbox and a relay; OpenTelemetry traces and Prometheus metrics; property tests, fault injection and a k6 load test. Stretch: the same workload on TigerBeetle. Out of scope: currencies and exchange rates, a real payment provider, a UI.

**Architecture.** The API validates a transfer and looks up its idempotency key. In one database transaction it locks the two accounts in id order, checks the balance, writes a debit entry, a credit entry, the transfer row and an outbox row, then stores the response under the key. A relay reads the outbox and publishes events to the stream, and consumers de-duplicate by event id. Traces and metrics leave every component.

**Stack.** Rust with axum, tokio and sqlx; PostgreSQL; NATS JetStream or Redpanda for events; OpenTelemetry, Prometheus and Grafana; k6; proptest; Docker Compose.

**Milestones.** Accounts and transfers (24 h) · Idempotency and concurrency (22 h) · Outbox and events (16 h) · Load and fault tests (24 h) · Stretch: TigerBeetle comparison (14 h) · Total 100 h.

**Done when.** A property test runs 10,000 random concurrent transfers with injected failures, and the sum of all balances is still zero with no transfer applied twice. Retrying any request with the same idempotency key returns the original response, under concurrency. The README shows throughput and p50 and p99 latency from the k6 run, with the hardware and the Postgres settings.

**Measure and report.** Transfers per second and p50, p99 and maximum latency at 1, 16 and 64 concurrent clients; abort and retry rates for ordered row locks against SERIALIZABLE; the invariant results under each injected fault; outbox lag at p99.

**Pitfalls.** Keeping balances without entries, which makes audits impossible. Locking accounts in request order, which deadlocks two opposite transfers. Treating a timeout as a failure and retrying without the idempotency key. Publishing the event outside the transaction, which loses events on a crash. Load-testing one hot account and calling it typical.

**References.** zero2prod, docs-axum, docs-postgres-concurrency-control, article-brandur-idempotency-keys-postgres, stripe-idempotent-requests-docs, docs-debezium-outbox-event-router, k6-docs, repo-tigerbeetle, book-ddia-2e.

**Write-up.** The invariant and load results first, then the transaction design, the deadlock you hit and how ordering fixed it, what idempotency keys cost, and the outbox's failure modes.
