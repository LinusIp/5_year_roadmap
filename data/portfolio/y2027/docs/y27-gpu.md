# gpu: a CUDA and Triton kernel library with Nsight evidence

**Goal.** Build a small GPU kernel library in CUDA C++ and Triton: reductions and softmax, a tiled FP16 GEMM that climbs towards cuBLAS, a FlashAttention-style fused attention forward pass and a 4-bit weight-only quantised GEMM, with an autotuner and Nsight Compute evidence for every claim.

**Why.** Nearly all LLM time is spent in a few GPU kernels. This month turns January's CPU model (caches, vectors, threads, roofline) into a GPU model, and teaches the senior habit of working from a hardware budget: predict the ceiling, measure, and let the profiler explain the gap. April's compiler generates calls to these kernels and July's inference engine runs on them.

**Scope.** Prerequisites: January's C++ kernels, roofline and benchmark harness; February's testing against a reference; C++ pointers; basic PyTorch; matrix multiply and softmax on paper. MVP: CUDA reductions and softmax, a GEMM ladder from naive to tensor cores, a Triton GEMM, fused attention forward in Triton and CUDA, INT8 and group-wise 4-bit weight-only GEMM, a cached autotuner, a pytest suite and Nsight reports. Stretch: attention backward pass, FP8 on Hopper or Ada, split-K for skinny shapes. Out of scope: multi-GPU kernels, training a model, non-NVIDIA backends.

**Architecture.** A Python package exposes each operation as a PyTorch custom op with several implementations behind it (CUDA, Triton, reference). The autotuner benchmarks candidate configurations per shape, dtype and GPU and caches the winner on disk. A correctness suite compares every implementation to a PyTorch reference over a grid of shapes, including awkward sizes. A benchmark harness reports time, TFLOP/s and GB/s, places each kernel on a measured roofline, and can rerun any case under Nsight Compute.

**Stack.** CUDA C++, Triton, PyTorch, cuBLAS (baseline), Nsight Compute, Nsight Systems, pytest.

**Milestones.** CUDA foundations and harness (20 h) · Tiled GEMM towards cuBLAS (34 h) · Fused attention (30 h) · Quantised GEMM (20 h) · Autotuner and Nsight evidence (16 h) · Total 120 h.

**Done when.** Every kernel passes a pytest suite against PyTorch references within stated tolerances, and the FP16 tensor-core GEMM reaches at least 70% of cuBLAS throughput at M = N = K = 4096 on the same GPU. Fused attention matches PyTorch reference attention (max absolute error below 1e-2 in FP16) for sequence lengths 512 to 8192 and beats the unfused version at 4096. The 4-bit weight-only GEMM is at least 1.5 times faster than cuBLAS FP16 at batch 1 with K = N = 4096, and each kernel has an Nsight Compute report and a roofline point.

**Measure and report.** Measured peak bandwidth and tensor-core throughput of your GPU; per-kernel time, TFLOP/s, GB/s and percentage of cuBLAS; a GEMM ladder chart showing what each step bought; attention time and memory against sequence length; quantisation error and speed against batch size; occupancy, registers per thread and memory-throughput figures from Nsight Compute.

**Pitfalls.** Timing without warm-up or synchronisation, so you measure launch overhead. Comparing against cuBLAS with a different dtype, layout or clock state. Tuning only on square powers of two and breaking on odd shapes. Shared-memory bank conflicts and register spills that hide until you profile. Testing quantised kernels only against themselves rather than an FP16 reference.

**References.** siboehm-cuda-matmul, pmpp-book, cuda-guide, flashattention, flashattention-2, triton-tutorials, visual-guide-quantization, gptq, awq, nsight-compute-docs, roofline.

**Write-up.** Open with the GEMM ladder chart next to cuBLAS and the roofline, then the attention memory and speed curves, then the quantised decode speed-up, and close with the three profiler findings that changed your design.
