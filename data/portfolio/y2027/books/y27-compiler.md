# compiler: a small deep-learning compiler from graph to kernels

**The book for project 4 of the 2027 capstone path: April 2027, about 120 hours.**

This book is for you if you have finished the January project (hand-optimised CPU kernels and a roofline model) and the
March project (CUDA and Triton kernels), and you now want to understand the piece of software that sits above kernels and
decides which ones run. You do not need to have taken a compilers course. You need to be comfortable in Python, able to
read simple C++, and able to reason about matrix shapes. Everything else is built up here, from the question "why is
this needed at all?" to a working compiler with two back ends.

---

## How to read this book

The book has twelve chapters. Chapters 1 and 2 explain why a deep-learning compiler exists at all, and why the main
thing it optimises is memory traffic, not arithmetic. Chapters 3 to 10 follow the pipeline you will build, in the order
data flows through it:

```
 model code ──► front end ──► graph IR ──► passes ──► memory plan ──► codegen ──► running code
 (Ch 3)          (Ch 3)       (Ch 4,5)    (Ch 6,7,8)   (Ch 9)         (Ch 10)
```

Chapter 11 is about how a senior engineer would run this project: the design doc, the baselines, the measurements and
the ways it fails. Chapter 12 maps each milestone to the chapters it needs, so you can read just in time.

Each chapter starts from a concrete question, builds an answer step by step, and ends with "Check your understanding"
questions. Try to answer them before moving on. If you cannot, the chapter has not landed yet, and the milestone that
depends on it will be harder than it needs to be.

Numbers that depend on hardware (bandwidth, latency, speedups) are examples of how to reason, not facts about your
machine; each chapter says how to measure the real value. The baselines (torch.compile and TVM) change quickly, so
check their current documentation for exact APIs.

---

## Chapter 1. If I already have fast kernels, why do I need a compiler?

At the end of March you have a fast GEMM, a fused attention kernel and some elementwise kernels. Suppose you write a
transformer block by calling them one after another from Python. Each call is fast. Is the whole block fast?

Usually not, for three separate reasons.

**Reason one: overhead between kernels.** In eager mode (PyTorch's normal mode), every operation goes through Python,
then the framework's dispatcher, then a kernel launch. Each of those steps costs a few microseconds of CPU time. For a
large matmul that runs for a millisecond, a few microseconds do not matter. For a small elementwise operation on a
tensor of a few thousand elements, the GPU may finish the work faster than the CPU can launch the next kernel. The GPU
then sits idle, waiting for Python. You can see this in a profiler as gaps between kernels on the GPU timeline.

**Reason two: memory traffic between kernels.** Every separate kernel reads its inputs from main memory (DRAM on the
GPU, RAM on the CPU) and writes its output back. Consider `y = gelu(x @ W + b)`. Called as three kernels, it does this:

```
 kernel 1: read x, W        -> write t1 = x @ W
 kernel 2: read t1, b       -> write t2 = t1 + b
 kernel 3: read t2          -> write y  = gelu(t2)
```

The intermediate tensors `t1` and `t2` are written to memory and immediately read back. If instead the matmul kernel
adds the bias and applies GELU to each output tile while it is still in registers, `t1` and `t2` never exist in memory.
That is **fusion**, and Chapter 2 shows why it is usually the biggest single win.

**Reason three: decisions nobody made.** Should a convolution's input be stored as NCHW or NHWC? Can the buffer for
`t1` be reused for some later tensor once `t2` has been computed? Which tile size suits this matrix shape? In eager
mode, each kernel makes its own local choice. A compiler sees the whole graph and can make choices that are good for
the whole program.

### What a deep-learning compiler is

A deep-learning compiler takes a model, captures it as a **graph** of tensor operations, **transforms** that graph,
and **generates** code that runs it. The same three-stage shape appears in every classic compiler:

```
 front end         middle end                    back end
 (capture)   ──►   (analyse and transform)  ──►  (generate code)
 source -> IR      IR -> better IR               IR -> machine code / kernels
```

The thing in the middle, the **intermediate representation** or IR, is the heart of the design. The front end's job is
to produce it; the back end's job is to consume it; the passes in the middle read and rewrite it. If the IR is good,
passes are short and obviously correct. If it is bad, every pass fights it.

Real systems you will compare with: **torch.compile** (PyTorch 2), where TorchDynamo captures Python bytecode into
FX graphs and TorchInductor lowers them to generated Triton kernels for GPUs and C++ with OpenMP for CPUs; **TVM**, an
Apache compiler that optimises a graph-level IR and then a loop-level tensor IR and can search for good schedules; and
**XLA** (JAX, TensorFlow) and **MLIR**, a framework for building compilers out of many IR "dialects".

You will build a small version of the first two. Small means: one model at a time, static shapes (perhaps a symbolic
batch size as a stretch), forward pass only, and a handful of operators. Small does not mean toy: the passes you write
are the same passes these systems run, and you will measure yourself against them.

### Check your understanding

1. Name the three costs eager execution pays that a whole-graph compiler can remove or reduce.
2. In `y = relu(x + 1) * 2`, how many intermediate tensors does eager mode write to memory? How many after fusion?
3. Why is launch overhead more important for small tensors than large ones?
4. What are the front end, middle end and back end of your compiler, and what does each produce?

---

## Chapter 2. Why is fusion the biggest win? Memory traffic and the roofline

In January you built a roofline model. This chapter uses it to answer one question: for a typical neural network, is
the time spent doing arithmetic, or moving data?

### Arithmetic intensity, again

Recall that **arithmetic intensity** is floating-point operations divided by bytes moved to and from main memory:

```
 intensity = FLOPs / bytes   (FLOP/byte)
```

A machine has a peak compute rate P (FLOP/s) and a peak memory bandwidth B (bytes/s). A kernel can run no faster than
`min(P, intensity × B)`. The **ridge point** `P / B` is the intensity at which a kernel stops being memory-bound.

Take an elementwise add of two fp32 tensors with N elements. It reads 2N × 4 bytes, writes N × 4 bytes, and does N
additions:

```
 FLOPs = N        bytes = 12N        intensity = 1/12 ≈ 0.083 FLOP/byte
```

A GPU's ridge point is typically tens of FLOP/byte for fp32 and much higher for tensor-core formats. Look up your own
card's numbers, or better, measure bandwidth with a copy kernel and compute with your March GEMM. Whatever your exact
numbers, 0.083 is far below the ridge point. An elementwise kernel's speed is set entirely by memory bandwidth. Making
its arithmetic faster changes nothing.

Now a matmul of two n × n fp32 matrices: 2n³ FLOPs and, at best, 3n² × 4 bytes moved. For n = 1024 that is about 2.1
GFLOP over about 12.6 MB, an intensity around 170 FLOP/byte. Large matmuls are compute-bound.

### What a transformer block is made of

A transformer block contains a few big matmuls (the QKV projection, the attention output projection, the two MLP
layers) and many small operations around them: layer normalisation, bias adds, GELU, residual adds, softmax scaling,
reshapes. The big matmuls are compute-bound and your March kernels handle them. The small operations are all
memory-bound, and in eager mode each one reads and writes a whole activation tensor.

Let us count for one layer normalisation followed by a residual add, on an activation of shape (8, 128, 512) in fp32.
That tensor is 8 × 128 × 512 × 4 = 2,097,152 bytes, 2 MiB. Call that one unit, A.

```
 unfused:
   mean     : read x (A)             write mean (tiny)
   var      : read x (A)             write var (tiny)
   normalise: read x (A)             write n (A)
   scale    : read n (A)             write s (A)
   residual : read s, r (2A)         write y (A)
   total ≈ 9A of DRAM traffic (6A read, 3A written)

 fused into one kernel (one row per thread block):
   read x, r (2A)  write y (A)       total ≈ 3A
```

Fusion cuts traffic by about two thirds, so these memory-bound operations could run up to about three times faster, and four kernel launches
disappear. The exact counts depend on how mean and variance are computed, but the shape of the argument does not.

This is the central insight of Horace He's essay "Making Deep Learning Go Brrrr From First Principles": time goes to
compute, to memory bandwidth, or to overhead, and for most operations in a network it is not compute. Fusion attacks
the second; graph capture attacks the third.

### How much can fusion save overall?

Here is how to estimate it for your model before writing any fusion pass, and you should do this estimate as part of
your design doc:

1. Walk the graph. For each node, compute bytes read and written assuming nothing is fused.
2. Sum bytes for all memory-bound nodes. Divide by your measured bandwidth. This is a lower bound on their time unfused.
3. Repeat assuming each group of adjacent memory-bound nodes becomes one kernel that reads only the group's external
   inputs and writes only its external outputs.
4. The difference is the most fusion can save on those nodes.

Your compiler will compute exactly these numbers, because the fusion pass needs them as its cost model (Chapter 7).

### Measuring rather than guessing

Check the estimate with a profiler (Nsight Systems, as in March). Achieved bandwidth = bytes moved / kernel time; if a
fused kernel gets close to your copy-kernel bandwidth, only moving fewer bytes can make it faster.

### Check your understanding

1. Compute the arithmetic intensity of `y = a * b + c` on fp32 tensors, unfused (two kernels) and fused (one kernel).
2. Why does speeding up the arithmetic in a GELU kernel usually not help?
3. A fused kernel moves 6 MiB and takes 10 µs. What bandwidth does it achieve, and how would you decide if that is good?
4. Why is a large matmul a poor candidate for "fusion to save bandwidth", but a good host for fused epilogues?

---

## Chapter 3. How do you turn Python code into a graph? Tracing and its limits

A model is written as ordinary Python: a class with a `forward` method that calls tensor operations. The compiler needs
a graph. How do you get from one to the other without writing a Python parser?

### Three ways to capture a model

1. **Parse the source.** Read the Python text and translate it. This is how `torch.jit.script` worked. It handles
   control flow, but it must understand every Python feature the model uses, which is a very large language.
2. **Trace.** Run the model once with special input objects that record every operation performed on them. This is
   how `torch.fx.symbolic_trace` and `torch.jit.trace` work, and how you will start. It is simple and handles any Python
   the model uses, but it only sees the one path the code took.
3. **Intercept bytecode.** TorchDynamo, the front end of torch.compile, hooks into CPython's frame evaluation (the
   mechanism in PEP 523), reads the bytecode of each function as it is about to run, and extracts the tensor operations
   into an FX graph. Where it meets something it cannot capture, it inserts a **graph break**: it compiles the part
   before, runs the awkward part in normal Python, and continues. It also records **guards**, conditions (such as input
   shapes and types) under which the captured graph stays valid. This is the most robust approach and by far the most
   work.

