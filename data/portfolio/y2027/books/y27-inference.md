# inference: an LLM inference engine in Rust and CUDA

**Project 7 of 12 · July 2027 · about 140 hours**

**Who this book is for.** You have finished the first half of the year. You wrote CPU kernels and a roofline model in January, a crash-safe storage engine in Rust in February, CUDA kernels for GEMM, fused attention and quantised GEMM in March, and a small deep-learning compiler in April. You know what a transformer block looks like on paper, even if you have never served one to real users. This book takes you from "I can run a model" to "I can explain why a serving engine is built the way it is, and prove it with numbers".

You will build an engine in Rust that loads open Llama and Qwen checkpoints, runs them on your own CUDA kernels, keeps the KV cache in pages, batches requests continuously, runs int4 and FP8 weights, speeds up decoding with speculative sampling, and streams answers through an OpenAI-compatible API. Then you will benchmark it against vLLM and llama.cpp on the same GPU. In November, your Duet assistant will use this engine as one of its model backends, so build it as something you will want to run again.

## How to read this book

Each chapter starts from one concrete question, such as "why is decode memory-bound?", and builds the answer step by step. The numbers are small and worked by hand so you can check them. Where a number depends on your GPU, the book shows how to compute or measure it instead of quoting a figure that might be wrong for your card.

Read Chapters 1 to 4 before you write any code. They give you the budget for everything else. Read Chapters 5 to 9 as you reach the matching milestone; Chapter 11 tells you which. Chapter 10 is about how a senior engineer runs a project like this, and it is worth reading twice: once at the start and once halfway through, when you are tempted to optimise something you have not measured.

Each chapter ends with "Check your understanding" questions. If you cannot answer one, reread the section before moving on. These questions are also a good rehearsal for interviews with inference teams, who ask exactly these things.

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

A 500-token prompt and a 200-token answer means one prefill pass over 500 positions and then 199 decode passes over one position each (the first answer token comes out of the prefill pass). So decode runs about 200 times; prefill runs once. Even though each decode step does far less arithmetic, decode usually dominates the wall-clock time of a request. That is why most of the clever ideas in inference (batching, quantisation, speculative decoding) target decode.

### Sampling

The last step of each iteration turns logits into a token. Greedy decoding takes the largest logit. Temperature sampling divides logits by a temperature T, applies softmax and draws from the result; T below 1 sharpens the distribution, above 1 flattens it. Top-p keeps the smallest set of tokens whose probabilities add up to at least p and renormalises.

Sampling is cheap but it matters for two reasons. First, the vocabulary is large (over 128,000 entries for Llama 3, about 150,000 for Qwen 2.5; check `vocab_size` in the config), so a naive softmax per sequence on the CPU can become a surprising bottleneck at high batch sizes. Second, Chapter 8's speculative decoding must reproduce exactly the distribution this step defines, so you need it written down precisely.

### Check your understanding

1. In your own words, why does prefill look like a GEMM and decode look like a GEMV?
2. A request has a 2,000-token prompt and a 20-token answer. Which phase dominates its latency, and which metric will the user notice?
3. Name the parts of a transformer layer that contain weights and the parts that do not.
4. Why does generation have to be a loop at all? What would need to be true for a model to emit all 200 tokens in one pass?

## Chapter 2. Why remember keys and values, and how much memory does it cost?

**The question:** decode only processes one new token, but attention needs every earlier token. Where do the earlier tokens come from?

### Recomputing is wasteful

Without a cache, decode step 200 would run the full model over all 700 tokens (500 prompt plus 200 generated) just to get the logits for the last one. Step 201 would do it again over 701. The total work grows with the square of the sequence length, and almost all of it recomputes things we already knew.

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

Llama and Qwen encode position with rotary embeddings (RoPE): Q and K are rotated by an angle that depends on the token's position. Because K is stored after rotation, each cached key already carries its position, and you never touch it again. The new token's position is simply its index in the sequence. Two practical traps: the rotation must use the absolute position, not the position within the current batch; and models differ in how they pair up dimensions for rotation and in the base frequency (`rope_theta`) and any scaling settings in the config. Read the reference implementation rather than guessing.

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

