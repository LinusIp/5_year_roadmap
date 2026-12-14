# sgemm: CUDA from zero to a fast SGEMM

**Goal.** Warm up with GPU Puzzles and kernels for vector add, reduction, softmax, layer norm and transpose, then take a single-precision matmul from naive to tiled, register-blocked and vectorized versions approaching cuBLAS, and finish with a tensor-core version.

**Why.** This is the most direct match for NVIDIA GPU computing roles. A matmul worklog with Nsight Compute evidence is a well-known, respected portfolio piece.

**Scope.** MVP: GPU Puzzles, five basic kernels, the SGEMM ladder, a WMMA version and the worklog. Stretch: autotuning tile sizes per GPU. Out of scope: CUTLASS-level generality.

**Architecture.** Each version changes how threads share work and data. Tiling loads blocks of the matrices into shared memory so each value is read from global memory once per tile. Register blocking makes each thread compute several outputs, reusing values in registers. Vectorized loads and avoiding bank conflicts keep memory busy, and tensor cores multiply small tiles in one instruction.

**Stack.** CUDA C++, Nsight Compute, cuBLAS (baseline), your laptop GPU, a Modal H100.

**Milestones.** GPU Puzzles and basic kernels (10 h) · Naive to tiled SGEMM (10 h) · Register blocking and vectorization (13 h) · Tensor cores (6 h) · Worklog (6 h) · Total 45 h.

**Done when.** A worklog post shows GFLOPS for each kernel version as a percentage of cuBLAS, on the laptop GPU and an H100. Nsight Compute screenshots explain each jump in speed. Every kernel is checked against a reference implementation in tests.

**Measure and report.** GFLOPS for each version and its percentage of cuBLAS; achieved memory bandwidth and occupancy from Nsight Compute; results on the laptop GPU and the H100.

**Pitfalls.** Benchmarking only square, power-of-two sizes. Comparing against cuBLAS in a different precision mode. Reading Nsight numbers without first checking the kernel is correct.

**References.** gpu-puzzles, siboehm-cuda-matmul, gpu-mode-lectures, cuda-guide, cs149.

**Write-up.** The GFLOPS chart first, then one Nsight screenshot per jump, and how the H100 changed the picture.
