# durable: a durable workflow engine

**Goal.** Build a workflow engine in Go where multi-step processes survive any crash by replaying an event history, with activities, durable timers, retries, sagas with compensation and idempotent side effects, and prove it by killing everything at random.

**Why.** Payments, orders, onboarding and AI agents all need processes that run for minutes or days and survive crashes. Durable-execution engines are now standard infrastructure, and building one shows you understand event sourcing, replay and the limits of exactly-once.

**Scope.** MVP: workflows as deterministic Go functions; an event history in PostgreSQL; replay; activities through task queues with heartbeats, timeouts and retries; durable timers; signals; a saga with compensation; idempotency keys; a fault harness; benchmarks; versioning. Stretch: child workflows, or a small UI that shows a workflow's history. Out of scope: multi-region replication and a cron scheduler.

**Architecture.** The engine stores each workflow's history: started, activity scheduled, activity completed, timer fired, and so on. A worker runs workflow code; when the code asks for an activity or a timer, the engine records a command instead of running it. After a crash, a worker replays the history, and the code takes recorded results instead of repeating side effects. Activities run at least once, so each carries an idempotency key the downstream service uses to apply it once. Timers are rows with a due time that a poller turns into events.

**Stack.** Go, PostgreSQL, gRPC between workers and the engine, Docker Compose, Prometheus and a fault-injection harness.

**Milestones.** History and replay (34 h) · Activities, timers and retries (30 h) · Sagas and idempotency (26 h) · Fault testing (32 h) · Benchmarks and versioning (28 h) · Total 150 h.

**Done when.** Over 1,000 fault-injected runs of the saga, every booking either completes once or is fully compensated, with no double charges. A workflow sleeping on a 24-hour timer resumes on time after the whole cluster is restarted. Throughput and step latency are reported against worker count, and the README explains the determinism rules with a failing example.

**Measure and report.** Fault runs and outcomes (completed once, compensated, stuck); workflows started per second and step latency against worker count; replay time against history length; timer accuracy after a restart.

**Pitfalls.** Workflow code that reads the clock, random numbers or the network, which breaks replay. Activities that are not idempotent. Changing workflow code under running histories. Lost timers when the poller crashes after reading a due row. Compensations that can themselves fail without retries.

**References.** docs-temporal-durable-execution, article-fowler-event-sourcing, video-young-event-sourcing-goto-2014, article-microservices-io-saga, docs-azure-saga-pattern, stripe-idempotent-requests-docs.

**Write-up.** The fault-testing table first, then how replay works with a short history, the determinism rules, the saga and its compensation, and what versioning costs.
