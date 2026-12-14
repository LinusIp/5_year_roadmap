# capstone: Capstone: your kernels inside your engine, MoE included

**Goal.** Replace the PyTorch ops in your server with your own kernels: a paged-attention decode kernel reading your block table, fused RMSNorm and SwiGLU, your int4 matmul, and a grouped GEMM for MoE experts, then serve your MoE model and a public one through the OpenAI API.

**Why.** This is the daily work of inference teams, and it joins every earlier project into one flagship repo benchmarked against vLLM.

**Scope.** MVP: a paged decode attention kernel, fused ops, int4 matmul, an MoE grouped GEMM, serving a dense and an MoE model, and a results page. Stretch: a persistent kernel that fuses a whole layer. Out of scope: multi-GPU expert parallelism.

**Architecture.** The scheduler from Project 10 still decides what runs. The model runner now calls your kernels: decode attention reads keys and values straight from the paged blocks, norms and activations are fused, and quantized layers use the int4 matmul. For MoE layers, tokens are sorted by expert, one grouped GEMM runs every expert, and outputs are restored to token order.

**Stack.** CUDA, Triton, PyTorch, Nsight Systems, your serving engine, a Modal H100.

**Milestones.** Paged-attention decode kernel (16 h) · Fused ops and int4 (10 h) · MoE grouped GEMM (16 h) · Serve dense and MoE models (8 h) · Results page (10 h) · Total 60 h.

**Done when.** A results page compares your engine with vLLM on throughput, latency and memory for a dense and an MoE model. A per-kernel time breakdown from Nsight Systems is published. All custom kernels pass correctness tests against PyTorch references.

**Measure and report.** Throughput and p50 and p99 latency against vLLM for a dense and an MoE model; memory use; time per kernel from Nsight Systems; the gain from each kernel swap.

**Pitfalls.** Swapping several kernels at once and losing track of which one caused a regression. Block-table indexing bugs that only appear under memory pressure. MoE benchmarks with unrealistically even routing.

**References.** article-pytorch-triton-moe-grouped-gemm, article-pytorch-accelerating-moe-model, article-hazy-no-bubbles-megakernel, repo-vllm, gpu-mode-lectures.

**Write-up.** The comparison with vLLM first, then the per-kernel breakdown, and which single kernel bought the most.
