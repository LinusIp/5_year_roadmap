# gpu: A CUDA and Triton Kernel Library

## The book for Project 3 of the 2027 capstone path (March 2027)

**Project:** a small GPU kernel library in CUDA C++ and Triton: reductions and softmax, a tiled GEMM that climbs towards cuBLAS, a FlashAttention-style fused attention pass, a 4-bit weight-only quantised GEMM and an autotuner, with Nsight evidence for every claim.

**Month:** March 2027, about 120 hours.

**Who it is for:** you, after January and February. You have written cache-aware, vectorised, multithreaded C++ kernels and measured them against a roofline. You have tested a storage engine against a reference model until the bugs stopped hiding. You have never written a GPU kernel, and you may have only a vague idea of what a "warp" is. That is the right starting point.

---

## How to read this book

This book is not a CUDA manual; the official guides do that job. It gives you the mental model that makes them readable: why the hardware looks the way it does, and therefore why fast kernels look the way they do.

Every chapter starts from one concrete question. It builds the answer in small steps, with numbers you can check on paper, small diagrams and short code sketches. It ends with "Check your understanding" questions; if you cannot answer them, reread the chapter before writing its code.

Read chapters 1 to 4 before you write a line of code. Read chapters 5 to 8 during the GEMM milestone, chapter 9 before attention, chapter 10 before quantisation. Chapter 11 is about how to run the month like a senior engineer, and chapter 12 maps each milestone to the chapters it needs. Keep chapter 12 open as your checklist.

A note on numbers. Where this book quotes a figure for a specific GPU (an NVIDIA A100 or T4), it is a datasheet figure used only to make an example concrete. Your card will differ, so measure it, and trust your measurement over any figure printed here.

A note on January. Almost every idea in this book has a CPU twin you already know. Caches become shared memory you manage yourself. SIMD lanes become threads in a warp. Your roofline still works, with different peaks. When a chapter says "this is like January", stop and recall what you learned there. The GPU is not magic; it is the same physics with different trade-offs.

---

## Chapter 1. Why does a GPU have thousands of slow threads?

In January you made one CPU core fast. You kept data in cache, filled vector registers, and used a handful of threads, one per core. A modern server CPU has tens of cores, each one very clever: it predicts branches, reorders instructions and hides memory latency with large caches. The whole design goal is **low latency for one thread**.

A GPU makes the opposite bet. It is built for **high throughput across many threads**, and it accepts that any single thread is slow.

### The latency problem

Reading from main memory takes a long time compared with doing arithmetic. On a GPU, a load that misses the caches and goes to DRAM costs in the order of several hundred clock cycles (microbenchmark papers such as "Demystifying the Nvidia Ampere Architecture through Microbenchmarking" measure this for specific chips). During that time the arithmetic units could have done hundreds of operations.

A CPU fights this with caches and out-of-order execution. A GPU fights it with **parallel slack**: it keeps so many threads ready that when one group stalls on memory, another group is ready to run. Switching between them costs nothing, because every thread's registers stay resident on the chip the whole time.

```
CPU core: one thread, hides latency with cache and reordering
  [compute][compute][---- wait for memory ----][compute]

GPU SM: many warps, hides latency by switching
  warp 0: [compute][---------- wait ----------][compute]
  warp 1:          [compute][---------- wait ----------]
  warp 2:                   [compute][---------- wait -
  warp 3:                            [compute][-------
  issue:  [ 0 ][ 1 ][ 2 ][ 3 ][ 0 ]...  (always someone ready)
```

### The parts of the machine

An NVIDIA GPU is a set of **streaming multiprocessors (SMs)**. An A100 has 108 of them; a T4 has 40. Each SM is roughly a small, wide core with:

- a large **register file** (65,536 32-bit registers per SM on recent generations),
- a block of on-chip **shared memory** that doubles as L1 cache,
- several **warp schedulers**, each able to issue an instruction per cycle,
- arithmetic units: FP32 and integer lanes, and **tensor cores** for small matrix multiplies.

All SMs share an **L2 cache** and the off-chip **DRAM**. Training-class data-centre cards such as the A100 and H100 use stacked HBM; gaming cards and the inference cards you are most likely to rent cheaply, the T4 and L4, use GDDR6, with roughly a sixth of an A100's bandwidth (about 300 to 320 GB/s on their datasheets, against 1.6 to 2.0 TB/s). That difference moves every memory-bound result in this book, so always measure your own card.

### SIMT: threads that march together

The unit the hardware schedules is not the thread but the **warp**: 32 threads that execute the same instruction at the same time on different data. NVIDIA calls this SIMT, single instruction, multiple threads.

This is January's SIMD in disguise: an AVX2 instruction processes 8 floats, a warp instruction 32 lanes. The difference is the programming model. With SIMD you wrote vector code explicitly. With SIMT you write scalar code for one thread, and the hardware groups 32 of them into a vector.

The disguise leaks in one important place: **branches**. If half the threads of a warp take the `if` and half take the `else`, the warp runs both paths one after the other, masking off the inactive lanes each time. This is called **divergence**, and it halves your throughput in that region.

```c
if (threadIdx.x % 2 == 0) a();   // lanes 0,2,4,... active; others idle
else                      b();   // lanes 1,3,5,... active; others idle
```

A branch where all 32 threads agree costs nothing extra. The rule is "make branches uniform across a warp".

### Throughput arithmetic

Why accept slow threads? Because the totals add up. The A100 datasheet quotes 312 TFLOP/s for dense FP16 matrix multiply and about 1.6 to 2.0 TB/s of HBM bandwidth, depending on the model. One CPU core with two AVX-512 FMA units peaks at roughly 100 to 200 GFLOP/s of FP32. The GPU wins by orders of magnitude, but only on massively parallel work fed with enough data. That last condition is the whole project: speed is almost always a question of moving data, not of doing maths.

### Check your understanding

1. Why does a GPU need far more threads than it has arithmetic lanes, while a CPU is happy with one thread per core?
2. A warp of 32 threads hits `if (x[i] > 0)`, where `x` is random. Roughly how much slower is the branch region than if all `x` were positive? What if `x` is sorted?
3. What January concept does a warp correspond to, and what is the main difference in how you write code for it?

---

## Chapter 2. What actually happens when you launch a kernel?

You have the hardware picture. Now the software picture: how does one C++ function become tens of thousands of threads?

### Grid, block, thread

A **kernel** is a function marked `__global__` that runs on the GPU. You launch it with a **grid** of **blocks**, each block containing **threads**:

```cuda
__global__ void add(const float* a, const float* b, float* c, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;   // my global index
    if (i < n) c[i] = a[i] + b[i];                   // guard the tail
}

int threads = 256;
int blocks  = (n + threads - 1) / threads;           // round up
add<<<blocks, threads>>>(a, b, c, n);
```

Every thread runs the same function. The only thing that differs is its coordinates: `blockIdx` (which block) and `threadIdx` (which thread inside the block). Each thread computes its own index and does its own piece of the work.

The three levels map onto the hardware:

```
grid (whole launch)  -> spread across all SMs
  block (up to 1024 threads) -> runs entirely on ONE SM
    warp (32 consecutive threads of a block) -> scheduled together
      thread -> one lane
```

