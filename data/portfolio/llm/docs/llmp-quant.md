# quant: Quantization: int8, GPTQ and AWQ

**Goal.** Weight-only int8 and int4 quantization with group-wise scales, GPTQ and AWQ written yourself, and an int4 dequantize-and-matmul kernel (Triton first, CUDA later), compared against llama.cpp's GGUF formats.

**Why.** Quantization is the cheapest large speed-up in inference and decides what fits on a small GPU. Running a 3B or 4B model on a 4 GB laptop GPU is a memorable result.

**Scope.** MVP: group-wise int8 and int4, GPTQ, AWQ, a Triton int4 matmul and the comparison table. Stretch: the same kernel in CUDA. Out of scope: activation quantization and quantization-aware training.

**Architecture.** Weights are split into small groups that each get a scale and offset, so outliers only hurt their own group. GPTQ quantizes one column at a time and corrects the rest using second-order information from calibration data. AWQ scales up the channels that matter most before rounding. At run time the kernel loads packed 4-bit weights, dequantizes them in registers and multiplies.

**Stack.** PyTorch, Triton, CUDA, llama.cpp (baseline).

**Milestones.** Group-wise int8 and int4 (6 h) · GPTQ (8 h) · AWQ (6 h) · int4 matmul kernel (10 h) · Total 30 h.

**Done when.** Perplexity and tokens per second are reported for fp16, int8, GPTQ 4-bit and AWQ 4-bit on the same model. A 3B or 4B model runs fully on the 4 GB laptop GPU at a usable speed. Results are compared with llama.cpp's GGUF formats.

**Measure and report.** Perplexity on a fixed text set; decode tokens per second; model memory; the int4 kernel's speed against an fp16 matmul at decode shapes.

**Pitfalls.** Calibration data too small or too unlike the eval text. Packing and unpacking bugs that pass small tests. Perplexity measured with different context lengths across methods.

**References.** mit-6-5940, awq, paper-qlora, llama-cpp.

**Write-up.** The perplexity and speed table first, then the laptop result, and why weight-only quantization speeds up decode.
