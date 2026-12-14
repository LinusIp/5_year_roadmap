# finetune: Fine-tuning: LoRA, QLoRA, SFT and preference tuning

**Goal.** Write LoRA yourself, then QLoRA on 4-bit weights, instruction-tune an open 1B to 8B model on a task you care about (for example Uzbek or Russian instructions), run DPO or GRPO on top, and compare with TRL and Unsloth.

**Why.** Fine-tuning is how most teams use open models. Writing LoRA yourself and beating or matching Unsloth on memory shows you understand what the libraries do.

**Scope.** MVP: hand-written LoRA and QLoRA, SFT on one task, DPO or GRPO, and a comparison with TRL and Unsloth. Stretch: fine-tune a small model for tool calling for Project 14. Out of scope: full-parameter fine-tuning of models above 1B.

**Architecture.** The base model's weights stay frozen, in 4-bit for QLoRA. Each chosen linear layer gets two small trainable matrices whose product is added to its output. SFT trains them on chat-formatted examples; preference tuning then trains on pairs of better and worse answers.

**Stack.** PyTorch, bitsandbytes, Hugging Face TRL, Unsloth, Kaggle, Modal.

**Milestones.** LoRA from scratch (8 h) · QLoRA (8 h) · Instruction tuning (12 h) · Preference tuning (12 h) · Total 40 h.

**Done when.** The adapter is published on Hugging Face with a before-and-after eval table against the base model. Your LoRA is compared with Unsloth on speed and memory. DPO or GRPO improves the eval over SFT alone, or the README explains why not.

**Measure and report.** Eval scores before and after SFT and after preference tuning; peak GPU memory and step time for your LoRA, TRL and Unsloth; adapter size.

**Pitfalls.** The wrong chat template, which silently ruins SFT. Evaluating on data that leaked into training. Learning rates copied from full fine-tuning that are far too low for LoRA.

**References.** paper-lora, paper-qlora, practice-hf-trl, practice-unsloth, repo-stanford-cs336-assignment5.

**Write-up.** The eval table first, then the memory comparison with Unsloth, and examples of answers before and after.
