# training: a small LLM trained and post-trained on your own distributed trainer

**Goal.** Write your own distributed trainer with sharded data parallelism and tensor parallelism, pretrain a GPT-style model of about 124M parameters from scratch, then post-train it with SFT and GRPO on math and code tasks whose answers a program can check, and report a multi-seed ablation and an evaluation suite against nanochat and TorchTitan.

**Why.** Every research result rests on a training run, and most runs fail quietly: a wrong loss mask, a sharding bug that only appears at eight GPUs, a gain that vanishes with another seed. Building the trainer teaches what each byte of GPU memory holds and why it is sharded; the ablation teaches you to fix the comparison before you look at the result.

**Scope.** Prerequisites: confident Python (PyTorch's training loop is taught in a ramp-up), July's transformer and its memory arithmetic, March's GPU bandwidth thinking, June's collectives and failure habits, and basic calculus and probability. MVP: a PyTorch ramp-up, a BPE tokenizer and token-shard pipeline, a GPT model, a ZeRO-3/FSDP-style sharding wrapper, column and row tensor-parallel layers on a 2D mesh, bf16 mixed precision, sharded checkpoints with resume, chat SFT, GRPO (clipped ratio, group advantages with population std plus eps, KL to the reference) with programmatic rewards, an eval suite and one ablation over at least three seeds. Stretch: pipeline parallelism, a muP-style learning-rate transfer study, or GRPO rollouts served by your July engine. Out of scope: models above about 1B parameters, multi-node training, human preference data collection.

**Architecture.** A data pipeline turns filtered, deduplicated text into fixed-length token shards. The trainer builds a device mesh: one axis shards parameters, gradients and optimizer state and gathers them just in time; the other splits attention and MLP matrices across GPUs. A checkpoint manager saves sharded state so any run resumes bit-for-bit. Post-training reuses the trainer: SFT masks the loss to assistant tokens; GRPO samples a group of answers per prompt, scores them with a verifier, and pushes up answers that beat the group mean. An eval harness scores every checkpoint on a pinned suite.

**Stack.** Python, PyTorch, torch.distributed with NCCL, your own BPE tokenizer, nanochat (baseline), TorchTitan (baseline), Weights & Biases or TensorBoard.

**Milestones.** PyTorch ramp-up, data, tokenizer and single-GPU baseline (36 h) · Sharded data parallel (30 h) · Tensor parallelism and the pretraining run (30 h) · SFT and GRPO on verifiable tasks (34 h) · Eval suite and multi-seed ablation (20 h) · Total 150 h.

**Done when.** A test shows your sharded and tensor-parallel trainer on 4 or more GPUs matches a single-GPU fp32 run on the same seed and batch to within 1e-3 loss over the first 50 steps, and validation loss is within 3% of nanochat or nanoGPT on the same tokens. Tokens per second, MFU and peak memory per GPU are reported next to TorchTitan on the same GPUs, model and batch size. GRPO raises held-out accuracy on your verifiable task set (graded arithmetic and word problems, GSM8K alongside) over SFT by more than twice the seed standard deviation over at least 3 seeds.

**Measure and report.** Training and validation loss against tokens; tokens per second, MFU and peak memory per GPU; communication time as a share of step time; reward, KL, response length and accuracy per GRPO step; every eval score as a mean with a confidence interval across seeds.

**Pitfalls.** Comparing runs with different token counts or batch sizes. Loss masks that train on the prompt. Reward hacking through answer formats the verifier misreads. Benchmark questions leaking into the training data. Reporting the best seed instead of all of them. An equivalence test that compares only loss, which hides summed gradients under Adam.

**References.** nanochat, repo-nanogpt, repo-torchtitan, ultra-scale-playbook, stanford-cs336, paper-pytorch-fsdp, paper-megatron-ptd-parallelism, paper-chinchilla, paper-adamw, paper-deepseekmath-grpo, paper-gsm8k-verifiers, practice-lm-evaluation-harness.

**Write-up.** The equivalence test and the throughput table against TorchTitan first, then the loss curve next to nanochat, then the ablation with every seed shown, and what you would change with ten times the compute.
