# inference: an LLM inference engine in Rust and CUDA

**Project 7 of 12 · July 2027 · about 140 hours**

**Who this book is for.** You have finished the first half of the year. You wrote CPU kernels and a roofline model in January, a crash-safe storage engine in Rust in February, CUDA kernels for GEMM, fused attention and quantised GEMM in March, and a small deep-learning compiler in April. You know what a transformer block looks like on paper, even if you have never served one to real users. This book takes you from "I can run a model" to "I can explain why a serving engine is built the way it is, and prove it with numbers".

You will build an engine in Rust that loads open Llama and Qwen checkpoints, runs them on your own CUDA kernels, keeps the KV cache in pages and reuses pages for shared prompt prefixes, batches requests continuously, runs int4 and FP8 weights, speeds up decoding with speculative sampling, and streams answers and tool calls through an OpenAI-compatible API, with tool-call JSON that is guaranteed to parse. Then you will benchmark it against vLLM and llama.cpp on the same GPU. October's guard, November's Duet assistant and December's coding agent all rely on this engine's tool calling and prefix caching, so build it as something you will want to run again.

## How to read this book

Each chapter starts from one concrete question, such as "why is decode memory-bound?", and builds the answer step by step. The numbers are small and worked by hand so you can check them. Where a number depends on your GPU, the book shows how to compute or measure it instead of quoting a figure that might be wrong for your card.

Read Chapters 1 to 4 before you write any code. They give you the budget for everything else. Read Chapters 5 to 10 as you reach the matching milestone; Chapter 12 tells you which. Chapter 11 is about how a senior engineer runs a project like this, and it is worth reading twice: once at the start and once halfway through, when you are tempted to optimise something you have not measured.

Each chapter ends with "Check your understanding" questions; if you cannot answer one, reread the section. Inference teams ask exactly these things in interviews.

Two conventions. "FP16" means 16-bit floating point (BF16 is also 16 bits, and everything about bytes applies to it too). "Token" means one entry from the model's vocabulary, roughly three quarters of an English word on average for these tokenizers, though that ratio varies.

## Chapter 1. What actually happens when a model answers you?

**The question:** a user sends "Explain the KV cache in one paragraph." Two hundred tokens come back. What did the GPU do, step by step?

### The model is a function from tokens to a probability distribution

Strip away the chat interface and a decoder-only language model such as Llama or Qwen is one function. It takes a sequence of token ids and returns, for every position, a vector of scores (logits) over the vocabulary. The logits at the last position, after a softmax, are the model's probability distribution for the next token.

Generation is a loop around that function:

```
tokens = tokenize(prompt)
loop:
    logits = model(tokens)           # scores for every position
    next   = sample(logits[-1])      # only the last position matters
    tokens.append(next)
    if next == end_of_sequence: break
```

That is all generation is. Everything in this book is about making this loop fast for many users at once without changing what it computes.

### Inside one forward pass

Each of the model's layers (16 for Llama 3.2 1B, 32 for Llama 3.1 8B; read `num_hidden_layers` in the model's `config.json`) does the same thing to a matrix of hidden states, one row per token:

```
x ─► RMSNorm ─► Q,K,V projections ─► RoPE on Q,K ─► attention ─► output proj ─► + x
  ─► RMSNorm ─► gate and up projections ─► SiLU(gate) * up ─► down proj ─► + x
```

Two kinds of work are hiding here.

1. **Matrix multiplications with the weights.** The Q, K, V, output, gate, up and down projections. Every token is multiplied by the same weight matrices. These are almost all of the model's parameters.
2. **Attention.** Each token's query is compared with the keys of every earlier token, and the resulting weights mix those tokens' values. This is the only place tokens talk to each other.

Everything else (normalisation, RoPE, the SiLU activation, residual adds) is cheap elementwise work. In April you learned to fuse such work into neighbouring kernels; here it matters, because each separate kernel launch reads and writes the whole hidden state again.

### The small operations: RMSNorm, SwiGLU and RoPE

Each is cheap, but a mistake in any of them leaves the output fluent and quietly worse.

**RMSNorm** rescales one token's hidden vector x of length d before each sublayer:

```
rms(x) = sqrt( (x₁² + x₂² + ... + x_d²) / d  +  eps )
y_i    = x_i / rms(x) × g_i          # g: a learned weight vector per norm
```

Unlike LayerNorm, it subtracts no mean and adds no bias. Example with d = 2: x = (3, −4) gives a mean square of 12.5, rms ≈ 3.54, and (before g) an output of about (0.85, −1.13), whose root mean square is 1 whatever the scale of x. Two traps: read `rms_norm_eps` from the config (both 1e-5 and 1e-6 occur), and accumulate the sum of squares in FP32 even when x is FP16, because squaring any value above 256 overflows FP16, whose maximum is 65,504.

**SiLU and SwiGLU.** SiLU(z) = z × sigmoid(z) = z / (1 + e^(−z)) is a smooth activation, close to z for large positive z and to 0 for large negative z: SiLU(1) ≈ 0.73, SiLU(−1) ≈ −0.27. Llama and Qwen use it in a gated MLP called SwiGLU ("GLU Variants Improve Transformer"):

```
h   = SiLU(x · W_gate) ⊙ (x · W_up)    # ⊙: elementwise product, length intermediate_size
out = h · W_down
```

The gate decides, entry by entry, how much of the up projection passes. That is three matrices with a wide middle (`intermediate_size`: 14,336 for Llama 3.1 8B), about four fifths of that model's per-layer weights. Run W_gate and W_up as one concatenated GEMM, then one fused SiLU-and-multiply kernel.

**RoPE** (rotary position embedding, from the RoFormer paper) tells attention where each token is. Split each query and key head vector into pairs, and rotate pair i, as a point in a plane, by the angle m·θ_i, where m is the position and θ_i = base^(−2i / head_dim) with base = `rope_theta`:

```
pair (a, b), position m:   (a·cos(mθ_i) − b·sin(mθ_i),  a·sin(mθ_i) + b·cos(mθ_i))
```

Rotating two vectors by the same angle leaves their dot product unchanged, so the score of a query at m and a key at n depends only on (m − n): attention sees relative distance, though each vector is rotated by its own absolute position. Example with one pair, θ = 0.5, q = k = (1, 0): query at position 4 (2 radians), key at 2 (1 radian), dot product cos 1 ≈ 0.54; move both 10 positions later and it is still cos 1. Fast-turning pairs resolve nearby positions; slow ones carry long range.

Traps: Hugging Face's Llama and Qwen code pairs dimension j with j + head_dim/2 (`rotate_half`), while other code pairs neighbours, so follow the reference for your checkpoint; read `rope_theta` (Llama 3.1 uses 500,000, not 10,000) and apply any `rope_scaling`; precompute cos and sin in FP32.

### Prefill and decode are two different workloads

Look at the loop again. The first time through, `tokens` is the whole prompt, say 500 tokens. The model processes all 500 positions in one pass. This is **prefill**. Every weight matrix is multiplied by a 500-row matrix of hidden states: a real matrix-matrix multiply, the kind March's tiled GEMM is good at.

