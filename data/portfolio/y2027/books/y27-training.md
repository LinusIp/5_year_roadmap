# Training a Language Model End to End

### A guide to the August 2027 capstone: your own distributed trainer, pretraining, SFT and GRPO, and an honest ablation

**Project:** y27-training, month 8 of the 2027 capstone path (August 2027, about 150 hours).

**Who this is for:** someone who has finished the first seven months. You write confident Python, you built
GPU kernels in March, you wrote a Raft cluster in June and an inference engine in July. You have never trained a language
model from scratch, never sharded one across GPUs, and never run reinforcement learning on one. No earlier month taught
PyTorch's training loop, so the ramp-up section before Chapter 1 does. This book assumes high
school calculus (what a derivative is) and basic probability (mean, variance, logarithms), and reviews both where needed.

**What you will build:** a GPT-style model of about 124 million parameters, pretrained from raw text on a trainer you
wrote yourself, with sharded data parallelism and tensor parallelism. You will then post-train it with supervised
fine-tuning (SFT) and with GRPO, a reinforcement learning method, on math and code problems whose answers a program can
check. Finally you will run a controlled ablation over several seeds and report it with error bars, next to two
baselines: nanochat (or nanoGPT) for the model and TorchTitan for the trainer.

---

## How to read this book

Each chapter starts from a concrete question, builds a mental model with small numbers you can check on paper, and
ends with questions. If you cannot answer them, reread the chapter before writing the code it supports.

The chapters follow the life of a model:

```
 raw text --> tokens --> model + loss --> optimiser --> many GPUs --> base model
                                                                        |
            report <-- ablation <-- evaluation <-- GRPO <-- SFT <-------+
```

The ramp-up section teaches PyTorch's tensors, autograd and training loop. Chapters 1 to 6 are about a single training run: what is being minimised, how text becomes numbers, how the optimiser
moves, how numbers are stored, how much data you need. Chapter 7 is about splitting the run across GPUs. Chapter 8 is
about making that trainer trustworthy. Chapter 9 is post-training. Chapter 10 is evaluation and ablations. Chapter 11 is
how a senior engineer would run the whole month, and Chapter 12 maps the milestones to the chapters.

Two warnings. Many numbers in this field depend on your hardware: peak FLOP/s, memory bandwidth, interconnect.
Where that is true the book says so and shows how to measure, rather than quoting a figure you cannot reproduce.
The field also moves fast. The ideas here (cross-entropy, Adam, sharding, policy gradients, confidence intervals) are
stable; specific recipes and library APIs are not. When the book names an API, check the current documentation.

Plug your own model's numbers into every formula; by the end you should predict a run's memory, duration and
detectable effect size before launching it.

## Ramp-up. How does PyTorch train anything?

No earlier month taught PyTorch, so this section does, in the first part of Milestone 1 (about 8 of its 36 hours). If you
already train models in PyTorch, skim the code and do the questions.

### Tensors

A **tensor** is an n-dimensional array with a shape, a dtype and a device. `torch.randn(4, 3)` is a 4 x 3 float32 tensor
on the CPU; `.to("cuda")` copies it to the GPU. Arithmetic broadcasts like NumPy and `@` is matrix multiply. Most bugs
are shape bugs, so write the shape next to every line, as the code in this book does.

### Autograd

Mark a tensor with `requires_grad=True` and PyTorch records every operation on it. Calling `.backward()` on a scalar walks
that record backwards and stores each derivative in `.grad`:

```python
w = torch.tensor(2.0, requires_grad=True)
y = (3 * w - 1) ** 2        # y = 25
y.backward()
print(w.grad)               # dy/dw = 2 * (3w - 1) * 3 = 30
```

Gradients **accumulate**: a second `backward()` adds to `.grad` instead of replacing it. That is why every loop zeroes
gradients, and also why gradient accumulation (Chapter 3) is free: you simply skip the zeroing between micro-batches.

### The five lines

Fit a line `y = 2x + 1` from noisy points:

```python
import torch, torch.nn as nn, torch.nn.functional as F
torch.manual_seed(0)
x = torch.linspace(-1, 1, 100)[:, None]                 # (100, 1)
y = 2 * x + 1 + 0.1 * torch.randn(100, 1)               # (100, 1)
model = torch.nn.Linear(1, 1)                           # holds w and b as parameters
opt = torch.optim.SGD(model.parameters(), lr=0.1)
for step in range(300):
    loss = F.mse_loss(model(x), y)    # 1. forward and loss
    opt.zero_grad()                   # 2. clear old gradients
    loss.backward()                   # 3. gradients of loss w.r.t. every parameter
    opt.step()                        # 4. w <- w - lr * grad
print(model.weight.item(), model.bias.item())           # close to 2 and 1
```

Every trainer this month is this loop with things inserted: sharding hooks into forward and backward, mixed precision
wraps the forward pass, and clipping sits between `backward` and `step`. An `nn.Module` holds parameters (`model.parameters()`), computes `forward`, and gives you `state_dict()` for
checkpoints. `model.train()` and `model.eval()` switch layers such as dropout; wrap evaluation in `torch.no_grad()` so no
graph is recorded.

### Your first language model

A character bigram model predicts the next character from the current one. It is tiny, but its loop is the GPT loop:

```python
data = torch.tensor([stoi[c] for c in text])            # stoi maps each character to an id
V = len(stoi)
class Bigram(nn.Module):
    def __init__(self, V):
        super().__init__()
        self.table = nn.Embedding(V, V)   # row i: logits for the character after character i
    def forward(self, idx):               # idx: (B, T)
        return self.table(idx)            # (B, T, V)

def get_batch(B=32, T=64):
    ix = torch.randint(len(data) - T - 1, (B,))
    x = torch.stack([data[i:i + T] for i in ix])            # (B, T)
    y = torch.stack([data[i + 1:i + T + 1] for i in ix])    # targets: shifted by one
    return x, y

model = Bigram(V)
opt = torch.optim.AdamW(model.parameters(), lr=1e-2)
for step in range(2000):
    x, y = get_batch()
    loss = F.cross_entropy(model(x).view(-1, V), y.view(-1))
    opt.zero_grad(set_to_none=True)
    loss.backward()
    opt.step()
```

The first loss should be a little above ln(V), because `nn.Embedding` starts with random logits rather than uniform
ones (Chapter 1 explains the check). Then swap the bigram table for the GPT of Chapter 3, move model and batches to the
GPU with `.to("cuda")`, and you have Milestone 1's single-GPU baseline in outline.

### What bites beginners

- Forgetting `zero_grad`, so gradients pile up across steps.
- Silent broadcasting: `(B,)` minus `(B, 1)` is a `(B, B)` tensor. Assert shapes.
- `loss.item()` every step forces the CPU to wait for the GPU; log every N steps.
- Evaluating without `torch.no_grad()` and `model.eval()`.

The PyTorch tutorials ("Learn the Basics") and the micrograd and makemore parts of Karpathy's *Neural Networks: Zero
to Hero* cover this more slowly and fit in the hours above.

### Check your understanding

1. Compute by hand the gradient of `(3w - 1) ** 2` at `w = 0`, then check it with autograd.
2. What happens to training if you call `opt.zero_grad()` only every fourth step, and when is that what you want?
3. Why must `y` be `x` shifted by one position, and what loss would a shift of zero produce?

