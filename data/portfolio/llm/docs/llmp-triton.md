# triton: Triton kernels: fused ops and FlashAttention

**Goal.** Triton kernels for fused softmax, RMSNorm, SwiGLU, an autotuned matmul, and FlashAttention forward and backward, plugged into your model and engine with correctness tests against PyTorch.

**Why.** Kernel fusion and FlashAttention are the core of modern LLM performance. Triton is how many teams write new kernels quickly.

**Scope.** MVP: three fused ops, an autotuned matmul, FlashAttention forward and backward, and integration. Stretch: a causal-mask fast path that skips empty tiles. Out of scope: FlashAttention-3 Hopper features.

**Architecture.** A fused kernel loads its inputs once, does several operations in fast on-chip memory and writes once, instead of one round trip per operation. FlashAttention splits queries, keys and values into tiles and keeps a running maximum and sum, so softmax is computed without ever storing the full attention matrix. The backward pass recomputes attention tile by tile instead of reading it from memory.

**Stack.** Triton, PyTorch, your laptop GPU, a Modal H100.

**Milestones.** Triton Puzzles and fused ops (10 h) · Autotuned matmul (7 h) · FlashAttention forward (12 h) · FlashAttention backward (10 h) · Integration and benchmark (6 h) · Total 45 h.

**Done when.** The FlashAttention kernel beats PyTorch's naive attention and comes within a stated percentage of FlashAttention-2 at several sequence lengths. Forward and backward gradient tests pass against PyTorch. Your model and engine run with the fused kernels.

**Measure and report.** Speed against PyTorch eager and against FlashAttention-2 at several sequence lengths and head sizes; maximum error in outputs and gradients; end-to-end tokens per second with the kernels in your engine.

**Pitfalls.** Numerical drift in online softmax at long sequences. Autotuning on one shape and reporting another. Gradient tests at tolerances too loose to catch real bugs.

**References.** triton-puzzles, tutorial-triton-fused-softmax, repo-stanford-cs336-assignment2, paper-flashattention, flashattention-2.

**Write-up.** The attention benchmark against FlashAttention-2 first, then how online softmax works on a small example, and the fusion gains in your engine.