1. **Use each weight byte more times.** Batch more sequences together. With B sequences, each weight read serves B tokens and intensity rises to about B. Throughput rises almost linearly with B until either the KV reads dominate or you reach the ridge. This is why Chapters 5 and 6 (batching and paging) exist: paging lets more sequences fit, and continuous batching keeps the batch full.
2. **Move fewer bytes per weight.** Store weights in 8 or 4 bits. Int4 weights are a quarter of the bytes of FP16, so the bound on step time falls by nearly 4 for the weight part. This is Chapter 7.
3. **Produce more than one token per weight read for a single user.** Batching helps throughput across users but not one user's latency. Speculative decoding verifies several guessed tokens in one pass, which is a small "batch" along the sequence. This is Chapter 8.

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

Plot measured decode throughput against batch size, together with the bandwidth bound you computed. The gap between the two lines is your kernel inefficiency; the bend where the line flattens is where you hit compute or KV-read limits. When an interviewer asks "is your engine good?", this plot is the answer.

### Check your understanding

1. Show that the arithmetic intensity of a GEMV in FP16 is about 1 FLOP per byte.
2. Your measured batch-1 decode is 40 tokens/s; the bandwidth bound says 60. List three things that could explain the gap and how you would tell them apart in Nsight Systems.
3. Why does int4 help decode much more than prefill?
4. At what batch size would you expect decode of an FP16 model to stop being memory-bound on your GPU? What else could stop the throughput rising before then?

## Chapter 4. How do you know the engine is computing the right thing?

**The question:** your engine prints fluent English. Is it correct?

Not necessarily. A transformer with a subtle bug often still writes fluent text. A wrong RoPE pairing, a GQA head mapped to the wrong group, an RMSNorm epsilon that differs from the config, or a softmax that ignores the last cached position: each of these can leave the output plausible and quietly worse. Reading samples will not find them. You need a reference and a number.

### Loading weights

Open models on the Hugging Face Hub ship as `config.json`, one or more `.safetensors` files and a `tokenizer.json`. Safetensors is a simple format: a small JSON header that names each tensor with its dtype, shape and byte offsets, followed by raw bytes. You can memory-map the file and copy each tensor straight to the GPU. The `safetensors` crate reads it; the format is simple enough that writing your own parser is a good one-hour exercise.

Tensor names differ between model families (Llama and Qwen are close but not identical; Qwen 2.5's attention projections have biases, for example, while Llama's do not). Write one small mapping table per family from checkpoint names to your engine's layer structure, and make the loader fail loudly on any tensor it does not expect or any expected tensor it does not find. Silent mis-loading is the worst bug in this project because everything downstream still runs.

For the tokenizer, use the `tokenizers` crate, which reads `tokenizer.json` directly. Chat models also need a chat template: the exact text that wraps system, user and assistant turns. The template is in `tokenizer_config.json`. Getting it slightly wrong does not crash anything; it just makes the model worse, so compare your formatted prompt string with the reference library's output byte for byte.

### The reference harness

Before any optimisation, build this:

1. A short Python script that loads the same checkpoint with Hugging Face Transformers in FP32, runs a fixed set of prompts, and saves the token ids and the logits at every position to files.
2. A Rust test that runs your engine on the same token ids and compares.

Compare in stages. First the embedding output. Then the output of layer 0. Then every layer. When a difference appears, it appears at a specific layer and usually a specific operation, and you can bisect inside the layer by dumping intermediate tensors. This is February's "test against a model" habit applied to numbers.

### What tolerance?

FP16 arithmetic in a different order gives different rounding, so exact equality is the wrong test. Two useful measures:

- **Maximum absolute difference in logits** against the FP32 reference, per position. Record what you get with a known-good configuration (for example, your own engine in FP32 if you support it, or the reference library run in FP16), and set the tolerance slightly above that. Write the tolerance and how you chose it in the README.
- **Greedy token agreement** over many prompts. With greedy decoding, the two engines should produce identical tokens until a near-tie between the top two logits flips one choice; after that they diverge legitimately. So count agreement up to the first position where the reference's top two logits are closer than your tolerance.

The done-when criterion for milestone 1 is built on these two tests. Keep them in CI for the rest of the month: every optimisation in later chapters must still pass them.

### Running on your March kernels