Every time after that, only one new token has been added. If we are clever (Chapter 2), we only need to process that one new position. This is **decode**. Every weight matrix is now multiplied by a single row: a matrix-vector product.

```
prefill:  [500 x 2048] @ [2048 x 2048]   one big GEMM, many FLOPs per weight read
decode:   [  1 x 2048] @ [2048 x 2048]   one GEMV, 2 FLOPs per weight read
```

The same weights are read from GPU memory in both cases. In prefill each weight is used 500 times once it is read; in decode it is used once. Chapter 3 turns this observation into the most important number in the project.

The user feels the two phases differently. Prefill decides the **time to first token** (TTFT): how long they stare at an empty box. Decode decides the **inter-token latency** (ITL): how fast the words appear after that. A serving engine has to care about both, and they pull in different directions.

### A worked example

A 500-token prompt and a 200-token answer means one prefill pass and then 199 decode passes (the first answer token comes out of prefill). Though each decode step does far less arithmetic, decode usually dominates a request's wall-clock time, which is why batching, quantisation and speculative decoding all target it.

### Sampling

The last step of each iteration turns logits into a token. Greedy decoding takes the largest logit. Temperature sampling divides logits by a temperature T, applies softmax and draws from the result; T below 1 sharpens the distribution, above 1 flattens it. Top-p keeps the smallest set of tokens whose probabilities add up to at least p and renormalises.

Sampling is cheap but it matters for two reasons. First, the vocabulary is large (over 128,000 entries for Llama 3, about 150,000 for Qwen 2.5; check `vocab_size` in the config), so a naive softmax per sequence on the CPU can become a surprising bottleneck at high batch sizes. Second, Chapter 8's speculative decoding must reproduce exactly the distribution this step defines, so you need it written down precisely.

### Check your understanding

1. In your own words, why does prefill look like a GEMM and decode look like a GEMV?
2. A request has a 2,000-token prompt and a 20-token answer. Which phase dominates its latency, and which metric will the user notice?
3. Name the parts of a transformer layer that contain weights and the parts that do not.

## Chapter 2. Why remember keys and values, and how much memory does it cost?

**The question:** decode only processes one new token, but attention needs every earlier token. Where do the earlier tokens come from?

### Recomputing is wasteful

Without a cache, decode step 200 would run the full model over all 700 tokens just to get the last one's logits, and step 201 would do it again over 701. Total work grows with the square of the length, almost all of it recomputation.

What exactly is being recomputed? In a decoder-only model, position i can only attend to positions up to i (the causal mask). So the hidden state of an old token never changes when new tokens arrive. In particular its **key** and **value** vectors at every layer never change. Those are the only things later tokens need from it.

So we store them. After prefill, we keep K and V for every layer and every position. At each decode step we compute Q, K and V for the new token only, append its K and V to the store, and run attention of one query against all the stored keys and values. That store is the **KV cache**.

```
layer l cache:   K: [seq_len x n_kv_heads x head_dim]
                 V: [seq_len x n_kv_heads x head_dim]

decode step:     q_new  ─┐
                 K_cache ┼─► softmax(q·Kᵀ / √d) · V ─► attention output
                 V_cache ┘
                 append k_new, v_new to the cache
```

### Counting the bytes

The size per token is easy to work out from `config.json`:

```
bytes per token = 2 (K and V) × layers × kv_heads × head_dim × bytes per element
```

For Llama 3.1 8B, the config gives 32 layers, 8 key-value heads and a head dimension of 128 (hidden size 4096 divided by 32 attention heads). In FP16:

```
2 × 32 × 8 × 128 × 2 bytes = 131,072 bytes = 128 KiB per token
```

A single 8,192-token conversation therefore needs 1 GiB of KV cache. Thirty-two such conversations need 32 GiB, which is more than the 16 GB of FP16 weights. On a 24 GB card the KV cache, not the weights, decides how many users you can serve at once.

Do the same sum for Llama 3.2 1B and the Qwen model you choose, from their own config files. Write the numbers in your design doc; you will use them constantly.

### Grouped-query attention is a KV-cache trick

Notice that Llama 3.1 8B has 32 query heads but only 8 key-value heads. Each group of 4 query heads shares one key and value head. This is grouped-query attention (GQA). It barely changes quality but cuts the KV cache by a factor of 4. When you write the attention kernel you must map query head h to KV head `h / (n_heads / n_kv_heads)`. Getting that mapping wrong is a classic bug: the model still produces fluent text, just worse text, which is exactly the kind of bug Chapter 4's logit comparison exists to catch.

### RoPE and the cache

Chapter 1 showed that RoPE rotates Q and K by an angle set by the token's position. Because K is stored after rotation, each cached key already carries its position, and you never touch it again. The new token's position is simply its index in the sequence. The practical trap is that the rotation must use the absolute position in the sequence, not the position within the current batch. This is also what makes Chapter 6's prefix caching possible: a cached key is valid for any later request whose identical prefix puts it at the same position.

### Attention cost in decode

Per decode step and per layer, attention reads the whole K and V cache of that sequence once. For a long conversation this read can rival the weight reads. Weights are shared by every sequence in a batch, but each sequence's KV cache is its own, so batching does nothing to reduce it. Keep this asymmetry in mind for Chapter 3.

### Check your understanding

1. Why do the keys and values of old tokens never change during generation?
2. Compute the FP16 KV cache per token for a model with 28 layers, 4 KV heads and head dimension 128.
3. A 24 GB GPU holds 16 GB of weights. Roughly how many 4,096-token sequences of Llama 3.1 8B fit in the remaining memory, ignoring activations?
4. Why does batching more sequences together reduce the cost of weight reads per token but not of KV reads?

## Chapter 3. Why is decode memory-bound, and what does the roofline say about batching?

**The question:** your GPU can do a very large number of FLOPs per second. Why does a batch-1 decode step use only a few percent of them?

### Arithmetic intensity, again

You met arithmetic intensity in January: FLOPs performed per byte moved from memory. A kernel with low intensity waits on memory; one with high intensity waits on the arithmetic units. The roofline model says:

```
attainable FLOP/s = min(peak FLOP/s, intensity × memory bandwidth)
```

The crossover, peak FLOP/s divided by bandwidth, is the **ridge point**. Below it you are memory-bound.

### Intensity of decode

Take one weight matrix of size d × d in FP16, multiplied by a batch of B token vectors.

```
bytes read      ≈ 2 d²            (the weights dominate; activations are tiny)
FLOPs           = 2 d² B          (one multiply and one add per weight per token)
intensity       ≈ B FLOP per byte
```

At batch size 1, decode does about **one FLOP per byte**. Now look up your GPU's datasheet and compute the ridge point. Take a made-up card with 100 TFLOP/s of FP16 tensor-core throughput and 1 TB/s of memory bandwidth: its ridge point is 100 FLOP/byte. Batch-1 decode sits a factor of 100 below it. The arithmetic units are idle 99 percent of the time, waiting for weights to arrive.