You will build option 2, because it teaches the core idea in an afternoon and is enough for the three models in the
project. Reading the TorchDynamo deep dive afterwards will then make sense.

### Proxy tensors

The trick of tracing is a class that pretends to be a tensor. Every operation on it, instead of computing, adds a node
to a graph and returns a new proxy that stands for the result.

```python
class Proxy:
    def __init__(self, graph, value):
        self.graph, self.value = graph, value      # value: an SSA Value in the graph

    def _op(self, op, *args, **attrs):
        ins = [a.value if isinstance(a, Proxy) else self.graph.const(a) for a in args]
        return Proxy(self.graph, self.graph.add(op, ins, attrs))

    def __add__(self, other):    return self._op("add", self, other)
    def __mul__(self, other):    return self._op("mul", self, other)
    def __matmul__(self, other): return self._op("matmul", self, other)
    def relu(self):              return self._op("relu", self)
    def reshape(self, *shape):   return self._op("reshape", self, shape=shape)
```

Your PyTorch-like modules (`Linear`, `LayerNorm`, `Conv2d`, `Attention`) store their weights as parameters. When
tracing, the tracer replaces each parameter with a proxy for a graph input or constant, and calls `forward` on input
proxies:

```python
def trace(module, input_specs):
    g = Graph()
    args = [Proxy(g, g.input(name, shape, dtype)) for name, shape, dtype in input_specs]
    for name, p in module.named_parameters():
        bind(module, name, Proxy(g, g.param(name, p)))
    out = module.forward(*args)
    g.set_outputs([out.value])
    return g
```

Tracing a two-layer MLP gives something like this (in the printed form you will design in Chapter 4):

```
graph mlp(%x: f32[8,784]) {
  %w1 = param "fc1.weight" f32[784,256]
  %b1 = param "fc1.bias"   f32[256]
  %0  = matmul %x, %w1         : f32[8,256]
  %1  = add %0, %b1            : f32[8,256]
  %2  = relu %1                : f32[8,256]
  %w2 = param "fc2.weight" f32[256,10]
  %b2 = param "fc2.bias"   f32[10]
  %3  = matmul %2, %w2         : f32[8,10]
  %4  = add %3, %b2            : f32[8,10]
  return %4
}
```

### What tracing cannot see

A trace records what happened, not what could have happened. Three consequences matter:

- **Control flow is flattened.** `if x.sum() > 0:` cannot be decided on a proxy, because the proxy has no value. Your
  tracer should raise a clear error when a proxy is converted to `bool`, rather than guess. Control flow on Python
  values (a loop over `range(num_layers)`) is fine: it is simply unrolled into the graph.