March gave you a tiled GEMM, fused attention and a quantised GEMM. July needs a few more small kernels: embedding lookup, RMSNorm, RoPE, SiLU-and-multiply, residual add, and a sampling kernel. Write each one first in the simplest correct way, test it against a CPU version on random inputs, then fuse (RMSNorm into the following GEMM's input, SiLU-and-multiply into one kernel, RoPE into the QKV projection's epilogue). April's compiler taught you why fusion helps: each fused pair saves a full write and read of the hidden state.

Use the `cudarc` crate to load PTX or cubin modules compiled from your `.cu` files, allocate device memory and launch kernels from Rust. Keep the Rust side responsible for ownership of device buffers: a `DeviceBuffer` that frees on drop is February's ownership lesson applied to GPU memory.

### Check your understanding

1. Why is "the output reads well" not a correctness test? Give two bugs it would miss.
2. Your logits match at layer 0 but differ at layer 1 by 0.5. What would you dump next?
3. Why does greedy agreement legitimately break down after a near-tie, and how does your test account for it?
4. What should the loader do when the checkpoint contains a tensor it has no mapping for, and why?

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

After step 50, three of the four slots are empty, but nothing new can start until request C finishes at step 200. Meanwhile new users wait in the queue. Both throughput and latency suffer.

### Continuous batching

The fix is to decide the batch at every step, not every batch. This is called continuous batching, or iteration-level scheduling. After each forward pass, finished sequences leave and waiting sequences join. The batch stays full.

```
loop {
    admit waiting requests while memory and batch limits allow
    run one forward pass over all running sequences
    sample one token per sequence; stream it out
    remove finished sequences and free their KV memory
}
```

This is possible only because each sequence's state lives in its own KV cache and each sequence keeps its own position. The forward pass must therefore handle sequences of different lengths in one batch. The usual way is to concatenate all tokens of all sequences into one flat list (no padding), with small index arrays that say where each sequence starts and which KV cache it uses. Weight GEMMs see a flat matrix of rows and do not care which sequence a row belongs to. Only attention needs the per-sequence boundaries.

### Mixing prefill and decode

A new request needs a prefill. Running prefills as separate steps pauses every decoding sequence for the length of the prefill: a 4,000-token prompt can take many decode-steps' worth of time, and every other user sees a stall in their stream. That stall shows up directly in p99 inter-token latency.

Two policies help:

- **Mixed batches.** Put the new prompt's tokens and the running sequences' single decode tokens into the same flat batch. The weight GEMMs process them together, which also raises intensity.
- **Chunked prefill.** Split a long prompt into chunks of, say, 512 tokens and process one chunk per step, alongside decodes. The scheduler sets a per-step token budget; decodes go in first (they are cheap and latency-sensitive), then prefill chunks fill the rest. This idea is described in the SARATHI paper and used by vLLM and SGLang. It is a stretch goal here, but design your batch structures so it fits later.

### Preemption when memory runs out