Real datasheet peaks are often quoted with sparsity or under ideal conditions, so in practice measure your achievable bandwidth with a simple copy kernel (you wrote one in March) and your achievable GEMM throughput with cuBLAS, and use those as the roof.

### The decode speed limit

Because decode is memory-bound, its time is set by bytes, not FLOPs. A lower bound on one decode step is:

```
t_step ≥ (weight bytes + KV bytes for all sequences) / bandwidth
```

For an 8B model in FP16 (about 16 GB of weights) on a card that really sustains 1 TB/s, a batch-1 step cannot take less than about 16 ms, so you cannot exceed about 60 tokens per second for that user, however good your kernels are. Make this calculation for your own GPU and model before you write a line of code. It is the number your engine is measured against, and it tells you whether a result is plausible: if you measure more than the bound, your timing is broken.

### Three ways out, and this project uses all of them

The bound suggests exactly three levers.

1. **Use each weight byte more times.** With B sequences in a batch, each weight read serves B tokens, and throughput rises almost linearly with B until KV reads dominate or you reach the ridge. Paging (Chapter 6) lets more sequences fit, and continuous batching (Chapter 5) keeps the batch full.
2. **Move fewer bytes per weight.** Int4 weights are a quarter of the bytes of FP16, so the weight part of the bound falls nearly fourfold (Chapter 7).
3. **Produce several tokens per weight read for one user.** Speculative decoding verifies several guessed tokens in one pass, a small "batch" along the sequence (Chapter 8).

### Prefill is the opposite

Prefill multiplies the weights by hundreds or thousands of rows at once, so its intensity is in the hundreds and it is usually compute-bound. Making prefill faster means good GEMM tiling and a fused attention kernel (March's work), not fewer bytes. This is also why a long prompt arriving in the middle of decoding hurts everyone else: one compute-heavy prefill steals the GPU from many memory-bound decode steps. Chapter 5 deals with this.

### Drawing the plot

The most useful single figure in your final report is this one:

```
tokens/s ▲                       ...... ridge (compute roof)
         │                  .....
         │             ..... ← measured decode throughput
         │        ....
         │    ...           ← bandwidth roof: B × (bandwidth / bytes per step)
         │ ..
         └────────────────────────────► batch size
```

Plot measured decode throughput against batch size beside the bandwidth bound. The gap is your kernel inefficiency; the bend is where compute or KV reads take over. When an interviewer asks "is your engine good?", this plot is the answer.

### Check your understanding

1. Show that the arithmetic intensity of a GEMV in FP16 is about 1 FLOP per byte.
2. Your measured batch-1 decode is 40 tokens/s; the bandwidth bound says 60. List three things that could explain the gap and how you would tell them apart in Nsight Systems.
3. Why does int4 help decode much more than prefill?
4. At what batch size would you expect decode of an FP16 model to stop being memory-bound on your GPU? What else could stop the throughput rising before then?

## Chapter 4. How do you know the engine is computing the right thing?

**The question:** your engine prints fluent English. Is it correct?

Not necessarily. A wrong RoPE pairing, a GQA head mapped to the wrong group, a wrong RMSNorm epsilon or a softmax that skips the last cached position can each leave the output plausible and quietly worse. You need a reference and a number.

### Loading weights

Open models ship as `config.json`, `.safetensors` files and a `tokenizer.json`. Safetensors is a small JSON header naming each tensor's dtype, shape and byte offsets, followed by raw bytes, so you can memory-map the file and copy each tensor straight to the GPU. The `safetensors` crate reads it.

Tensor names differ between model families (Llama and Qwen are close but not identical; Qwen 2.5's attention projections have biases, for example, while Llama's do not). Write one small mapping table per family from checkpoint names to your engine's layer structure, and make the loader fail loudly on any tensor it does not expect or any expected tensor it does not find. Silent mis-loading is the worst bug in this project because everything downstream still runs.

One case catches almost everyone: **tied embeddings**. The output projection (`lm_head`) has the same shape as the input embedding table, vocabulary × hidden size, and some checkpoints use one matrix for both, saving 128,256 × 2,048 ≈ 263 million parameters in a 1B model. Such checkpoints set `tie_word_embeddings` to true in `config.json`, and the files contain no `lm_head.weight`. Llama 3.2 1B and the smallest Qwen 2.5 models are tied; Llama 3.1 8B and Qwen 2.5 7B are not. So "expected tensors" depends on the config: if the flag is true, point the output projection at the embedding tensor (no copy); if it is false, require `lm_head.weight`; and fail if the flag and the files disagree.

The `tokenizers` crate reads `tokenizer.json`. Chat models also need the chat template in `tokenizer_config.json`, the exact text that wraps system, user and assistant turns. A slightly wrong template crashes nothing and just makes the model worse, so compare your prompt string with the reference library's byte for byte (Chapter 10 adds tools).

### The reference harness

Before any optimisation, build this:

1. A short Python script that loads the same checkpoint with Hugging Face Transformers in FP32, runs a fixed set of prompts, and saves the token ids and the logits at every position to files.
2. A Rust test that runs your engine on the same token ids and compares.

Compare in stages: the embedding output, then layer 0, then every layer. A difference appears at a specific layer, and you bisect inside it by dumping intermediate tensors.

### What tolerance?

FP16 arithmetic in a different order gives different rounding, so exact equality is the wrong test. Two useful measures:

- **Maximum absolute difference in logits** against the FP32 reference, per position. Record what you get with a known-good configuration (for example, your own engine in FP32 if you support it, or the reference library run in FP16), and set the tolerance slightly above that. Write the tolerance and how you chose it in the README.
- **Greedy token agreement** over many prompts. With greedy decoding, the two engines should produce identical tokens until a near-tie between the top two logits flips one choice; after that they diverge legitimately. So count agreement up to the first position where the reference's top two logits are closer than your tolerance.

The done-when criterion for milestone 1 is built on these two tests. Keep them in CI for the rest of the month: every optimisation in later chapters must still pass them.

### Running on your March kernels

Beyond March's GEMM, fused attention and quantised GEMM, July needs embedding lookup, RMSNorm, RoPE, SiLU-and-multiply, residual add and sampling kernels. Write each simply, test it against a CPU version on random inputs, then fuse (RMSNorm into the next GEMM's input, RoPE into the QKV epilogue); each fused pair saves a write and read of the hidden state.

Use the `cudarc` crate to load PTX or cubin modules, allocate device memory and launch kernels from Rust; a device buffer that frees on drop is February's ownership lesson applied to GPU memory.

### Check your understanding

1. Why is "the output reads well" not a correctness test? Give two bugs it would miss.
2. Your logits match at layer 0 but differ at layer 1 by 0.5. What would you dump next?
3. Why does greedy agreement legitimately break down after a near-tie, and how does your test account for it?
4. What should the loader do when the checkpoint contains a tensor it has no mapping for, and why?
5. A checkpoint has no `lm_head.weight`. When is that correct, and what should the loader do?

## Chapter 5. How do you serve many users at once without making anyone wait?

**The question:** Chapter 3 says throughput rises with batch size. Why not just collect 32 requests and run them together?

