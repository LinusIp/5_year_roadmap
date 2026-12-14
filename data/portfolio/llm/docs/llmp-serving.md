# serving: Serving engine: continuous batching, paged KV cache, OpenAI API

**Goal.** Turn your engine into a server: continuous batching, a paged KV-cache block manager, prefix caching, chunked prefill, MoE support and a streaming OpenAI-compatible endpoint, load-tested against vLLM.

**Why.** Serving many users at once is where inference cost is decided. A head-to-head benchmark with vLLM is the clearest proof of skill for inference teams.

**Scope.** MVP: continuous batching, a paged KV cache with prefix caching, chunked prefill, MoE support, a streaming OpenAI API and a load test. Stretch: tensor parallelism across two GPUs. Out of scope: multi-node serving.

**Architecture.** Requests arrive through the API and wait in a queue. At every step the scheduler picks which sequences run, splitting long prefills into chunks. The block manager gives each sequence fixed-size KV blocks and shares blocks between sequences with the same prefix. The model runs one batched step and streams new tokens back.

**Stack.** Python, asyncio, FastAPI, PyTorch, vLLM (baseline), Modal.

**Milestones.** Scheduler and continuous batching (12 h) · Paged KV cache (14 h) · Chunked prefill and MoE (10 h) · OpenAI-compatible API (7 h) · Load test against vLLM (12 h) · Total 55 h.

**Done when.** Throughput and p50 and p99 latency curves against request rate are published next to vLLM on the same hardware. The OpenAI Python client streams chat completions from your server. Prefix caching measurably cuts time to first token on shared prompts.

**Measure and report.** Output tokens per second against request rate; p50 and p99 time to first token and inter-token latency; KV-cache memory use and fragmentation; prefix-cache hit rate.

**Pitfalls.** Benchmarking with a different model, dtype or max length than vLLM. Load tests that send requests in lockstep instead of a realistic arrival process. Memory leaks in block freeing that only show after hours.

**References.** article-anyscale-continuous-batching, pagedattention, nano-vllm, repo-vllm, sglang-docs, docs-fastapi-tutorial.

**Write-up.** The throughput and latency curves next to vLLM first, then the block manager, and what you learned reading nano-vllm after your own design.