A **block** is the unit of cooperation. Threads in the same block can share data through shared memory and wait for each other with `__syncthreads()`. Threads in different blocks cannot synchronise inside a kernel (short of special features you do not need this month). The hardware may run blocks in any order, on any SM, at any time. Your kernel must be correct whatever that order is.

The payoff: because blocks are independent, the same kernel scales from a 40-SM T4 to a 132-SM H100 unchanged.

### Worked example: how many blocks?

For `n = 10,000,000` and 256 threads per block you launch `ceil(10,000,000 / 256) = 39,063` blocks. The last block has 10,000,000 − 39,062 × 256 = 128 useful threads; the guard `if (i < n)` stops the other 128 from writing past the end. Forgetting the guard is the single most common first bug. It may not crash. It silently corrupts whatever memory lies after your array.

### Host and device

The CPU is the **host** and the GPU is the **device**. They have separate memories. You allocate device memory with `cudaMalloc`, copy with `cudaMemcpy`, and free with `cudaFree`. In this project, let PyTorch own the memory: wrap each kernel as a PyTorch extension and pass tensors in. You also get PyTorch as a free reference for testing.

```python
from torch.utils.cpp_extension import load
ext = load(name="gk", sources=["gk.cpp", "add.cu"], extra_cuda_cflags=["-O3", "-lineinfo"])
c = ext.add(a, b)                 # a, b are CUDA tensors
torch.testing.assert_close(c, a + b)
```

### Launches are asynchronous

A kernel launch returns to the CPU immediately; the GPU runs it later, in order, on a **stream**. This matters for two reasons.

First, **timing**. If you take the wall-clock time around a launch, you measure only how long it took to queue the launch, a few microseconds. You must synchronise, or better, record CUDA events on the stream:

```python
start, end = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
for _ in range(10): f()                    # warm-up: compile, caches, clocks
start.record()
for _ in range(100): f()
end.record(); torch.cuda.synchronize()
ms = start.elapsed_time(end) / 100
```

Second, **errors**. A bad memory access inside a kernel is reported at the next synchronising call, not at the launch. When something mysterious breaks, run the program under `compute-sanitizer`, which checks every memory access and points at the faulting line.

### Launch overhead

Each launch costs a few microseconds of CPU and driver time: noise for a 5 ms kernel, half the total for a 5 microsecond one. Nsight Systems shows it as gaps between kernels. July's inference engine fights this with CUDA Graphs.

### Check your understanding

1. You launch 1,000 blocks of 128 threads on a GPU with 40 SMs. Who decides which SM runs which block, and can block 999 finish before block 0?
2. Why can threads in one block synchronise with `__syncthreads()`, but blocks cannot synchronise with each other inside a kernel?
3. Your benchmark reports that a 4096 × 4096 GEMM takes 8 microseconds. What did you probably forget?

---

## Chapter 3. Where does the data live, and what does moving it cost?

In January you learned that the speed of a kernel is decided by where its data sits: register, L1, L2 or DRAM. The GPU has the same ladder, with one big difference: one of the fast rungs, **shared memory**, is managed by you, not by the hardware.

### The hierarchy

```
              size (typical, per unit)        who manages it     scope
registers     64K x 32-bit per SM             compiler            one thread
shared mem    tens to ~200 KB per SM          YOU                 one block
L1 cache      shares storage with shared mem  hardware            one SM
L2 cache      a few MB to tens of MB          hardware            whole GPU
DRAM          16 to 80+ GB                    hardware            whole GPU
```

Each step down is larger and slower. Exact sizes depend on the generation: look them up in the CUDA Programming Guide's compute capability tables, or query `cudaGetDeviceProperties`.

### Coalescing: the warp reads as one

When a warp executes a load, the hardware collects the 32 addresses and turns them into as few memory transactions as possible. DRAM and L2 move data in 32-byte **sectors**, grouped into 128-byte lines.

- If 32 threads read 32 consecutive floats (128 bytes), the warp needs four sectors. Every byte fetched is used. This is a **coalesced** access.
- If 32 threads each read a float 4,096 bytes apart, the warp touches 32 different sectors and uses 4 bytes out of each 32. You waste 7/8 of the bandwidth.

```
coalesced:  t0 t1 t2 ... t31  ->  [####][####][####][####]   4 sectors, 100% used
strided:    t0       t1       ->  [#...] [#...] [#...] ...    32 sectors, 12.5% used
```

The rule: **consecutive threads should touch consecutive addresses**. In a row-major matrix, `threadIdx.x` should move along a row, not down a column.

### Shared memory: a cache you program

Shared memory is on-chip SRAM, visible to all threads of a block. You declare it, fill it, synchronise, and read from it:

```cuda
__shared__ float tile[32][32];
tile[threadIdx.y][threadIdx.x] = A[row * lda + col];   // coalesced load
__syncthreads();                                        // everyone has written
float v = tile[threadIdx.x][threadIdx.y];               // any pattern you like
```

Its main uses are **reuse** (load a tile once from DRAM, read it many times) and **reshaping** (load coalesced, then read in whatever order the maths needs, such as a transpose).

Shared memory has its own trap: **bank conflicts**. It is split into 32 banks, each 4 bytes wide; consecutive 4-byte words live in consecutive banks. If several threads of a warp access different addresses in the same bank, those accesses are serialised.

In the `tile[32][32]` above, reading a column means every thread hits the same bank (addresses 32 words apart), a 32-way conflict. The classic fix is padding: declare `tile[32][33]`, so each row shifts by one bank. Faster kernels use an XOR **swizzle** instead, which you will meet in chapter 7.

### Registers: the fastest memory

Local variables live in registers. More registers per thread keep more data close but fit fewer threads on the SM (chapter 6). Too many, and the compiler **spills** to "local memory", which actually lives in DRAM. Compile with `-Xptxas -v` to see registers and spill bytes per kernel.

### The GPU roofline

January's roofline carries over unchanged. A kernel's **arithmetic intensity** is FLOPs performed divided by bytes moved from DRAM. Its attainable performance is

```
attainable = min(peak_compute, intensity x peak_bandwidth)
```

The **ridge point** is where the two lines meet: `peak_compute / peak_bandwidth`. Using A100 datasheet numbers (312 TFLOP/s FP16 tensor, about 2 TB/s for the 80 GB card), the ridge is around 150 FLOPs per byte. That is very high. A kernel needs to do 150 operations for every byte it reads before the tensor cores, rather than memory, become the limit.

Consequence: **almost everything except large matrix multiplies is memory-bound on a GPU**. Element-wise ops, softmax, layer norm and, as chapter 9 shows, naive attention all sit far to the left of the ridge. For those, the only goal is to move fewer bytes.

### Measure your own roofline

Do not trust datasheets for your percentages. In milestone 1 you write two probes:

- **Bandwidth probe:** a copy kernel over a buffer much larger than L2 (say 1 GB). Bytes moved = 2 × buffer size (read plus write). Divide by time. Expect something like 80 to 90 percent of the datasheet figure; record what you get.
- **Compute probe:** cuBLAS FP16 GEMM at 8192 × 8192 × 8192 gives a practical ceiling for tensor-core throughput. Record it, and note the GPU clock reported by `nvidia-smi` while it runs.

