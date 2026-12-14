# pretrain: Pretrain a GPT-2-class model end to end

**Goal.** Run the nanochat pipeline end to end (tokenizer, pretraining, supervised fine-tuning, RL and a KV-cached inference engine) to get a small chat model you trained yourself, then change one thing and measure its effect.

**Why.** Mixed precision, distributed data parallel and learning-rate schedules only make sense once you have watched a real run. A single ablation turns following a recipe into research.

**Scope.** MVP: the full nanochat pipeline at small depth, one 8×H100 speedrun, one ablation and a training report. Stretch: a second ablation. Out of scope: training beyond GPT-2 scale.

**Architecture.** A tokenizer is trained first, then the base model is pretrained with distributed data parallel across eight GPUs in bf16. Supervised fine-tuning teaches the chat format and a short RL stage improves answers. The KV-cached engine serves the final model for evaluation and chat.

**Stack.** PyTorch, nanochat, distributed data parallel, bf16, a rented 8×H100 node.

**Milestones.** Small-depth debug run (8 h) · Speedrun on 8×H100 (6 h) · Ablation (10 h) · Training report (6 h) · Total 30 h.

**Done when.** A chat model you trained yourself answers prompts through the KV-cached engine. The training report shows loss curves, CORE score, tokens per second and MFU. The ablation is measured against the baseline run with the same budget.

**Measure and report.** Training and validation loss; CORE score; tokens per second and model FLOPs utilization (MFU); wall-clock and dollar cost per stage; the ablation's effect on loss and CORE.

**Pitfalls.** Spending rented GPU hours on bugs that a small-depth run would catch. Ablations that change two things at once. Comparing runs with different token budgets. Reading CORE differences smaller than the run-to-run noise as real effects.

**References.** nanochat, repo-karpathy-build-nanogpt, ultra-scale-playbook, repo-llm-c.

**Write-up.** The training report first, then where training time went across tokenizer, pretraining and fine-tuning, and what your ablation showed.
