# Making the Machine Fast: Hand-Optimised CPU Kernels

**Project:** simd, hand-optimised CPU kernels with a roofline (y27-simd)
**Month:** January 2027, the first of twelve capstones
**Who it is for:** someone who has written scripts, mostly in Python, and has never had to think about what the processor actually does. You do not need to know C++ yet. You do need patience with numbers, because this whole month is about measuring.

## How to read this book

This book explains the ideas behind the project, so that every optimisation you make has a reason you can say out loud. It is not a replacement for writing code. Read a chapter, then build the matching part of the project, then come back and answer the questions at the end of the chapter.

The chapters follow the order of the work. Chapter 1 gives you just enough C++. Chapters 2 and 3 describe the machine and how to measure it. Chapters 4 to 6 cover vectors and threads on simple kernels. Chapters 7 to 9 are the heart of the month: matrix multiplication and convolution. Chapter 10 ties everything together with the roofline model. Chapter 11 is about how a senior engineer would run this project, and Chapter 12 maps each milestone to the chapters it needs.

A warning about numbers. Many numbers in this book, such as cache sizes, latencies and peak speeds, depend on your exact processor. When a number is an example, the book says so and shows you how to measure the real value on your machine. Always trust your own measurement over a number in a book, including this one.

Two habits will help. First, keep a lab notebook: a plain text file where you write down every experiment, the command you ran, the result and what you think it means. Second, before every change, write down what you expect to happen. Being wrong about a prediction is where most of the learning happens.

## Chapter 1. Why does C++ need a compiler, and what does it do with my code?

In Python you write a file and run it. An interpreter reads your program and carries out each line, checking types as it goes. That flexibility costs time: adding two numbers in a Python loop involves looking up types, allocating objects and following pointers. NumPy is fast precisely because it hands the loop to compiled C code.

C++ works the other way around. A compiler reads your whole program before it runs, works out the type of every value, and translates it into machine instructions for your processor. When the program runs, there is no interpreter left; the processor executes those instructions directly. That is why C++ can be fast, and also why mistakes in C++ can be dangerous: nothing checks your work at run time unless you ask for it.

### The smallest useful program

```cpp
#include <vector>
#include <cstdio>

float sum(const std::vector<float>& x) {
    float s = 0.0f;
    for (std::size_t i = 0; i < x.size(); ++i) s += x[i];
    return s;
}

int main() {
    std::vector<float> x(1'000'000, 1.0f);
    std::printf("%f\n", sum(x));
}
```

Compile and run it with:

```
g++ -std=c++20 -O2 -o sum sum.cpp && ./sum
```

A few things are new if you come from Python:

- **Types are fixed.** `float` is a 32-bit floating-point number. `std::size_t` is an unsigned integer big enough to index any array. The compiler knows these sizes, so it can lay data out in memory without any extra bookkeeping.
- **`std::vector<float>` is a contiguous array.** A million floats sit next to each other in memory, four bytes each, four megabytes in total. A Python list of floats is a list of pointers to separate objects scattered across memory. This difference alone explains much of the speed gap.
- **`const std::vector<float>&` is a reference.** It means "use the caller's vector, do not copy it, and do not change it". Passing by value would copy four megabytes on every call.
- **`-O2` asks the compiler to optimise.** Without it, the compiler produces slow, literal code. In this project you will usually use `-O3 -march=native`, which also lets the compiler use every instruction your processor supports.

### Registers: where the arithmetic actually happens

The processor cannot add two numbers that sit in memory. It first copies them into **registers**: a few dozen named storage slots inside each core, each holding one value. Arithmetic instructions read registers and write registers. A **load** copies a value from memory into a register, and a **store** copies it back.

On x86-64 there are 16 general-purpose registers for integers and addresses (`rax`, `rbx` and so on) and 16 vector registers, each holding several floats side by side: `xmm0` to `xmm15` are 128 bits (4 floats), and with AVX the same registers widen to 256 bits as `ymm0` to `ymm15` (8 floats). AVX-512 has 32 `zmm` registers of 512 bits; Arm's NEON has 32 registers of 128 bits.

In C++ the compiler decides which variable lives in which register (**register allocation**). When there are more live values than registers, it **spills** some to memory and reloads them later, which costs time. Reading a register is essentially free; reading memory is not. The GEMM microkernel in Chapter 8 is designed around that fact.

### What a float looks like inside

A `float` is 32 bits, split into three fields:

```
 bit 31   bits 30..23        bits 22..0
+------+----------------+-----------------------+
| sign | exponent (8)   | fraction (23)         |
+------+----------------+-----------------------+
value = (-1)^sign  x  1.fraction (in binary)  x  2^(exponent - 127)
```

The exponent is stored with a **bias** of 127, so a stored 127 means 2^0. Three examples you can check yourself:

```
 1.0f  = 0x3F800000   sign 0, exponent 127 (2^0), fraction 0
 2.0f  = 0x40000000   sign 0, exponent 128 (2^1), fraction 0
-0.5f  = 0xBF000000   sign 1, exponent 126 (2^-1), fraction 0
```

To see the bits of a float in C++20, write `std::bit_cast<std::uint32_t>(x)` (from `<bit>`), or copy the four bytes with `std::memcpy`. Do not cast a `float*` to an `int*`; that is undefined behaviour.

Four consequences matter. The 24 significant bits (23 stored plus an implicit leading 1) give about 7 decimal digits. The largest float is about 3.4 x 10^38. An all-ones exponent means infinity or NaN, and all zeros means zero or a tiny "subnormal", so there is a +0 and a -0. And every operation rounds to the nearest float, so the order of additions changes the answer:

```
(1e8f + -1e8f) + 1.0f  =  1
 1e8f + (-1e8f + 1.0f) =  0     (-1e8 + 1 rounds back to -1e8: near 1e8, floats are 8 apart)
```

Chapter 4 depends on this, and Chapter 5 builds powers of two directly in the exponent field.

### Lambdas: small functions you can pass around

Python has `lambda x: x * x`. C++ has **lambdas** too, written `[capture](parameters) { body }`:

```cpp
auto square = [](float v) { return v * v; };            // captures nothing
float scale = 2.0f;
auto times_scale = [scale](float v) { return v * scale; };  // copies scale
std::printf("%f %f\n", square(3.0f), times_scale(3.0f));     // 9.0 6.0
```

The brackets say which surrounding variables the lambda may use: `[scale]` copies `scale`; `[&]` uses every surrounding variable **by reference**, reading and writing the originals. That is only safe while the originals exist, so never run a `[&]` lambda after the function that made it has returned. In Chapter 6 the thread pool calls your lambda once per thread with the thread's index.

### Pointers, spans and memory you own

A pointer is an address in memory. `float* p` holds the address of a float; `p[i]` reads the float `i` positions later. Kernels in this project take pointers or `std::span<float>` (a pointer plus a length, added in C++20), because they work on raw blocks of memory.

Who frees that memory? C++ answers with **RAII**, short for "resource acquisition is initialisation". An object acquires a resource in its constructor and releases it in its destructor, which runs automatically when the object goes out of scope. `std::vector` does this for you. In this project you will write one small RAII type of your own: an aligned buffer.