### Static batching and its waste

The simple approach, static batching, waits for a batch of requests, runs them together until every one has finished, and then takes the next batch. Picture four requests with answers of 10, 50, 200 and 30 tokens:

```
step:      0        10        50                   200
req A  ████                                         (done at 10, slot idle)
req B  ████████████████                             (done at 50, slot idle)
req C  ████████████████████████████████████████████
req D  ██████████                                   (done at 30, slot idle)
```

After step 50, three slots are empty, but nothing new starts until C finishes at step 200, while new users wait.

### Continuous batching

The fix, continuous batching (or iteration-level scheduling), decides the batch at every step: after each forward pass, finished sequences leave and waiting ones join, so the batch stays full.

```
loop {
    admit waiting requests while memory and batch limits allow
    run one forward pass over all running sequences
    sample one token per sequence; stream it out
    remove finished sequences and free their KV memory
}
```

This works because each sequence's state lives in its own KV cache with its own positions. The forward pass handles sequences of different lengths by concatenating all their tokens into one flat list (no padding), with small index arrays saying where each sequence starts and which KV cache it uses. Weight GEMMs see a flat matrix of rows; only attention needs the boundaries.

### Mixing prefill and decode

Running a new request's prefill as a separate step pauses every decoding sequence: a 4,000-token prompt can take many decode steps' worth of time, and the stall shows up directly in p99 inter-token latency.

Two policies help:

