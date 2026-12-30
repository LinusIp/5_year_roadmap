# compiler: a small deep-learning compiler from graph to kernels

**Goal.** Build a small ahead-of-time compiler for neural networks. A tracing front end captures a PyTorch-like model as an SSA graph; shape inference and a pass pipeline (constant folding, layout selection, operator fusion, memory planning) optimise it; codegen emits C++ that calls your January CPU kernels and CUDA or Triton that calls your March GPU kernels.

**Why.** Fast kernels only pay off when something decides which kernels run, what is fused and where data lives. That is the compiler, and every ML stack has one. The project teaches the senior habits of separating the algorithm from its schedule, checking invariants with a verifier after every pass, and trusting a transformation only when it matches a slow, obviously correct reference.

**Scope.** Prerequisites: comfortable Python, simple C++, matrix shapes and transposes, the January SIMD kernels and roofline model, the March CUDA and Triton kernels, and February's invariant and fuzz testing. MVP: a tracer for an MLP, a small CNN and one transformer block; an SSA IR with printer, verifier and NumPy interpreter; shape inference; constant folding, dead-code and common-subexpression elimination; NCHW or NHWC layout selection; elementwise, reduction and matmul-epilogue fusion; liveness-based memory planning with a plan verifier; C++ and CUDA or Triton codegen; benchmarks. Stretch: symbolic batch size, a tiny autotuner over tile sizes, export from torch.fx. Out of scope: training and autodiff, control flow, dynamic shapes beyond batch, multi-GPU.

**Architecture.** The tracer runs the model on proxy tensors and records every operation as a node in an SSA graph: each value is defined once, by one node, with a known shape and dtype. A pass manager runs passes in order, and after each one runs the verifier and compares the interpreter's output with the original graph's. Layout selection rewrites tensor layouts and inserts transposes only where they pay; constant folding then runs again so weight transposes become constants. Fusion groups nodes into kernels by a bytes-moved cost model. The memory planner packs buffers into one arena by live range, and a plan verifier rejects live values that share bytes. Codegen walks the scheduled graph and emits one source file per target, calling library kernels for matmul and convolution and generating fused elementwise and reduction loops itself.

**Stack.** Python, NumPy, C++17, CUDA, Triton, PyTorch (front end and torch.compile baseline), Apache TVM (baseline), pytest and Hypothesis.

**Milestones.** Front end and SSA graph IR (24 h) · Shape inference and cleanup passes (20 h) · Layout selection and fusion (28 h) · Memory planning and codegen (30 h) · Benchmarks against Inductor and TVM (18 h) · Total 120 h.

**Done when.** Compiled code matches the reference interpreter within 1e-4 relative error in fp32 on the MLP, the CNN and the transformer block, on CPU and GPU, and on at least 500 random graphs from a Hypothesis property test. Memory planning cuts peak intermediate memory by at least 40% against one buffer per value on the transformer block, and fusion at least halves its kernel launches. A benchmark table gives median latency over at least 100 runs for eager PyTorch, your compiler, torch.compile and TVM on the same machines, with your GPU transformer block within 2x of torch.compile.

**Measure and report.** Median and p90 latency; kernel launches; peak arena bytes against the naive plan; estimated and measured DRAM bytes per kernel; achieved bandwidth or FLOP/s on the roofline from January; compile time; the effect of each pass alone, switched on one at a time.

**Pitfalls.** Fusing a reduction into a consumer that needs the whole result. Reusing a buffer whose last reader has not run yet. Applying a fused epilogue before the last K block. Constant folding that changes numerics or blows up model size. Comparing against torch.compile without warm-up, synchronisation or the same dtype. Passes that are only tested on the one model you wrote them for.

**References.** course-mlc-ai, horace-he-brrr, paper-halide-pldi13, paper-tvm, paper-pytorch2-asplos24, article-torchinductor-design, docs-tvm-architecture, docs-torch-compiler, book-engineering-a-compiler-3e, tutorial-tinygrad-abstractions3.

**Write-up.** Start with the per-pass table: launches, bytes and latency as each pass is switched on, next to Inductor and TVM. Then show the IR for the transformer block before and after, and end with one bug the verifier or the property test caught.