Those two numbers are your roofline for the rest of the month.

### Check your understanding

1. A kernel reads a row-major 4096 × 4096 float matrix column by column, one thread per row. Why is it slow, and what are two ways to fix it?
2. With 32 banks of 4 bytes, does `tile[threadIdx.x * 2]` cause a bank conflict? How many ways?
3. A layer norm reads 8 bytes and does about 10 FLOPs per element. Where is it on the roofline of an A100, and what would make it faster?

---

## Chapter 4. How do thousands of threads agree on one number?

A sum, a maximum, a mean: these **reductions** look trivial and are a perfect first lesson, because they force you to use every level of the hierarchy. Softmax is two reductions and an element-wise step, and it reappears at the heart of attention in chapter 9.

### The tree

On a CPU you summed in a loop, maybe with a few vector accumulators. On a GPU you sum as a tree:

```
level 0:  a0  a1  a2  a3  a4  a5  a6  a7      8 values, 4 adds in parallel
level 1:   a0+a1   a2+a3   a4+a5   a6+a7      4 values, 2 adds
level 2:     a0..a3          a4..a7           2 values, 1 add
level 3:          a0..a7                      done in log2(8) = 3 steps
```

A block of 256 threads reduces 256 values in 8 steps. The full array is reduced in two stages: each block reduces its chunk to one value, then a second small kernel (or an atomic add) combines the block results.

### Three levels of the same idea

A fast block reduction uses each level for what it does best:

1. **Registers, per thread.** Each thread first sums many elements on its own, with a grid-stride loop and vectorised `float4` loads. This turns a memory-bound problem into one long coalesced stream.
2. **Warp shuffles.** Within a warp, threads can read each other's registers directly with `__shfl_down_sync`, with no shared memory and no `__syncthreads`:

```cuda
__device__ float warp_sum(float v) {
    for (int off = 16; off > 0; off /= 2)
        v += __shfl_down_sync(0xffffffff, v, off);
    return v;                     // lane 0 holds the warp's total
}
```

3. **Shared memory, across warps.** Lane 0 of each warp writes its total to shared memory, the block synchronises, and the first warp reduces those (at most 32) values with one more `warp_sum`.

A reduction does one add per 4 bytes read, so it is memory-bound. A sum running at 85 percent of your measured bandwidth is done.

### Floating point is not associative

The tree adds in a different order from a CPU loop, so the last bits differ. That is not a bug. Compare with a tolerance (`torch.testing.assert_close` has sensible defaults per dtype) and, for large sums, against a higher-precision reference.

### Softmax, the numerically safe way

For a row `x` of length `n`:

```
softmax(x)_i = exp(x_i) / sum_j exp(x_j)
```

Computed naively, `exp(90)` overflows FP32 (max about 3.4e38) and `exp` of anything above about 11 overflows FP16 (max 65,504). The fix uses the fact that softmax does not change if you subtract the same constant from every input:

```
m = max_j x_j
softmax(x)_i = exp(x_i - m) / sum_j exp(x_j - m)
```

Now every exponent is at most `exp(0) = 1`. This is the **safe softmax**, and it needs three passes over the row: find the max, sum the exponentials, write the outputs.

### One block per row

For the rows you meet in transformers (a few hundred to a few tens of thousands of elements), a good design is one block (or one warp, for short rows) per row:

```
block for row r:
  pass 1: each thread maxes its slice   -> block max m   (warp shuffles + smem)
  pass 2: each thread sums exp(x - m)   -> block sum l
  pass 3: each thread writes exp(x - m) / l
```

If the row fits in registers, the three passes read DRAM once and write once: 8 bytes per FP32 element. That is the minimum possible traffic, so the kernel can approach memory bandwidth.

Keep this in mind for chapter 9. When the row is too long to hold, or when it arrives in pieces, you need a way to compute the max and the sum in a single pass. That is the **online softmax**, and it is the key that unlocks fused attention.

### Check your understanding

1. Why do the per-thread register sums in step 1 matter more for speed than the shuffle tree in step 2?
2. Your GPU sum of 100 million random floats differs from NumPy's in the fifth significant digit. Is this a bug? How would you decide?
3. Show that subtracting the row max does not change the softmax output.
4. A softmax kernel for 4096 rows of 4096 FP32 values takes 0.5 ms on a GPU with 900 GB/s of measured bandwidth. What fraction of the bandwidth roofline is it reaching?

---

## Chapter 5. Why is matrix multiply the perfect GPU problem, and why is the naive kernel so slow?

General matrix multiply, `C = A x B` with `A` of size M x K and `B` of size K x N, is the most important kernel in deep learning. Every linear layer, every attention projection and every MLP is a GEMM. In January you tiled it for caches. On the GPU the same idea goes three levels deep.

### The budget

For M = N = K = 4096:

- **FLOPs:** each of the M x N outputs needs K multiply-adds, so `2 x M x N x K = 2 x 4096^3`, about **137 GFLOP**.
- **Minimum bytes (FP16):** read A and B once, write C once: `3 x 4096^2 x 2` bytes, about **101 MB**.
- **Best-case intensity:** 137e9 / 101e6, about **1,365 FLOPs per byte**.

That is far right of the ridge point from chapter 3. A perfect GEMM is compute-bound: on paper it should run at tensor-core peak. Everything in this chapter is about getting close to that best-case intensity in practice.

### The naive kernel

One thread per output element:

```cuda
int row = blockIdx.y * blockDim.y + threadIdx.y;
int col = blockIdx.x * blockDim.x + threadIdx.x;
float acc = 0.f;
for (int k = 0; k < K; ++k)
    acc += A[row * K + k] * B[k * N + col];
C[row * N + col] = acc;
```

Each thread reads 2K values to do 2K FLOPs. If nothing were cached, the intensity would be about 2K FLOPs per 4K bytes (FP16), or **0.5 FLOPs per byte**: thousands of times below what the problem allows. The caches catch some reuse, but the naive kernel typically lands at a small percentage of cuBLAS. Measure it; it is your baseline.

The first fix costs nothing. Make sure `threadIdx.x` maps to `col`, so that a warp reads consecutive elements of B and writes consecutive elements of C. That is **coalescing** (chapter 3), and on its own it can give several times speed-up.

### Shared-memory tiling

Now the real idea. Let a block compute a BM x BN tile of C. It walks along K in steps of BK. At each step:

```
1. all threads cooperatively load a BM x BK tile of A and a BK x BN tile of B into shared memory
2. __syncthreads()
3. every thread does its share of the BM x BN x BK multiply-adds from shared memory
4. __syncthreads()   (before the next load overwrites the tiles)
```

```
          K ->                         N ->
     +--+--+--+--+               +--------------+
  M  |##|  |  |  |   x        K  |######        |
     +--+--+--+--+               |######  BN    |
      BM x BK tile               +--------------+
      of A, moving ->             BK x BN tile of B, moving down
```

Each element loaded from DRAM is now reused BN times (for A) or BM times (for B) from fast shared memory. The intensity of DRAM traffic for one block is

```
FLOPs per step  = 2 x BM x BN x BK
bytes per step  = (BM + BN) x BK x 2        (FP16)
intensity       = BM x BN / (BM + BN)        FLOPs per byte
```