## Chapter 1. What does the loss actually measure?

You will stare at one number all month: the training loss. Before anything else, you should know exactly what it is,
what value it should start at, and what value would be suspicious.

### Next-token prediction

A language model reads a sequence of tokens (Chapter 2) and, at every position, outputs a probability distribution over
the whole vocabulary for the next token. If the vocabulary has V entries, the model's last layer produces V numbers
called logits, and a softmax turns them into probabilities that are positive and sum to one:

```
p(token k) = exp(logit_k) / sum_j exp(logit_j)
```

Training shows the model real text. At each position we know the true next token. The loss at that position is the
negative log of the probability the model gave to the truth:

```
loss = -log p(true next token)
```

Average that over every position in the batch and you have the cross-entropy loss. That is all it is.

### Building intuition with small numbers

If the model gives the true token probability 1, the loss is -log 1 = 0. If it gives 0.5, the loss is about 0.69. If it
gives 0.01, the loss is about 4.6. The log punishes confident mistakes hard: assigning 0.0001 costs about 9.2.

Now the most useful sanity check in this whole project. A freshly initialised model knows nothing, so its predictions
are close to uniform over the vocabulary. With V = 50,257 (the GPT-2 vocabulary), uniform probability is 1/50,257 and
the loss is ln(50,257), about 10.8. **Your first logged loss should be close to ln(V).** If it starts at 30, your
initialisation makes the logits too large and the model is confidently wrong. If it starts at 2, you are probably
leaking the answer, for example by shifting inputs and targets incorrectly so that the model sees the token it must
predict.

### What the loss means in bits

Cross-entropy with the natural log is measured in nats. Divide by ln 2 (about 0.693) to get bits. A loss of 3.0 nats is
about 4.3 bits per token: on average the model is as uncertain as if it were choosing between 2^4.3, about 20, equally
likely tokens. That number, exp(loss), is the **perplexity**. Perplexity 20 means "as confused as a fair 20-sided die".

Loss per token depends on the tokenizer: a tokenizer with bigger tokens packs more text into each prediction, so its
per-token loss is higher even if the model is equally good. When you compare models with different tokenizers, convert
to **bits per byte**: total bits over the validation text divided by its number of bytes. Within this project you will
keep one tokenizer, so per-token loss is fine, but remember this when you compare with a baseline that uses another.

### Why minimising this loss teaches anything

To predict the next token well across the web you must model spelling, grammar, facts, arithmetic and code syntax. The
loss can only go down by learning structure; that is the whole bet of pretraining.

It also explains a limit you will meet in Chapter 9: the loss rewards predicting what people typically write, not
what is true or helpful. A base model continues text; it does not answer questions. Post-training changes that.

### Train loss, validation loss, and what "good" means

Track two curves. Training loss is measured on the batches you are learning from. Validation loss is measured on held
out text the model never trains on. In single-epoch pretraining on web data, the two stay close, because every batch is
new data. If they separate, you are either repeating data (check your shard indexing) or your validation set differs in
kind from your training set.

There is also a floor. Text has genuine randomness: after "My favourite colour is", no model can be certain. Loss can
approach this irreducible entropy but never reach zero on real text. If your training loss heads towards zero, the model
is memorising, almost always because a bug repeats the same batch.

### A short code sketch

```python
logits = model(x)                       # (B, T, V)
loss = F.cross_entropy(
    logits.view(-1, logits.size(-1)),   # (B*T, V)
    y.view(-1),                         # (B*T,) targets = x shifted left by one
    ignore_index=-100,                  # positions we do not train on (Chapter 9)
)
```

The `ignore_index` argument becomes essential in SFT, where you will mask out the prompt tokens.

### Check your understanding

1. Your vocabulary has 32,768 tokens. What should the loss be at step 0, roughly?
2. A model has validation loss 3.3 nats. What is its perplexity, and how many bits per token is that?
3. Your training loss falls to 0.05 after 2,000 steps on web text. Name two likely bugs.
4. Why can two models with the same per-token loss be unequally good?

## Chapter 2. Why not just feed the model characters?

The model works on integers. Tokenisation decides which integers. It looks like a preprocessing detail and it is not:
it fixes your sequence length, your vocabulary size, your embedding memory, and several famous model failures.

### Three choices

Characters (or bytes) give a tiny vocabulary of 256 and never meet an unknown symbol, but sequences get long. A 1,024
token context then holds only 1,024 bytes of text, and attention cost grows with the square of the length.

Whole words give short sequences but an enormous vocabulary, and any new word, typo or name is unknown.

Subwords sit in between. Common words become one token, rare words are spelled out in pieces. English web text with a
GPT-2 style tokenizer comes out at very roughly four bytes per token; measure your own ratio on your own data, because it
depends heavily on language and on how much code is in the mix.

### Byte-pair encoding, by hand

Byte-pair encoding (BPE) learns subwords from data with a greedy loop:

1. Start with every byte as its own token.
2. Count every adjacent pair of tokens in the training text.
3. Merge the most frequent pair into a new token and record the merge.
4. Repeat until the vocabulary reaches the size you want.

A tiny example on the text `low lower lowest`:

```
start:   l o w _ l o w e r _ l o w e s t
pairs:   (l,o)=3  (o,w)=3  (w,e)=2 ...
merge 1: lo w _ lo w e r _ lo w e s t
merge 2: low _ low e r _ low e s t
merge 3: low _ lowe r _ lowe s t
```

Encoding new text replays the merges in the order they were learned. Decoding just concatenates the bytes of each token.
Because the base alphabet is bytes, any string at all can be encoded; nothing is ever unknown.

Real tokenizers add one more step before counting: a pre-tokeniser that splits text into chunks (with a regular
expression) so merges never cross, for example, a letter and a punctuation mark. Without it you get tokens like "dog."
and "dog!" and "dog?" as separate entries, wasting vocabulary.

### Consequences you will see

- **Arithmetic is hard for small models.** Numbers split into irregular chunks, so "1234" and "1243" may share no
  tokens. This matters directly for the math tasks in post-training. Some tokenizers split digits one at a time to help.
- **Whitespace and code.** Indentation in Python is many spaces. If your tokenizer has no tokens for runs of spaces,
  code becomes long and expensive.
- **Special tokens.** Chat formats need markers such as "start of user turn" and "end of assistant turn". Reserve them
  in the vocabulary before pretraining so they never appear by accident in web text and have stable ids.
- **Vocabulary size costs memory.** The embedding matrix is V x d. For V = 50,257 and d = 768 that is about 38.6
  million parameters, close to a third of a 124M model. Many implementations pad V up to a multiple of 64 or 128 so the
  final matrix multiply maps better onto GPU tiles; nanoGPT pads to 50,304 for this reason.

### What you will actually build

Write a byte-level BPE trainer and encoder yourself (compare with minbpe), and test that `decode(encode(s)) == s` for
random strings including emoji, and that token counts match a reference tokenizer when you load its merges. Then use a
fast library for bulk encoding: writing it teaches you; the fast one finishes the month.

Tokenise the corpus once, offline, into flat binary files of uint16 or uint32 token ids. Training then reads fixed
windows from these shards with no text processing at all. This separation is the first instance of a habit you will
see again: keep the hot loop dumb and move the cleverness offline.

