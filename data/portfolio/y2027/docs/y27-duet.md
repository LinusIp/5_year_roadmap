# duet: a personal AI assistant with durable background agents

**Goal.** Build an original personal AI assistant: one chat where a coordinator agent answers, delegates long jobs to background worker agents and tracks them as tasks, with long-term memory, scheduled check-ins and MCP connectors. A Rust core keeps every task in a durable store and recovers from crashes; a native Kotlin or Swift app shares a Rust sync core through UniFFI; July's engine is the model backend with a hosted fallback, and October's guard checks every tool call.

**Why.** Agent products fail less on the model than on the system around it: lost state, a tool run twice, a forgotten fact, an offline phone. This project teaches you to treat the agent loop as a replayable state machine, make side effects idempotent and judge every change by an evaluation set with error bars.

**Scope.** Prerequisites: async Rust with tokio from June, SQL and write-ahead logging from February, July's OpenAI-compatible server with tool calling, constrained JSON decoding and prefix caching, which this project relies on, October's permission model and sandbox, basic embeddings, and enough Kotlin or Swift for one screen. MVP: coordinator and worker agents, a durable task store with leases and crash recovery, facts plus your own HNSW index, scheduled check-ins, two MCP connectors, the guard on every tool call, an Android or iOS client, and a 60-task evaluation. Stretch: a second platform from the same Rust crate, push notifications, and merging duplicate facts. Out of scope: multi-user accounts, voice, and training your own model.

**Architecture.** The phone sends a message through its Rust sync core, which writes it to a local outbox and uploads it with an idempotency key. The core appends it to the event log and wakes the coordinator. The coordinator retrieves memory, calls the model router and either answers or creates a task. Workers lease tasks, run their own agent loops through the guard and MCP connectors, checkpoint each step and post results back into the chat. A scheduler turns due check-ins into tasks. After a crash, expired leases return tasks to the queue and steps replay from the log.

**Stack.** Rust, tokio, SQLite, UniFFI, Kotlin (Android) or Swift (iOS), MCP (rmcp), July inference engine, Hosted model API (fallback).

**Milestones.** Durable core and coordinator loop (36 h) · Background workers and crash recovery (34 h) · Memory, connectors and guard (32 h) · Mobile client with a shared Rust core (32 h) · Evaluation on 60 real tasks (26 h) · Total 160 h.

**Done when.** On at least 60 real tasks, success rate with a 95% confidence interval, mean cost per task and p50 and p95 latency are published for July's engine and for the hosted fallback. A crash test kills the core with SIGKILL at 100 random points during running tasks; after each restart every task reaches a terminal state, or Waiting with a question to the user only when a key-less side effect cannot be confirmed; no side-effecting tool call runs twice and no chat message is lost. Your vector index reaches recall@10 of at least 0.95 against exact search on 100,000 vectors, and an offline test shows messages sent in airplane mode arrive exactly once after reconnecting.

**Measure and report.** Task success rate by category with confidence intervals; tokens, money and wall time per task; time to first token in the chat; worker steps per task; crash recovery time; index recall against latency; memory hit rate on recall questions; guard blocks and false blocks.

**Pitfalls.** Keeping agent state only in memory, so a restart forgets running tasks. Retrying a tool call that already sent an email. A coordinator that delegates everything and doubles cost. Stuffing all memories into the prompt. Grading by eye, or changing the task set between runs. Blocking database calls on the async runtime.

**References.** anthropic-building-effective-agents, paper-react, paper-why-multi-agent-fail, docs-temporal-durable-execution, article-ryhl-actors-tokio, rust-async-book, docs-sqlite-wal, article-brandur-idempotency-keys-postgres, paper-memgpt, paper-hnsw, paper-reciprocal-rank-fusion, spec-mcp-specification, spec-mcp-2025-11-25, repo-mcp-rust-sdk, docs-android-offline-first, repo-tau-bench, article-anthropic-statistical-model-evals.

**Write-up.** Lead with the evaluation table for both backends, then the crash test and how leases and idempotency keys make it pass, then the memory design, and end with what you would change before giving it to a friend.
