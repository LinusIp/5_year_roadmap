# fast-decode: Fast single-request inference engine

**Goal.** A decode loop for Llama-style and Qwen-style models with a preallocated KV cache and sampling, then the speed ladder (bf16, torch.compile, static shapes, CUDA graphs), then the hot path ported to C++ and CUDA.

**Why.** This starts the engine that grows through Project 13. Showing decode speed as a percentage of memory bandwidth is how inference engineers think.

**Scope.** MVP: a KV-cached decode loop with sampling, the PyTorch speed ladder, a C++ and CUDA decode path and a bandwidth report. Stretch: Qwen and Llama in the same code path with one config switch. Out of scope: batching many requests, which is Project 10.

**Architecture.** Prefill runs the whole prompt at once and fills the KV cache. Decode then runs one token at a time, reading every weight and the cache once per token, which makes it limited by memory bandwidth. Static shapes let the step be compiled and captured as a CUDA graph, removing Python and launch overhead.

**Stack.** PyTorch, torch.compile, CUDA graphs, C++, CUDA.

**Milestones.** Decode loop and KV cache (10 h) · Speed ladder (12 h) · C++ and CUDA hot path (14 h) · Bandwidth report (4 h) · Total 40 h.

**Done when.** A table shows time to first token and decode tokens per second at each optimization. Decode speed is shown as a percentage of the GPU's memory-bandwidth limit. The engine beats Hugging Face generate on the same model and GPU.

**Measure and report.** Time to first token; decode tokens per second; bytes read per token and the resulting percentage of peak bandwidth; speed-up of each step on the ladder.

**Pitfalls.** Timing without synchronizing the GPU. Recompiling on every new sequence length. Comparing against Hugging Face with different dtypes or sampling settings.

**References.** article-pytorch-gpt-fast, repo-gpt-fast, article-andrewkchan-yalm, gpu-mode-lectures, cs149.

**Write-up.** The speed ladder table first, then the bandwidth roofline, and where Python overhead was hiding.