Admission control decides whether a new sequence may start. But sequences grow by one token per step, and you do not know in advance how long an answer will be. With many sequences running, the KV cache can fill up mid-generation. Then the scheduler must **preempt**: pick a running sequence (vLLM's default picks the most recently admitted one), take it out of the batch and free its memory. Later it must be resumed, either by swapping its KV pages to CPU memory and back, or by recomputing its KV cache from its tokens with a prefill. Recompute is simpler and often fast enough because prefill is compute-efficient; start there.

Preemption is where scheduler bugs live. Write property tests (February again): run the scheduler against a fake model with random arrival times, random prompt lengths and random answer lengths, and check invariants after every step. Every sequence eventually finishes; no page is owned by two sequences; the number of free pages plus used pages is constant; a preempted sequence produces the same tokens it would have produced without preemption (with greedy decoding).

### Policies are trade-offs, not answers

First-come-first-served admission is fair but lets one huge prompt block many small ones. Prioritising short prompts lowers average TTFT but can starve long ones. Larger batches raise throughput but lengthen each step, so inter-token latency rises. There is no universally right setting. The senior move is to make the policy a parameter, expose the trade-off in your benchmark plots, and state which point you chose and why.

### Check your understanding

1. In the static-batching picture, what fraction of slot-steps did useful work?
2. Why do weight GEMMs not care which sequence a row belongs to, while attention does?
3. A user complains that their stream freezes for half a second every so often. Which scheduling decision would you look at first?
4. Why is recomputation a reasonable way to resume a preempted sequence, given what Chapter 3 says about prefill?
5. Write down three invariants for a property test of your scheduler.

## Chapter 6. Why page the KV cache, and how does attention read pages?

**The question:** you have 8 GB free for KV cache. Why do so few sequences fit if you give each one a contiguous buffer?

### Reserving for the worst case

Without paging, each sequence needs one contiguous KV buffer. You do not know how long its answer will be, so you must reserve space for the maximum length, say 8,192 tokens. With Llama 3.1 8B that is 1 GiB per sequence, so 8 GB holds about 8 sequences. If the average conversation is 1,000 tokens, seven eighths of that memory is reserved but never used. This is **internal fragmentation**. And because buffers are big and of different sizes if you try to size them adaptively, free memory ends up in holes that no new buffer fits: **external fragmentation**.

The PagedAttention paper measured how much KV memory earlier systems wasted this way and showed that most of it could be recovered.

### The operating-system answer

Operating systems solved the same problem decades ago with virtual memory. Split memory into fixed-size pages, give each process a page table that maps its virtual pages to physical pages anywhere in memory, and allocate a page only when it is first touched.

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

Now waste is at most one partly filled block per sequence: on average half a block. With 16-token blocks that is around 8 tokens per sequence instead of thousands. The same 8 GB now holds as many sequences as their actual lengths allow, and Chapter 3's lever number one (bigger batches) becomes available.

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

This is March's FlashAttention-style online softmax with one extra indirection. The indirection is cheap because the block table is tiny and each block is a large contiguous read. Choose the block size so that a block's K for one head is a whole number of coalesced 128-byte transactions; measure two or three sizes rather than guessing.

For long sequences at small batch sizes, one thread block per sequence and head leaves most of the GPU idle. The fix is to split a sequence's blocks across several thread blocks and combine their partial softmax results at the end, the same reduction trick as in FlashDecoding. Treat this as an optimisation you add after the profiler shows idle SMs.

### Sharing pages

Paging also makes sharing cheap. If two sequences start with the same system prompt, their first blocks contain identical K and V and can point at the same physical blocks. Keep a reference count per block. When a sequence wants to write into a shared block (only possible for the last, partly filled one), copy it first: **copy-on-write**, exactly as in an operating system after `fork`. Parallel sampling (several answers to one prompt) and prefix caching (reusing a long, popular system prompt across requests) both build on this. Prefix caching is a stretch goal, but reference counts cost little to add now.

### Check your understanding

1. With 16-token blocks, what is the expected waste per sequence? With 256-token blocks?
2. Why does paging help throughput even though the attention kernel does slightly more work?
3. Draw the block tables for two sequences that share a 40-token system prompt with 16-token blocks. Which block needs copy-on-write when each starts generating?
4. Why is a tiny block size (say, 1 token) a bad idea for the kernel?

## Chapter 7. How can 4 bits per weight be enough, and what does it cost?

**The question:** Chapter 3 says fewer bytes per weight means faster decode. How far can you shrink the weights before the model gets worse, and how do you know?

### Rounding to a grid

Quantisation replaces each number with the nearest point on a small grid. For symmetric int4 with a scale s, the grid is the 16 values s × {-8, ..., 7}. To quantise a weight w:

```
q = clamp(round(w / s), -8, 7)        # stored in 4 bits
w_hat = q × s                         # what the kernel actually uses
```

The rounding error for each weight is at most s/2. Choose s from the largest absolute weight in the group, for example `s = max|w| / 7`. Now a worked example. A group of weights {0.02, -0.11, 0.07, 0.35}: max is 0.35, so s = 0.05. The quantised values are round(0.4) = 0, round(-2.2) = -2, round(1.4) = 1, round(7) = 7, which dequantise to {0, -0.10, 0.05, 0.35}. The smallest weight vanished entirely and the others moved by up to 0.02.

### Why groups

The scale is set by the largest weight in the group. One large weight forces a large step, and every small weight in its group loses precision. If the whole matrix shared one scale, a single outlier would ruin it. So weights are quantised in small **groups**, commonly 128 consecutive weights along the input dimension, each with its own FP16 scale (and sometimes a zero point for asymmetric grids). The scale costs 16 bits per 128 weights, an eighth of a bit per weight, so the effective size is about 4.125 bits per weight rather than 4.

### Weights versus activations

There are two different things you could quantise.

- **Weight-only quantisation** (W4A16): weights are stored in int4 and dequantised to FP16 inside the GEMM kernel; the arithmetic is still FP16. Decode is memory-bound, so reading a quarter of the bytes is nearly all the benefit, and the extra dequantisation arithmetic is free because the arithmetic units were idle anyway. This is what March's quantised GEMM did, and it is the main int4 path in this project.
- **Weight and activation quantisation** (W8A8, FP8): both operands are 8-bit and the tensor cores run 8-bit arithmetic, which is faster than FP16. This helps compute-bound work, meaning prefill and large batches.

Activations are harder to quantise than weights. The LLM.int8() work showed that large language models develop a few activation channels with values far bigger than the rest. Those outliers wreck a shared activation scale. SmoothQuant moves part of that range from activations into weights with a per-channel rescaling that leaves the product unchanged.

### Choosing which weights to protect

Plain rounding to the nearest grid point (round-to-nearest, RTN) works acceptably at 8 bits and often loses noticeable quality at 4 bits. Two widely used methods do better, and both are worth understanding even if you load checkpoints that others have quantised.

- **AWQ** observes that a small fraction of weight channels matter much more than the rest, namely those that multiply large activations. It scales those channels up before quantising (and the matching activations down), so their rounding error shrinks. The scales are chosen using a small calibration set.
- **GPTQ** quantises the weights of a layer one column at a time and, after each column, adjusts the not-yet-quantised columns to compensate for the error just introduced, using second-order information from calibration activations.

For this project, the practical path is to load published AWQ or GPTQ int4 checkpoints for your Llama and Qwen models. Read the checkpoint's `quantization_config` to learn the bit width, group size, whether there are zero points, and how the 4-bit values are packed into 32-bit words. Packing order is the most common source of garbage output; test dequantisation of one group against the Python reference before writing the fused kernel.

### FP8

FP8 has two common formats. E4M3 has 4 exponent bits and 3 mantissa bits, with a maximum of 448; E5M2 has 5 exponent bits and 2 mantissa bits, with a much larger range and less precision. Inference normally uses E4M3 for weights and activations, with a scale per tensor or per channel to map the values into range. Unlike int4, FP8's grid is denser near zero and sparser far away, which suits the roughly bell-shaped distribution of weights. Native FP8 tensor-core arithmetic needs an Ada (compute capability 8.9) or Hopper (9.0) or newer GPU; on older cards you can still store FP8 weights and convert to FP16 in the kernel, which gives the memory benefit without the compute benefit. State which you did.

### Measuring quality, not hoping

Quantisation always changes the model. Your job is to measure how much:

- **Perplexity** on a fixed text set such as WikiText-2, with a fixed context length and stride. Perplexity is the exponential of the average negative log-likelihood per token, so lower is better and small changes matter. Compare your engine's FP16 perplexity with the reference library's first; they should agree closely before you trust any quantised number.
- **A downstream task** with a definite answer, such as a few hundred grade-school maths questions graded by exact match, because perplexity can hide failures on reasoning.
- **Speed**, as decode tokens per second against batch size, plotted beside Chapter 3's new bandwidth bound.

Report all three in one table: precision, bits per weight, perplexity, task accuracy, decode throughput at batch 1 and at batch 32.

### Check your understanding

1. Quantise {0.9, -0.3, 0.05, -0.6} to symmetric int4 with a single scale. What is the largest error?
2. Why is weight-only int4 a big win for decode but not for prefill?
3. What does the 0.125 in "4.125 bits per weight" come from?
4. Why are activation outliers a problem for activation quantisation but not for weight-only quantisation?
5. Your int4 model outputs nonsense, but each kernel passes its unit test on random data. What would you check first?

## Chapter 8. How can guessing make decoding faster without changing the answer?

**The question:** at batch size 1, a decode step reads all the weights to produce a single token. Could one read produce several tokens, and still sample from exactly the same distribution?

### The idea

Checking is cheaper than generating. If someone hands the large model (the **target**) a guess of k future tokens, the target can score all k positions in one forward pass, just as prefill scores many positions at once. That pass costs about the same as one decode step, because decode is memory-bound and k extra rows barely change the bytes read.

Where do guesses come from? From a much smaller **draft** model with the same tokenizer: for example, a 0.5B Qwen drafting for a 7B Qwen, or a 1B Llama drafting for an 8B Llama. The draft runs k cheap decode steps; the target verifies all k in one step. If most guesses are right, you get several tokens for the price of about one target step plus k draft steps.

### Greedy verification is easy

With greedy decoding, verification is simple: accept draft tokens as long as each equals the target's argmax at that position; at the first mismatch, take the target's argmax instead and stop. The output is identical to running the target alone. But real chat uses sampling with a temperature, and "the draft picked the same token as the target would have" no longer makes sense when both are random.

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

as derived in the Leviathan et al. paper. With α = 0.8 and k = 4 this is (1 − 0.8⁵)/0.2 ≈ 3.4 tokens per target step. The real speed-up is smaller, because the draft's k steps also cost time, and acceptance varies a lot by prompt: code and repetitive text accept well; creative writing at high temperature accepts poorly. Measure α on your own prompt set, plot speed-up against k, and pick k from the curve.

Speculative decoding helps most at small batch sizes, where the GPU is most memory-bound and has idle compute to spend on verification. At large batch sizes the GPU is already busy, verification is no longer free, and the speed-up can vanish or reverse. Report it at batch sizes 1, 4 and 16 so you can see where it stops paying.

### Engineering details

- The target's verification pass is a short prefill of k+1 positions over the existing KV cache. Your paged attention must support several query positions per sequence with a causal mask among them.
- Rejected tokens have already written K and V into both caches. Roll back: truncate the sequence length so later steps overwrite those positions, and free any block that is now entirely past the end.
- Use a separate random number stream for acceptance tests and residual sampling, seeded per request, so runs are reproducible.

### Testing that the distribution is unchanged

This is the most important test in the milestone, because a fast but subtly wrong sampler is worse than none. Pick a prompt, fix a position, and sample the next token many thousands of times with and without speculation (or compare the speculative sampler's empirical distribution with the target's softmax). Then run a chi-squared goodness-of-fit test over the tokens with enough expected counts, merging the rest into one bin. Do this at temperature 1 and at a lower temperature, and with top-p on. A correct implementation will fail the test at your chosen significance level occasionally by chance (5 percent of the time at the 0.05 level), so rerun with a fresh seed before panicking; a wrong one fails consistently. Also test with a deliberately terrible draft (a uniform distribution): the output must still match, just slowly.

### Check your understanding

1. Redo the two-token example with p = (0.3, 0.7) and q = (0.5, 0.5).
2. Why does the verification pass cost about the same as a single decode step at batch size 1 but not at batch size 64?
3. What happens to correctness and to speed if the draft is a uniform random model?
4. With α = 0.6, compute expected tokens per target pass for k = 2 and k = 6. What does that suggest about choosing k?
5. Name one way an implementation could pass the greedy test but fail the sampling test.

## Chapter 9. What does "fast" mean to a user, and how do you measure it fairly?

**The question:** your engine streams tokens through an API. How do you measure its speed so that the numbers are honest and comparable with vLLM and llama.cpp?

### The API

An OpenAI-compatible server accepts `POST /v1/chat/completions` with a JSON body holding `model`, `messages`, and sampling fields such as `temperature`, `top_p` and `max_tokens`. With `"stream": true` it answers with server-sent events: a series of `data: {...}` lines, each a chunk whose `choices[0].delta` carries the next piece of text, ending with `data: [DONE]`. Because both vLLM and llama.cpp's server speak this API, one load generator can drive all three engines, which is what makes a fair comparison possible. The official OpenAI Python client pointed at your server's base URL is a good conformance test.

In Rust, `axum` on `tokio` serves the HTTP side. Keep the GPU loop on its own thread and connect it to request handlers with channels: each request gets a sender for its tokens, and the engine loop never awaits network I/O. Detokenise incrementally and carefully: one token can be part of a multi-byte UTF-8 character, so only emit text once the bytes decode cleanly. Handle client disconnects by aborting the sequence and freeing its pages, or a crowd of abandoned requests will hold your memory.

### The metrics

- **Time to first token (TTFT):** from request arrival to the first streamed token. Dominated by queueing plus prefill.
- **Inter-token latency (ITL):** the gap between consecutive streamed tokens. Dominated by step time, and by stalls from other users' prefills.
- **Output throughput:** total generated tokens per second across all users.
- **End-to-end latency:** arrival to last token.

Report percentiles, not averages. The Tail at Scale explains why: when a user's experience depends on many events, or many users share a system, the rare slow event is what people meet. A mean ITL of 30 ms with a p99 of 800 ms means a visible freeze in many conversations.

### Load the way users do

Users do not arrive in lockstep. Generate arrivals as a Poisson process: exponentially distributed gaps with a chosen mean rate. Draw prompt and answer lengths from a realistic dataset rather than one fixed length; fix `max_tokens` from the dataset and, for the benchmark, ask all engines to ignore the end-of-sequence token so every engine generates the same number of tokens.

Measure from the scheduled send time, not from when your client got around to sending. If your load generator falls behind and only records the requests it managed to send, it hides exactly the slow periods; this is called coordinated omission.

Then sweep the request rate. Throughput rises with rate until the GPU saturates; latency stays flat, then climbs sharply as the queue grows. Little's law (average number in the system equals arrival rate times average time in the system) tells you why: past saturation, the queue, and therefore TTFT, grows without bound. The interesting number is the highest rate at which p99 TTFT and p99 ITL stay under a target you state in advance.

### A fair comparison

A benchmark against vLLM and llama.cpp is only meaningful if everything except the engine is the same:

- the same GPU, driver and CUDA version, on an otherwise idle machine;
- the same model checkpoint and the same precision (compare FP16 with FP16, int4 with a comparable int4 format; llama.cpp uses its own GGUF quantisation types, so name the exact type and its bits per weight);
- the same maximum context length, KV-cache memory budget and sampling settings;
- the same load generator, prompts and arrival seed;
- warm-up runs discarded, and each point repeated enough times to show the spread.

Record every version and flag in the repository so anyone can rerun it. Expect vLLM to beat you on most points; it is built by a large team. The value of the comparison is understanding where and why. A result like "within 20 percent at low rate, 2.5 times worse throughput at saturation because our attention kernel stops scaling past batch 32, shown in this Nsight trace" is far more impressive than a cherry-picked win.

### Check your understanding

1. Why can one load generator drive your engine, vLLM and llama.cpp?
2. Explain coordinated omission in two sentences and how your generator avoids it.
3. Your throughput curve flattens at 8 requests per second while p99 TTFT shoots up. What does Little's law say is happening?
4. List four settings that must match before you compare your int4 numbers with llama.cpp's.

## Chapter 10. How does a senior engineer approach this project?

**The question:** you have 140 hours and a list of features that real teams spend years on. Where do you start, and how do you avoid ending the month with a fast engine nobody can trust?

**Write the design doc first, with numbers.** One or two pages: goals and non-goals, the models and GPU, the bytes per token for weights and KV cache (Chapter 2), the decode bandwidth bound (Chapter 3), the KV budget and the resulting maximum batch, the scheduler policy, and the latency targets you will benchmark against. Writing down the bound before measuring stops you from celebrating a number that is still half of what the hardware allows.

**Get correct, then fast.** The reference harness of Chapter 4 comes before every optimisation and runs after every change. Each feature has its own correctness test: logits for the forward pass, invariants for the scheduler and allocator, perplexity for quantisation, the chi-squared test for speculative sampling.

**Baseline early.** Install vLLM and llama.cpp in the first week and run the load generator against them. You learn their numbers, you debug the load generator on engines known to work, and you can then measure your own progress in percent of the baseline, every week.

**Measure, then explain.** Every claim in the write-up is a plot or a table, and every gap is explained with a profile. Use Nsight Systems for the timeline (kernel gaps, CPU launch overhead, synchronisation) and Nsight Compute for individual kernels against the roofline, as you did in March. If the timeline shows the GPU idle between kernels at small batches, the fix is fewer launches (fusion, or CUDA graphs for the decode step), not a faster kernel.

**Expect these failure modes.** Mis-loaded tensors that still produce fluent text. Off-by-one positions in RoPE or block tables that only appear past one block or on long prompts. Memory leaks when a client disconnects or a sequence is preempted. A scheduler that starves long prompts. Timing GPU work without synchronising, so you measure the launch, not the kernel. A benchmark with mismatched settings. Write a test or a check for each before it bites.

**Name the trade-offs.** Larger batches trade inter-token latency for throughput. Smaller KV blocks trade kernel efficiency for less waste. Int4 trades accuracy for speed. Longer speculation trades draft cost against acceptance. A senior engineer does not claim one right answer; they show the curve and pick a point for a stated workload.

**Keep the scope honest.** Prefix caching, chunked prefill, CUDA graphs and multi-GPU are stretch goals. Cut them before cutting tests or the benchmark. A smaller engine with trustworthy numbers is the stronger portfolio piece, and it is what November's Duet needs: a backend that is correct and predictable under load.

### Check your understanding

1. What three numbers should be in your design doc before you write the first kernel?
2. Nsight Systems shows 40 percent idle GPU time during batch-1 decode. What is the likely cause and fix?
3. Which stretch goal would you cut first if milestone 2 runs a week late, and why?

## Chapter 11. Which chapters does each milestone need?

| Milestone | Hours | Read first | What to prove |
|---|---|---|---|
| 1. Model loading and a correct forward pass | 30 | 1, 2, 3, 4 | Logits and greedy tokens match the reference for Llama and Qwen; decode bandwidth bound computed and measured against. |
| 2. Paged KV cache and continuous batching | 32 | 5, 6, and 3 again | Scheduler and allocator invariants hold under random property tests; throughput rises with batch size. |
| 3. Int4 and FP8 quantisation | 26 | 7, and 3 again | Perplexity, task accuracy and speed table across FP16, FP8 and int4. |
| 4. Speculative decoding | 22 | 8 | Chi-squared test passes; acceptance rate and speed-up against k and batch size. |
| 5. OpenAI API and benchmarks | 30 | 9, 10 | Streaming works with the OpenAI client; latency and throughput curves against vLLM and llama.cpp. |
| Total | 140 | | |

Milestone 1 is the foundation and usually takes longer than planned, mainly in weight mapping and chat templates; protect its hours. Milestones 2 and 5 are where the engine becomes a server, and their benchmark plots are what you will show in interviews. Before November, also make sure the API handles cancellation and concurrent long conversations cleanly, because Duet's background workers will keep several conversations open at once.

## Further reading

From the Library:

- *Transformer Inference Arithmetic* (kipply): the byte and FLOP counting of Chapters 2 and 3.
- *Making Deep Learning Go Brrrr From First Principles* (Horace He): compute-bound, memory-bound and overhead-bound work.
- *Efficient Memory Management for Large Language Model Serving with PagedAttention (vLLM)*: the paging design of Chapter 6.
- *How continuous batching enables 23x throughput in LLM inference while reducing p50 latency* (Anyscale): Chapter 5.
- *AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration* and *GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers*: Chapter 7.
- *LLM.int8(): 8-bit Matrix Multiplication for Transformers at Scale*, *SmoothQuant* and *FP8 versus INT8 for efficient deep learning inference*: activation outliers and 8-bit formats.
- *Fast Inference from Transformers via Speculative Decoding* and *Accelerating Large Language Model Decoding with Speculative Sampling*: the two papers behind Chapter 8.
- *SARATHI: Efficient LLM Inference by Piggybacking Decodes with Chunked Prefills*: chunked prefill.
- *The Tail at Scale* (Dean and Barroso): why percentiles matter.
- *LLM Inference Performance Engineering: Best Practices* (Databricks): metrics and benchmarking practice.
- *vLLM documentation and source*, *Nano-vLLM*, *llama.cpp* and *Candle*: engines to read after you have designed your own.

Official sources: the model cards and `config.json` files of the Llama and Qwen checkpoints you use; the safetensors format description on the Hugging Face documentation site; the OpenAI API reference for chat completions and streaming; the CUDA C++ Programming Guide and the Nsight Systems and Nsight Compute documentation; and your GPU's datasheet for peak bandwidth and FLOP figures, which you should always check against your own measurements.