```cpp
struct Buffer {
    float* data = nullptr;
    std::size_t n = 0;
    explicit Buffer(std::size_t count) : n(count) {
        std::size_t bytes = ((count * sizeof(float) + 63) / 64) * 64;
        data = static_cast<float*>(std::aligned_alloc(64, bytes));
        if (!data) throw std::bad_alloc();
    }
    ~Buffer() { std::free(data); }
    Buffer(const Buffer&) = delete;            // no accidental copies
    Buffer& operator=(const Buffer&) = delete;
    std::span<float> span() { return {data, n}; }
    std::span<const float> span() const { return {data, n}; }
};
```

It needs `<cstdlib>` (for `std::aligned_alloc` and `std::free`), `<new>` (for `std::bad_alloc`) and `<span>`. `std::aligned_alloc` returns memory whose address is a multiple of 64, which matters for vector loads (Chapter 4) and cache lines (Chapter 2). Note that it requires the size to be a multiple of the alignment, which is why the code rounds up. Deleting the copy operations stops two `Buffer` objects from freeing the same memory twice. The two `span()` functions hand out a view of the memory to kernels and benchmarks without giving away ownership; a `std::span<float>` converts automatically to the `std::span<const float>` that read-only kernels take.

### Undefined behaviour and your safety net

C++ does not check array bounds. Reading `x[x.size()]` does not raise an exception; it reads whatever happens to be there, or crashes, or appears to work. The language calls this **undefined behaviour**, and the optimiser is allowed to assume it never happens, which can make bugs very strange.

Your defence is tooling. Build a debug configuration with sanitizers:

```
-O1 -g -fsanitize=address,undefined
```

AddressSanitizer catches out-of-bounds accesses and use-after-free. UndefinedBehaviorSanitizer catches things like signed integer overflow. ThreadSanitizer (`-fsanitize=thread`, in a separate build) catches data races in Chapter 6. Run your tests under all of them, every time.

### Building with CMake

Real projects have many files, libraries and build options. CMake describes them once and generates the build for you. A minimal `CMakeLists.txt` for this project looks like this:

```cmake
cmake_minimum_required(VERSION 3.20)
project(simd CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)                       # download GoogleTest at configure time
FetchContent_Declare(googletest
  URL https://github.com/google/googletest/archive/refs/tags/v1.15.2.tar.gz)
FetchContent_MakeAvailable(googletest)      # defines GTest::gtest_main

add_library(simd src/buffer.cpp src/reduce.cpp src/gemm.cpp)
target_include_directories(simd PUBLIC include)
target_compile_options(simd PRIVATE -O3 -march=native)

enable_testing()
add_executable(tests tests/test_main.cpp)
target_link_libraries(tests PRIVATE simd GTest::gtest_main)
include(GoogleTest)
gtest_discover_tests(tests)                 # so `ctest` runs every TEST
```

Build and test with `cmake -S . -B build && cmake --build build && ctest --test-dir build`. The target `GTest::gtest_main` must be defined before you link to it: here `FetchContent` downloads and builds GoogleTest, and if it is already installed you can use `find_package(GTest REQUIRED)` instead. With neither, CMake stops with "target GTest::gtest_main was not found". Add Google Benchmark the same way (target `benchmark::benchmark_main`), and find OpenBLAS and oneDNN with `find_package` once installed. Spend a day getting this skeleton building cleanly before writing any kernel. It pays back every day after.

### Looking at what the compiler made

The most useful habit in performance work is reading the compiler's output. Compiler Explorer (godbolt.org) shows the assembly for a snippet as you type, or you can run `g++ -O3 -march=native -S sum.cpp` and read `sum.s`. You do not need to write assembly. You do need to recognise a loop, a load, a multiply and whether the registers it uses are named `xmm`, `ymm` or `zmm` (16, 32 or 64 bytes wide on x86, as described above). Instructions ending in `ps` ("packed single") work on a whole vector of floats; those ending in `ss` ("scalar single") work on one. You will do this often.

### Check your understanding

1. Why is a `std::vector<float>` of a million elements faster to sum than a Python list of a million floats, even before any optimisation?
2. What goes wrong if you remove the line `Buffer(const Buffer&) = delete;` and then pass a `Buffer` by value?
3. A test passes in the optimised build but fails under AddressSanitizer. Which build is telling the truth, and why?
4. What does `-march=native` change, and why would you not ship a binary built with it to other people?
5. Write the bits of 4.0f and -1.0f in hexadecimal, and check your answer with `std::bit_cast`.
6. A lambda captures a local vector with `[&]` and is stored in a global variable. What goes wrong when it runs after the function returns?

## Chapter 2. Why is walking down a column of a matrix so much slower than walking along a row?

Try this experiment early. Make a 4096 by 4096 matrix of floats stored row by row (row-major, the C++ default: element `(i, j)` lives at `a[i * n + j]`). Sum it twice, once row by row and once column by column. Both loops do exactly the same additions. On a typical laptop the column-order sum is several times slower. Nothing in the source code explains that. The explanation is in the memory hierarchy.

### The gap between the processor and memory

A modern core can start several arithmetic operations every clock cycle, and a cycle at 3 GHz lasts a third of a nanosecond. Fetching a value from main memory (DRAM) takes on the order of 80 to 100 nanoseconds on typical desktop machines, which is hundreds of cycles. If every load went to DRAM, the processor would spend nearly all its time waiting.

So processors keep copies of recently used memory in small, fast **caches** close to the core:

```
   core registers      ~ a few hundred bytes      immediate
   L1 data cache       ~ 32-64 KiB per core       a few cycles
   L2 cache            ~ 256 KiB - 2 MiB per core ~ 10-15 cycles
   L3 cache            ~ several MiB, shared      ~ 30-70 cycles
   DRAM                GiBs                       ~ hundreds of cycles
```

These are rough, typical figures; yours will differ. Find your sizes with `lscpu` or `getconf -a | grep CACHE` on Linux, or `sysctl hw` on macOS. The book *Algorithms for Modern Hardware* and Drepper's *What Every Programmer Should Know About Memory* show how to measure the latencies yourself with a pointer-chasing benchmark. Do that in your first week; it turns these abstract numbers into your numbers.

### Cache lines: memory moves in blocks

