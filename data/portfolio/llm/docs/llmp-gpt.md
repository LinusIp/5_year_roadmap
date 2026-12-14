# gpt: GPT and BPE tokenizer from scratch

**Goal.** Write a byte-level BPE tokenizer and a decoder-only Transformer with RoPE, RMSNorm, SwiGLU and your own AdamW, train it on TinyStories, then load real Llama or Qwen weights into your code and match Hugging Face.

**Why.** Every later project serves, speeds up or fine-tunes a model like this one. Matching Hugging Face logits with real weights proves your implementation is not just plausible but exact.

**Scope.** MVP: byte-level BPE, a decoder-only Transformer with RoPE, RMSNorm and SwiGLU, your own AdamW, a TinyStories run and real-weight loading. Stretch: a KV cache for generation. Out of scope: multi-GPU training.

**Architecture.** Text is split into bytes and merged into tokens by the learned BPE merges. Tokens are embedded and pass through a stack of blocks, each with RMSNorm, causal self-attention with rotary position embeddings, and a SwiGLU feed-forward layer, joined by residual connections. A final norm and projection give next-token logits, trained with cross-entropy and AdamW.

**Stack.** Python, PyTorch, TinyStories, Hugging Face transformers (reference), pytest.

**Milestones.** BPE tokenizer (7 h) · Transformer model (8 h) · Training loop (8 h) · Real weights (7 h) · Total 30 h.

**Done when.** The CS336 Assignment 1 unit tests pass. A TinyStories model trains and produces coherent stories, with its loss curve published. Real Llama or Qwen weights in your code match Hugging Face logits to within 1e-3.

**Measure and report.** Tokenizer compression ratio on TinyStories; training and validation loss; tokens per second during training; maximum logit difference against Hugging Face for real weights.

**Pitfalls.** RoPE applied to the wrong dimension pairing, which still trains but fails the real-weight check. Weight tying and name mapping mistakes when loading checkpoints. Forgetting the causal mask in attention.

**References.** karpathy-zero-to-hero, repo-nanogpt, stanford-cs336, repo-stanford-cs336-assignment1, article-illustrated-transformer, llms-from-scratch.

**Write-up.** The logit match against Hugging Face first, then the RoPE bug you hit, and samples from your TinyStories model.
