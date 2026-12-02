# tune: post-training a small model for Uzbek

**Goal.** Post-train a small open model for Uzbek: supervised fine-tuning with LoRA on translation and instruction data, preference tuning with DPO, evaluation against NLLB and the base model on FLORES+ with chrF++, COMET and your own blind ratings, then a quantised release on Hugging Face with its data and evaluation code.

**Why.** Post-training is where much LLM engineering and open research now happens. Uzbek is under-served and you can judge it yourself, and NLLB gives you a strong baseline to beat or explain, a better story than another English benchmark.

**Scope.** MVP: a cleaned, licensed dataset with a datasheet; baselines; SFT with a small hyperparameter sweep; DPO on your own preference pairs; quantisation and serving; the public release. Stretch: GRPO on hand-checked Uzbek word problems. Out of scope: pre-training, models above 4B parameters, and a chat UI.

**Architecture.** A data pipeline cleans and splits the parallel text and instructions and keeps every FLORES+ sentence out of training. TRL runs SFT and then DPO with LoRA adapters on a frozen base. One evaluation harness scores every checkpoint the same way: chrF++ through sacreBLEU, COMET, and a blind side-by-side rating file you fill in. The final model is merged, quantised and served behind an OpenAI-compatible API.

**Stack.** Python, PyTorch, Hugging Face TRL and PEFT, a 1–4B open base model, sacreBLEU, COMET, vLLM or llama.cpp, and the Hugging Face Hub.

**Milestones.** Data (20 h) · Baselines (12 h) · SFT with LoRA (24 h) · Preference tuning (22 h) · Release and serve (16 h) · Stretch: GRPO on word problems (16 h) · Total 110 h.

**Done when.** chrF++ and COMET on the FLORES+ devtest in both directions are reported for the base model, NLLB and each of your runs. Your 100-sentence blind rating is reported next to the automatic scores, with how often they disagree. The model, its dataset card and the evaluation code are public on Hugging Face, with the quantised variant's quality loss stated.

**Measure and report.** chrF++ and COMET in both directions for every model; win rate in your blind ratings; instruction-following accuracy on 100 held-out Uzbek prompts; the quality lost by quantisation; training time and cost per run.

**Pitfalls.** FLORES+ sentences leaking into training through web crawls, so check the overlap before training. Data without a clear licence. Rating outputs while knowing which model wrote them. Optimising chrF++ alone and losing fluency. Comparing a fine-tuned model with a baseline prompted differently.

**References.** paper-lora, paper-dpo, practice-hf-trl, paper-tulu-3, paper-nllb, docs-flores-plus, repo-sacrebleu, repo-unbabel-comet, paper-datasheets-for-datasets.

**Write-up.** The scores against NLLB first, then the data story, what SFT and DPO each changed, where the automatic metrics disagreed with your ratings, and what the release taught you.