- **Shapes are baked in.** If you trace with batch size 8, the graph says 8. That is why torch.compile guards on shapes
  and recompiles when they change. A stretch goal for you is a symbolic batch dimension.
- **Side effects disappear.** A `print` inside `forward` runs once, during tracing, and is not in the graph.

These limits are not bugs in your tracer; they are the price of the approach. Write them down in your design doc, and
make the tracer fail loudly when it hits them.

### Importing instead of tracing

As a stretch goal, import graphs from `torch.fx.symbolic_trace`. The importer is mostly a long mapping table from
PyTorch operators to yours, and most of its bugs live in the corners: default arguments, in-place variants and
broadcasting.

### Check your understanding

1. Why does tracing handle `for i in range(n_layers)` without trouble, but not `if x.mean() > 0`?
2. What should your tracer do when a proxy is used as a Python `bool` or `int`? Why is a loud error better than a guess?
3. What is a guard in TorchDynamo, and why does a traced graph need something like it?
4. Trace by hand `y = relu(x @ w + b) * 2` and write the graph in the printed form above.

---

## Chapter 4. What should the IR look like? SSA graphs, verifiers and levels of abstraction

Every pass you write will read and rewrite the IR. So the question that decides how pleasant April is: what data
structure makes passes short and hard to get wrong?

### Values and operations

Your IR has two kinds of object:

- An **operation** (or node): an operator name such as `matmul`, a list of input values, attributes (such as an axis or
  a shape), and one or more output values.
- A **value**: the result of exactly one operation (or a graph input), with a type: a shape and a dtype.

```python
@dataclass(eq=False)
class Value:
    shape: tuple[int, ...]
    dtype: str
    producer: "Node | None"        # None for graph inputs
    users: list["Node"]            # who reads me

@dataclass(eq=False)
class Node:
    op: str
    inputs: list[Value]
    attrs: dict
    outputs: list[Value]
```

`eq=False` makes Python compare these objects by identity, which is what you want: two values with the same shape are
still different values.

### Static single assignment

The rule "every value is defined exactly once" is called **static single assignment**, or SSA. It comes from classic
compilers, where a variable that is assigned many times (`x = 1; x = x + 1`) is renamed into versions that are each
assigned once (`x1 = 1; x2 = x1 + 1`).

Why does it matter? Because it makes the most common question in a compiler trivial: "where did this value come from?"
With SSA, the answer is `value.producer`, one pointer. Without SSA, you would need to search backwards through the
program for the most recent assignment. And the opposite question, "who uses this value?", is `value.users`. These two
pointers are called **use-def** and **def-use chains**, and almost every pass is a walk along them.

A tensor dataflow graph without control flow is naturally SSA: each operation produces a new tensor. You get SSA for
free, as long as you never allow in-place updates in the IR. If the model does `x += 1`, the front end must turn it into
`x2 = add x1, 1`.

### Graph or list?

There are two common layouts:

```
 list of nodes in order (like FX, like LLVM basic blocks):
   %0 = matmul %x, %w
   %1 = add %0, %b
   %2 = relu %1

 sea of nodes (only the edges matter; order is implied by dependencies):
   x ─┐
      ├─ matmul ── add ── relu
   w ─┘           b ─┘
```

Keep both views: store nodes in a list in a valid **topological order** (every node after all its producers) because
that makes printing, interpreting and code generation simple; and keep users and producers so passes can walk edges.
When a pass inserts or removes nodes, re-sort or insert carefully, and let the verifier catch mistakes.

### The verifier

The verifier is the most important function you will write, and it is short. It checks the invariants every pass must
preserve:

```python
def verify(g):
    seen = set(g.inputs) | set(g.params)
    for n in g.nodes:
        for v in n.inputs:
            assert v in seen, f"{n.op} uses a value before it is defined"
            assert n in v.users, "users list out of date"
        for v in n.outputs:
            assert v.producer is n and v not in seen, "value defined twice"
            seen.add(v)
        check_types(n)                         # shapes and dtypes agree with the op's rule
    for v in g.outputs:
        assert v in seen
```

Run it after every pass, in every test. A pass that leaves a stale `users` list causes a wrong answer three passes
later; the verifier turns that into an error at the pass that caused it.

### The reference interpreter

The second most important function: an interpreter that runs any graph with NumPy, one node at a time.

```python
def interpret(g, inputs, params):
    env = dict(zip(g.inputs, inputs)) | params
    for n in g.nodes:
        env[n.outputs[0]] = NUMPY_IMPL[n.op](*[env[v] for v in n.inputs], **n.attrs)
    return [env[v] for v in g.outputs]
```

It is slow and obviously correct. Every optimisation you write later will be judged against it.

### Levels of IR and lowering

A single IR rarely suits every stage. Real compilers have several levels and **lower** from one to the next, each step
making more decisions explicit:

```
 graph level:  matmul, layernorm, gelu         (what to compute, whole tensors)
     │  lowering: fusion groups, layouts chosen, buffers assigned
 kernel level: kernel(fused: add+gelu), call gemm(...)   (which kernels, which buffers)
     │  lowering: loops, tiles, threads
 loop level:   for i in 0..M: for j in 0..N: ...        (how, in which order, on which core)
     │
 source code:  C++ / CUDA / Triton
```

TVM's graph-level IR (Relay, later Relax) lowers to TensorIR loops. XLA lowers HLO to LLVM IR. MLIR makes this idea its
core design: many dialects at different levels, with lowering passes between them. In your compiler, two levels are
enough: a graph level where passes run, and a scheduled kernel level that codegen walks. Resist designing more levels
until a pass needs them.

A good rule from MLIR's design: a high-level operation such as `layernorm` should stay high-level as long as some pass
benefits from knowing what it is. Lower it too early, into mean, subtract, square and so on, and the layout pass must
reason about six nodes instead of one.

### Check your understanding

1. What two pointers does SSA make cheap, and which pass needs each?
2. Why must in-place updates be removed by the front end?
3. List four invariants your verifier checks. Which bug does each one catch?
4. Give one advantage of keeping `layernorm` as a single operation until late, and one advantage of decomposing it early.

---

## Chapter 5. How does the compiler know every shape? Shape inference and dataflow analysis

To plan memory, you need each tensor's size. To pick a layout, you need its dimensions. To generate a loop, you need
its bounds. Where do all those numbers come from, when the model only told you the input shape?

### Forward propagation

Each operator has a **shape rule**: given input shapes and attributes, it returns the output shape, or reports an error.
Shape inference walks the graph in topological order and applies the rules:

```python
SHAPE_RULES = {
    "matmul":  lambda a, b: (*broadcast(a[:-2], b[:-2]), a[-2], b[-1]) if a[-1] == b[-2] else error("K mismatch"),
    "add":     lambda a, b: broadcast(a, b),
    "relu":    lambda a: a,
    "sum":     lambda a, axis, keepdim: reduce_shape(a, axis, keepdim),
    "reshape": lambda a, shape: shape if prod(a) == prod(shape) else error("size mismatch"),
}
```

Because the graph is in topological order, each node's input shapes are already known when you reach it. One pass over
the list is enough.

### Broadcasting, carefully

Broadcasting is where most shape bugs hide. NumPy's rule: align shapes from the right; two dimensions are compatible if
they are equal or one of them is 1; the result takes the larger.

```
 (8, 128, 512) + (512,)        -> (8, 128, 512)
 (8, 1, 512)   + (1, 128, 1)   -> (8, 128, 512)
 (8, 128)      + (128, 8)      -> error
```

Write broadcasting once, test it against NumPy's own `np.broadcast_shapes` with Hypothesis-generated shapes, and use it
everywhere. Broadcasting also matters later: when you fuse `add(x, b)` where `b` has shape (512,), the generated kernel
must index `b` by the last coordinate only. A broadcast input means a stride of 0 in the broadcast dimensions, an idea
you will reuse in Chapter 8.

### Dataflow analysis, the general idea

Shape inference is one example of a more general technique called **dataflow analysis**. You attach a fact to every
value ("its shape is (8, 512)", "it is a constant", "it is still needed after node 7") and compute facts from neighbours
with a **transfer function**, repeating until nothing changes.

Two directions exist:

```
 forward analyses  : facts flow from inputs to outputs     (shapes, constants, value ranges)
 backward analyses : facts flow from outputs to inputs     (liveness: "will this value be read later?")
```

In a graph without loops, one pass in topological order (forward) or reverse topological order (backward) reaches the
answer. Classic compilers deal with loops in control flow and need a **worklist** that iterates to a fixed point; that
is the theory you will find in *Engineering a Compiler*. You do not need fixed points this month, but knowing the
general shape helps you recognise that constant folding (Chapter 6) and liveness (Chapter 9) are the same kind of thing
as shape inference.

### Liveness, as a preview

Liveness is the backward analysis you will need for memory planning. A value is **live** from the node that defines it
to the last node that reads it. Walking the node list once in reverse:

```python
def last_use(g):
    last = {}
    for i in reversed(range(len(g.nodes))):
        for v in g.nodes[i].inputs:
            last.setdefault(v, i)        # first time we see it from the end = its last use
    for v in g.outputs:
        last[v] = len(g.nodes)           # outputs live to the end
    return last
```

### Shapes as numbers or as symbols

Your MVP uses concrete integers. The stretch goal is a symbolic batch size, `("B", 128, 512)`, where the rules do
arithmetic on symbols and buffer sizes become expressions. torch.compile does this at full scale with symbolic shapes,
and even a small version shows why dynamic shapes are hard.

### Check your understanding

1. Compute the output shape of `matmul` on (4, 1, 16, 32) and (3, 32, 8). Show each step.
2. Why can shape inference finish in one pass on your graphs, while a classic compiler may need a worklist?
3. Is liveness a forward or a backward analysis? Why?
4. What extra problem does memory planning face when the batch size is a symbol?

---

## Chapter 6. How do you change a graph without breaking it? Passes, cleanup and testing

A pass is a function from a graph to a graph that computes the same thing, better. "The same thing" is the hard part.
How do you write passes you can trust?

### The pass manager

Keep passes small and single-purpose, and run them through one driver:

```python
PIPELINE = [ConstantFold(), DeadCodeElim(), CSE(),      # cleanup
            SelectLayout(),                             # inserts transposes (Chapter 8)
            ConstantFold(), DeadCodeElim(),             # fold transposes of weights away
            Fuse(),                                     # absorbs the remaining transposes
            PlanMemory()]                               # on the kernel-level graph (Chapter 9)

def run_pipeline(g, check_inputs=None):
    for p in PIPELINE:
        before = g.copy() if check_inputs else None
        g = p.run(g)
        verify(g)
        if check_inputs:
            assert allclose(interpret(g, *check_inputs), interpret(before, *check_inputs)), p.name
        dump(g, f"after_{p.name}.txt")         # readable IR for debugging
    return g
```

The order is not arbitrary, and Chapters 8 and 9 explain each choice. Layout selection runs before fusion so that fusion
can absorb the transposes it inserts. Constant folding runs a second time after layout selection, because layout
selection is what creates `transpose(weight)` nodes, and only folding turns them into pre-transposed constants. Memory
planning runs last, on fused kernels. Note one limit of this loop: the interpreter computes every value in its own
NumPy array, so it cannot see the arena offsets that `PlanMemory` chooses. Chapter 9 adds a separate check for those.

Three habits are built into this loop: verify after every pass, compare with the interpreter after every pass in tests,
and dump the IR so you can read what each pass did. When something goes wrong, you diff two text files.

### Dead-code elimination

A node is dead if none of its outputs is used and it has no side effects. Remove it, then check whether its inputs have
become dead too. Walking the nodes in reverse order does this in one sweep:

```python
def dce(g):
    live = set(g.outputs)
    keep = []
    for n in reversed(g.nodes):
        if any(v in live for v in n.outputs):
            keep.append(n)
            live.update(n.inputs)
        else:
            detach(n)                     # remove n from its inputs' users lists
    g.nodes = keep[::-1]
    return g
```

Tracing records unused operations and other passes leave orphans, so DCE runs again after most passes.

### Constant folding

If every input of a node is a constant, compute the node now with the interpreter and replace it with a constant. In a
model, weights are constants for inference, so whole chains fold:

```
 before:  %wt = transpose %w            (w is a parameter)
          %y  = matmul %x, %wt
 after:   %wt = const <w transposed>
          %y  = matmul %x, %wt
```

