# agent: Your own agent assistant on your own engine

**Goal.** An original personal-assistant app: one chat where a coordinator agent answers you, hands long jobs to background workers, tracks them as tasks, keeps a long-term memory file, runs scheduled check-ins and reaches your apps through MCP connectors, running on your own serving engine.

**Why.** Agents stress serving in ways chat does not: long contexts, many turns and shared prefixes. Running one on your own engine closes the loop from kernels to product.

**Scope.** MVP: a coordinator chat, background workers with tasks, memory, scheduled check-ins, MCP connectors, an eval set and the caching study. Stretch: a small model fine-tuned for tool calling with your Project 5 code. Out of scope: multi-user hosting.

**Architecture.** You talk to a coordinator agent in one chat. For long jobs it starts worker agents in the background and records each as a task, reporting back when they finish. A memory file keeps facts across sessions, a scheduler triggers check-ins, and MCP connectors give agents tools for your apps. Every model call goes to your serving engine, with a hosted model as fallback.

**Stack.** Python, FastAPI, a web front end, Model Context Protocol, your serving engine, a hosted model as fallback.

**Milestones.** Coordinator chat (12 h) · Workers and tasks (12 h) · Memory and check-ins (9 h) · MCP connectors (8 h) · Evals and caching study (14 h) · Total 55 h.

**Done when.** A live demo video shows the assistant handling real tasks. An eval set of 50 or more real tasks reports success rate. A table shows how prefix caching in your engine cut time to first token for agent turns.

**Measure and report.** Task success rate on the eval set; time to first token and total latency per agent turn with and without prefix caching; tokens and cost per task; how often the fallback model is used.

**Pitfalls.** Evals made of easy tasks the coordinator alone can do. Context that grows without limit across turns. Tool calls that fail silently and look like success.

**References.** anthropic-building-effective-agents, article-anthropic-multi-agent-research, spec-mcp-specification, docs-fastapi-tutorial.

**Write-up.** The demo video and eval results first, then the prefix-caching table, and one task where the agents failed and why.