### Check your understanding

1. Why can a byte-level BPE encode any string, while a word-level vocabulary cannot?
2. Your tokenizer gives 2.5 bytes per token on your data while a reference gives 4. What does that do to your
   effective context length and your training cost per byte?
3. Why should special chat tokens be reserved before pretraining instead of added later?
4. With V = 65,536 and d = 1,024, how many parameters are in the embedding table?

## Chapter 3. Where do the parameters, FLOPs and bytes go?

Before you write a trainer you should be able to answer, on paper: how many parameters does my model have, how many
floating-point operations will training take, and how much GPU memory will a step need? Every later decision, including
whether to shard at all, follows from these three numbers.

### The model, briefly

You served a decoder-only transformer in July, so this is a reminder. Each of L blocks has an attention sublayer and an
MLP sublayer, each wrapped in a residual connection and a normalisation:

```
x -> norm -> attention -> + -> norm -> MLP -> + -> next block
|______________________|    |_________________|
       residual                  residual
```

Attention projects x to queries, keys and values (three d x d matrices) and back (one d x d matrix): 4d^2 parameters.
The MLP expands to 4d and back: two d x 4d matrices, 8d^2 parameters. So a block holds about **12 d^2** parameters,
ignoring small bias and norm vectors.

### Worked example: GPT-2 small

GPT-2 small has L = 12, d = 768, a 1,024 token context and V = 50,257.

```
per block   12 * 768^2        = 7.08 M
12 blocks   12 * 7.08 M       = 84.9 M
token emb   50,257 * 768      = 38.6 M
pos emb     1,024 * 768       = 0.8 M
total (output layer tied to token emb)   about 124 M
```

That is where "124M" comes from. Tying means the output projection reuses the token embedding matrix, which saves 38.6M
parameters. Modern variants differ (rotary position embeddings instead of learned ones, gated MLPs with a different
width, untied outputs), but the method of counting is the same. Do it for your own architecture and assert it in a
test against `sum(p.numel() for p in model.parameters())`.

### FLOPs: the 6ND rule

A matrix multiply of an (m x k) by a (k x n) matrix costs about 2mkn floating-point operations, one multiply and one add
for each term. In a forward pass, each parameter takes part in about one multiply-add per token, so the forward pass
costs about **2N FLOPs per token**, where N is the parameter count. The backward pass computes gradients with respect to
both activations and weights, about twice the forward. Total: about **6N FLOPs per token**, and for a run of D tokens:

```
training FLOPs  C ~ 6 * N * D
```

This ignores the attention score computation, which grows with context length. For short contexts and small models it
is a modest addition; at long contexts it is not, so include it when you compute efficiency (Chapter 8).

Worked example: N = 124M, D = 2.5 billion tokens gives C ~ 6 * 1.24e8 * 2.5e9 ~ 1.9e18 FLOPs. Whether that is an hour
or a day depends on your hardware. Look up the dense bf16 peak of your GPU in its datasheet, assume you will reach some
fraction of it (Chapter 8 shows how to measure that fraction), and divide. Do this before you rent anything.

### Memory: the 16 bytes per parameter rule

During mixed-precision training with Adam, the ZeRO paper counts the memory per parameter like this:

```
bf16 or fp16 weights          2 bytes
bf16 or fp16 gradients        2 bytes
fp32 master copy of weights   4 bytes
Adam first moment (fp32)      4 bytes
Adam second moment (fp32)     4 bytes
                             --------
                             16 bytes per parameter
```

For 124M parameters that is about 2 GB: it fits on any modern GPU, so you do not need sharding for this model. For a
7B model it is 112 GB. That fits on no consumer GPU, and even a data-centre GPU with more memory than that (an H200 has
141 GB) would have little left for activations. That is the reason sharding exists, and the reason you will build it on
a small model where you can check it against an unsharded run.

### Activations: the other half of memory

The backward pass needs intermediate values from the forward pass. These activations grow with batch size B, sequence
length T, width d and depth L, roughly in proportion to B * T * d * L times a constant that depends on the
architecture and on what you choose to keep. Attention scores, if materialised, add a term in B * heads * T^2; fused
attention kernels like the ones you wrote in March avoid storing them.

Two levers reduce activation memory. **Activation checkpointing** stores only each block's input and recomputes the
inside during backward, trading about one extra forward pass for a large memory saving. **Gradient accumulation** runs
several small micro-batches and adds their gradients before one optimiser step, so the effective batch is large while
the activation memory is that of one micro-batch.

### Measure, do not only estimate

PyTorch reports `torch.cuda.max_memory_allocated()`. Log it every run. Your estimate and the measurement should agree to
within a modest factor; if they do not, find out why before scaling up. Caching allocators, temporary buffers in
collectives and fragmentation all add overhead your formula does not capture.

### Check your understanding

1. Count the parameters of a model with L = 24, d = 1,024, V = 50,304, tied embeddings, learned positions for 1,024
   tokens.
2. How many FLOPs does it take to train that model on 20 tokens per parameter?
3. Why does the 16 bytes per parameter rule not include activations?
4. Gradient accumulation of 8 micro-batches gives the same effective batch as one batch 8 times larger. What does it
   cost you, and what does it save?

## Chapter 4. How does the optimiser decide where to step?

The loss is a function of 124 million numbers. Training moves those numbers downhill. The optimiser decides the
direction and the size of each step, and most training failures that are not bugs are optimiser settings.

### Gradient descent and its noise

The gradient is the direction in which the loss increases fastest. Plain gradient descent steps the other way:

```
w <- w - lr * grad
```

We cannot afford the gradient over the whole dataset, so we estimate it from a batch. That estimate is noisy. A larger
batch gives a less noisy estimate, but past a point, doubling the batch no longer lets you take steps twice as useful;
you are just averaging away noise that was already small. This is why "how big should the batch be" has no universal
answer, and why it is one of the first things to sweep on a small model.

### Momentum: remember where you were going

Noisy gradients zig-zag. Momentum keeps a running average of past gradients and steps along that average:

```
m <- beta1 * m + (1 - beta1) * grad
w <- w - lr * m
```

With beta1 = 0.9 the average reaches back roughly ten steps. Consistent directions add up; random ones cancel.

### Adam: a step size per parameter

Different parameters see gradients of very different sizes. Embedding rows for rare tokens get tiny, infrequent
gradients; some layer norms get large ones. Adam keeps a second running average, of the squared gradient, and divides by
its square root:

```
m <- beta1 * m + (1 - beta1) * g
v <- beta2 * v + (1 - beta2) * g^2
m_hat = m / (1 - beta1^t)       # bias correction: m and v start at zero
v_hat = v / (1 - beta2^t)
w <- w - lr * m_hat / (sqrt(v_hat) + eps)
```

The ratio m / sqrt(v) is roughly "gradient divided by its typical size", so every parameter moves by a step of
roughly lr, whatever the scale of its gradients. This is why Adam is forgiving and why the learning rate becomes the one
knob that matters most. The Adam paper's defaults are beta1 = 0.9, beta2 = 0.999; many LLM recipes use a smaller beta2
such as 0.95 so the second moment adapts faster. Treat that as a hyperparameter to check, not a law.

Notice the memory: m and v are two extra numbers per parameter. That is the 8 bytes of optimiser state in Chapter 3,
and the first thing ZeRO shards in Chapter 7.