With 32 x 32 tiles that is 16 FLOPs per byte. With 128 x 128 tiles it is 64. Bigger tiles mean more reuse, which is why fast kernels use big tiles, up to the limits of shared memory and registers.

### Register blocking

If each thread computes one output, it reads two shared-memory values per multiply-add, and shared-memory bandwidth becomes the limit. So go one level deeper, as you did with vector registers in January: let each thread compute a small TM x TN sub-tile of outputs, say 8 x 8, held in 64 register accumulators. For each k it loads TM values of A and TN values of B from shared memory into registers, then does TM x TN multiply-adds:

```
loads per k:   TM + TN        = 16
FMAs per k:    TM x TN        = 64     -> 4 FMAs per shared-memory load
```

Three levels, three reuse factors: DRAM to shared memory (block tile), shared memory to registers (thread tile), registers to arithmetic units.

### The ladder

Climb it one rung at a time, measuring each step. The Library's "How to Optimize a CUDA Matmul Kernel for cuBLAS-like Performance" walks this ladder for FP32; read it after trying each step yourself.

```
rung  kernel                                   what it fixes
1     naive                                    baseline
2     coalesced indexing                       wasted DRAM sectors
3     shared-memory tiles                      DRAM reuse
4     1D then 2D register blocking             shared-memory bandwidth
5     vectorised loads (float4 / 128-bit)      instruction count
6     tensor cores (chapter 7)                 FP16 throughput
7     async copy + double buffering (ch. 7)    load latency
8     autotuned tile sizes (chapter 8)         per-shape fit
```

Record time, TFLOP/s and percentage of cuBLAS for every rung on the same shapes. That table and its chart are the centrepiece of your write-up.

### Shapes that do not divide

Real shapes are not multiples of 128. Every tiled kernel must guard loads (fill with zero) and stores at the edges. Test sizes like 1, 7, 127, 129 and 4095 from the start.

### Check your understanding

1. Compute the arithmetic intensity of the DRAM traffic for 64 x 128 block tiles in FP16. Is it above or below your GPU's ridge point?
2. Why does each block need two `__syncthreads()` per K step, not one?
3. A thread tile of 8 x 8 uses 64 accumulators. What else needs registers, and what happens if the total exceeds the limit?

---

## Chapter 6. How many threads are enough, and how do you find out why a kernel is slow?

Chapter 1 said the GPU hides latency by switching between warps. That raises a practical question: how many warps does an SM actually have to switch between? The answer is **occupancy**, and reading it correctly is where the profiler earns its keep.

### Occupancy is a resource puzzle

Each SM has fixed budgets. On an A100 (compute capability 8.0) they are, per SM:

```
max resident warps          64   (2,048 threads)
max resident blocks         32
registers                   65,536
shared memory               up to 164 KB (configurable with L1)
```

Other generations differ (for example, compute capability 8.6 and 8.9 allow 48 warps per SM), so check the table for yours. Every block you launch takes a slice of each budget, and the SM can only hold as many blocks as the **tightest** budget allows.

**Worked example.** A GEMM kernel uses 256 threads per block, 128 registers per thread and 32 KB of shared memory per block, on an A100.

```
by registers:   65,536 / (256 x 128)  = 2 blocks
by shared mem:  164 KB / 32 KB        = 5 blocks
by warps:       64 / 8                = 8 blocks
-> 2 blocks per SM = 16 warps = 25% occupancy
```

Registers are the limit. You can check this calculation with the CUDA occupancy API (`cudaOccupancyMaxActiveBlocksPerMultiprocessor`) or simply read it from Nsight Compute's Occupancy section.

### Is low occupancy bad?

Not necessarily.

Occupancy is one way to hide latency: **thread-level parallelism**, many warps waiting in turn. The other way is **instruction-level parallelism**: one warp with many independent operations in flight, such as 64 independent accumulators in a register-blocked GEMM, or several loads issued before any is used. Fast GEMM and attention kernels deliberately run at low occupancy, because they spend registers on big tiles that give more reuse and more ILP.

So the question is never "is occupancy high?" It is "are the warp schedulers finding something to issue each cycle?" The profiler answers that directly.

### Reading Nsight Compute

Nsight Compute (`ncu`) replays a kernel many times while collecting hardware counters, and groups the results into sections. Run it on one kernel launch:

```
ncu --set full --kernel-name regex:gemm --launch-skip 5 --launch-count 1 -o gemm_v4 python bench.py
```

Then open the report in the Nsight Compute GUI, or print it with `ncu --import gemm_v4.ncu-rep`. Read it in this order:

1. **GPU Speed Of Light Throughput.** Compute and memory throughput as a percentage of peak. If both are low, the kernel is **latency-bound**: neither unit is busy, so warps are waiting. If one is high, that is your bottleneck.
2. **Roofline chart.** Where the kernel sits relative to the ridge, using measured intensity.
3. **Memory Workload Analysis.** Bytes moved at each level, cache hit rates and shared-memory bank conflicts. Compare DRAM bytes with your back-of-envelope minimum. If the kernel moves four times the bytes you expected, you have found a coalescing or reuse problem.
4. **Occupancy and Launch Statistics.** Registers per thread, shared memory per block, theoretical versus achieved occupancy, and which budget limits it.
5. **Warp State Statistics.** Why warps were not issuing. Common stall reasons: *Long Scoreboard* (waiting on a global or local memory load), *MIO Throttle* and *Short Scoreboard* (pressure on shared memory), *Barrier* (waiting at `__syncthreads`).
6. **Source view.** Compile with `-lineinfo` and Nsight Compute will attribute stalls to lines of your CUDA source and to the SASS instructions they became.

Two cautions. By default `ncu` locks the GPU to its base clock, so its durations differ from your benchmark's: use it for *why*, your harness for *how fast*. And some cloud machines block performance counters, so check that `ncu` works on day one.

### Nsight Systems: the whole timeline

`nsys profile -o run python bench.py` records a timeline of CPU, CUDA API calls and kernels. It shows gaps between kernels, hidden copies or synchronisations, and extra kernels you did not expect.

### A diagnosis loop

Measure with your harness, compare with the roofline ceiling, profile to find which unit, stall and line is responsible, change one thing, and repeat. Note each turn in a lab notebook.

### Check your understanding

1. Recompute the worked example with 64 registers per thread. What limits occupancy now, and what is it?
2. A kernel shows 20 percent compute and 25 percent memory throughput. What kind of bound is it, and which Nsight section do you open next?
3. Why can a GEMM at 25 percent occupancy be faster than one at 75 percent?

---

## Chapter 7. What are tensor cores, and what does the last 30 percent of cuBLAS take?

Your register-blocked FP32 kernel from chapter 5 uses the ordinary FP32 lanes. For FP16 and BF16, the GPU has a much faster path: **tensor cores**, units that multiply small matrices in one instruction. On data-centre GPUs, the FP16 tensor-core peak is many times the FP32 peak (the A100 datasheet gives 312 TFLOP/s against 19.5 TFLOP/s). If your FP16 GEMM does not use tensor cores, it cannot come near cuBLAS.

### What a tensor-core instruction does

