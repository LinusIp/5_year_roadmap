# inference: an LLM inference engine in Rust and CUDA

**Goal.** Build an inference engine in Rust with your own CUDA kernels that loads open Llama and Qwen checkpoints, serves many users at once with a paged KV cache and continuous batching, runs int4 and FP8 weights, speeds up decoding with speculative sampling, and streams answers through an OpenAI-compatible API, benchmarked against vLLM and llama.cpp on the same GPU.

**Why.** Inference is where the cost of language models is paid. Every serving team fights the same three problems: keeping the GPU busy, fitting the KV cache in memory, and keeping tail latency down under load. The habit this month teaches is reasoning from a budget: estimate bytes and FLOPs per token first, prove correctness against a reference, then optimise against a measured baseline. November's Duet uses this engine as a backend.

**Scope.** Prerequisites: February's Rust, March's CUDA kernels (fused attention, quantised GEMM) and Nsight workflow, April's fusion ideas, January's roofline and percentiles, and the transformer block on paper. MVP: safetensors loading for Llama and Qwen, a tokenizer, prefill and decode on your kernels, a paged KV cache, continuous batching with preemption, group-wise int4 and FP8 weights, draft-model speculative sampling, streaming chat completions and a load test. Stretch: prefix caching, chunked prefill, CUDA graphs for decode. Out of scope: multi-GPU tensor parallelism, training, vision models.

**Architecture.** The API server accepts requests and hands them to the scheduler. At every step the scheduler chooses which sequences run, asks the block manager for KV pages, and preempts sequences when memory runs out. The model runner executes one batched forward pass over paged KV using your attention and GEMM kernels, with dequantisation fused into the GEMM. The sampler picks tokens, or verifies a draft model's guesses, and tokens stream back to each client.

**Stack.** Rust, CUDA, cudarc, tokio, axum, safetensors, vLLM (baseline), llama.cpp (baseline).

**Milestones.** Model loading and a correct forward pass (30 h) · Paged KV cache and continuous batching (32 h) · Int4 and FP8 quantisation (26 h) · Speculative decoding (22 h) · OpenAI API and benchmarks against vLLM and llama.cpp (30 h) · Total 140 h.

**Done when.** Greedy decoding of a 1B-class Llama and a Qwen model matches the Hugging Face reference token for token on 50 prompts, with FP16 logits within a stated tolerance. Throughput and p50 and p99 time to first token and inter-token latency are published against request rate next to vLLM and llama.cpp on the same GPU, model and precision. Int4 stays within a stated perplexity increase over FP16 on WikiText-2, and speculative decoding gives a measured speed-up at batch size 1 while a chi-squared test finds no change in the sampled distribution.

**Measure and report.** Decode tokens per second against batch size beside the memory-bandwidth roofline; output throughput against request rate; p50 and p99 time to first token and inter-token latency; KV-cache utilisation and preemption count; perplexity per precision; speculative acceptance rate against draft length.

**Pitfalls.** Comparing against baselines with a different model, dtype, maximum length or sampling setting. Reporting averages instead of p99. Lockstep load tests instead of random arrivals. Off-by-one errors in rotary position or block-table indexing that only show on long prompts. A speculative sampler that is fast but quietly changes the distribution. Timing GPU work without synchronising.

**References.** kipply-inference-arithmetic, horace-he-brrr, pagedattention, article-anyscale-continuous-batching, awq, gptq, paper-fp8-vs-int8-inference, speculative-decoding-leviathan, speculative-sampling-chen, paper-tail-at-scale, vllm-docs, llama-cpp.

**Write-up.** Open with the decode roofline and the throughput and latency curves beside vLLM and llama.cpp, then explain where your engine loses and why, then the scheduler and block manager design, the quantisation accuracy table, and the speculative sampling correctness test.