- **Mixed batches.** Put the new prompt's tokens and the running sequences' single decode tokens into the same flat batch. The weight GEMMs process them together, which also raises intensity.
- **Chunked prefill.** Split a long prompt into chunks of, say, 512 tokens and process one chunk per step, alongside decodes. A per-step token budget takes decodes first, then prefill chunks (the SARATHI paper's idea, used by vLLM and SGLang). It is a stretch goal, but design your batch structures so it fits later.

### Preemption when memory runs out

Sequences grow by one token per step and answer lengths are unknown, so the KV cache can fill up mid-generation. Then the scheduler must **preempt**: pick a running sequence (vLLM's default picks the most recently admitted one), take it out of the batch and free its memory. Later it must be resumed, either by swapping its KV pages to CPU memory and back, or by recomputing its KV cache from its tokens with a prefill. Recompute is simpler and often fast enough because prefill is compute-efficient; start there.

Preemption is where scheduler bugs live. Write property tests (February again): run the scheduler against a fake model with random arrivals and lengths, and check invariants after every step. Every sequence eventually finishes; no page is owned by two sequences; the number of free pages plus used pages is constant; a preempted sequence produces the same tokens it would have produced without preemption (with greedy decoding).

### Policies are trade-offs, not answers

First-come-first-served is fair but lets one huge prompt block many small ones; shortest-first lowers average TTFT but can starve long prompts; larger batches raise throughput and inter-token latency together. Make the policy a parameter, show the trade-off in your plots, and state the point you chose.

### Check your understanding

1. In the static-batching picture, what fraction of slot-steps did useful work?
2. Why do weight GEMMs not care which sequence a row belongs to, while attention does?
3. A user complains that their stream freezes for half a second every so often. Which scheduling decision would you look at first?
4. Why is recomputation a reasonable way to resume a preempted sequence, given what Chapter 3 says about prefill?
5. Write down three invariants for a property test of your scheduler.

## Chapter 6. Why page the KV cache, and how does attention read pages?

**The question:** you have 8 GB free for KV cache. Why do so few sequences fit if you give each one a contiguous buffer?

### Reserving for the worst case

Without paging, each sequence needs one contiguous KV buffer reserved for the maximum length, say 8,192 tokens, because you do not know how long its answer will be. With Llama 3.1 8B that is 1 GiB per sequence, so 8 GB holds about 8 sequences, and if the average conversation is 1,000 tokens, seven eighths of it is never used: **internal fragmentation**. Sizing buffers adaptively instead leaves free memory in holes no new buffer fits: **external fragmentation**.

### The operating-system answer

Operating systems solved this with virtual memory: fixed-size pages, a page table per process mapping virtual to physical pages, and allocation on first touch.

Apply that to the KV cache:

- Divide the cache into **blocks** of, say, 16 tokens each. One block holds K and V for 16 positions for every layer (or keep one pool per layer; both work).
- Keep a free list of block indices.
- Give each sequence a **block table**: a small array mapping its logical block number to a physical block index.
- When a sequence's last block is full, take one more block from the free list.

```
sequence A (37 tokens)          physical KV pool
block table: [7, 2, 9]          ┌──┬──┬──┬──┬──┬──┬──┬──┬──┬──┐
  logical 0 → phys 7            │  │  │A1│  │  │  │  │A0│  │A2│
  logical 1 → phys 2            └──┴──┴──┴──┴──┴──┴──┴──┴──┴──┘
  logical 2 → phys 9 (5 of 16 used)  0  1  2  3  4  5  6  7  8  9
```

Waste is now at most one partly filled block per sequence, about 8 tokens on average with 16-token blocks instead of thousands, so the same 8 GB holds as many sequences as their real lengths allow.

### The paged attention kernel

The cost is that a sequence's keys are no longer contiguous. The attention kernel must look up each block in the block table before reading it. For decode, a straightforward design is one thread block per (sequence, query head):

```
for each logical block b of this sequence:
    p = block_table[seq][b]
    load K[p, kv_head, 0..16, :] and V[p, ...] into shared memory
    compute scores q·k for the valid tokens in the block
    update running max, running sum and output accumulator (online softmax)
write output
```

This is March's online softmax with one cheap extra indirection: the block table is tiny and each block is a contiguous read. Choose the block size so that a block's K for one head is a whole number of coalesced 128-byte transactions; measure two or three sizes rather than guessing.

For long sequences at small batch sizes this leaves most of the GPU idle; split a sequence's blocks across several thread blocks and combine their partial softmax results (the FlashDecoding trick), once the profiler shows idle SMs.

### Sharing pages within a request

Paging also makes sharing cheap. If two sequences start with the same tokens, their first blocks hold identical K and V and can point at the same physical blocks. Keep a reference count per block. When a sequence wants to write into a shared block (only possible for the last, partly filled one), copy it first: **copy-on-write**, as in an operating system after `fork`. Parallel sampling (several answers to one prompt) is the simplest user of this.

### Prefix caching: reusing blocks across requests

Many requests start the same way: the same system prompt, the same tool definitions, the same earlier turns of a conversation that is now one message longer. An agent loop like November's resends the whole conversation at every step. With a 2,000-token shared prefix and a 50-token new message, about 98 percent of each prefill is repeated work.

The causal mask makes reuse safe: K and V at position i depend only on tokens 0 to i, so requests whose first n tokens are identical have the same K and V there at every layer. So keep blocks after a request finishes, and let later requests find them.

**Finding blocks by hash.** Cache only full blocks, and give each one a key for the whole prefix up to its end:

```
key(block 0) = H(start,          tokens[0..16])
key(block j) = H(key(block j−1), tokens[16j .. 16j+16])
```

Chaining the parent's key means the same 16 tokens after different prefixes get different keys, as they must, because their K and V differ. Mix anything else that changes the cached values, such as the model and KV dtype, into the first key. The block manager keeps a map from key to physical block. On admission:

```
hit = 0
for each full block j of the prompt:
    if key(j) is in the map: share that block (ref_count += 1); hit += 16
    else: break
if hit == prompt_len: drop the last shared block   # you still need the last token's logits
allocate fresh blocks for the rest; prefill only tokens[hit..]
```

That remaining prefill is attention with queries starting at position `hit` over keys already in the paged cache: the same kernel shape as Chapter 8's verification pass and chunked prefill, so build it once.

**Eviction for free.** When a block's reference count reaches zero, do not wipe it: put it on an evictable list and leave it in the map. Allocation takes never-used blocks first, then evicts the least recently used cached block and removes its key. The cache thus uses only memory nobody else needs. Free a finished sequence's blocks from last to first, so tails are evicted before the prefixes they depend on, and let admission count only the blocks a request must newly allocate.

**Two cautions.** A hash collision would silently hand a request another prompt's K and V, so use a strong hash such as SHA-256 or a 128-bit hash. And on a shared server, a fast first token reveals that someone recently sent the same prefix, a timing side channel October will care about. SGLang's RadixAttention keeps a radix tree of token sequences instead; a hash per full block, as in vLLM's automatic prefix caching, is simpler to start with.

**Testing and measuring.** Report the hit rate (cached prompt tokens over all prompt tokens) and p50 time to first token with caching on and off on a shared-prefix workload. For correctness, run Chapter 4's greedy agreement test with caching on and off. Do not expect bit-identical logits: the cached prefix was computed in a different batch, so rounding can differ and the same near-tie rule applies.

### Check your understanding

1. With 16-token blocks, what is the expected waste per sequence? With 256-token blocks?
2. Why does paging help throughput even though the attention kernel does slightly more work?
3. Draw the block tables for two sequences that share a 40-token system prompt with 16-token blocks. Which block needs copy-on-write when each starts generating?
4. Why is a tiny block size (say, 1 token) a bad idea for the kernel?
5. Two prompts share their first 40 tokens. With 16-token blocks, how many blocks can the second reuse, and how many of its prompt tokens must still be prefilled if it is 300 tokens long?
6. Why does each block's key include its parent's key instead of hashing only its own tokens?

## Chapter 7. How can 4 bits per weight be enough, and what does it cost?

**The question:** Chapter 3 says fewer bytes per weight means faster decode. How far can you shrink the weights before the model gets worse, and how do you know?

### Rounding to a grid

Quantisation replaces each number with the nearest point on a small grid. For symmetric int4 with a scale s, the grid is the 16 values s × {-8, ..., 7}. To quantise a weight w:

```
q = clamp(round(w / s), -8, 7)        # stored in 4 bits
w_hat = q × s                         # what the kernel actually uses
```

The rounding error is at most s/2. Choose s from the largest absolute weight in the group, for example `s = max|w| / 7`. A worked example: the group {0.02, -0.11, 0.07, 0.35}: max is 0.35, so s = 0.05. The quantised values are round(0.4) = 0, round(-2.2) = -2, round(1.4) = 1, round(7) = 7, which dequantise to {0, -0.10, 0.05, 0.35}. The smallest weight vanished entirely and the others moved by up to 0.02.

### Why groups

One large weight forces a large step, and every small weight sharing its scale loses precision. So weights are quantised in small **groups**, commonly 128 consecutive weights along the input dimension, each with its own FP16 scale (and sometimes a zero point for asymmetric grids). The scale costs 16 bits per 128 weights, an eighth of a bit per weight, so the effective size is about 4.125 bits per weight rather than 4.

### Weights versus activations

There are two different things you could quantise.

- **Weight-only quantisation** (W4A16): weights are stored in int4 and dequantised to FP16 inside the GEMM kernel; the arithmetic is still FP16. Decode is memory-bound, so reading a quarter of the bytes is nearly all the benefit, and the extra dequantisation arithmetic is free because the arithmetic units were idle anyway. This is what March's quantised GEMM did, and it is the main int4 path in this project.
- **Weight and activation quantisation** (W8A8, FP8): both operands are 8-bit and the tensor cores run 8-bit arithmetic, which is faster than FP16. This helps compute-bound work, meaning prefill and large batches.

Activations are harder to quantise than weights. The LLM.int8() work showed that large language models develop a few activation channels with values far bigger than the rest. Those outliers wreck a shared activation scale. SmoothQuant moves part of that range from activations into weights with a per-channel rescaling that leaves the product unchanged.

### Choosing which weights to protect

Plain round-to-nearest (RTN) works acceptably at 8 bits and often loses noticeable quality at 4 bits. Two widely used methods do better:

- **AWQ** observes that a small fraction of weight channels matter much more than the rest, namely those that multiply large activations. It scales those channels up before quantising (and the matching activations down), so their rounding error shrinks. The scales are chosen using a small calibration set.
- **GPTQ** quantises the weights of a layer one column at a time and, after each column, adjusts the not-yet-quantised columns to compensate for the error just introduced, using second-order information from calibration activations.

The practical path is to load published AWQ or GPTQ int4 checkpoints. Their `quantization_config` gives the bit width, group size, zero points and how 4-bit values are packed into 32-bit words. Packing order is the most common source of garbage output, so test dequantising one group against the Python reference before writing the fused kernel.

### FP8

FP8 has two common formats. E4M3 has 4 exponent bits and 3 mantissa bits, with a maximum of 448; E5M2 has 5 exponent bits and 2 mantissa bits, with a much larger range and less precision. Inference normally uses E4M3 for weights and activations, with a scale per tensor or per channel to map the values into range. Unlike int4, FP8's grid is denser near zero and sparser far away, which suits the roughly bell-shaped distribution of weights. Native FP8 tensor-core arithmetic needs an Ada (compute capability 8.9) or Hopper (9.0) or newer GPU; on older cards you can still store FP8 weights and convert to FP16 in the kernel, which gives the memory benefit without the compute benefit. State which you did.

### Measuring quality, not hoping

Quantisation always changes the model. Your job is to measure how much:

- **Perplexity** on a fixed text set such as WikiText-2, with a fixed context length and stride. Perplexity is the exponential of the mean negative log-likelihood per token; lower is better. First check that your FP16 perplexity matches the reference library's.
- **A downstream task** with a definite answer, such as a few hundred grade-school maths questions graded by exact match, because perplexity can hide failures on reasoning.
- **Speed**, as decode tokens per second against batch size, plotted beside Chapter 3's new bandwidth bound.

Report all three in one table: precision, bits per weight, perplexity, task accuracy, decode throughput at batch 1 and at batch 32.

### Check your understanding

1. Quantise {0.9, -0.3, 0.05, -0.6} to symmetric int4 with a single scale. What is the largest error?
2. Why is weight-only int4 a big win for decode but not for prefill?
3. What does the 0.125 in "4.125 bits per weight" come from?
4. Why are activation outliers a problem for activation quantisation but not for weight-only quantisation?

## Chapter 8. How can guessing make decoding faster without changing the answer?

**The question:** at batch size 1, a decode step reads all the weights to produce a single token. Could one read produce several tokens, and still sample from exactly the same distribution?

### The idea

Checking is cheaper than generating. Given a guess of k future tokens, the large model (the **target**) scores all k positions in one forward pass, as prefill does, and that pass costs about one decode step, because k extra rows barely change the bytes read.

The guesses come from a much smaller **draft** model with the same tokenizer, such as a 0.5B Qwen for a 7B Qwen, or a 1B Llama for an 8B Llama. The draft runs k cheap decode steps; the target verifies all k in one step. If most guesses are right, you get several tokens for the price of about one target step plus k draft steps.

The same tokenizer does not mean the same logits shape. Qwen 2.5 0.5B's config gives a `vocab_size` of 151,936 and Qwen 2.5 7B's gives 152,064: both embedding tables are padded past the tokenizer's last real token, by different amounts. The padded ids never stand for text. Before computing p and q, cut both logit vectors to the shared vocabulary (the tokenizer's real size, or at least the smaller of the two sizes), so that both distributions are over the same tokens; otherwise the acceptance ratio and the residual compare misaligned entries. Check `vocab_size` for every draft and target pair you use.

### Greedy verification is easy

With greedy decoding, accept draft tokens while each equals the target's argmax; at the first mismatch, take the target's argmax and stop. The output is identical to the target alone. With sampling, "the same token the target would have picked" no longer makes sense, because both are random.

### The rejection rule

Leviathan et al. and Chen et al. independently published the rule that makes speculative sampling exact. Let q be the draft's distribution at a position and p the target's distribution at that same position. The draft sampled token x from q.

```
accept x with probability min(1, p(x) / q(x))
if rejected: sample a replacement from  r(y) = max(0, p(y) - q(y)) / Z
             where Z = Σ_y max(0, p(y) - q(y)), then stop
if all k accepted: sample one bonus token from the target's next distribution
```

Why does this give exactly p? Work out the probability that the final token at this position is some particular y.

- It can come from the draft proposing y and being accepted: q(y) × min(1, p(y)/q(y)) = min(q(y), p(y)).
- Or from a rejection followed by drawing y from r. The total rejection probability is 1 − Σ min(q, p) = Σ max(0, p − q) = Z. So this path contributes Z × max(0, p(y) − q(y)) / Z = max(0, p(y) − q(y)).

Add the two: min(q(y), p(y)) + max(0, p(y) − q(y)) = p(y). Whatever the draft does, each emitted token is distributed exactly as the target would have sampled it. A bad draft only makes things slower, never wrong.

A tiny example. Vocabulary {a, b}. Target p = (0.6, 0.4), draft q = (0.9, 0.1). If the draft proposes a, accept with probability 0.6/0.9 = 2/3. If it proposes b, accept always (0.4/0.1 > 1). The residual r is max(0, p − q) = (0, 0.3), normalised to (0, 1). Probability of emitting a: 0.9 × 2/3 = 0.6. Probability of emitting b: 0.1 × 1 + 0.9 × 1/3 × 1 = 0.4. Exactly p.

Note that p and q must be the distributions after temperature, top-p and any other processing, applied identically on both sides. If you apply top-p to the target but compute the acceptance ratio from the raw softmax, you have silently changed the distribution.

### How much faster?

If each draft token is accepted independently with probability α, the expected number of tokens emitted per target pass with k draft tokens is

```
E[tokens] = (1 − α^(k+1)) / (1 − α)
```

as derived in the Leviathan et al. paper. With α = 0.8 and k = 4 this is (1 − 0.8⁵)/0.2 ≈ 3.4 tokens per target step. The real speed-up is smaller, because the draft's steps cost time, and acceptance varies by prompt (code accepts well, high-temperature prose poorly). Measure α on your prompts, plot speed-up against k, and pick k from the curve.

It helps most at small batch sizes, where the GPU has idle compute to spend on verification; at large batches verification is no longer free and the speed-up can vanish or reverse. Report it at batch sizes 1, 4 and 16.

### Engineering details

- The target's verification pass is a short prefill of k+1 positions over the existing KV cache. Your paged attention must support several query positions per sequence with a causal mask among them.
- Rejected tokens have already written K and V into both caches. Roll back: truncate the sequence length so later steps overwrite those positions, and free any block that is now entirely past the end.
- Use a separate random number stream for acceptance tests and residual sampling, seeded per request, so runs are reproducible.

### Testing that the distribution is unchanged

This is the milestone's most important test, because a fast but subtly wrong sampler is worse than none. Fix a prompt and position, sample the next token many thousands of times through the speculative sampler, and compare the counts with the target's softmax using a chi-squared goodness-of-fit test, merging rare tokens into one bin. Do it at temperature 1, at a lower temperature, and with top-p on. A correct sampler still fails 5 percent of the time at the 0.05 level, so rerun with a fresh seed; a wrong one fails consistently. Also test with a uniform draft: the output must still match, just slowly.

### Check your understanding

1. Redo the two-token example with p = (0.3, 0.7) and q = (0.5, 0.5).
2. Why does the verification pass cost about the same as a single decode step at batch size 1 but not at batch size 64?
3. What happens to correctness and to speed if the draft is a uniform random model?
4. With α = 0.6, compute expected tokens per target pass for k = 2 and k = 6. What does that suggest about choosing k?

## Chapter 9. What does "fast" mean to a user, and how do you measure it fairly?

**The question:** your engine streams tokens through an API. How do you measure its speed so that the numbers are honest and comparable with vLLM and llama.cpp?

### The API

An OpenAI-compatible server accepts `POST /v1/chat/completions` with `model`, `messages` and sampling fields such as `temperature`, `top_p` and `max_tokens` (and `tools`, Chapter 10). With `"stream": true` it answers with server-sent events: `data: {...}` lines whose `choices[0].delta` carries the next piece of text, ending with `data: [DONE]`. Because vLLM and llama.cpp's server speak this API too, one load generator can drive all three engines. The official OpenAI Python client pointed at your server is a good conformance test.

In Rust, `axum` on `tokio` (June's async runtime) serves HTTP. Keep the GPU loop on its own thread, connected to request handlers by channels, so it never awaits network I/O. Detokenise carefully: a token can be part of a multi-byte UTF-8 character, so emit text only once the bytes decode. On client disconnect, abort the sequence and free its pages.

### The metrics

- **Time to first token (TTFT):** from request arrival to the first streamed token. Dominated by queueing plus prefill.
- **Inter-token latency (ITL):** the gap between consecutive streamed tokens. Dominated by step time, and by stalls from other users' prefills.
- **Output throughput:** total generated tokens per second across all users.
- **End-to-end latency:** arrival to last token.

Report percentiles, not averages: as The Tail at Scale explains, the rare slow event is what many users meet. A mean ITL of 30 ms with a p99 of 800 ms means a visible freeze in many conversations.

### Load the way users do

Users do not arrive in lockstep, so generate Poisson arrivals (exponential gaps at a chosen mean rate). Draw prompt and answer lengths from a realistic dataset, and have every engine ignore the end-of-sequence token so all generate the same number of tokens. Add a shared-prefix workload, such as many requests behind one 2,000-token system prompt, to measure prefix caching.

Measure from the scheduled send time, not from when your client got around to sending. If your load generator falls behind and only records the requests it managed to send, it hides exactly the slow periods; this is called coordinated omission.

Then sweep the request rate. Throughput rises with rate until the GPU saturates; latency stays flat, then climbs sharply as the queue grows. Little's law (average number in the system equals arrival rate times average time in the system) tells you why: past saturation, the queue, and therefore TTFT, grows without bound. The interesting number is the highest rate at which p99 TTFT and p99 ITL stay under a target you state in advance.

### A fair comparison

A benchmark against vLLM and llama.cpp is only meaningful if everything except the engine is the same:

- the same GPU, driver and CUDA version, on an otherwise idle machine;
- the same model checkpoint and the same precision (compare FP16 with FP16, int4 with a comparable int4 format; llama.cpp uses its own GGUF quantisation types, so name the exact type and its bits per weight);
- the same maximum context length, KV-cache memory budget and sampling settings;
- the same load generator, prompts and arrival seed;
- warm-up runs discarded, and each point repeated enough times to show the spread.

Record every version and flag so anyone can rerun it. Expect vLLM to beat you on most points; the value is understanding where and why. A result like "within 20 percent at low rate, 2.5 times worse throughput at saturation because our attention kernel stops scaling past batch 32, shown in this Nsight trace" is far more impressive than a cherry-picked win.

### Check your understanding

1. Why can one load generator drive your engine, vLLM and llama.cpp?
2. Explain coordinated omission in two sentences and how your generator avoids it.
3. Your throughput curve flattens at 8 requests per second while p99 TTFT shoots up. What does Little's law say is happening?
4. List four settings that must match before you compare your int4 numbers with llama.cpp's.

## Chapter 10. How does a model call a tool, and how do you make sure the call parses?

**The question:** November's assistant sends your engine a list of tools and expects back a structured request to call one. The model only produces tokens. How do tokens become a function call a program can run, every time?

### What the API promises

A request adds a `tools` array; each tool has a name, a description and a JSON Schema for its arguments:

```json
"tools": [{ "type": "function",
            "function": { "name": "get_weather",
                          "description": "Current weather for a city",
                          "parameters": { "type": "object",
                                          "properties": { "city": { "type": "string" } },
                                          "required": ["city"] } } }],
"tool_choice": "auto"
```

`tool_choice` is `"auto"`, `"none"`, `"required"` or an object naming one function. A reply that calls tools carries `tool_calls`, each with an `id`, `"type": "function"`, and a `function` holding `name` and `arguments`, where `arguments` is a string of JSON, not an object; `finish_reason` is `"tool_calls"`. The client runs the tool and replies with a message of role `tool` and the matching `tool_call_id`. When streaming, calls arrive as `delta.tool_calls` fragments with an `index`, the arguments string split across chunks. The official OpenAI client is again your conformance test.

### The chat template renders the tools

The model was fine-tuned on one text format for tools and one for calls, and both live in the chat template, a Jinja program in `tokenizer_config.json`. Qwen 2.5's template, for example, lists tool signatures inside `<tools></tools>` tags in the system message, wraps tool results in `<tool_response>` tags, and the model answers with:

```
<tool_call>
{"name": "get_weather", "arguments": {"city": "Tashkent"}}
</tool_call>
```

Llama 3.1 and 3.2 use a different format, so read each template. Do not hand-port templates: render them with a Jinja engine such as the `minijinja` crate and compare the result byte for byte with the reference library's `apply_chat_template` given the same messages and tools. A wrong template raises no error; the model just calls tools rarely or badly.

On the way out, the server streams ordinary text as `content` until the start marker appears, then collects tokens to the end marker, parses the JSON, checks the name against the offered tools, and emits a tool call with a fresh id and the arguments as a string.

### Why parsing is not enough

A 1B model at temperature 0.7 will sometimes write a missing brace, a trailing comma, an argument the schema lacks, or a number where a string belongs. Each is an error for the client, and a retry costs a whole generation that may fail again. Small local models, which November will run, fail this way more often than large hosted ones. The fix is to make invalid output impossible.

### Constrained decoding: masking the vocabulary

At each step, if you know which tokens may legally come next under a grammar, set every other logit to −∞ before the softmax. The model then chooses only among legal continuations, with its own preferences among them.

```
generated so far:  {"city": "Tash
grammar state:     inside a string value
allowed:           tokens of string characters, or ones that close the string
everything else:   logit = −∞
```

The grammar comes from the tool's schema (these keys, these types, these required keys, a name from the offered list). The hard part is that tokens and characters do not line up: a token may be `{"`, `":` or ` Tash`, and is allowed only if all its characters are accepted from the current state. Checking about 150,000 tokens character by character every step is far too slow. Outlines ("Efficient Guided Generation for Large Language Models") compiles a regular expression into a finite-state machine and precomputes the allowed tokens for each state. Nested JSON needs a stack, so not every state can be precomputed; XGrammar decides most tokens ahead of time and checks the few that depend on the stack at run time. The llguidance library, written in Rust, is the most direct one to call from your engine. Use one of them, or write a matcher for a JSON subset yourself, and time it per step either way.

With `tool_choice` set to `"required"` or a named function, constrain from the first token. With `"auto"`, let the model write freely and switch the grammar on when it emits the start marker.

### Where it fits in the engine

- **Per sequence.** Each sequence has its own grammar state, or none. Store the mask as a bitset (about 19 KB for 150,000 tokens) and apply it in the sampling kernel, before temperature and top-p.
- **Overlap.** Compute the next masks on the CPU while the GPU runs the forward pass; if a mask takes longer than a decode step, it is your bottleneck.
- **State.** Advance the grammar with each chosen token, and keep or rebuild it when a sequence is preempted.
- **Speculation.** Draft and target must both apply the masks, and a rejection must roll the grammar back too. At first, turn speculation off for constrained sequences and say so.

### What constraints do not fix

A grammar guarantees syntax, not sense: a valid call with the wrong city is still wrong. A grammar that fights the format the model was trained on pushes it off its distribution, so match the grammar to the template. If `max_tokens` cuts a call in half, return `finish_reason: "length"`, not a broken call. For the done-when test, check every returned call with an independent JSON Schema validator, and report separately how often the model chose the right tool: that is model quality, which November measures end to end.

### Check your understanding

1. Why is `function.arguments` a string, and what must a streaming client do with its fragments?
2. Your engine never returns tool calls for a Qwen model known to use tools well. What do you compare first?
3. Why can masks for a regular expression be precomputed, while nested JSON needs work at run time?
4. A constrained sequence is preempted and recomputed. What state besides the KV cache must survive?

## Chapter 11. How does a senior engineer approach this project?

**The question:** you have 140 hours and a list of features that real teams spend years on. Where do you start, and how do you avoid ending the month with a fast engine nobody can trust?

**Write the design doc first, with numbers.** One or two pages: goals and non-goals, the models and GPU, the bytes per token for weights and KV cache (Chapter 2), the decode bandwidth bound (Chapter 3), the KV budget and the resulting maximum batch, the scheduler policy, and the latency targets you will benchmark against. The bound stops you celebrating a number that is half of what the hardware allows.

**Get correct, then fast.** The reference harness of Chapter 4 comes before every optimisation and runs after every change. Each feature has its own correctness test: logits for the forward pass, invariants for the scheduler and allocator, on-and-off agreement for prefix caching, perplexity for quantisation, the chi-squared test for speculative sampling, and schema validation for tool calls.

**Baseline early.** Run the load generator against vLLM and llama.cpp in the first week: you learn their numbers, debug the generator on engines known to work, and can track your progress as a percentage of the baseline.

**Measure, then explain.** Every claim is a plot or a table, and every gap is explained with a profile: Nsight Systems for the timeline, Nsight Compute for single kernels against the roofline. If the timeline shows the GPU idle between kernels at small batches, the fix is fewer launches (fusion, or CUDA graphs for the decode step), not a faster kernel.

**Expect these failure modes.** Mis-loaded tensors that still produce fluent text; off-by-one positions in RoPE or block tables past the first block; pages leaked on disconnect or preemption; a scheduler that starves long prompts; GPU work timed without synchronising; a benchmark with mismatched settings. Write a test or check for each before it bites.

**Name the trade-offs.** Larger batches trade inter-token latency for throughput. Smaller KV blocks trade kernel efficiency for less waste. Int4 trades accuracy for speed. Longer speculation trades draft cost against acceptance. A bigger prefix cache trades memory that could hold more running sequences for faster first tokens, which is why it lives only in otherwise free blocks. A senior engineer does not claim one right answer; they show the curve and pick a point for a stated workload.

**Keep the scope honest.** Chunked prefill, CUDA graphs and multi-GPU are stretch goals. Cut them before cutting tests or the benchmark. Prefix caching and tool calling are not stretch goals: October's guard, November's Duet and December's coding agent are built on them. A smaller engine with trustworthy numbers is the stronger portfolio piece.

### Check your understanding

1. What three numbers should be in your design doc before you write the first kernel?
2. Nsight Systems shows 40 percent idle GPU time during batch-1 decode. What is the likely cause and fix?
3. Which stretch goal would you cut first if milestone 2 runs a week late, and why?

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Read first | What to prove |
|---|---|---|---|
| 1. Model loading and a correct forward pass | 26 | 1, 2, 3, 4 | Logits and greedy tokens match the reference for Llama and Qwen, tied embeddings included; decode bandwidth bound computed and measured against. |
| 2. Paged KV cache, continuous batching and prefix caching | 34 | 5, 6, and 3 again | Scheduler and allocator invariants hold under random property tests; throughput rises with batch size; prefix-cache hit rate and time to first token measured, with outputs unchanged. |
| 3. Int4 and FP8 quantisation and speculative decoding | 34 | 7, 8, and 3 again | Perplexity, task accuracy and speed table across FP16, FP8 and int4; chi-squared test passes; acceptance rate and speed-up against k and batch size. |
| 4. OpenAI API with tool calling and constrained decoding | 24 | 9, 10 | Streaming and tool calls work with the OpenAI client; every returned tool call validates against its schema. |
| 5. Benchmarks against vLLM and llama.cpp | 22 | 9, 11 | Latency and throughput curves against both baselines, plus a shared-prefix workload. |
| Total | 140 | | |

### The month, week by week

July is about 4.4 weeks, so 140 hours is about 32 hours a week. One plan that fits:

| Week | Hours | Work |
|---|---|---|
| 1 | 32 | Milestone 1 (26 h); run the load generator against vLLM and llama.cpp (6 h of milestone 5). |
| 2 | 32 | Milestone 2: allocator, paged attention, scheduler, then prefix caching. |
| 3 | 32 | Finish milestone 2 (2 h); quantisation and most of speculative decoding (30 h of milestone 3). |
| 4 | 32 | Finish milestone 3 (4 h); milestone 4 (24 h); first benchmark runs (4 h). |
| Last 3 days | 12 | Finish milestone 5: the full sweep and the write-up. |

Milestone 1 usually overruns, mainly in weight mapping and chat templates; if it slips, take the time from tuning speculative decoding, not from the tests. Before November, make sure the API handles cancellation and many concurrent long conversations cleanly: Duet's workers keep several open at once, each a growing prefix that prefix caching should serve cheaply.

## Further reading

From the Library:

- *Transformer Inference Arithmetic* (kipply): the byte and FLOP counting of Chapters 2 and 3.
- *Making Deep Learning Go Brrrr From First Principles* (Horace He): compute-bound, memory-bound and overhead-bound work.
- *Root Mean Square Layer Normalization*, *GLU Variants Improve Transformer* and *RoFormer: Enhanced Transformer with Rotary Position Embedding*: Chapter 1's small operations.
- *Efficient Memory Management for Large Language Model Serving with PagedAttention (vLLM)*: the paging design of Chapter 6.
- *Automatic Prefix Caching (vLLM design doc)* and *Fast and Expressive LLM Inference with RadixAttention and SGLang*: the two designs for prefix caching in Chapter 6.
- *How continuous batching enables 23x throughput in LLM inference while reducing p50 latency* (Anyscale): Chapter 5.
- *AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration* and *GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers*: Chapter 7.
- *LLM.int8(): 8-bit Matrix Multiplication for Transformers at Scale*, *SmoothQuant* and *FP8 versus INT8 for efficient deep learning inference*: activation outliers and 8-bit formats.
- *Fast Inference from Transformers via Speculative Decoding* and *Accelerating Large Language Model Decoding with Speculative Sampling*: the two papers behind Chapter 8.
- *SARATHI: Efficient LLM Inference by Piggybacking Decodes with Chunked Prefills*: chunked prefill.
- *Structured Decoding in vLLM: a gentle introduction*, *Efficient Guided Generation for Large Language Models*, *XGrammar: fast, flexible structured generation* and *llguidance: super-fast structured outputs for LLMs*: Chapter 10.
- *The Tail at Scale* (Dean and Barroso): why percentiles matter.
- *LLM Inference Performance Engineering: Best Practices* (Databricks): metrics and benchmarking practice.
- *vLLM documentation and source*, *Nano-vLLM*, *llama.cpp* and *Candle*: engines to read after you have designed your own.

Official sources: the model cards and `config.json` files of the Llama and Qwen checkpoints you use; the safetensors format description on the Hugging Face documentation site; the OpenAI API reference for chat completions, streaming and function calling; the `chat_template` in each model's `tokenizer_config.json`; the CUDA C++ Programming Guide and the Nsight Systems and Nsight Compute documentation; and your GPU's datasheet for peak bandwidth and FLOP figures, which you should always check against your own measurements.