Caches do not fetch single floats. They fetch fixed-size **cache lines**, 64 bytes on most x86 processors (some Arm chips, including Apple's M-series, report 128). A 64-byte line holds 16 floats. When you read `a[0]`, the hardware brings in `a[0]` to `a[15]` together.

Now the experiment makes sense:

```
row order:     a[0] a[1] a[2] ... a[15] | a[16] ...      one miss per 16 floats
column order:  a[0] a[4096] a[8192] ...                  one miss per float
```

Walking along a row uses all 16 floats of every line it fetches. Walking down a column uses one float per line and throws the other 15 away, because by the time you come back for `a[1]` the line has been evicted. That is up to 16 times more memory traffic for the same work.

This idea, **spatial locality**, has a partner. **Temporal locality** means reusing data while it is still in cache. A kernel that touches a block of data, does all its work on it, and moves on, exploits temporal locality. Matrix multiplication (Chapter 7) is entirely about this.

### Prefetching and why streaming is fast

The hardware also watches your access pattern. When it sees you walking forward through memory in a steady stride, a **prefetcher** fetches lines before you ask for them. That is why a simple loop over a large array can run close to the full memory bandwidth even though each individual DRAM access is slow: many requests are in flight at once. Random access defeats the prefetcher; sequential access feeds it.

### Bandwidth versus latency

Two different limits hide in "memory is slow":

- **Latency** is how long one request takes. It hurts when each access depends on the previous one, as in following a linked list.
- **Bandwidth** is how many bytes per second the memory system can deliver when you keep many requests in flight. It limits streaming kernels like sum, softmax and copying.

A worked example. Dual-channel DDR4-3200 has a theoretical bandwidth of 2 channels times 8 bytes times 3200 million transfers per second, which is 51.2 GB/s. Real measured bandwidth is lower, often 70 to 90 percent of that. Summing an array of one billion floats reads 4 GB, so it cannot take less than about 4 / 51.2, roughly 0.08 seconds, however clever the code. Notice that the arithmetic, one billion additions, does not appear in that bound at all. That kernel is **memory-bound**. You will make this reasoning precise with the roofline in Chapter 10.

### What this means for the project

- Lay data out so that inner loops walk through memory with stride one.
- Reuse data while it is in cache: block your loops so the working set fits.
- Know which level of the hierarchy each benchmark size lives in. A sum over 16 KiB measures L1; a sum over 1 GiB measures DRAM. Always benchmark across sizes and plot the curve; the steps in it are your cache sizes.

The same picture returns in February, when the storage engine's buffer pool caches disk pages in memory, and in March, when GPU kernels stage data through shared memory exactly as CPU kernels stage it through L1.

### Check your understanding

1. A struct holds `{float x, y, z, mass; int id; char name[44];}` and a loop reads only `x` from a million of them. Estimate how much of each fetched cache line is wasted, and suggest a better layout.
2. Your sum benchmark shows 60 GB/s at 100 KiB and 20 GB/s at 1 GiB. What are you seeing?
3. Why can a sequential sum approach memory bandwidth when one DRAM access takes about 100 ns?
4. Explain the difference between latency-bound and bandwidth-bound with one example of each.

## Chapter 3. How fast could this processor possibly go, and how do I know my timing is real?

Before you optimise anything you need two numbers: how many floating-point operations per second the machine can do at most, and how many bytes per second it can move. Without them, "my GEMM runs at 90 GFLOP/s" means nothing. With them, it means "at 45 percent of peak", which tells you how much room is left.

### Computing peak FLOP/s on paper

Peak floating-point throughput per core is:

```
peak = (vector width in floats) x (2 for FMA) x (FMA units per core) x (clock in GHz)
```

An **FMA**, fused multiply-add, computes `a * b + c` in one instruction and counts as two floating-point operations. On x86 cores with AVX2, a vector register holds 8 floats. Many Intel cores since Haswell and AMD cores since Zen 2 can issue two 256-bit FMAs per cycle. That gives 8 x 2 x 2 = 32 single-precision FLOP per cycle per core.

A worked example for a hypothetical 4-core laptop at a sustained 3.0 GHz: 32 x 3.0 = 96 GFLOP/s per core, and 384 GFLOP/s across four cores. Check your own core's FMA units and widths in Agner Fog's tables, the Intel optimisation manual or the vendor's documentation, because they differ between generations and between performance and efficiency cores.

### Measuring peak instead of trusting it

The clock speed on the box is not the clock speed under load. Laptops boost briefly and then slow down when they heat up, and all-core speeds are lower than single-core ones. So measure. Write a tiny kernel that runs many independent FMAs on registers only, with no memory traffic:

```cpp
__m256 a0 = ..., a1 = ..., /* ... */ a9 = ...;
const __m256 b = _mm256_set1_ps(1.0000001f), c = _mm256_set1_ps(1e-7f);
for (long i = 0; i < iters; ++i) {
    a0 = _mm256_fmadd_ps(a0, b, c);  a1 = _mm256_fmadd_ps(a1, b, c);
    /* ... ten independent chains ... */
}
```

`__m256` is the C++ type for one 256-bit `ymm` register holding 8 floats, and `_mm256_fmadd_ps(a, b, c)` computes `a * b + c` on all 8 lanes with one FMA instruction; Chapter 4 introduces these **intrinsics** properly. Ten chains, not one, for a reason you will meet in Chapter 4. Divide the operations done by the time taken. That is your measured single-core peak. Run it on every core at once for the all-core peak.

Measure bandwidth the same way: a STREAM-style loop that reads one large array (many times bigger than L3) and, separately, one that reads and writes. Run it with one thread and with all threads. A single core usually cannot saturate DRAM on its own, so the two numbers differ; record both.

### Timing that you can trust

A single timing is an anecdote. Good benchmarks follow a few rules:

- **Warm up.** The first run pays for page faults, cold caches and frequency ramp-up. Throw it away.
- **Repeat and report the median and spread.** Use the median of at least 10 runs, and show the minimum and maximum or the interquartile range. A change smaller than the spread is not a result.
- **Use a steady clock.** `std::chrono::steady_clock` for your own timers; Google Benchmark does this for you.
- **Stop the compiler from deleting your work.** If a result is never used, the optimiser may remove the whole computation. Google Benchmark provides `benchmark::DoNotOptimize(result)` and `benchmark::ClobberMemory()` for this.
- **Control the machine.** Plug in the laptop, close the browser, pin threads to cores (`taskset` on Linux), and record whether turbo is on. On Linux, the CPU frequency governor and turbo settings live under `/sys/devices/system/cpu`. Write the CPU model, core count, compiler version and flags next to every table.

A Google Benchmark case looks like this:

```cpp
static void BM_sum(benchmark::State& state) {
    Buffer x(state.range(0)); fill_random(x);
    for (auto _ : state) {
        float s = simd::sum(x.span());
        benchmark::DoNotOptimize(s);
    }
    state.SetBytesProcessed(state.iterations() * state.range(0) * sizeof(float));
}
BENCHMARK(BM_sum)->RangeMultiplier(4)->Range(1 << 10, 1 << 28);
```

### Counting what the hardware did

Time tells you how long; hardware performance counters tell you why. On Linux, `perf stat` reports cycles, instructions and cache events for any program:

```
perf stat -e cycles,instructions,cache-references,cache-misses ./bench --benchmark_filter=gemm
```

**Instructions per cycle (IPC)** is a quick health check: a kernel at 0.5 IPC is stalling, often on memory; one near 3 or 4 is keeping the core busy. Event names and availability vary by processor, so run `perf list` to see yours. On macOS there is no `perf`; Instruments offers some counters, but this project is easier on Linux or WSL2.

### Check your understanding

1. Your CPU has 6 performance cores, AVX2, two FMA units each, and sustains 3.5 GHz on all cores. What is its theoretical single-precision peak?
2. Why does the peak benchmark use ten independent FMA chains rather than one long chain?
3. A change speeds your kernel from 10.0 ms to 9.6 ms, but repeated runs range from 9.3 to 10.4 ms. What do you conclude, and what would you do next?
4. Why must the bandwidth benchmark use arrays much larger than the last-level cache?

## Chapter 4. Why does adding eight numbers at once need eight accumulators?

SIMD means "single instruction, multiple data": one instruction operates on a whole vector of values. With AVX2, a 256-bit `ymm` register holds 8 floats, and one `vaddps` adds 8 pairs at once. With Arm NEON, a 128-bit register holds 4 floats. If your kernel uses scalar instructions, you are leaving most of the hardware idle.

### The vector sum

Here is a sum written with AVX2 intrinsics. Intrinsics are C functions that map almost one to one onto vector instructions; the Intel Intrinsics Guide lists them all.

```cpp
#include <immintrin.h>

float sum_avx2(const float* x, std::size_t n) {
    __m256 acc = _mm256_setzero_ps();
    std::size_t i = 0;
    for (; i + 8 <= n; i += 8)
        acc = _mm256_add_ps(acc, _mm256_loadu_ps(x + i));
    float lanes[8]; _mm256_storeu_ps(lanes, acc);
    float s = lanes[0] + lanes[1] + lanes[2] + lanes[3]
            + lanes[4] + lanes[5] + lanes[6] + lanes[7];
    for (; i < n; ++i) s += x[i];      // the tail
    return s;
}
```

Three details are worth naming. `_mm256_loadu_ps` loads 8 floats from any address; `_mm256_load_ps` requires 32-byte alignment and faults otherwise, which is one reason for the aligned buffer of Chapter 1. The final step, adding the 8 lanes together, is a **horizontal reduction**, done once at the end. And the **tail** loop handles the last `n % 8` elements; forgetting it is the most common SIMD bug, which is why your tests must use sizes like 1, 7, 9 and 1001.

### Why one accumulator is not enough

Run that code on data already in L1 and it is faster than scalar code, but nowhere near what the core can do: with two vector adders it could finish two vector adds, 16 float additions, every cycle. With one accumulator it manages one vector add (8 additions) every 3 or 4 cycles. The reason is **latency versus throughput**.

A vector add on recent x86 cores takes about 3 to 4 cycles to produce its result (its latency), but the core can start one or two new adds every cycle (its throughput). In the loop above, every add needs the previous value of `acc`. So each add waits for the one before:

```
cycle:  1    2    3    4    5    6    7    8    9
acc:   [add.............]  [add.............]  [add...
```

The core could have started several adds in that time, but there was nothing independent to start. The fix is to keep several independent accumulators and combine them at the end:

```
acc0 += x[i..i+7]      acc1 += x[i+8..i+15]
acc2 += x[i+16..i+23]  acc3 += x[i+24..i+31]   ...
```

How many? Roughly latency times throughput. With a 4-cycle latency and 2 adds per cycle you need about 8 chains in flight. This is the same reason the peak benchmark in Chapter 3 used ten independent FMA chains. Look up your core's numbers in Agner Fog's instruction tables or uops.info, then confirm by measuring 1, 2, 4, 8 and 12 accumulators and plotting the result. That plot is one of the best teaching artefacts of the month.

### Why the compiler did not do it for you

Compilers can **auto-vectorise** simple loops. But floating-point addition is not associative: `(a + b) + c` can differ from `a + (b + c)` in the last bits. (Chapter 1 showed an example where the order changes the answer from 1 to 0.) Splitting a sum into 8 or 64 partial sums changes the order of additions, so the compiler will not do it unless you allow it. With GCC 13 and no extra flags, a plain sum loop is "vectorised" only in name: it loads 8 floats at a time, then adds them one by one in the original order with scalar `vaddss`. `-ffast-math` allows the reordering but also assumes there are no NaNs or infinities, among other things. The narrower `-fassociative-math` alone is ignored, with the warning "'-fassociative-math' disabled; other options take precedence", unless you also pass `-fno-signed-zeros -fno-trapping-math`; with all three, GCC uses packed `vaddps`. Check the assembly or `-fopt-info-vec` rather than trusting a flag; Clang has its own rules. Writing the intrinsics yourself makes the reordering explicit and local.

This also means your vectorised sum will not match a scalar sum bit for bit. That is expected. Your tests compare against a reference computed in `double` and allow a relative tolerance. For a sum of `n` floats, error can grow with `n`, so pick a tolerance with a reason and write the reason in the test.

### Dot products, max and memory

A dot product uses FMA: `acc = _mm256_fmadd_ps(a, b, acc)`. A max uses `_mm256_max_ps`. Both need multiple accumulators for the same reason.

Now combine this chapter with Chapter 2. A dot product reads 8 bytes per FMA (two floats) and does 2 FLOP. Once the arrays are larger than the caches, the memory system, not the FMA units, sets the speed. Multiple accumulators help hugely for data in L1 and barely at all for data in DRAM. Your benchmark across sizes will show exactly that, and Chapter 10 will explain it with one line on a chart.

### Portability

AVX2 intrinsics compile only for x86. If you work on an Apple Silicon Mac, write the same kernels with NEON intrinsics (`float32x4_t`, `vaddq_f32`, `vfmaq_f32`), or use a portable library such as Google's Highway. Keep the reference kernels and tests shared, so every backend is checked the same way.

### Check your understanding

1. Your sum runs at the same speed with 4 and 8 accumulators for a 1 GiB array but is twice as fast with 8 for a 16 KiB array. Explain both observations.
2. Why must a SIMD test include `n = 7` and `n = 9`?
3. Why is the vectorised sum allowed to differ from the scalar sum, and how should the test decide whether it is correct?
4. What does the compiler need to be told before it will vectorise a float reduction, and why?

## Chapter 5. Why does softmax subtract the maximum, and how many times must it read the data?

Softmax turns a row of scores into probabilities:

```
softmax(x)_i = exp(x_i) / sum_j exp(x_j)
```

It sits at the end of every classifier and in the middle of every attention layer, so you will meet it again in March, July and August. Implementing it well teaches three things at once: numerical stability, vectorising a function the hardware does not provide, and counting passes over memory.

### Overflow, and the trick that fixes it

A float can hold values up to about 3.4 x 10^38. `exp(89)` is already larger than that, so a score of 100 overflows to infinity, and the division then gives `inf / inf`, which is NaN. Scores like that are common in practice.

The fix uses a simple identity. For any constant `m`:

```
exp(x_i) / sum_j exp(x_j) = exp(x_i - m) / sum_j exp(x_j - m)
```

Choose `m = max(x)`. Every shifted value is at most 0, so every `exp` is between 0 and 1, and the largest one is exactly 1, so the sum is at least 1. No overflow, and no division by zero. Worked example: for `x = [1000, 1001, 1002]`, subtract 1002 to get `[-2, -1, 0]`, whose exponentials are about `[0.135, 0.368, 1.0]`, summing to about 1.503, so the result is about `[0.090, 0.245, 0.665]`. The naive formula would have returned NaN.

### The three-pass algorithm

```
pass 1:  m = max over the row
pass 2:  y_i = exp(x_i - m);  s += y_i      (write y, accumulate s)
pass 3:  y_i = y_i / s                       (multiply by 1/s)
```

Each pass is a vectorised loop of the kind you wrote in Chapter 4, with multiple accumulators for the max and the sum.

### Vectorising exp

AVX2 has no exponential instruction, and `std::exp` is scalar. (`_mm256_exp_ps` appears in Intel's documentation, but it belongs to Intel's SVML library, not to the instruction set, so GCC and Clang do not generally provide it.) You have three honest options: write your own, use a library such as SLEEF or Highway that provides vector math, or call `std::exp` in a scalar loop and accept the cost. Writing your own is the most instructive:

```
exp(x) = 2^(x * log2(e))
let t = x * log2(e);  n = round(t);  f = t - n,  so f is in [-0.5, 0.5]
exp(x) = 2^n * 2^f
```

`2^n` is built directly from the float layout of Chapter 1: compute the integer `n + 127`, shift it left by 23 bits so it lands in the exponent field (bits 30 to 23), leave the fraction zero, and reinterpret those 32 bits as a float (`_mm256_slli_epi32` then `_mm256_castsi256_ps` in AVX2). `2^f` on that small interval is well approximated by a short polynomial, evaluated with FMAs. Clamp very negative inputs so that `n` does not underflow the exponent field. Then test it: compare against `std::exp` in double precision across a dense sweep of inputs, and record the maximum relative error. Your softmax tolerance follows from that number.

### Counting passes over memory

Suppose the row is a single huge array of N floats in DRAM. The three-pass version reads x in pass 1, reads x and writes y in pass 2, and reads and writes y in pass 3. That is five arrays' worth of traffic, 20N bytes, for very little arithmetic. The kernel is memory-bound, so the number of passes is the speed.

Two improvements follow:

- **Fuse passes.** Pass 3 can be folded into whoever consumes the output, or the row can be processed in chunks that stay in L1 or L2 between passes.
- **Online softmax.** Milakov and Gimelshein (2018) showed that the max and the sum can be computed in one pass. Keep a running max `m` and a running sum `s`. When a new value raises the max from `m` to `m'`, rescale the sum: `s = s * exp(m - m') + exp(x - m')`. Then a second pass writes the outputs. Two passes instead of three.

In practice, softmax in models runs over many rows of moderate length, for example 4,096 scores per row. One row is 16 KiB and fits in L1 or L2, so passes over the same row are cheap, and the real work is spreading rows across threads (Chapter 6). Benchmark both regimes, long single rows and many short rows, and explain the difference.

Online softmax is worth understanding deeply now. It is the core idea behind FlashAttention, which you will write as a GPU kernel in March: attention computed tile by tile without ever storing the full score matrix.

### Check your understanding

1. Why is subtracting the maximum mathematically harmless and numerically essential?
2. Count the bytes moved by the three-pass and the two-pass algorithms for N floats. If measured bandwidth is 40 GB/s, what is the lower bound on time for each when N is 100 million?
3. In online softmax, why must the running sum be multiplied by `exp(m - m')` when the maximum increases?
4. How would you decide the tolerance for comparing your softmax with a double-precision reference?

## Chapter 6. If I have eight cores, why is my code not eight times faster?

Vectors make one core do more per cycle. Threads put more cores to work. Each thread is an independent stream of instructions that the operating system schedules onto a core, and all threads in a process share the same memory. That sharing is both the power and the danger.

### Splitting the work

The simplest parallel pattern, and the one you need this month, is **data parallelism**: split the input into chunks, give each thread one chunk, and combine the partial results.

```cpp
float parallel_sum(std::span<const float> x, ThreadPool& pool) {
    int T = pool.size();
    std::vector<float> partial(T);
    pool.run([&](int t) {
        std::size_t lo = x.size() * t / T, hi = x.size() * (t + 1) / T;
        partial[t] = sum_avx2(x.data() + lo, hi - lo);
    });
    return std::accumulate(partial.begin(), partial.end(), 0.0f);
}
```

The argument to `pool.run` is a lambda (Chapter 1). `[&]` lets it use `x`, `T` and `partial` from the surrounding function by reference, which is safe here because `run` does not return until every thread has finished with them. Each thread calls the lambda with its own index `t`, computes its range `lo` to `hi`, and writes only `partial[t]`.

### Building the thread pool

The **thread pool** creates its threads once and reuses them. Creating an operating-system thread costs on the order of microseconds, so a kernel that spawns threads on every call will be slow for small inputs. `pool.run` hands the same function to every worker with its index and waits until all are done.

The workers spend most of their time asleep, waiting for a job. Two tools make that possible:

- A **mutex** (`std::mutex`, "mutual exclusion") is a lock. Only one thread can hold it at a time; others that try to lock it wait. Every variable the threads share (the job, the counters) is read and written only while holding it.
- A **condition variable** (`std::condition_variable`) lets a thread sleep until another thread tells it something has changed. `cv.wait(lock, condition)` checks the condition; if it is false, it releases the mutex and sleeps, and when woken it takes the mutex back and checks again. `cv.notify_all()` wakes the sleepers. The condition is checked in a loop because threads can wake up without a notify (a "spurious wake-up"), and because another thread may have changed things first.

Here is a small pool built from those pieces. It compiles as shown (with `<condition_variable>`, `<functional>`, `<mutex>`, `<thread>` and `<vector>`) and runs clean under ThreadSanitizer:

```cpp
class ThreadPool {
public:
    explicit ThreadPool(int n) {
        for (int t = 0; t < n; ++t)
            workers_.emplace_back([this, t] { worker_loop(t); });
    }
    ~ThreadPool() {
        { std::lock_guard lock(m_); stop_ = true; }
        wake_.notify_all();
        for (auto& w : workers_) w.join();     // wait for each thread to exit
    }
    int size() const { return static_cast<int>(workers_.size()); }

    void run(std::function<void(int)> job) {   // call job(t) on every worker
        std::unique_lock lock(m_);
        job_ = std::move(job);
        remaining_ = size();
        ++generation_;                         // "there is a new job"
        wake_.notify_all();
        done_.wait(lock, [this] { return remaining_ == 0; });
    }

private:
    void worker_loop(int t) {
        long seen = 0;
        for (;;) {
            std::unique_lock lock(m_);
            wake_.wait(lock, [&] { return stop_ || generation_ != seen; });
            if (stop_) return;
            seen = generation_;
            auto job = job_;                   // copy while holding the lock
            lock.unlock();
            job(t);                            // do the work without the lock
            lock.lock();
            if (--remaining_ == 0) done_.notify_one();
        }
    }
    std::vector<std::thread> workers_;
    std::mutex m_;
    std::condition_variable wake_, done_;
    std::function<void(int)> job_;
    long generation_ = 0;
    int remaining_ = 0;
    bool stop_ = false;
};
```

Every shared variable is touched only with `m_` held. A worker sleeps until the generation number changes, runs the job without the lock (so workers really run in parallel), then decrements `remaining_`; the last one wakes the caller. `std::function<void(int)>` can hold any callable taking an `int`, including your lambda. The pool is simple rather than fast: wake-ups cost microseconds, one reason small inputs need the threshold below.

### Amdahl's law

If a fraction `p` of the work can run in parallel and the rest cannot, the best speed-up on `n` cores is:

```
speedup(n) = 1 / ((1 - p) + p / n)
```

With p = 0.95 and n = 8, that is 1 / (0.05 + 0.119), about 5.9, not 8. The serial part, here the final combine and the pool's start and stop overhead, dominates as `n` grows. For small inputs the overhead can exceed the work itself, so every kernel needs a threshold below which it runs single-threaded. Find it by measuring.

### Shared bandwidth

The bigger limit for streaming kernels is memory. All cores share the same DRAM channels. If one core already pulls 60 percent of the available bandwidth, two cores can at most reach 100 percent, and eight cores add nothing more. Plot speed-up against thread count for a sum over a large array: it rises quickly and then goes flat. That flat line is your measured all-core bandwidth from Chapter 3, and it is the correct, expected result, not a bug. GEMM, which reuses data from cache, scales much further.

### False sharing

Here is a bug that makes parallel code slower than serial code. Suppose each thread accumulates into its own slot `partial[t]` inside the loop, rather than in a local variable. The slots are four bytes apart, so several sit on the same 64-byte cache line. Caches keep copies coherent: when one core writes to a line, other cores' copies of that line are invalidated, and the line bounces between cores on every write. The threads never touch the same float, but they fight over the same line. This is **false sharing**.

The fixes: accumulate in a local variable and write once at the end (as the code above does), or pad each slot to its own cache line with `alignas(64)`. Fabian Giesen's cache coherency primer explains the protocol behind this.

### Data races and how to find them

If two threads access the same memory, at least one of them writes, and nothing orders the accesses, the result is a **data race**, which is undefined behaviour in C++. The kernels here avoid races by design: each thread writes only its own output range, and the pool's mutex orders everything else. Make that a rule and check it with ThreadSanitizer in your test build.

### Atomics and memory ordering

Sometimes threads share one variable without a mutex: a counter, or a "data is ready" flag. A plain variable cannot do this:

```cpp
bool ready = false;                 // plain bool, shared by two threads
void wait_for_data() { while (!ready) {} }   // spin until another thread sets it
```

Since a plain `bool` cannot change under a thread without a race, the compiler may assume it never changes in the loop. GCC 13 at `-O2` compiles `wait_for_data` to a bare `ret`. ThreadSanitizer would report the race.

The fix is `std::atomic<T>` (from `<atomic>`). An atomic operation is **indivisible**: no thread sees half a write, and two `fetch_add`s never lose an update. Each operation also takes a **memory order**, saying what other memory it makes visible. This matters because the compiler and processor reorder ordinary loads and stores whenever a single thread cannot tell; another thread can. The three orders you need:

- **`memory_order_relaxed`**: atomicity only, no ordering of other memory. Right for counters you only read at the end: `hits.fetch_add(1, std::memory_order_relaxed)`.
- **release and acquire**, used as a pair to publish data. Everything a thread wrote before a **release** store becomes visible to a thread whose **acquire** load reads that stored value.
- **`memory_order_seq_cst`**, the default when you write `ready.store(true)` or `counter++`. All seq_cst operations appear in one global order that every thread agrees on. It is the easiest to reason about and can cost more: on x86, GCC compiles a seq_cst store to an `xchg` instruction but a release store to a plain `mov`. When unsure, use the default and measure before weakening it.

Here is release and acquire publishing data from one thread to another:

```cpp
int payload = 0;                    // ordinary data
std::atomic<bool> ready{false};

// producer thread
payload = 42;
ready.store(true, std::memory_order_release);   // publish

// consumer thread
while (!ready.load(std::memory_order_acquire)) {}  // wait for the publish
std::printf("%d\n", payload);                      // guaranteed to print 42
```

Without release and acquire, the consumer could see `ready == true` and still read the old `payload`, because nothing forbade the two writes from becoming visible in the other order.

x86 keeps most loads and stores in order (only a later load may pass an earlier store), so a missing acquire or release often goes unnoticed there and breaks on Arm, which reorders far more. Trust ThreadSanitizer and the memory model, not "it worked on my laptop". A mutex is built from the same pieces: locking is an acquire and unlocking a release, which is why the pool can hand `partial[t]` back safely.

Two uses this month: a **dynamic schedule**, where threads take the next chunk with `next.fetch_add(chunk)` on a shared `std::atomic<std::size_t>`, and **statistics counters**. Remember false sharing: count locally and add to the atomic once at the end, not on every iteration. Keep to these simple patterns; lock-free data structures are hard to get right and not needed here. *C++ Concurrency in Action* covers the memory model in depth.

### Pinning and where threads run

By default the operating system may move threads between cores, and on hybrid chips it may put a thread on a slower efficiency core. For benchmarks, pin threads (`taskset`, or `pthread_setaffinity_np` on Linux) and report how many and which cores you used. Hyper-threads share one core's vector units, so for GEMM they rarely help; measure with and without them.

### Check your understanding

1. With p = 0.99, what is the best speed-up on 16 cores? On 64?
2. Your parallel sum over 2 GiB runs 3 times faster on 2 threads than on 1, which is better than linear. What might the single-thread version have been missing?
3. Explain false sharing to someone who has never heard of cache lines.
4. Why should a thread pool be created once rather than per call, and how would you choose the single-thread threshold?
5. Why does `cv.wait` take a condition and check it in a loop, instead of just sleeping until notified?
6. In the release and acquire example, what could the consumer print if both operations were `memory_order_relaxed`, and why might you not see the bug on x86?

## Chapter 7. Why is the textbook triple loop for matrix multiplication so slow?

GEMM, general matrix multiplication, computes `C = alpha * A * B + beta * C`. With A of size M x K and B of size K x N, it performs M x N x K multiply-adds, which is 2MNK floating-point operations. For M = N = K = 2048 that is about 17.2 billion FLOP. It is the most important kernel in computing: neural network layers, attention and, after im2col (Chapter 9), convolutions all become GEMMs. It is also the best teacher, because the gap between the obvious code and the best code is enormous and every step across that gap has a clear reason.

### The naive loop and its memory traffic

```cpp
for (int i = 0; i < M; ++i)
  for (int j = 0; j < N; ++j) {
    float acc = 0;
    for (int k = 0; k < K; ++k) acc += A[i*K + k] * B[k*N + j];
    C[i*N + j] += acc;
  }
```

The inner loop walks along a row of A (stride 1, good) and down a column of B (stride N, the bad case from Chapter 2). Every step of `k` touches a new cache line of B. For a 2048-wide matrix, a column of B spans 2048 different lines, 128 KiB of cache lines to use 8 KiB of data, and by the time the loop moves to the next `j`, those lines are gone.

### The first free win: loop order

Swap the two inner loops so the innermost loop runs over `j`:

```cpp
for (int i = 0; i < M; ++i)
  for (int k = 0; k < K; ++k) {
    float a = A[i*K + k];
    for (int j = 0; j < N; ++j) C[i*N + j] += a * B[k*N + j];
  }
```

Now the inner loop walks along a row of B and a row of C, both stride 1, and the compiler can vectorise it. The arithmetic is identical; only the order changed. Measure it. This one change typically gives a large speed-up, and it is the first row of your **GEMM ladder**, the table that records each optimisation and its GFLOP/s.

### Why reordering is not enough: reuse

Compare work with data. GEMM touches 3 matrices of about n² floats each but does 2n³ FLOP. In principle each float loaded from memory could be used n times. That ratio, work per byte, is called **arithmetic intensity**, and for GEMM the ideal is roughly:

```
2n³ FLOP / (3 x 4n² bytes) = n / 6 FLOP per byte
```

For n = 2048 that is over 300 FLOP per byte, far above what any memory system needs to keep the FMA units busy. GEMM is therefore compute-bound in principle. But the loop above does not achieve that reuse. Its inner loop does one FMA per element of B and C it loads and stores, so it runs at the speed of the caches, not the FMA units. Reaching the theoretical intensity requires keeping data close to the core and reusing it many times before it is evicted.

### Blocking (tiling)

The idea is to work on small blocks that fit in cache:

```
for each block of rows  i0 .. i0+mb
  for each block of k   k0 .. k0+kb
    for each block of cols j0 .. j0+nb
      multiply the mb x kb block of A by the kb x nb block of B
      and add into the mb x nb block of C
```

```
        B
     +--+--+--+
     |  |##|  |   kb x nb block of B
     +--+--+--+
A            C
+--+--+   +--+--+--+
|##|  |   |  |##|  |  mb x nb block of C
+--+--+   +--+--+--+
mb x kb
```

If the three blocks fit in L2, each element loaded from memory is used many times while it is still in cache. Choose block sizes from your cache sizes, then tune by measuring. This is the second row of the ladder.

### What is still missing

Blocked code still has two problems. First, a block of B is not contiguous in memory: its rows are N floats apart, so loading it touches many lines and can conflict in the cache. Second, the innermost loop still keeps C in memory, loading and storing it on every step, instead of in registers. Chapter 8 fixes both, with packing and a register microkernel. Together they are what separates 10 percent of peak from 80 percent.

Do not skip the intermediate rows. A ladder with five measured steps and a sentence of explanation each is worth more in an interview than a single fast number.

### Check your understanding

1. How many FLOP does a GEMM with M = 512, N = 1024, K = 256 perform? If it takes 2 ms, what is its GFLOP/s?
2. Why does swapping the `j` and `k` loops change speed without changing the arithmetic?
3. Calculate the ideal arithmetic intensity for n = 64 and n = 4096. What does this suggest about small matrices?
4. Three square blocks of floats must fit in a 1 MiB L2 cache together. What is the largest block side, and why might you choose a smaller one?

## Chapter 8. How do OpenBLAS and BLIS get close to peak?

The answer, described by Goto and van de Geijn in *Anatomy of High-Performance Matrix Multiplication* and built into BLIS and OpenBLAS, has two parts: a tiny **microkernel** that keeps a block of C in registers, and **packing**, which copies blocks of A and B into contiguous buffers ordered exactly as the microkernel reads them.

### The microkernel: a 6 x 16 block of C in registers

An x86 core with AVX2 has 16 `ymm` registers of 8 floats each. The microkernel holds a 6 x 16 block of C in 12 of them (6 rows x 2 registers per row). For each step `p` along K it:

```
load   b0 = B[p][0..7],  b1 = B[p][8..15]          2 vector loads
for r in 0..5:
    a = broadcast A[r][p]                           1 broadcast
    c[r][0] += a * b0;  c[r][1] += a * b1           2 FMAs
```

That is 12 FMAs (192 FLOP) for 2 loads and 6 broadcasts. Registers used: 12 accumulators, 2 for B, 1 for the broadcast, 15 of 16. The 12 independent accumulator chains also cover the FMA latency from Chapter 4: with about 4 to 5 cycles of latency and 2 FMAs per cycle, you need 8 to 10 chains, and you have 12. Only after all K steps are the 12 registers added into C in memory, once.

This is exactly the 6 x 16 shape BLIS uses for single precision on Haswell-class cores. Other machines want other shapes: with NEON's 32 registers of 4 floats, a different mr x nr fits. Derive yours from register count, vector width and FMA latency, then measure.

### Packing: make memory look the way the kernel wants

The microkernel reads a sliver of A as 6 values per step and a sliver of B as 16 values per step. In the original matrices those values are scattered. Packing copies them once into contiguous buffers:

```
packed A:  for each 6-row sliver:   A[0][p] A[1][p] ... A[5][p], then p+1 ...
packed B:  for each 16-col sliver:  B[p][0] ... B[p][15], then p+1 ...
```

Now every load in the microkernel is sequential, the prefetcher is happy, and there are no cache conflicts from large strides. The copy costs O(n²) work and is reused across O(n) microkernel calls, so it pays for itself for all but tiny matrices. Packing is also where edge cases become easy: pad partial slivers with zeros, so the microkernel always sees full 6 x 16 tiles, and only the final write to C needs care.

### Five loops around the microkernel

BLIS organises the whole computation as five loops, each sized for one level of the memory hierarchy:

```
for jc in steps of nc:            B panel   kc x nc   -> lives in L3
  for pc in steps of kc:          pack B panel
    for ic in steps of mc:        A block   mc x kc   -> lives in L2, pack it
      for jr in steps of nr=16:   B sliver  kc x 16   -> lives in L1
        for ir in steps of mr=6:  microkernel: 6 x 16 block of C, k from 0 to kc
```

A worked example of sizing, for illustration only: with kc = 256, one packed B sliver is 256 x 16 x 4 bytes = 16 KiB, which fits in a 32 KiB L1 next to the A sliver. An A block with mc = 72 is 72 x 256 x 4 = 72 KiB, comfortably inside a typical L2. Start from such estimates for your caches, then sweep kc, mc and nc and keep what measures best.

### Threads for GEMM

Parallelise one of the outer loops, typically `ic` (different threads take different blocks of rows of C) or `jc`. Each thread writes a disjoint region of C, so no locks are needed. Each thread needs its own packed A buffer; the packed B panel can be shared if threads pack it cooperatively and then wait at a barrier. Measure scaling: unlike the sum in Chapter 6, a well-blocked GEMM should scale close to linearly until frequency drops under all-core load.

### Comparing with OpenBLAS fairly

Call `cblas_sgemm` with identical sizes, layout and alpha and beta. Set `OPENBLAS_NUM_THREADS=1` for the single-threaded comparison and the same thread count as yours for the threaded one. Use the same inputs and verify that both outputs agree within tolerance. Report GFLOP/s, percentage of your measured peak, and percentage of OpenBLAS. Reaching 70 percent of OpenBLAS single-threaded at 2048 is a strong result for a first month; OpenBLAS has years of per-architecture tuning, including hand-written assembly kernels.

### Check your understanding

1. Count the registers used by a 6 x 16 microkernel. Why would 8 x 16 fail with 16 AVX2 registers?
2. Why does packing pay for itself even though it copies the data?
3. Using your own cache sizes, propose kc and mc, and explain each choice.
4. Your GEMM equals OpenBLAS at 256 x 256 but reaches only half its speed at 4096. Which loops and block sizes would you investigate first?

## Chapter 9. How can a convolution become a matrix multiplication?

A 2D convolution slides a small filter over an image. With C input channels, an H x W image, F filters of size C x k x k, padding p and stride s, each output is a dot product of length C x k x k, and the output size is:

```
H_out = (H + 2p - k) / s + 1      (and the same for W)
```

For H = W = 56, k = 3, p = 1, s = 1, the output is also 56 x 56.

### im2col: copy, then reuse GEMM

The im2col method copies every k x k x C input patch into one column of a matrix:

```
patch matrix:  (C*k*k) rows  x  (H_out*W_out) columns
filters:       F rows        x  (C*k*k) columns
output = filters x patches   ->  F x (H_out*W_out)
```

Now the convolution is a single GEMM, and all the work of Chapters 7 and 8 applies. The cost is memory: each input value is copied up to k x k times, nine times for 3 x 3, which takes space and bandwidth.

### Direct convolution

A direct kernel loops over output positions and filter taps without building the patch matrix. To be fast it needs the same ideas as GEMM: vectorise across output channels or output columns, keep a block of outputs in registers, and choose a data layout that makes the inner loop stride 1. Many libraries, oneDNN among them, use blocked channel layouts for exactly this reason, so that 8 or 16 channels sit next to each other in memory.

Implement both, check them against a naive seven-loop reference, and compare with oneDNN on the same shapes, thread count and layout. Report time and effective GFLOP/s, counting 2 x F x C x k x k x H_out x W_out FLOP. oneDNN ships a benchmarking tool, benchdnn, which helps you run it consistently.

### Check your understanding

1. How many FLOP does a 3 x 3 convolution with C = 64, F = 128, on a 56 x 56 image with padding 1 and stride 1, perform?
2. How much memory does its im2col patch matrix need in floats, compared with the input?
3. When would you expect direct convolution to beat im2col, and why?

## Chapter 10. Is my kernel slow, or is it as fast as this machine allows?

The **roofline model**, introduced by Williams, Waterman and Patterson in 2008, answers this with one chart. It needs two measured numbers from Chapter 3, peak compute P in GFLOP/s and bandwidth B in GB/s, and one number per kernel, its arithmetic intensity I in FLOP per byte moved from memory.

```
attainable GFLOP/s = min(P, I x B)
```

On a log-log plot this is a sloped line (memory-bound) meeting a flat line (compute-bound):

```
GFLOP/s
  P |                 ________________  compute roof
    |               /
    |             /    * GEMM
    |           /
    |         /  * softmax
    |       /  * dot
    +-----/-----+------------------------ FLOP/byte
              ridge = P / B
```

Using the hypothetical machine from Chapters 2 and 3, P = 384 GFLOP/s and B = 51.2 GB/s, the ridge point is 384 / 51.2 = 7.5 FLOP per byte. A dot product does 2 FLOP per 8 bytes, I = 0.25, so its ceiling is 0.25 x 51.2 = 12.8 GFLOP/s, about 3 percent of peak. That is not a failure; it is the roof. A large GEMM has intensity far above 7.5, so its ceiling is P itself.

### Using it in the project

- Measure P and B yourself, single-core and all-core, and draw both sets of roofs.
- For each kernel, compute I from the bytes it must move at minimum, and plot its measured GFLOP/s at a size larger than the caches.
- The distance from the roof is your remaining opportunity. A memory-bound kernel near its sloped roof is finished; make it move fewer bytes or stop. A compute-bound kernel far below the flat roof needs better vectorisation, more independent chains or better blocking.
- Add cache-level roofs (L1 and L2 bandwidth) if you can measure them. They explain why GEMM blocking works.

You will draw the same chart in March with Nsight Compute for GPU kernels, and in July to show why LLM decode is memory-bound.

### Check your understanding

1. Compute the ridge point for your own machine from your measurements.
2. A kernel with I = 2 runs at 60 GFLOP/s on a machine with B = 40 GB/s. What do you conclude?
3. Why does fusing two memory-bound kernels into one raise arithmetic intensity?

## Chapter 11. How would a senior engineer run this project?

The difference between a tutorial and engineering is not the code. It is the discipline around it.

**Write the design doc first.** One or two pages: the kernels and their signatures, the data layout (row-major, leading dimensions), the threading model, the test strategy, the baselines and the success criteria from the project's "done when" list. Writing it forces decisions you would otherwise make by accident.

**Correctness before speed.** Every optimised kernel has a slow, obvious reference twin. Randomised tests compare them on many shapes, including 1, 7, 17, 1000 and sizes one past each block size. A fast wrong kernel is worth nothing.

**Baselines on the same machine.** OpenBLAS and oneDNN run with your inputs, your thread count and your build. Never compare against numbers from a web page.

**Predict, then measure.** Before each step, write the expected GFLOP/s and why. Afterwards, explain any gap with evidence: perf counters, assembly, or a roofline point.

**Change one thing at a time,** commit it, and record the result in the ladder. If a change does not help, revert it and write down why you think it failed.

**Know the failure modes:** benchmarks the compiler deleted, turbo and heat, a baseline accidentally multithreaded, false sharing, misaligned loads that fault only in some builds, and tail bugs at awkward sizes.

**Weigh the trade-offs.** Intrinsics are fast but not portable; Highway or NEON ports cost time. Larger microkernels are faster but harder to keep correct at the edges. Decide, and record why.

**Write it up.** The report leads with the ladder and the roofline, then the design decisions, then what you would do next. This is the artefact an employer reads.

### Check your understanding

1. Write the three sentences of your design doc that define "done".
2. Name two ways a benchmark can lie, and the check that catches each.

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Chapters |
|---|---|---|
| C++ foundations and harness | 18 | 1, 2, 3, 11 |
| Vectorised reductions and softmax | 18 | 4, 5, 6 |
| Blocked and packed GEMM | 32 | 7, 8, 6 |
| Convolution | 14 | 9, 8 |
| Roofline and write-up | 18 | 10, 3, 11 |

Read Chapters 1 to 3 before writing any kernel. Re-read Chapter 10 halfway through GEMM, when you first wonder how much speed is left.

### Fitting the month

January has 31 days, about 4.4 weeks, and the project is 100 hours, so plan on about 23 hours a week. One plan that fits:

| Week | Hours | Work |
|---|---|---|
| 1 | 23 | C++ foundations and harness (18 h), then start reductions (5 h) |
| 2 | 23 | Finish reductions and softmax (13 h), start GEMM (10 h) |
| 3 | 22 | GEMM: blocking, packing, microkernel, threads |
| 4 | 23 | Convolution (14 h), start the roofline and write-up (9 h) |
| last 3 days | 9 | Finish the roofline, perf evidence and report |

If C++ itself takes longer than week 1 allows, take the hours from the convolution's direct kernel, not from correctness tests or measurement.

## Further reading

From the Library:

- learncpp.com, for the C++ basics in Chapter 1.
- *Algorithms for Modern Hardware*, for caches, SIMD and measurement.
- *What Every Programmer Should Know About Memory*, by Ulrich Drepper.
- *How To Optimize GEMM*, the FLAME group's step-by-step tutorial.
- *BLIS: BLAS-like Library Instantiation Software*, for the five-loop structure.
- *Roofline: An Insightful Visual Performance Model for Multicore Architectures*.
- *Programming Parallel Computers*, the Aalto course.
- *Performance Analysis and Tuning on Modern CPUs*, by Denis Bakhvalov.
- *Intel Intrinsics Guide* and *Google Benchmark User Guide*.
- *C++ Concurrency in Action* (2nd ed.), for threads in depth.

Official sources: Goto and van de Geijn, *Anatomy of High-Performance Matrix Multiplication* (ACM Transactions on Mathematical Software, 2008); Milakov and Gimelshein, *Online normalizer calculation for softmax* (2018); Agner Fog's instruction tables; the OpenBLAS and oneDNN documentation.