A tensor-core instruction is issued by a **whole warp**, not one thread. The warp collectively holds small tiles of A, B and C in registers, spread across its 32 lanes in a fixed layout, and performs `D = A x B + C` on them.

Two levels of API exist:

- **WMMA** (`nvcuda::wmma` in `<mma.h>`): portable C++ fragments, typically 16 x 16 x 16 for FP16. You `load_matrix_sync` from shared memory, `mma_sync`, and `store_matrix_sync`. The layout of data inside a fragment is hidden from you. Start here.
- **`mma.sync` PTX** (for example the m16n8k16 shape for FP16 on compute capability 8.0 and later): you write inline PTX, and the PTX ISA documents exactly which lane holds which element. More work, more control. The fastest hand-written kernels use this, plus `ldmatrix` to load fragments from shared memory efficiently.

```cuda
using namespace nvcuda;
// Shared-memory tiles, both stored row-major, as chapter 5 loaded them:
//   __shared__ half As[BM][BK + PAD];   // A tile: rows are M, columns are K
//   __shared__ half Bs[BK][BN + PAD];   // B tile: rows are K, columns are N
wmma::fragment<wmma::matrix_a, 16, 16, 16, half, wmma::row_major> a;
wmma::fragment<wmma::matrix_b, 16, 16, 16, half, wmma::row_major> b;
wmma::fragment<wmma::accumulator, 16, 16, 16, float> c;
wmma::fill_fragment(c, 0.0f);
for (int k = 0; k < BK; k += 16) {
    wmma::load_matrix_sync(a, &As[warp_row][k], BK + PAD);   // ld = row length of As
    wmma::load_matrix_sync(b, &Bs[k][warp_col], BN + PAD);   // ld = row length of Bs
    wmma::mma_sync(c, a, b, c);        // whole warp, one 16x16x16 product
}
```

Two details in this sketch cause most first-attempt bugs. The layout tag and the leading dimension must describe how the tile is really stored. `Bs` holds B row-major (one row per k), so its fragment is `row_major` and its leading dimension is the length of a `Bs` row, `BN + PAD`, not `BK + PAD`. Use `col_major` for B only if you stored the tile transposed, as `Bs[BN][BK + PAD]`. A wrong tag compiles and runs, silently using B transposed; only a reference test catches it. Second, WMMA requires the leading dimension to be a multiple of 8 elements for `half` (16 bytes) and the fragment pointer to be 32-byte aligned, so pick PAD = 8, not 1.

Note the accumulator type: FP16 inputs, **FP32 accumulation**. Summing 4,096 products in FP16 would lose precision badly; FP32 accumulation is the standard choice and what your reference should use too.

### The hierarchy, again

Tensor cores add a fourth tiling level, but the structure is the one you already know:

```
grid      -> block tile  (e.g. 128 x 128)  in shared memory
block     -> warp tile   (e.g. 64 x 64)    per warp
warp      -> MMA tiles   (16 x 8 or 16 x 16) in registers
MMA       -> tensor core instruction
```

Tensor cores are so fast that feeding them becomes the whole problem.

### Hiding load latency: async copy and double buffering

In chapter 5's loop, threads load a tile, wait, compute, wait, load again. While loading, the tensor cores sit idle.

On compute capability 8.0 and later, `cp.async` copies directly from global to shared memory without passing through registers, and without blocking the thread. That lets you **pipeline**: while computing on tile k, the loads for tile k+1 (or k+2) are already in flight.

```
stage:     load 0 | load 1   | load 2   | load 3   |
                  | comp 0   | comp 1   | comp 2   | comp 3
```

With two buffers this is double buffering; with three or four it is a multi-stage pipeline. Each extra stage costs another set of tiles in shared memory, which lowers occupancy (chapter 6). The best number of stages depends on the GPU and shape, which is one reason you need an autotuner.

Hopper's TMA and `wgmma`, and Blackwell's tensor memory, do the same pipeline in dedicated hardware; treat them as stretch material.

### Swizzled shared memory

`ldmatrix` and 128-bit loads cause bank conflicts on a plain row-major tile. Instead of padding, CUTLASS-style kernels XOR the column index with bits of the row, so rows a warp reads together land in different banks. Nsight Compute's bank-conflict counters should read zero.

### Other details that matter