### AdamW: weight decay done properly

Weight decay pulls weights gently towards zero to regularise. The obvious way, adding lambda * w to the gradient, does
not work as intended inside Adam, because the decay term then gets divided by sqrt(v) like everything else, so
parameters with large gradients barely decay. Loshchilov and Hutter's fix, AdamW, applies the decay directly to the
weights, outside the adaptive step:

```
w <- w - lr * (m_hat / (sqrt(v_hat) + eps) + lambda * w)
```

A common convention is to decay the matrices but not biases, norm gains or (sometimes) embeddings. Write the parameter
groups explicitly and print which tensors land in which group; this is an easy place for silent mistakes.

### Schedules: warmup, then decay

At step 0 Adam's second moment comes from a single gradient and the random network is easy to blow up. A **warmup** raises the learning rate linearly
from near zero over the first few hundred or thousand steps. Afterwards the learning rate **decays**, commonly with a
cosine curve or a linear ramp down, sometimes holding a constant plateau first and decaying sharply at the end
(warmup-stable-decay). Decay lets weights that were bouncing around a valley settle, and
the loss often drops noticeably during it.

```
lr
 ^     ______________
 |    /              \__
 |   /                  \___
 |  /                       \____
 +-------------------------------> step
   warmup     plateau or cosine decay
```

Because the decay phase changes the loss so much, you cannot compare two runs at a point where one has decayed and the
other has not. This matters for ablations (Chapter 10).

### Gradient clipping and spikes

Occasionally one batch produces a huge gradient and the loss spikes. Clipping rescales the whole gradient vector when
its norm exceeds a threshold (1.0 is a common choice). Log the gradient norm every step: a slowly rising norm or
repeated clipping is an early warning, well before the loss itself diverges.

### Check your understanding

1. Why does Adam make the learning rate easier to set than plain SGD?
2. What goes wrong if you add weight decay to the gradient instead of using AdamW?
3. Two runs differ only in schedule; one is mid-decay at step 5,000, the other has not started decaying. Is comparing
   their losses at step 5,000 fair?
4. Your gradient norm is clipped on 40% of steps. What does that suggest?

## Chapter 5. Why train in 16-bit numbers, and why not everything?

GPUs perform 16-bit matrix multiplies much faster than 32-bit ones, and 16-bit numbers take half the memory and half the
bandwidth. You met this trade in March from the kernel side. Here is the training side: which numbers can be small, and
which must stay big.

### What the bits buy

A floating-point number has a sign, an exponent (range: how big or small it can be) and a mantissa (precision: how many
significant digits).

```
format   exponent  mantissa   largest finite   rough decimal digits
fp32       8         23        ~3.4e38           ~7
fp16       5         10        65,504            ~3
bf16       8          7        ~3.4e38           ~2 to 3
```

bf16 keeps fp32's exponent and throws away precision. fp16 keeps more precision but has a tiny range: anything above
65,504 overflows to infinity, and small gradients underflow to zero.

### Why fp16 needed loss scaling and bf16 mostly does not