Now the transpose happens once at compile time instead of on every call. Folding is cheap, so run it more than once: any
pass that adds nodes over constants (Chapter 8's layout pass is the main one) gives it new work. Two cautions. Folding
can grow the model: if a node broadcasts a small constant to a huge shape, storing the result costs memory, so do not
fold when the output is much larger than the inputs. And folding must compute in the same dtype the runtime would;
folding fp16 arithmetic in fp64 gives different rounding.

### Common-subexpression elimination

Two nodes with the same operator, the same inputs and the same attributes compute the same value. Keep one and point
the other's users at it. Use a dictionary keyed by `(op, tuple(id(v) for v in inputs), frozen(attrs))`. This catches,
for example, attention code that computes the same scaling or reshape twice.

The helper every rewrite needs is "replace all uses of value A with value B", which updates each user's input list and
the users lists of both values. Write it once and test it well.

### Pattern rewriting

Many optimisations are local patterns: `mul(x, 1) -> x`, `transpose(transpose(x)) -> x`. Write a small rewrite engine,
a list of (match, replace) rules applied until nothing changes, as MLIR's pattern rewriter does at scale. Make every
rule shrink the graph by some measure, or the loop may never stop.

### Testing passes: differential and property-based

How do you know a pass is correct on graphs you did not think of? Two techniques from February apply directly:

- **Differential testing.** Run the original and the transformed graph on the same random inputs through the
  interpreter, and compare. This is what the pass manager does above.
- **Property-based testing.** Use Hypothesis to generate random well-typed graphs: pick an operator, pick inputs from
  existing values with compatible shapes, repeat. Then check that every pass preserves the interpreter's output and the
  verifier's invariants. When Hypothesis finds a failure, it shrinks it to a small graph, often three or four nodes,
  that you can read.

Floating point needs care. Fusion and reordering change rounding, so compare with a relative tolerance (the project
uses 1e-4 for fp32) and make the random inputs well scaled. A test that fails because of tolerance on a valid
transformation teaches you nothing; a test that passes with a tolerance of 1.0 teaches you less.

### Check your understanding

1. Why does DCE walk the nodes in reverse?
2. Give a case where constant folding makes the compiled model worse.
3. CSE merges two `dropout` nodes in training mode. What went wrong, and how would you mark such operations?
4. Why is a shrunken failing case from Hypothesis more useful than a failing transformer block?

---

## Chapter 7. Which operations should become one kernel? Operator fusion

Chapter 2 showed that fusion saves memory traffic. But you cannot fuse everything into one giant kernel. Which groups
are legal, which are profitable, and how does a pass find them?

### Three kinds of fusion

Classify each operator by how its output elements depend on its input elements:

```
 elementwise   out[i] depends on in[i]                  add, mul, relu, gelu, cast
 reduction     out[i] depends on a whole row of in      sum, max, mean, softmax's denominators
 heavy         out[i,j] depends on a row and a column   matmul, conv
```

This gives three fusion patterns that cover most of the benefit:

1. **Elementwise chains.** Any chain of elementwise ops on the same shape becomes one loop: read the inputs once, apply
   every op in registers, write once. This is always legal and almost always profitable.
2. **Elementwise into a reduction (and out of it).** `sum(x * x)` can compute the square inside the reduction loop.
   Softmax and layer normalisation are reductions with elementwise work before and after, and are best done as one
   kernel that processes one row per thread block, as you did in March.
3. **Epilogues on heavy ops.** A matmul or convolution computes an output tile in registers before writing it. Bias
   add, activation, residual add and casts can be applied to that tile before the write. This is called **epilogue
   fusion**, and libraries such as CUTLASS are built around it. You need your March GEMM to accept an epilogue, either
   as a template parameter in CUDA or as generated code in Triton. Apply it only once the output tile is complete,
   after the **last** K block. If a kernel accumulates C over several K blocks (a CPU GEMM that adds each K panel's
   contribution into C in memory, as BLIS-style kernels do, or a split-K GPU kernel), then `relu` applied after an
   early block clips a partial sum and the result is wrong, and a bias added per block is added several times.

### Legality: the cycle rule

Fusing two nodes is only legal if the result is still a valid graph. The danger is a cycle:

```
     A ──► B ──► C
     └──────────►┘

 Fusing A and C into one kernel {A, C}:  {A,C} needs B's output, and B needs {A,C}'s output.
 That is a cycle; no order of kernels can run it.
```

The rule: you may fuse a producer P into a consumer C only if there is no other path from P to C that goes through a
node outside the group. Check it with a reachability search before every merge.

A second legality rule concerns reductions. A consumer that needs the *whole* reduced result (for example, dividing
every element by a row sum) cannot be fused into the same loop that is still computing that sum, unless the kernel is
structured to finish the reduction first, as a row-wise softmax kernel does. Your fusion pass should allow
"reduction then elementwise" only where it knows how to generate that two-phase kernel.

### Profitability: a bytes-moved cost model

A legal fusion is not always a good one. Examples where it hurts:

- **Recomputation.** If an expensive elementwise value is used by two consumers in different kernels, fusing it into
  both computes it twice. Usually fine for `relu`, questionable for `exp` over a large tensor.
- **Fusing into a matmul's input.** Applying an elementwise op to a matmul input inside the matmul loop repeats it for
  every output tile that reads that input. Fuse into the output (epilogue), not the input, unless you have measured it.
- **Register pressure.** A fused kernel holding too many live values spills on the GPU and slows down.

So give the pass a cost model. The simplest one that works: estimated time = bytes moved / bandwidth for memory-bound
kernels, FLOPs / peak for compute-bound ones, plus a fixed launch cost per kernel. Measure the bandwidth, peak and
launch cost on your machine with microbenchmarks. Accept a merge only if it lowers the estimate.

### A greedy fusion algorithm

```python
def fuse(g):
    group = {n: Group([n]) for n in g.nodes}
    for n in g.nodes:                                  # topological order
        for v in n.inputs:
            p = v.producer
            if p is None or group[p] is group[n]:
                continue
            if fusible(group[p], group[n]) and no_cycle(g, group, p, n) and cheaper(group[p], group[n]):
                merge(group, group[p], group[n])
    return build_kernel_graph(g, group)
```

Inductor and TVM both started from rules of this shape (TVM classifies operators into patterns such as injective,
reduction and "out-elementwise-fusable", and fuses by those patterns). Greedy is not optimal, but it is predictable and
easy to debug. Print each merge with its reason; you will read that log often.

### What it looks like after fusion

For the MLP from Chapter 3:

```
 before: matmul ── add ── relu ── matmul ── add            5 kernels
 after:  gemm[epilogue: +b1, relu] ── gemm[epilogue: +b2]  2 kernels
```

For a transformer block, expect the launch count to fall by well over half. Measure it: the project's done-when item
asks you to report the count before and after.

### Check your understanding

1. Classify `gelu`, `softmax`, `conv2d`, `transpose` and `layernorm` as elementwise, reduction or heavy. Is transpose
   really elementwise?
2. Draw a three-node graph where fusing two nodes creates a cycle.
3. Why is epilogue fusion usually profitable while "prologue" fusion into a matmul input often is not?
4. Write the bytes-moved estimate for `relu(x + b)` unfused and fused, with x of shape (1024, 1024) in fp32.

---

## Chapter 8. Where should each number sit in memory? Layout selection

A tensor of shape (N, C, H, W) is a four-dimensional idea stored in one-dimensional memory. Which element sits next to
which is a choice, and a kernel can be several times faster or slower depending on it. Who makes the choice?

### Strides

A **layout** maps an index to a memory offset. For dense tensors it is described by **strides**: offset = Σ index[k] ×
stride[k].

```
 shape (N, C, H, W) = (1, 3, 2, 2)

 NCHW (contiguous): strides (12, 4, 2, 1)   memory: R R R R G G G G B B B B
 NHWC (channels last): strides (12, 1, 6, 3) memory: R G B R G B R G B R G B
```

Same shape, same values, different order in memory. A **transpose** in the IR can then be either a real copy into a new
order, or just a change of strides on the same memory (a "view"). Broadcasting, from Chapter 5, is a stride of 0.

### Why the layout matters

Every kernel you wrote in January and March assumed some layout. The innermost loop of a fast kernel walks memory
contiguously so that cache lines and SIMD vectors (on the CPU) or coalesced warps (on the GPU) are fully used.

- A convolution implemented as an implicit GEMM reduces over channels at each pixel. In NHWC, the channels of one pixel
  are contiguous, so the reduction reads contiguous memory. That is why GPU libraries generally prefer NHWC for
  tensor-core convolutions, and PyTorch offers a `channels_last` memory format.
- Your January GEMM may want B transposed so both operands are read along rows. A `Linear` layer stores its weight as
  (out, in), and `x @ W.T` is exactly that case.

### Layout as a graph problem

The pass must pick a layout for every value. If a producer writes NCHW and a consumer wants NHWC, someone must pay for a
conversion: a transpose kernel that reads and writes the whole tensor. The decision looks like this:

```
 conv (wants NHWC) ── relu ── conv (wants NHWC) ── flatten (wants NCHW order) ── linear
```

Elementwise ops like relu do not care about layout; they can run in whatever layout their input has. So the best plan
is: convert the input to NHWC once at the start, run both convs and the relu in NHWC, and convert once before flatten.
The naive plan converts around each conv, and pays four conversions instead of two.

A simple algorithm that works well for your models:

1. Each heavy op states its preferred layouts for inputs and outputs (from benchmarks of your kernels).
2. Layout-agnostic ops (elementwise, many reductions along known axes) **propagate** the layout of their input.
3. Where a value's layout differs from what its consumer wants, insert an explicit `transpose` node.
4. Run the cleanup passes: `transpose(transpose(x))` with inverse permutations cancels, and transposes of constants
   fold away at compile time. Pre-transposed weights cost nothing at run time.
5. Compare total estimated cost (Chapter 7's cost model, now counting conversion bytes) with the all-NCHW plan, and
   keep the cheaper one.

This is a heuristic; production compilers also combine heuristics with measurement. Record the chosen plan in the
IR dump.

### Order of passes

Layout and fusion interact. A transpose that becomes a separate kernel costs a full read and write; a transpose fused
into an elementwise kernel just changes how that kernel indexes its input, and can be almost free. Run layout selection
before fusion, so fusion can absorb the inserted transposes into neighbouring kernels. Then run constant folding and
dead-code elimination again before fusion: transposes of weights become constants (step 4 above), and only transposes of
activations are left for fusion to absorb. This is the order in Chapter 6's pipeline. Test whether the other order gives
a better result on your models, and record what you find. Pass ordering decisions like this are a classic compiler
trade-off: there is no order that is best for every program.

### Check your understanding

1. Write the strides of a (2, 3, 4) contiguous tensor and of its transpose with dimensions swapped as (4, 3, 2) as a view.
2. Why can relu run in any layout but `flatten` cannot?
3. Explain why a transpose of a weight costs nothing at run time after constant folding.
4. Give one reason to run layout selection before fusion, and one risk of doing so.

---

## Chapter 9. How little memory can the model run in? Memory planning

Eager PyTorch allocates every intermediate tensor when it is created and frees it when Python drops the last reference,
through a caching allocator. A compiler knows the whole program in advance. Can it do better?

### Live ranges

From Chapter 5, each intermediate value has a **live range**: from the node that writes it to the last node that reads
it. Two values whose live ranges do not overlap can share the same memory.

A worked example, a chain of six nodes with these output sizes (in MiB) and last uses:

```
 node   writes   size   last read by
  0      t0       4      node 1
  1      t1       4      node 2, node 4
  2      t2       8      node 3
  3      t3       2      node 4
  4      t4       4      node 5
  5      t5       1      (graph output)

 time ->   0    1    2    3    4    5
 t0       [====]
 t1            [==============]
 t2                 [====]
 t3                      [====]
 t4                           [====]
 t5                                [==]
```

One buffer per value needs 4 + 4 + 8 + 2 + 4 + 1 = 23 MiB. The peak of simultaneously live data is the true lower
bound. At node 2, t1 and t2 are live (12 MiB); at node 3, t1, t2 and t3 are live (14 MiB, since t2 is read by node 3
while t3 is written). That is the peak here. A good planner gets close to it.

Be precise about when a value's range ends. A node's inputs and outputs are live at the same time while the node runs
(unless the operation is safe to run **in place**), so a value's range includes the node that last reads it. Off-by-one
errors here are the classic memory-planning bug: the planner reuses a buffer one node too early, and the result is
silently wrong for some inputs.

The reference interpreter cannot catch this. It gives every value its own NumPy array and never looks at offsets, so a
wrong plan and a right plan interpret identically. The end-to-end test of generated code might catch it, but only if
the overwritten bytes happen to change the output for the inputs you tried. Check the plan directly instead, with a
**plan verifier** that runs after `PlanMemory` and knows nothing about how the plan was made:

```python
def verify_plan(values):                  # each value: offset, size, start, end (inclusive)
    for a, b in itertools.combinations(values, 2):
        live_together = a.start <= b.end and b.start <= a.end
        same_bytes = a.offset < b.offset + b.size and b.offset < a.offset + a.size
        if live_together and same_bytes and not allowed_in_place(a, b):
            raise PlanError(f"{a.name} and {b.name} share bytes while both are live")
```

Live ranges here include the node that last reads a value, and `allowed_in_place` permits only the in-place case
described below. The check is quadratic, which is fine for graphs of a few thousand values. Run it in every test, and
run it on Hypothesis's random graphs too: a buggy planner fails it deterministically, without needing an unlucky input.

### Packing buffers into an arena

The planner's output is one large **arena** per graph and an offset for each value. The problem is like packing
rectangles: each value is a rectangle with a time extent (its live range) and a size, and you choose its vertical
position (its offset) so no two overlapping rectangles collide. Finding the smallest arena is NP-hard in general, but
simple greedy methods are close in practice.

**Greedy by size**, a method used in production inference runtimes:

```python
def plan(values):                         # each value: size, start, end
    placed = []
    for v in sorted(values, key=lambda v: -v.size):
        offset = 0
        for p in sorted((p for p in placed if overlaps(p, v)), key=lambda p: p.offset):
            if offset + v.size <= p.offset:
                break                     # fits in the gap before p
            offset = max(offset, p.offset + p.size)
        v.offset = offset
        placed.append(v)
    return max(v.offset + v.size for v in placed)
```

Large tensors are placed first because they are hardest to fit; small ones fill the gaps. On the example above, place
t2 (8) at 0; t0 (4) does not overlap t2 in time, so it also goes at 0; t1 overlaps t2, so it goes at 8; t4 overlaps t1
at node 4, so it goes at 0 (t2 is dead by then); t3 overlaps t2, t4 and t1, so it goes at 12; t5 overlaps t4, so it goes at
4. The arena is 14 MiB, exactly the peak, against 23 MiB naive. Work through it yourself with the code.

### In-place operations

An elementwise op whose output has the same size and layout as an input, and whose input has no later readers, can
write its output over its input. This turns `relu(x)` into zero extra memory. Mark which ops allow it, and let the
planner give the output the same offset as the input when the input's range ends at this node. Do not do this for
values that are graph inputs or that alias them; the caller owns that memory.

### What fusion changes

Fusion removes intermediate values altogether: they live in registers inside a kernel and never need an arena slot.
So run memory planning after fusion, on the kernel-level graph. Report both effects separately in your benchmarks:
bytes saved by fusion (values that disappeared) and bytes saved by reuse (values that shared space).

### Why bother?

A smaller arena lets larger batches fit, and a fixed arena removes allocator calls at run time. Fixed addresses also
make the run replayable with CUDA Graphs, which is what torch.compile's "reduce-overhead" mode uses to cut launch
overhead.

### Check your understanding

1. Recompute the naive total and the peak if t3 were also read by node 5.
2. Why must a value's live range include the node that last reads it? Why can the reference interpreter not detect a
   plan that breaks this rule, and what does the plan verifier check instead?
3. Why does greedy-by-size place large values first?
4. Which values may never be updated in place, and why?

---

## Chapter 10. How does a graph become code? Lowering, schedules and codegen

You now have a graph of kernels with layouts and arena offsets. How does it turn into C++ and CUDA, and why do Halide
and TVM insist on separating "what" from "how"?

### Algorithm versus schedule

Halide's key idea: describe the **algorithm** (what each output element is) separately from the **schedule** (loop
order, tiling, vectorisation, parallelism, and which stages are computed together). A 3×3 blur is one line of
algorithm, and many very different loop nests that compute it, some many times faster than others. TVM brought the same
split to deep learning: a tensor expression says `C[i, j] = sum(A[i, k] * B[k, j])`, and a schedule splits, reorders,
binds loops to GPU threads and caches tiles in shared memory. Because the schedule cannot change the result, you can
search over schedules freely; AutoTVM and Ansor do this with measurement and learned cost models.

You met this split already, by hand. Your January GEMM and your naive triple loop compute the same algorithm; the
difference is the schedule (blocking, packing, vectorising, threading). In this project you **reuse** those hand
schedules for matmul and convolution by calling your kernels, and you **generate** only the simple kernels:
fused elementwise and row reductions, whose schedule is easy (one loop, vectorised or one thread per element; one row
per thread block). That is a deliberate trade-off. Generating fast GEMMs from scratch is a research project; generating
correct, bandwidth-bound fused loops is a week.

### Generating a fused elementwise kernel

A fused group is a small expression tree over its external inputs. Codegen turns it into one loop body, using the
strides from Chapter 8 to index each input (a stride of 0 for broadcast dimensions):

```python
def emit_expr(node, env):
    args = [env[v] for v in node.inputs]
    return {"add": "({} + {})", "mul": "({} * {})",
            "relu": "fmaxf({}, 0.0f)", "gelu": "gelu_f({})"}[node.op].format(*args)
```

For the CPU target the output looks like this (the compiler writes it; you read it):

```cpp
extern "C" void k3_bias_gelu(const float* __restrict t0, const float* __restrict b,
                             float* __restrict out, int64_t rows) {
  #pragma omp parallel for
  for (int64_t r = 0; r < rows; ++r)
    #pragma omp simd
    for (int64_t c = 0; c < 512; ++c)
      out[r*512 + c] = gelu_f(t0[r*512 + c] + b[c]);
}
```

The column count (512) is a compile-time constant here, which lets the C++ compiler unroll and vectorise the inner loop
without a remainder. The row count stays a run-time argument: the outer loop is split across threads anyway, so a
constant buys little there, and the same kernel then serves every batch size. `extern "C"` turns off C++ name mangling,
so the symbol in the library is plainly `k3_bias_gelu` and Python can find it by that name. For the GPU target, emit a
Triton kernel (one program per block of elements, with `tl.load`, arithmetic and `tl.store` and masks for the last
block) or CUDA C++ with one thread per element. Triton is easier to generate because it handles vectorisation and memory
coalescing within a block for you; this is also why Inductor emits Triton.

### Generating the host program

The rest of codegen is a straight walk over the kernel graph in order. For each kernel: compute input and output
pointers as `arena + offset`, then emit a call.

```cpp
extern "C" void run(const float* x, float* y, char* arena, const float* const* w) {
  float* t0 = (float*)(arena + 0);                    // offset 0 from the memory planner
  gemm_bias_relu(x, w[0], w[1], t0, 8, 256, 784);     // January kernel, epilogue after the last K block
  gemm_bias(t0, w[2], w[3], y, 8, 10, 256);           // w[]: fc1_t, fc1_b, fc2_t, fc2_b, in a fixed order
}
```

Every function Python calls must be `extern "C"` and take only plain C types: pointers, integers and floats. `ctypes`
looks symbols up by their C name and knows nothing about C++ references, classes or overloading, so a
`const Weights&` parameter or a mangled name cannot be called from it. Pass the weights as an array of pointers in an
order the compiler records next to the library. The January and March kernels you call must also be declared
`extern "C"` in their headers, or linked as C++ with matching declarations.

Then compile it (call `c++ -O3 -march=native -fopenmp -shared -fPIC`, or `nvcc -shared -Xcompiler -fPIC` for CUDA),
load the shared library with `ctypes`, and wrap it in a Python callable. `-fPIC` makes position-independent code, which
a shared library needs because it is loaded at an address chosen at run time; without it the link can fail with a
"recompile with -fPIC" error, depending on your toolchain's defaults. In Python, set each function's `argtypes`
(for example `ctypes.POINTER(ctypes.c_float)` and `ctypes.c_int64`) and `restype = None`, so arguments are converted
correctly instead of guessed. Cache compiled libraries by a hash of the generated source, so that recompiling an
unchanged graph is instant.

### Lowering, the general lesson

Each step in this chapter made one kind of decision explicit: which kernels exist, where each buffer lives, what each
loop does. That is what lowering means. Keep each step dumb and checkable. If generated code is wrong, you should be
able to point at one decision in one dump and say "this is where it went wrong". When you get stuck, look at
Inductor's output for the same model (set `TORCH_LOGS="output_code"`) and compare its generated kernels with yours.

### Check your understanding

1. Give one schedule change for GEMM and explain why it cannot change the result (in exact arithmetic).
2. Why is the column count emitted as a constant while the row count is a run-time argument, and what would be lost by
   making every shape a constant?
3. Why does generating Triton take less effort than generating CUDA C++ for a fused elementwise kernel?
4. What does the generated host program need from the memory planner, and from the layout pass?
5. Why must `run` be declared `extern "C"`, and why does it take an array of weight pointers instead of a C++ struct
   reference?

---

## Chapter 11. How would a senior engineer run this project?

You now know the parts. How do you turn them into a month of work that ends with a result you can defend?

### Write the design doc first

One or two pages, before code: the operators you support (and the ones you will not), the IR's data structures and
invariants, the pass order, the two targets, the three test models, and the questions you are unsure of. Include the
bytes-moved estimate from Chapter 2 for the transformer block. It predicts what fusion can win, so you will know
whether your measured result is plausible.

### Build the checker before the optimiser

The order of milestones is deliberate. The verifier, the interpreter and the random-graph generator come before any
optimisation. Senior engineers build the oracle first because every later step is judged against it. A compiler pass
that cannot be checked will eventually be wrong, and you will not know.

### Baselines, fairly

Three baselines frame your numbers: eager PyTorch (the floor), torch.compile with Inductor (the state of the art you
can install), and TVM (a different design). Fair means:

- same machine, same dtype, same input shapes, same threads (set the CPU thread count explicitly for all of them);
- warm-up runs before timing, because compilers compile on the first call and caches start cold;
- `torch.cuda.synchronize()` or CUDA events around GPU timing, because launches are asynchronous;
- many runs (at least 100), reporting the median and a spread, not the best run;
- the baseline configuration written down (for example torch.compile's `mode`, and the TVM version and tuning budget).

TVM's Python API has changed between versions (its graph-level IR moved from Relay to Relax), so pin the version you
install and follow that version's tutorial for importing a PyTorch model. If you cannot get TVM to build or import a
model in a few hours, report that honestly and benchmark what you can; that is also a finding.

### Measure each pass on its own

The table that convinces a reader is an ablation: run with all passes off, then switch each on one at a time, and
record latency, kernel launches, arena bytes and estimated DRAM bytes. This shows which ideas mattered on your models.
It also exposes surprises, such as layout selection helping on CPU but not GPU.

### Expected failure modes

- **Silent wrong answers.** Buffer reuse one node too early, a broadcast indexed with the wrong stride, a fused
  reduction that reads partial results, an epilogue applied to a partial sum. Defence: interpreter comparison on every
  test and random graphs, plus the plan verifier from Chapter 9, since the interpreter never sees arena offsets.
- **Numerical drift.** Fused and reordered arithmetic rounds differently. Defence: relative tolerances chosen per dtype,
  and inputs that are well scaled.
- **Overfitting to one model.** Passes that only work on the transformer block. Defence: three models and random graphs.
- **Benchmark mistakes.** Timing compile time as run time, or comparing a tuned baseline with an untuned one.

### Trade-offs to state in the write-up

Ahead-of-time static shapes versus flexibility; library kernels versus generated kernels; greedy fusion versus search;
compile time versus run time. None has a right answer in general. Say which you chose, why, and what the numbers say.

### Check your understanding

1. Why does the interpreter come before the first optimisation pass?
2. List four things that must match for a benchmark against torch.compile to be fair.
3. What does a one-pass-at-a-time ablation show that a single before-and-after number hides?

---

## Chapter 12. Which chapters does each milestone need?

| Milestone | Hours | Read first | What to have before you start |
|---|---|---|---|
| m1. Front end and SSA graph IR | 24 | Ch 1, 3, 4 | The three models written in your PyTorch-like API |
| m2. Shape inference and cleanup passes | 20 | Ch 5, 6 | Verifier and interpreter from m1, Hypothesis installed |
| m3. Layout selection and fusion | 28 | Ch 2, 7, 8 | Measured bandwidth, peak FLOP/s and launch cost on both machines |
| m4. Memory planning and codegen | 30 | Ch 9, 10 | January and March kernels built as libraries with a C interface |
| m5. Benchmarks against Inductor and TVM | 18 | Ch 11 | torch.compile and a pinned TVM version working on the same models |

**Pacing.** April gives you about 4.3 weeks, so 120 hours is about 28 hours a week. At that pace m1 (24 h) takes most
of week 1; m2 (20 h) runs from the end of week 1 to the middle of week 2; m3 (28 h) runs to the middle of week 3; m4
(30 h) runs into the second half of week 4; and m5 (18 h) takes the rest of the month. If m3 or m4 overruns, keep the
verifier, the interpreter check and the plan verifier, and cut a stretch goal instead.

Chapter 2 is worth rereading before m5: the roofline is how you explain the benchmark numbers, not just how you predict
them.

---

## Further reading

From the Library:

- *Machine Learning Compilation (online course)*: the whole pipeline, with TVM, in lectures and notebooks.
- *Making Deep Learning Go Brrrr From First Principles* (Horace He): compute, memory and overhead.
- *Halide: A Language and Compiler for Optimizing Parallelism, Locality, and Recomputation in Image Processing
  Pipelines*: the algorithm and schedule split.
- *TVM: An Automated End-to-End Optimizing Compiler for Deep Learning* and *TVM Design and Architecture*.
- *PyTorch 2: Faster Machine Learning Through Dynamic Python Bytecode Transformation and Graph Compilation*, *TorchInductor:
  a PyTorch-native Compiler with Define-by-Run IR and Symbolic Shapes*, *TorchDynamo Deep Dive* and the *torch.compiler
  documentation*.
- *Engineering a Compiler (3rd ed.)*: SSA, dataflow analysis and classic passes.
- *tinygrad abstractions3: front to back*: a whole small compiler stack in one readable file.
- *MLIR Rationale* and *Bufferization*: how a production compiler framework thinks about IR levels and memory.
- *Ansor: Generating High-Performance Tensor Programs for Deep Learning*: schedule search, for after this month.

Official sources: the PyTorch documentation for torch.compile and torch.fx, the Apache TVM documentation for the version
you install, the Triton tutorials, and the NVIDIA CUDA programming guide.