- **Epilogue.** Write C with wide, coalesced stores. If the next operation is a bias add or an activation, do it here while the values are in registers. This is **fusion**, and April's compiler will generate exactly such epilogues.
- **Block order.** Blocks launched in plain row order each read a different strip of B, and L2 thrashes. Grouping blocks so that neighbouring blocks share A and B tiles (often called **swizzling the grid** or grouped ordering, shown in Triton's matmul tutorial) raises the L2 hit rate.
- **Wave quantisation.** With 108 SMs and 2 blocks per SM, 216 blocks run at once; 217 blocks take two waves.

### What "near cuBLAS" means

cuBLAS picks among many hand-tuned kernels per GPU and shape. Reaching 70 percent of it with your own tensor-core kernel at 4096 x 4096 x 4096 is a solid result for a first month; 85 to 90 percent is possible with careful pipelining and swizzling, and is excellent. Report your number honestly with the same dtype, layout, accumulation type and clocks on both sides, and show where on the roofline both kernels sit.

### Check your understanding

1. Why does a warp, not a thread, issue a tensor-core instruction, and what does that mean for how you split a block tile among threads?
2. Why accumulate in FP32 when the inputs are FP16? Estimate the problem with a 4,096-term FP16 sum.
3. A four-stage pipeline with 128 x 32 FP16 tiles of A and 32 x 128 of B: how much shared memory does it need?
4. Your kernel reaches 95 percent of cuBLAS at 4096 but 40 percent at M = 16. Name two reasons.

---

## Chapter 8. What does Triton take off your hands, and how should an autotuner work?

By now you have written the same idea four times: split the problem into tiles, stage tiles through fast memory, compute, write back. Triton is a language built around that observation. You write the program for **one block, operating on whole tiles**, and the compiler decides how threads, registers, shared memory, coalescing and tensor-core instructions implement it.

### The programming model

A Triton kernel is a Python function decorated with `@triton.jit`. Each **program instance** (the equivalent of a CUDA block) gets an id from `tl.program_id`, builds tensors of offsets with `tl.arange`, and loads and stores whole tiles with masks:

```python
@triton.jit
def add_kernel(x_ptr, y_ptr, out_ptr, n, BLOCK: tl.constexpr):
    pid = tl.program_id(0)
    offs = pid * BLOCK + tl.arange(0, BLOCK)
    mask = offs < n                                   # the tail guard, as a tile
    x = tl.load(x_ptr + offs, mask=mask)
    y = tl.load(y_ptr + offs, mask=mask)
    tl.store(out_ptr + offs, x + y, mask=mask)
```

A matrix multiply is a loop over K that loads a `BLOCK_M x BLOCK_K` tile of A and a `BLOCK_K x BLOCK_N` tile of B, and calls `tl.dot` on them. That one call becomes tensor-core instructions, shared-memory staging, swizzled layouts and a software pipeline, governed by two launch parameters: `num_warps` and `num_stages`.

### What you keep, and what you lose

Triton keeps the decisions that matter most for performance in your hands: tile shapes, loop order, what to fuse, data types, and the order in which program instances visit the output (the grouped ordering from chapter 7). It takes away thread-level layout, bank-conflict avoidance and the pipeline mechanics.

That trade is usually excellent. This project asks for both languages because CUDA shows you what the compiler does on your behalf, so when Triton's output is slow you know what to look for in the PTX it generates. April's compiler does the same job one level up.

### Autotuning: why one configuration is never enough

The best tile size depends on the shape, the dtype and the GPU:

- a 4096 x 4096 GEMM wants big tiles for reuse;
- a decode GEMM with M = 1 wants tiles that are thin in M and split the work along N or K so that every SM has something to do;
- a GPU with more shared memory can afford more pipeline stages.

So you search. Triton has a built-in decorator:

```python
@triton.autotune(
    configs=[
        triton.Config({"BLOCK_M": 128, "BLOCK_N": 128, "BLOCK_K": 32}, num_warps=8, num_stages=3),
        triton.Config({"BLOCK_M": 64,  "BLOCK_N": 128, "BLOCK_K": 32}, num_warps=4, num_stages=4),
        triton.Config({"BLOCK_M": 16,  "BLOCK_N": 64,  "BLOCK_K": 128}, num_warps=4, num_stages=3),
    ],
    key=["M", "N", "K"],
)
@triton.jit
def matmul_kernel(...): ...
```

On the first call with a new `(M, N, K)` it benchmarks every config and remembers the winner for that key.

### Your own autotuner

Milestone 5 asks you to write a tuner that covers your CUDA kernels too, so you understand what such a tool must get right:

1. **A search space** per kernel (tiles, warps, stages, split-K), pruned of configs that exceed shared memory or registers.
2. **A key**: shape (often bucketed, such as M rounded up to a power of two), dtype, layout, GPU name and driver version.
3. **A fair timer**: warm-up, repeats, the median, consistent L2 flushing. `triton.testing.do_bench` is a good model.
4. **A correctness check** on each candidate: a config that is fast because it skips work is the classic tuner bug.
5. **A persistent cache** (a JSON file) so tuning happens once.

Keep the search small and principled: twenty configs chosen from chapters 5 to 7 beat two hundred random ones.

### Check your understanding

1. In the Triton add kernel, where did the CUDA concepts of threadIdx, coalescing and the tail guard go?
2. Why should the autotuner's key include the GPU name, and why might it bucket M rather than use the exact value?
3. A config wins the tuning run by 30 percent but fails the correctness test. What are two possible causes?

---

## Chapter 9. Why is attention IO-bound, and how does fusion fix it?

For long sequences attention is often the most expensive operation in a transformer, and its standard implementation is slow because of memory traffic, not maths. Fixing that is the idea behind FlashAttention.

### What attention is for

You do not need to know how a transformer is trained to write this kernel, but you should know what it computes and why.

A language model reads text as a sequence of **tokens** (word pieces), and each token is represented by a vector of numbers. A token's meaning depends on its context: "bank" means something different after "river" than after "loan". Attention is the step that lets each token gather information from the other tokens in the sequence, so that its vector can be updated with what the context says.

It works like a soft lookup in a dictionary. Each token produces three vectors from its own:

- a **query** q: "what am I looking for?"
- a **key** k: "what do I contain?", which other tokens' queries are compared against
- a **value** v: "what do I hand over if you pick me?"

For one token, the model scores every other token by the dot product of its query with that token's key: a large score means "relevant to me". The softmax turns the row of scores into weights that are positive and sum to one. The token's output is the weighted average of all the value vectors. Nothing is picked outright; every token contributes in proportion to its weight.

```
query of "bank"  .  key of "river"  ->  high score  ->  weight 0.7
query of "bank"  .  key of "the"    ->  low score   ->  weight 0.05
output for "bank" = 0.7 x value("river") + 0.05 x value("the") + ...
```

Doing this for all N tokens at once is two matrix multiplies with a softmax in between: the formula below. A transformer repeats it in every layer and in several independent **heads**, each with its own query, key and value vectors of length d. In a decoder LLM, which generates text left to right, a token may only look at itself and earlier tokens: the **causal mask**. What matters for this chapter is that every token is compared with every other, so the score matrix has N x N entries.

### The computation

For one head, with sequence length N and head dimension d (typically 64 or 128), and matrices Q, K and V each of size N x d:

```
S = Q K^T / sqrt(d)        N x N   scores
P = softmax(S) row-wise    N x N   probabilities
O = P V                    N x d   output
```

With causal masking (used in decoder LLMs), position i may only attend to positions up to i, so scores above the diagonal are set to minus infinity before the softmax.

### Count the bytes

Take N = 4096, d = 128, FP16, one head.

- **FLOPs:** two matrix multiplies of 2 x N x N x d each: `4 x 4096^2 x 128`, about **8.6 GFLOP**.
- **Inputs and outputs:** Q, K, V and O are each 4096 x 128 x 2 bytes = 1 MiB. Four of them: **4 MiB**.
- **The intermediate S:** 4096 x 4096 x 2 bytes = **32 MiB**. P is another 32 MiB.

The unfused version, three separate kernels, writes S to DRAM, reads it for the softmax, writes P, and reads P again for the second matmul. That is about 128 MiB of traffic for the intermediates against 4 MiB of real inputs and outputs. The softmax kernel in the middle does a few FLOPs per element it reads: firmly memory-bound, at the far left of the roofline. With 32 heads, S alone would need 1 GiB per sequence per layer, and memory, not compute, limits the sequence length you can handle.

The matmuls themselves have plenty of arithmetic. **It is the N x N intermediate that makes attention IO-bound.** If S and P never left the chip, the 128 MiB of intermediate traffic would disappear. As the next sections show, the fused kernel pays a different price instead: it reads K and V many times.

### Why you cannot simply tile it

Chapter 5's tiling works because each output of a GEMM is a plain sum: you can add up partial products tile by tile. Softmax is not a plain sum. Each output depends on the **maximum** and the **total** over the whole row, and you do not know those until you have seen every score in the row. So how can a block of queries process K and V one tile at a time?

### Online softmax

The answer is to keep a running maximum and a running sum, and to **rescale** them whenever the maximum changes. This trick was published for softmax alone (Milakov and Gimelshein, "Online normalizer calculation for softmax", 2018) and FlashAttention extends it to the whole attention output.

For one query row, keep three things: the running max `m`, the running denominator `l`, and an unnormalised output vector `o` of length d. Start with `m = -inf`, `l = 0`, `o = 0`. For each tile j of keys, with scores `s_j` and values `V_j`:

```
m_new = max(m, max(s_j))
p     = exp(s_j - m_new)                  # this tile's weights, safely scaled
alpha = exp(m - m_new)                    # how much to shrink the old totals
l     = alpha * l + sum(p)
o     = alpha * o + p @ V_j
m     = m_new
# after the last tile:
O_row = o / l
```

Why it works: every term ever added to `l` and `o` was scaled by `exp(-m_old)`. When the max rises to `m_new`, multiplying by `exp(m_old - m_new)` converts all of them to `exp(-m_new)` scaling at once. At the end everything is scaled by the true row max, exactly as in the safe softmax of chapter 4.

**Worked example.** One row's scores arrive in two tiles: [1, 3] and then [2, 5].

```
tile 1: m = 3,  l = e^(1-3) + e^(3-3) = 0.1353 + 1          = 1.1353
tile 2: m_new = 5, alpha = e^(3-5) = 0.1353
        l = 0.1353 x 1.1353 + e^(2-5) + e^(5-5)
          = 0.1536 + 0.0498 + 1                              = 1.2034
direct: e^(1-5) + e^(3-5) + e^(2-5) + e^(5-5)
          = 0.0183 + 0.1353 + 0.0498 + 1                     = 1.2034
```

Same answer, in one pass, without ever holding the whole row.

### The fused kernel

FlashAttention-2's forward pass, which is your target, is organised like this:

```
for each block of Br query rows (one program / CUDA block, in parallel):
    load Q_blk (Br x d) into registers/shared memory
    m, l, o = -inf, 0, 0                         # per row, in registers
    for each block of Bc keys (sequential):
        load K_blk, V_blk (Bc x d)
        S_blk = Q_blk @ K_blk^T * scale          # Br x Bc, tensor cores, stays on chip
        apply causal mask if this block crosses the diagonal
        online-softmax update of m, l, o using S_blk and V_blk
    write O_blk = o / l   (and the row log-sum-exp, if you add a backward pass)
```

The N x N matrix exists only one Br x Bc tile at a time, in registers. Extra memory is O(N) per head instead of O(N^2).

Do not conclude that traffic falls to "the inputs and outputs". Each query block reads Q once and writes O once, but it must read **all of K and V** (up to the diagonal, if causal). With N / Br query blocks, K and V are requested N / Br times. Count it for the example above, with Br = 128 and no causal mask:

```
query blocks        = 4096 / 128         = 32
K and V per block   = 2 x 1 MiB          = 2 MiB
K and V requested   = 32 x 2 MiB         = 64 MiB
Q read + O written  = 2 MiB
total requested     = about 66 MiB, against about 132 MiB unfused
```

In general the K and V requests are `(N / Br) x 2 x N x d x 2` bytes against `4 x N x N x 2` for writing and reading S and P, a ratio of `d / (2 x Br)`. With d = 128 and Br = 128, the fused kernel requests half as many bytes, not thirty times fewer. With Br = 64 it would request about as many.

So where does the large measured speed-up come from? Three places. First, K and V for one head (2 MiB here) fit comfortably in L2, and many query blocks of the same head run at the same time, so most of those repeated requests are served by L2 rather than DRAM. Actual DRAM traffic can approach the ideal of reading each input once, but that depends on L2 size and on the order in which blocks are scheduled, so measure it: Nsight Compute reports DRAM bytes and the L2 hit rate separately. Second, the unfused version launches three kernels and runs a memory-bound softmax; the fused kernel spends almost all its time in tensor-core matmuls. Third, O(N) memory instead of O(N^2) lets long sequences fit at all. The FlashAttention paper's analysis agrees: DRAM traffic shrinks as on-chip memory grows, because a bigger Br means fewer passes over K and V. That is why block sizes are worth autotuning.

Two refinements from FlashAttention-2 matter for speed. Parallelise over query blocks (and over batch and heads), so that long sequences fill the GPU. And divide by `l` only once at the end, not every tile, since non-matmul FLOPs are expensive relative to tensor-core FLOPs.

**Causal masking** gives a free speed-up: key blocks entirely above the diagonal contribute nothing and can be skipped, roughly halving the work. Only the blocks that cross the diagonal need the element-wise mask.

### Write it in Triton first

Write it from the pseudocode in Triton before reading the tutorial's version: the tiles map onto `tl.dot` and the online update is a few lines. Then port it to CUDA, where you place the score tile and row statistics in registers yourself.

### Testing it

Test against `torch.nn.functional.scaled_dot_product_attention` or an FP32 PyTorch version: causal and not, lengths that are not multiples of the block size, head dimensions 64 and 128, and a row with one huge score (it stresses the rescaling). Plot time and peak memory against N, fused and unfused; the quadratic-versus-linear memory curve is the clearest picture of IO-awareness.

In July's inference engine, decoding has one query row per sequence, too few blocks to fill the GPU. The fix splits the keys across blocks and merges partial `(m, l, o)` results with the same rescaling rule.

### Check your understanding

1. For N = 8192, d = 64 and 16 heads in FP16, how big is S for one sequence and one layer?
2. Run the online softmax by hand for the scores [4, 0] then [1, 2]. Check against the direct formula.
3. Why does FlashAttention read all of K and V for every block of queries? For N = 8192, d = 64 and Br = 64, how many bytes of K and V does one head request, and how does that compare with writing and reading S and P unfused? Which Nsight Compute numbers tell you how much of it actually came from DRAM rather than L2?
4. Which key blocks can a causal kernel skip entirely for query block i, assuming Br = Bc?

---

## Chapter 10. How can 4 bits stand in for 16, and when does it make things faster?

Each generated token reads every weight once for very little arithmetic. That is memory-bound, so the way to speed it up is to move fewer bytes: store weights in fewer bits.

### Decode is a GEMV

At batch size 1, a linear layer with K = N = 4096 multiplies a 1 x 4096 activation by a 4096 x 4096 weight matrix:

```
FLOPs:          2 x 4096 x 4096          = 33.5 M
weight bytes:   4096 x 4096 x 2 (FP16)   = 32 MiB
intensity:      about 1 FLOP per byte
```

That is two orders of magnitude left of the ridge point. Tensor cores are irrelevant; the time is the time to stream 32 MiB. Store the same weights in 4 bits and you stream about a quarter of that, so the kernel can run up to about four times faster. This is why milestone 4's target is a speed-up at batch 1, and why the gain shrinks as the batch grows: at large M the GEMM becomes compute-bound and the extra dequantisation work only costs time.

### The formats

**Symmetric INT8 per output channel.** For each column of W, pick a scale so the largest magnitude maps to 127:

```
scale = max|w| / 127
q     = clamp(round(w / scale), -127, 127)      stored as int8
w'    = q x scale                                reconstructed
```

**Group-wise 4-bit.** One scale for a whole column lets a single outlier ruin the resolution for everyone else. So split each column along K into groups (128 is common) and give each group its own scale, and optionally a zero point:

```
asymmetric, per group of 128 weights:
scale = (max - min) / 15
zero  = round(-min / scale)                      so that min maps to 0
q     = clamp(round(w / scale) + zero, 0, 15)    4 bits
w'    = (q - zero) x scale
```

Storage cost with an FP16 scale per group of 128: 4 + 16/128 = 4.125 bits per weight (a little more with zero points). Eight 4-bit values pack into one 32-bit word.

**Worked example.** A group's min is -0.6 and max is 0.9. Then scale = 1.5 / 15 = 0.1 and zero = round(6) = 6. The weight 0.23 maps to round(2.3) + 6 = 8, and reconstructs to (8 - 6) x 0.1 = 0.2. The error, 0.03, is under half a step, as it should be.

**FP8** (E4M3 and E5M2) has hardware support on Ada, Hopper and later GPUs: a stretch goal if yours has it.

Your kernel does not choose *which* 4-bit values to store. GPTQ (adjusting remaining weights to compensate each rounding error) and AWQ (protecting channels that large activations depend on) choose them for quality, and both output group-wise integers with scales that your kernel can run with a matching packer. Read them for intuition; implementing them is out of scope.

### The kernel: dequantise where it is free

The rule is: move packed bytes through DRAM, and expand them only in registers, right before the multiply.

```
for each K tile:
    load packed int32 words of W (4x fewer bytes than FP16)
    load the scales (and zeros) for the groups in this tile
    in registers: shift and mask out each 4-bit value, convert to FP16,
                  subtract zero, multiply by scale
    multiply with the activation tile (tensor cores, or FMAs for M = 1)
```

For M = 1 you will find that tensor cores do not help and a well-vectorised FMA kernel, with many blocks splitting N and possibly K, does better. For prefill shapes, reuse the tensor-core GEMM from chapter 7 with a dequantising load. The autotuner from chapter 8 should choose between them by M.

### Measuring quality as well as speed

A quantised kernel needs two kinds of test:

- **Kernel correctness:** compare with an FP16 GEMM on the *dequantised* weights. This should match to normal FP16 tolerance; any larger error is a bug in your kernel.
- **Quantisation error:** compare with the FP16 GEMM on the *original* weights, and report the relative error. This measures the format, not the kernel.

Keeping them separate stops you blaming the format for a packing bug.

### Check your understanding

1. At batch 64, is the 4096 x 4096 layer still memory-bound? Work out its intensity in FP16.
2. Quantise the group [-0.2, 0.05, 0.4, 0.1] to 4 bits asymmetric. What does 0.05 reconstruct to?
3. Why does group-wise scaling beat a single scale per column when one weight is an outlier?

---

## Chapter 11. How does a senior engineer approach this project?

Kernel work tempts you to open an editor and start tweaking. Senior engineers do the opposite: they decide what "good" means before writing code, and they make every claim checkable.

### Write a one-page design doc first

Before milestone 1, write down: the operations and their exact signatures (shapes, dtypes, layouts, strides you support), the shapes you will benchmark (take them from a real model, for example the linear layers and attention of a 7B-class transformer at batch 1 and batch 32), the GPU you will report on, and the targets from the "Done when" list. Add a short "not doing" list. Most wasted weeks come from scope that was never written down.

### Baselines before kernels

For every operation, have the reference and the baseline running before your own kernel exists: PyTorch for correctness, cuBLAS or PyTorch's fused attention for speed. Then compute the **speed-of-light** number from the roofline: the time the operation would take at measured peak bandwidth or compute. Every result is reported three ways: absolute time, percentage of the baseline, percentage of speed of light. A kernel at 95 percent of cuBLAS but 40 percent of speed of light tells a different story from one at 95 percent of both.

### Measurement hygiene

- Warm up; take the median of many runs; report spread.
- Record GPU model, driver, CUDA version, clocks and power limit with every result. Ideally the harness writes them into each results file.
- Fix inputs with a seed; random data, not zeros (some hardware paths are faster on zeros).
- Keep a lab notebook: hypothesis, change, measurement, conclusion, one line each.

### Expected failure modes

Silent out-of-bounds writes at odd shapes; race conditions from a missing `__syncthreads()` that appear only on some GPUs; overflow in FP16 accumulations; an autotuner caching a wrong config; a "speed-up" that is really a dropped synchronisation. Each one has a defence: shape-grid tests, `compute-sanitizer` (including its race-check tool), FP32 references, correctness checks inside the tuner and the event-based timer.

### Trade-offs to state out loud

Hand-written CUDA versus Triton (control versus productivity), big tiles versus occupancy, generality versus speed (supporting every stride costs registers), and accuracy versus bits. A senior engineer does not pretend these away; they make a choice, write down why, and show the measurement.

### Check your understanding

1. What three numbers would you report for every kernel, and why all three?
2. Name two ways a benchmark can show a speed-up that is not real.
3. Which shapes would you choose for your benchmark suite, and where would they come from?

---

## Chapter 12. Which chapters does each milestone need?

Use this as your checklist. Do not start a milestone until you can answer the questions at the end of its chapters.

**Pacing.** March gives you about 4.4 weeks, so 120 hours is about 27 hours a week. At that pace: M1 (20 h) takes most of week 1; M2 (34 h), the largest block, runs from the end of week 1 to the end of week 2; M3 (30 h) fills week 3; M4 (20 h) takes most of week 4; M5 (16 h) takes the end of week 4 and the last few days of the month. If the GEMM ladder overruns, cut rungs before you cut attention.

**M1. CUDA foundations and harness (20 h).** Chapters 1, 2, 3 and 4. Build vector add, the bandwidth probe, a block reduction with warp shuffles and a row softmax. Wrap them as a PyTorch extension, write the pytest suite and the harness that reports GB/s and TFLOP/s against your measured roofline. Check that Nsight Compute can read counters on your machine.

**M2. Tiled GEMM towards cuBLAS (34 h).** Chapters 5, 6 and 7, plus the first half of 8. Climb the ladder one rung at a time, profiling each rung. Then write the Triton GEMM and compare. Deliverable: the ladder table and chart, with Nsight evidence for each step.

**M3. Fused attention (30 h).** Chapter 9, with 4 for the safe softmax and 7 for tensor-core tiles. Triton first, then CUDA. Deliverables: correctness against PyTorch, and time and memory curves against sequence length, fused versus unfused.

**M4. Quantised GEMM (20 h).** Chapter 10, with 5 and 7 for the GEMM structure. Packer, INT8 and 4-bit kernels, decode and prefill shapes, the two kinds of error measurement.

**M5. Autotuner and Nsight evidence (16 h).** Chapters 6, 8 and 11. Build the tuner with its cache and correctness checks, produce an Nsight Compute report and roofline point for every kernel, and write up what each optimisation bought.

**Looking ahead.** In April your compiler will lower a model graph to calls into these kernels and generate fused epilogues like those in chapter 7. In July your inference engine will run its attention and quantised linear layers on them. Keep the interfaces clean and documented; you are your own next customer.

---

## Further reading

**From the Library:**

- How to Optimize a CUDA Matmul Kernel for cuBLAS-like Performance
- Programming Massively Parallel Processors: A Hands-on Approach (5th ed.)
- CUDA C++ Programming Guide
- Triton: official tutorials (GPU kernels in Python)
- FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness
- FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning
- A Visual Guide to Quantization
- GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers
- AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration
- Nsight Systems and Nsight Compute documentation, and the Nsight Compute Profiling Guide
- Roofline: An Insightful Visual Performance Model for Multicore Architectures
- Efficient GEMM in CUDA
- GPU MODE lecture series, GPU Puzzles and Triton Puzzles (for practice)

**Official sources:**

- NVIDIA's PTX ISA documentation, for the `mma.sync` and `ldmatrix` fragment layouts.
- NVIDIA's tuning guide for your GPU's architecture (for example the NVIDIA Ampere GPU Architecture Tuning Guide).
- The PyTorch documentation on custom C++ and CUDA operators.
- Milakov and Gimelshein, "Online normalizer calculation for softmax" (2018), the origin of the online softmax.