Gradients are often tiny, and in fp16 many round to zero. The classic fix (Micikevicius et al., "Mixed Precision
Training") is loss scaling: multiply the loss by a large constant before backward, divide the gradients back before the
optimiser step, and skip steps that overflow. bf16 has fp32's range, so it rarely needs this, which is why it became the
default where hardware supports it.

### Why some numbers stay in fp32

bf16 has about two to three significant decimal digits. Now consider an update: a weight of 1.0 and a step of 0.0001.
In bf16, 1.0 + 0.0001 rounds back to 1.0. The update vanishes. Over thousands of steps, all the small updates vanish and
training stalls. So the optimiser keeps an **fp32 master copy** of the weights, applies updates there, and casts down to
bf16 for the next forward pass. The Adam moments also stay in fp32.

Other places that usually stay in fp32: the softmax and the loss (sums of many exponentials), normalisation statistics,
and the accumulators inside matrix multiplies (the hardware does this for you). PyTorch's autocast keeps lists of which
operations run in which precision; read them once so you know what is happening.

```
 fp32 master weights --cast--> bf16 weights --forward/backward--> bf16 grads
        ^                                                              |
        +------------ AdamW step in fp32 (m, v in fp32) <--- cast up ---+
```

### What about 8-bit?

FP8 training is used at scale, with careful scaling factors; for a 124M model in one month, bf16 is right and FP8 is
reading.

### How to tell if precision is hurting you

Run the same short training (a few hundred steps, same seed, same data order) in fp32 and in bf16 mixed precision. The
curves should track closely; small differences are expected because rounding changes the trajectory. A bf16 run that
plateaus higher, or diverges where fp32 does not, points at a missing fp32 master copy, a loss computed in bf16, or a
reduction (sum over a large dimension) done in low precision. Your distributed equivalence tests in Chapter 8 run in
fp32 for exactly this reason: you want to separate "sharding is wrong" from "rounding is different".

### Check your understanding

1. Why does bf16 rarely need loss scaling while fp16 does?
2. A weight is 4.0 and its update is 0.001. What happens if you apply the update in bf16?
3. Which three tensors per parameter are kept in fp32 in standard mixed-precision Adam?
4. Why do the distributed equivalence tests run in fp32?

## Chapter 6. How much data, and which data?

With a fixed compute budget you face a choice: a bigger model trained on fewer tokens, or a smaller model trained on
more. And whatever the size, the quality of the tokens may matter more than their number.

### Scaling laws in one paragraph

Kaplan et al. (2020) found that language-model loss falls as a smooth power law in parameters, data and compute over
many orders of magnitude. That makes training plannable: you can fit a curve on small runs and predict larger ones.
Hoffmann et al. (2022), the Chinchilla paper, revisited how to split a compute budget. They concluded that parameters and
tokens should grow roughly in equal proportion, and their fits are commonly summarised as **about 20 training tokens per
parameter** for compute-optimal training. The two papers differed partly because of how they set up their experiments
(learning-rate schedules and how parameters were counted, among other things); a later paper in your Library reconciles
them. Treat "20 tokens per parameter" as a rule of thumb, not a constant of nature.

### What compute-optimal does and does not mean

Compute-optimal means "lowest loss for this training budget" and ignores serving. A model that will serve billions of
requests is cheaper to run if it is smaller and trained on far more than 20 tokens per parameter, which is why many
released models go well past the Chinchilla point.

### Worked example for this project

```
N = 124 M parameters
D ~ 20 * N ~ 2.5 B tokens
C ~ 6 * N * D ~ 1.9e18 FLOPs (Chapter 3)
```

If your tokenizer gives about four bytes per token on your data, 2.5 billion tokens is around 10 GB of text. Measure
your own bytes per token before you size the download.

### A small scaling study you can afford

Train three or four model sizes (say 20M, 40M, 80M, 124M) on budgets of a few hundred million tokens each and plot final
validation loss against compute on log-log axes. A straight-ish line means your trainer, data and schedule behave
sensibly. A size that falls far off the line is usually a bug or a bad learning rate for that size, not a discovery.
This is one of the cheapest and most informative checks in the month.

### Data quality

Raw web crawl is mostly boilerplate, menus, spam, duplicated pages and machine-generated text. Datasets such as FineWeb
are built with a pipeline you will reproduce in miniature:

1. **Extract** text from HTML.
2. **Filter** by language and by simple heuristics: very short pages, too many repeated lines, a low fraction of
   alphabetic characters, lists of keywords.
3. **Deduplicate.** Exact duplicates by hashing; near duplicates with MinHash, which estimates the overlap between the
   sets of word n-grams of two documents without comparing every pair.
4. **Score for quality** (optional), for example with a small classifier trained to recognise educational text, keeping
   the top fraction.

Why deduplication matters: a page repeated thousands of times is effectively trained on for thousands of epochs. The
model memorises it, wasting capacity, and the repeated content is usually the least useful (cookie banners, templates).

### Contamination

If your evaluation questions appear in the training data, your scores measure memory, not ability. For this project,
check for overlap between your training shards and every eval set (GSM8K, your generated tasks, code tests), for example
by searching for long shared n-grams, and report what you removed. You will need this in Chapter 10.

### Mixing and ordering

Data loaders must shuffle across shards so that one website or language does not dominate a stretch of steps, and must
be resumable: after a crash you should continue from the exact next sample. Store the loader state (shard index, offset,
random generator state) in every checkpoint.

### Check your understanding

1. Your budget allows 1e19 FLOPs. Using C ~ 6ND and D ~ 20N, what model size is roughly compute-optimal?
2. Why might a lab deliberately train a model on 100 or more tokens per parameter?
3. What does deduplication save, and what bias can over-aggressive filtering introduce?
4. Describe a cheap check for benchmark contamination in your shards.

## Chapter 7. What exactly is sharded across GPUs, and why?

This is the systems heart of the month. The question is simple: when a model or its training state does not fit on one
GPU, or one GPU is too slow, how do you split the work, and what has to travel between GPUs to keep the split correct?

### Link back to June

June's replication and sharding return with a different failure model: GPUs proceed in lockstep through **collective
operations**, and if one dies the job restarts from a checkpoint. There is no consensus, only a barrier. Carry over
June's discipline: write the invariant (every replica holds identical weights after each step) and test it.

### The collectives you need

Four operations, over a group of N GPUs each holding a tensor:

```
all-reduce:      every GPU ends with the sum of all tensors
reduce-scatter:  the sum is computed, but GPU i keeps only slice i of it
all-gather:      each GPU holds slice i; afterwards every GPU holds all slices
broadcast:       one GPU's tensor is copied to all
```

A key identity: **all-reduce = reduce-scatter followed by all-gather.** In a ring implementation, each GPU sends and
receives about 2(N-1)/N times the tensor size for an all-reduce, so the cost per GPU barely grows with N. This is why
data parallelism scales: communication per GPU stays roughly constant as you add GPUs, until latency and topology bite.

### Data parallelism (DDP)

Every GPU holds a full copy of the model and processes a different slice of the batch. After backward, gradients are
all-reduced (averaged), so every GPU applies the same update and the copies stay identical.

```
GPU0: full model, batch slice 0 --grads--\
GPU1: full model, batch slice 1 --grads---> all-reduce --> same update on every GPU
GPU2: full model, batch slice 2 --grads--/
```

Speed comes from overlapping: gradients of the last layers are ready first, so their all-reduce can start while backward
continues through earlier layers. DDP groups gradients into buckets for this.

The cost is memory: every GPU holds all 16 bytes per parameter. With N GPUs you store N identical copies of the
optimiser state. That redundancy is what ZeRO removes.

### ZeRO and FSDP: shard the redundant state

ZeRO (Rajbhandari et al.) observes that each GPU only needs the full state of a parameter at the moment it uses it.
Three stages remove more and more redundancy:

```
                    weights   grads    optimiser state
DDP                 full      full     full
ZeRO-1              full      full     1/N
ZeRO-2              full      1/N      1/N
ZeRO-3 / FSDP       1/N       1/N      1/N
```

With full sharding (ZeRO-3, which PyTorch calls FSDP), each GPU permanently owns 1/N of every tensor. A step looks like
this, layer by layer:

1. **Forward:** all-gather the layer's weights, compute, then free the gathered copy.
2. **Backward:** all-gather the weights again, compute gradients, then **reduce-scatter** the gradients so each GPU
   receives the summed gradient only for its own slice.
3. **Optimiser:** each GPU updates its own slice of weights with its own slice of Adam state. No communication.

Compare with DDP: the gradient all-reduce has become a reduce-scatter, and the all-gathers are new. In bytes moved, that
is about 1.5 times DDP's traffic, in exchange for dividing memory by N. Whether that is a good trade depends on your
interconnect, which is why you measure it.

To hide the all-gathers you **prefetch**: start gathering layer k+1 while layer k computes. This overlap is the whole
performance game, and you saw its cousin in March when you overlapped memory loads with math inside a kernel.

### Tensor parallelism (Megatron style)

Sharding saves memory but every GPU still does the whole computation of every layer on its own batch slice. Tensor
parallelism (TP) instead splits the matrices themselves, so several GPUs cooperate on one layer for the same tokens.

Take the MLP: Y = GeLU(X A) B. Split A by columns across two GPUs and B by rows:

```
          A = [A1 | A2]                B = [B1]
                                           [B2]
GPU0:  Z1 = GeLU(X A1)    Y0 = Z1 B1
GPU1:  Z2 = GeLU(X A2)    Y1 = Z2 B2
              all-reduce: Y = Y0 + Y1
```

Because GeLU acts element by element, each GPU can apply it to its own columns without talking to anyone. Only the
final sum needs one all-reduce. Attention splits the same way, by heads: each GPU computes its own heads, and the output
projection is row-split with one all-reduce. So each transformer block needs about two all-reduces in forward and two
in backward, and they sit on the critical path: nothing can proceed until they finish. That is why TP is used within a
node, over the fast GPU-to-GPU links, and not across slow networks.

### Combining them: the 2D mesh

Arrange GPUs in a grid. One axis is tensor parallel, the other is sharded data parallel:

```
            TP axis -->
          +--------+--------+
DP  r0    | GPU0   | GPU1   |   TP group {0,1} splits each matrix
axis      +--------+--------+
 |   r1   | GPU2   | GPU3   |   TP group {2,3} splits each matrix
 v        +--------+--------+
            FSDP group {0,2} shards TP-slice 0 across DP replicas
            FSDP group {1,3} shards TP-slice 1
```

Each GPU holds 1/(TP x DP) of the parameter state. PyTorch's DeviceMesh gives you named process groups for each axis.
Get the groups right and the rest is bookkeeping; get them wrong and tensors are summed across the wrong GPUs, which
often still runs and produces a plausible but wrong loss. Chapter 8 is about catching that.

### Pipeline parallelism, briefly

A third axis splits the layers into stages and streams micro-batches through them, at the cost of idle "bubbles" and
intricate schedules. It is a stretch goal; the Ultra-Scale Playbook and the Megatron paper cover it.

### Check your understanding

1. Show why all-reduce equals reduce-scatter followed by all-gather.
2. With 8 GPUs and a 1B parameter model, how many bytes of state does each GPU hold under DDP and under ZeRO-3, using
   16 bytes per parameter?
3. Why can GeLU be applied without communication when A is split by columns, but not if A were split by rows?
4. Why does TP usually stay within one node while data parallelism spans nodes?

## Chapter 8. How do you know your trainer is right, and how fast is it?

A distributed trainer can be fast and wrong at the same time. Wrong usually means: it trains, the loss goes down, and it
goes down a little slower than it should. Nothing crashes. This chapter is about the tests that catch that and the
measurements that tell you how fast you really are.

### The equivalence test

The single most valuable test in the project:

1. Build a tiny model (two layers, small width) in fp32.
2. Train it for 50 steps on one GPU (or on CPU) with a fixed seed, fixed data order and a global batch of B.
3. Train the same model with the same seed, data and global batch of B on your sharded and tensor-parallel trainer, on
   2 or 4 processes.
4. Compare, at every step, the loss **and the global gradient norm** (before clipping), and at the end the weights.

Why the gradient norm? Because Adam hides some bugs from the loss. Adam divides each step by the running size of the
gradient (Chapter 4), so multiplying every gradient by a constant barely changes the update. A trainer that sums
gradients across N ranks instead of averaging them produces gradients N times too large, yet with Adam or AdamW its loss
curve is almost the same as the correct one: only eps and gradient clipping, which now fires far more often, tell
them apart. The gradient norm is off by exactly a factor of N from step 1, so compare it directly.

They will not be bit-identical, because sums happen in a different order on different GPUs and floating-point addition
is not associative. But in fp32 the difference should be tiny, around the level of rounding noise, and should not grow
steadily. A difference that grows step after step is a bug: a gradient averaged over the wrong group, a scale factor of
N missing, a slice updated twice.

You can run this test without GPUs. `torch.distributed` supports the gloo backend on CPU, and you can launch several
processes on a laptop. Put it in CI. Run it every time you touch the sharding code.

### Common silent bugs to test for

- Gradients **summed** instead of **averaged** across data-parallel ranks. With plain SGD that multiplies the learning
  rate by N; with Adam the loss barely shows it (see above), but the gradient norm is N times too large and clipping
  fires when it should not.
- Every data-parallel rank reading the **same** data (effective batch is 1/N of what you think).
- Random state shared across tensor-parallel ranks where it should differ (dropout), or differing where it must be equal
  (weight initialisation of replicated tensors).
- Gradient clipping computed on a local shard instead of the global norm. Clipping needs the norm of the whole gradient
  vector, so each rank computes the squared norm of its slice and you all-reduce the sum. (Weight decay needs no such
  care: AdamW's decay is applied to each element on its own, so each rank decays its own slice. The bug to look for
  there is applying it to the wrong parameter group, or twice.)
- Checkpoints that save each rank's shard but not the data loader or random state, so resume is not exact.

### Checkpointing and resume

Save sharded state: each rank writes its own slice, plus metadata saying how the slices fit together. Resuming must be
exact: a run interrupted at step 1,000 and resumed should produce the same loss at step 1,001 as an uninterrupted run,
up to rounding. Test it the same way as the equivalence test. This is June's deterministic-replay habit applied to
training: if you cannot replay a failure, you cannot debug it.

### Measuring speed: tokens per second and MFU

Tokens per second is what you report day to day. To compare across hardware and against TorchTitan, use **model FLOPs
utilisation** (MFU), the fraction of the hardware's peak you turn into useful model computation:

```
MFU = (tokens per second * FLOPs per token) / (number of GPUs * peak FLOP/s per GPU)
```

with FLOPs per token about 6N plus the attention term. Use the dense bf16 peak from your GPU's datasheet, and say which
number you used, because vendors also quote sparse peaks that are twice as large. Do not invent an MFU target from
memory; measure TorchTitan on the same machine with the same model and batch, and use that as the bar.

### Where the time goes

Profile one step with the PyTorch profiler and look at the timeline:

```
compute stream:   [fwd L0][fwd L1][fwd L2] ... [bwd L2][bwd L1][bwd L0][opt]
comm stream:          [ag L1][ag L2][ag L3]     [rs L2][rs L1][rs L0]
                       ^ prefetch overlaps compute      ^ reduce-scatter overlaps backward
```

If communication blocks sit in gaps where the compute stream is idle, you are not overlapping. Report communication time
that is **exposed** (not hidden behind compute) as a share of step time. That one number tells you whether to work on
overlap, on bigger micro-batches, or on kernels.

Other wins, cheapest first: fused attention, `torch.compile`, a larger micro-batch, and selective activation
checkpointing.

### Check your understanding

1. Why can your fp32 equivalence test not demand bit-identical results, and what pattern in the difference signals a
   bug?
2. You forgot to divide the all-reduced gradients by N, and you train with AdamW. Why might the loss curve look almost
   normal, and which logged number exposes the bug at step 1?
3. Compute MFU for 8 GPUs processing 400,000 tokens per second on a 124M model, ignoring attention FLOPs, if each GPU's
   dense bf16 peak is P. Leave the answer in terms of P.
4. How do you clip gradients correctly when each rank holds only a slice of them?

## Chapter 9. How does a text predictor become an assistant that reasons?

Your base model continues text. Ask it "What is 17 + 25?" and it may continue with another quiz question. Post-training
turns it into a model that answers, and reinforcement learning makes it better at answers that can be checked.

### Supervised fine-tuning (SFT)

SFT is ordinary next-token training on conversations written in your chat format:

```
<|user|> What is 17 + 25? <|end|> <|assistant|> 17 + 25 = 42. <|end|>
 mask     mask  mask ...   mask    mask         train on these tokens
```

The one essential detail is the **loss mask**: you train only on the assistant's tokens, setting the targets of prompt
tokens to the ignore index from Chapter 1. Without it the model also learns to imitate users, and the loss is dominated
by long prompts. Test the mask by printing, for one example, each token next to whether it is trained on.

SFT teaches format and style quickly, with far less data than pretraining. It cannot teach the model much it could not
already nearly do. InstructGPT's recipe was SFT, then a learned reward model, then RL; it remains the shape of most
post-training pipelines.

### Preference learning, briefly

When "good" cannot be checked by a program, people compare pairs of answers. RLHF trains a reward model on these
comparisons and optimises the policy against it with PPO (below), with a KL penalty to the SFT model; DPO (Rafailov et
al.) optimises the same objective directly from the pairs with a classification-style loss. This project collects no
human preferences, but you should be able to explain both and when each fits.

### RL with verifiable rewards

For math and code, a program can check the answer: compare the final number with the reference, or run the code against
unit tests. Such a reward cannot be flattered by confident prose. The loop is:

1. Sample several answers to a prompt from the current model.
2. Score each with the verifier (1 if correct, 0 if not, perhaps a small bonus for the right format).
3. Increase the probability of the better answers, decrease the worse ones.

Step 3 is built below in three layers: the policy gradient, PPO's ratio and clip, and GRPO's group advantage.

### The policy gradient

Call the model a **policy** pi. The probability of a whole answer y is the product of its token probabilities, so its
log-probability is a sum you already know how to compute, the same per-token log-probabilities as the pretraining loss:

```
log pi(y | x) = sum over t of log pi(y_t | x, y_1 .. y_{t-1})
```

We want to maximise the expected reward J = E[R(x, y)] over answers y sampled from pi. Sampling is not differentiable,
but a one-line identity, the **log-derivative trick**, gets around it. Since grad pi = pi * grad log pi:

```
grad J = grad sum_y pi(y) R(y) = sum_y pi(y) R(y) grad log pi(y) = E[ R(y) * grad log pi(y) ]
```

So: sample answers, multiply each one's log-probability by its reward, and take the gradient of that. In code the loss
is `-(R * logp).mean()`. This is REINFORCE (Williams, 1992), the ancestor of everything below.

**Baselines.** Subtracting any b that does not depend on the sampled answer leaves the expected gradient unchanged,
because E[grad log pi] = sum_y grad pi(y) = grad 1 = 0, but it cuts the variance a lot. Without one, wrong answers with
reward 0 are never pushed down directly. With b = expected reward, each answer gets an **advantage** A = R - b. A worked example: the model is right 30% of the time on a prompt,
so b = 0.3; a correct sample gets A = +0.7 and is pushed up, a wrong one gets A = -0.3 and is pushed down.

### PPO: the ratio and the clip

Sampling is expensive, so you want several gradient steps per batch of samples, but after the first step the samples
come from an older policy pi_old. PPO corrects with the per-token **probability ratio**:

```
ratio = pi(y_t | ...) / pi_old(y_t | ...) = exp(logp_new - logp_old)
```

and keeps each update small by **clipping** it, with eps_clip usually 0.2:

```
loss_t = -min( ratio * A,  clip(ratio, 1 - eps_clip, 1 + eps_clip) * A )
```

Work through three cases with eps_clip = 0.2:

```
A = +1, ratio = 1.5:  ratio*A = 1.5, clipped = 1.2, min = 1.2  -> clipped branch, gradient 0: already up enough
A = -1, ratio = 0.5:  ratio*A = -0.5, clipped = -0.8, min = -0.8 -> clipped branch, gradient 0: already down enough
A = -1, ratio = 1.5:  ratio*A = -1.5, clipped = -1.2, min = -1.5 -> unclipped, gradient pushes it back down
```

The `min` is pessimistic: the clip stops a token moving further the way its advantage wants once it has moved 20%,
but never blocks a correction. On the first step after sampling the policies are equal, so ratio = 1 and the gradient is
the plain policy gradient; with one step per batch the clip never engages. Classic PPO for RLHF also trains a **value
network** to predict a per-token baseline, a second model as large as the policy.

### GRPO: the group is the baseline

GRPO, introduced in the DeepSeekMath paper, removes the value network. For each prompt it samples a **group** of G
answers and gives every token of answer i the same advantage:

```
A_i = (r_i - mean(r_1..r_G)) / (std(r_1..r_G) + eps)
```

Two details matter. **std is the population standard deviation** (divide by G, not G - 1), and **eps** (say 1e-6)
stops a division by zero when every answer in the group got the same reward; the numerator is then zero too, so those
advantages are zero. Some libraries use the sample standard deviation instead; for a fixed G that only scales every
advantage by the constant sqrt((G - 1) / G), which acts like a small learning-rate change. Pick one, write it down, and
keep it identical across ablation arms.

```
rewards for G = 6 samples:   1  0  0  1  0  0     mean = 0.33, population std = 0.47
advantages (r - mean)/std:  1.4 -0.7 -0.7 1.4 -0.7 -0.7
```

The loss is PPO's clipped term with these advantages, plus a penalty that keeps the policy near a frozen **reference**
model (the SFT checkpoint). DeepSeekMath writes the penalty per token with an estimator that is never negative,
`pi_ref/pi - log(pi_ref/pi) - 1`, weighted by beta (0.04 in that paper). Per-token terms are averaged over each answer,
then over the group:

```python
def grpo_advantages(rewards, group_size, eps=1e-6):
    r = rewards.view(-1, group_size)                         # (prompts, G)
    mean = r.mean(dim=1, keepdim=True)
    std = r.std(dim=1, correction=0, keepdim=True)           # population std
    return ((r - mean) / (std + eps)).view(-1)               # one advantage per answer

def grpo_loss(logp, logp_old, logp_ref, adv, mask, clip=0.2, beta=0.04):
    # logp*: (N, T) per-token log-probs of sampled answers; logp_old and logp_ref carry no gradient
    ratio = torch.exp(logp - logp_old)
    a = adv[:, None]
    pg = -torch.min(ratio * a, torch.clamp(ratio, 1 - clip, 1 + clip) * a)
    kl = torch.exp(logp_ref - logp) - (logp_ref - logp) - 1
    per_token = (pg + beta * kl) * mask                       # mask: 1 on answer tokens only
    return (per_token.sum(1) / mask.sum(1)).mean()
```

Unit-test both before any run: the advantages for the example above; a zero-spread group gives zeros, not NaN; with
`logp == logp_old` the gradient equals the REINFORCE gradient weighted by the advantages; the KL term is zero when
`logp == logp_ref`; and each clipped case in the table has zero gradient.

The normalisations are choices, not laws. A 2025 analysis, *Understanding R1-Zero-Like Training* (the Dr. GRPO paper),
argues that dividing by each answer's length lets long wrong answers off lightly, and that dividing by the group's std
over-weights prompts that are almost always right or almost always wrong. If you have time, that is a good ablation.

Two consequences matter more than any formula:

- **If every answer in a group gets the same reward, the advantages are all zero and that prompt teaches nothing.** A
  124M model gets almost every competition-style problem wrong, so on hard problems GRPO has no signal. This is why the
  project uses a graded task set (generated arithmetic and word problems from easy to hard) and reports GSM8K alongside:
  you need prompts where the model is right sometimes. Log the fraction of groups with non-zero spread.
- **The model will exploit the verifier.** If the checker takes the last number in the answer, the model may learn to
  print many numbers. If code tests only check output, it may hard-code the expected output. Read samples every few
  hundred steps, track response length, and tighten the verifier when you find a hack. Run generated code in a sandbox
  with time and memory limits; you will build a far stronger sandbox in October.

### Systems notes

RL training alternates generation and learning. Generation is your July problem: sampling many long answers is decode,
which is memory-bandwidth bound, and it often dominates wall-clock time. A simple first version samples with the
training model itself; a stretch goal is to serve rollouts from your July engine and sync weights to it after each
update. Track reward, accuracy, KL to the reference, response length and the zero-spread fraction every step.

### Check your understanding

1. What does the SFT loss mask prevent, and how would you test it?
2. Compute the GRPO advantages for rewards 1, 1, 1, 0 with the population std. What changes with the sample std?
3. Why does a group where every answer is wrong produce no learning signal?
4. Give one way a model could hack a "last number in the answer" math verifier, and one fix.
5. Show that subtracting a constant baseline does not change the expected policy gradient.
6. For A = +2 and ratio = 0.7 with eps_clip = 0.2, which branch of the PPO `min` is active, and is the gradient zero?

## Chapter 10. How do you know an improvement is real?

You change one thing, accuracy goes from 31% to 34%, and you want to write "our method improves accuracy by 3 points".
Should you?

### Two sources of noise

**Evaluation noise.** A test set of n questions gives an accuracy p with standard error sqrt(p(1-p)/n). For GSM8K's
test split of 1,319 problems at p = 0.3, that is sqrt(0.21/1319), about 0.0126, so a 95% interval around one score is
roughly plus or minus 2.5 points.

But you are comparing **two** scores, each with its own noise, and the variances add. For 31% against 34%:

```
SE of the difference = sqrt(0.31*0.69/1319 + 0.34*0.66/1319) = sqrt(0.000332) = 0.0182
95% interval         = 1.96 * 0.0182 = 0.036, so about plus or minus 3.6 points
```

A 3-point gain is inside that interval: on one run each, you cannot tell it from noise. (Both models answer the same
questions, so a paired test, such as McNemar's on the questions where exactly one model is right, is usually tighter;
compute it rather than assume it.)

**Training noise.** Change only the seed (initialisation, data order, sampling) and the final score moves. RL is
especially noisy. The only way to know how much is to run several seeds of each arm and look at the spread.

### The honest ablation

1. **Write the question first.** "Does a KL penalty of 0.04 versus 0 change held-out accuracy after 500 GRPO steps?"
2. **Fix everything else**: model, data, steps, tokens, eval set, decoding settings, metric. Write them in the design
   doc before the first run.
3. **Run at least three seeds per arm**, more if you can afford it. Same seeds in both arms.
4. **Report every seed**, the mean and an interval. Never report only the best seed.
5. **Decide the threshold in advance.** This project's rule: a gain counts only if it exceeds twice the standard
   deviation across seeds.

```
arm         seed1  seed2  seed3   mean   std
baseline    31.2   29.8   32.0    31.0   1.1
with KL     33.9   32.5   34.4    33.6   1.0
```

Here the gap (2.6) exceeds twice the spread (about 2.2), so it passes your rule, just. With two seeds you could not have
said so.

### The eval suite

Pin your evals: fixed files with checksums, fixed prompts and decoding settings (greedy, or a fixed temperature and
number of samples). Include validation loss, your generated tasks by difficulty, GSM8K, and a small code set with unit
tests. For code, pass@k, the chance that at least one of k samples passes, is standard; estimate it from more than k
samples per problem as the Codex paper describes, not from exactly k. The LM Evaluation Harness is a good reference for
how evals are pinned and reported.

Run the contamination check from Chapter 6 and report its result.

### Check your understanding

1. What is the 95% interval for 50% accuracy on 500 questions?
2. Why must both arms use the same seeds?
3. Why is "we tried five settings and report the best" not an ablation?

## Chapter 11. How would a senior engineer run this month?

**Design doc before code.** One page: the model size and token budget with the arithmetic from Chapters 3 and 6, the
memory estimate per GPU, the mesh shape, the exact baselines and hardware, the ablation question and the pass rule. A
reviewer should be able to object before you spend money.

**Fit the plan to the month.** August has 31 days, about 4.4 weeks, and the project is 150 hours, so plan about 34
hours a week. Long GPU runs proceed in the background; these are your working hours.

| Week | Hours | Work | Milestones |
|---|---|---|---|
| 1 | 34 | PyTorch ramp-up (8 h), tokenizer, data shards, GPT and nanoGPT baseline (26 h) | M1: 34 of 36 h |
| 2 | 34 | Finish the baseline (2 h); sharded data parallel and equivalence test (30 h); mesh set-up (2 h) | M1 done, M2 done, M3 started |
| 3 | 34 | Tensor parallelism, pretraining run, TorchTitan comparison (28 h); SFT and loss mask (6 h) | M3 done, M4 started |
| 4 | 34 | Verifiers, policy gradient and GRPO loss with unit tests, rollouts, RL runs (28 h); eval suite (6 h) | M4 done, M5 started |
| Last 3 days | 14 | Ablation seeds, intervals, write-up | M5 done |

That is 36, 30, 30, 34 and 20 hours for Milestones 1 to 5, 150 in all. Start the ablation's seeds as soon as the GRPO
loop passes its tests, so the GPUs work while you build the eval suite.

**Baselines first.** Get nanoGPT or nanochat running on your data and hardware in week one, and TorchTitan on the same
model config. Your numbers mean nothing without theirs from the same machine.

**Small before big.** Every feature is proven on a tiny model on CPU or one GPU, with the equivalence test, before it
touches rented GPUs. Rented hours are for runs you already expect to work.

**Measure everything, every run.** Loss, gradient norm, learning rate, tokens per second, MFU, peak memory, exposed
communication. Log the git commit and config with each run. Most bad days end with "which run was that?"

**Know the failure modes.** Loss spikes (lower the learning rate, check data), divergence after a resume (loader state),
NCCL hangs (one rank took a different code path; add timeouts and log per rank), slow steps on one GPU (a straggler sets
the pace for everyone).

**Trade-offs, stated.** Sharding saves memory and costs communication; TP saves memory and adds latency on the critical
path; more seeds cost compute and buy confidence. Write down which you chose and why.

**Look forward.** In December you fine-tune a small model for agentic coding and publish an evaluation. The trainer,
the GRPO loop, the verifiers and above all the ablation discipline from this month are what that study stands on.

### Check your understanding

1. What belongs in the one-page design doc before any GPU is rented?
2. Name three signals you would alert on during a long run.

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Chapters |
|---|---|---|
| PyTorch ramp-up, data, tokenizer and single-GPU baseline | 36 | Ramp-up, 1, 2, 3, 4, 5, 6 |
| Sharded data parallel | 30 | 3, 5, 7, 8 |
| Tensor parallelism and the pretraining run | 30 | 4, 6, 7, 8 |
| SFT and GRPO on verifiable tasks | 34 | 1, 4, 9 |
| Eval suite and multi-seed ablation | 20 | 6, 10, 11 |

Read Chapter 11 before you start, and again before each rented run.

---

## Further reading

From the Library:

- PyTorch Tutorials, and Andrej Karpathy: Neural Networks, Zero to Hero: for the ramp-up.
- Stanford CS336 Language Modeling from Scratch: the closest course to this project.
- The Ultra-Scale Playbook: sharding, tensor and pipeline parallelism with measurements.
- nanochat and nanoGPT: small, readable end-to-end references and your model baselines.
- torchtitan, and the TorchTitan paper: the trainer baseline.
- minbpe: a minimal BPE tokenizer to compare with yours.
- Adam: A Method for Stochastic Optimization; Decoupled Weight Decay Regularization (AdamW).
- Mixed Precision Training; NVIDIA's mixed-precision training guide.
- Scaling Laws for Neural Language Models; Training Compute-Optimal Large Language Models (Chinchilla).
- The FineWeb Datasets: Decanting the Web for the Finest Text Data at Scale.
- PyTorch FSDP: Experiences on Scaling Fully Sharded Data Parallel; Efficient Large-Scale Language Model Training on GPU
  Clusters Using Megatron-LM.
- Training language models to follow instructions with human feedback (InstructGPT); Direct Preference Optimization.
- Proximal Policy Optimization Algorithms (PPO); Spinning Up in Deep RL, for policy gradients from first principles.
- DeepSeekMath (GRPO); Understanding R1-Zero-Like Training (Dr. GRPO); DeepSeek-R1; Tulu 3.
- Training Verifiers to Solve Math Word Problems (GSM8K); the Codex paper (HumanEval and pass@k).
- Language Model Evaluation Harness; Deep Learning Tuning Playbook.

Official sources: the PyTorch documentation for `torch.distributed`, DeviceMesh, FSDP2 and distributed checkpointing,
and your GPU vendor's datasheet for peak FLOP/s and interconnect bandwidth.
