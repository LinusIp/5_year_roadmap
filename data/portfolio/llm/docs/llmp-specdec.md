# specdec: Speculative decoding

**Goal.** Draft-model speculative decoding with the exact rejection-sampling rule, then self-speculation with Medusa-style heads or an EAGLE-style draft head that you train, measuring acceptance rate and speed-up across prompts.

**Why.** Speculative decoding is in every major serving engine. Proving its correctness with a test, not just showing a speed-up, is what makes the work credible.

**Scope.** MVP: draft-model speculation with exact sampling, a distribution test, trained draft heads and a speed-up study. Stretch: tree-shaped speculation. Out of scope: speculation inside batched serving, which comes later.

**Architecture.** A cheap draft proposes several tokens ahead. The target model scores all of them in a single forward pass. Each proposed token is accepted with a probability that depends on the two models' probabilities; at the first rejection a corrected token is sampled, so the final output follows the target model exactly.

**Stack.** PyTorch, your Project 7 engine, a small draft model, Kaggle.

**Milestones.** Draft-model speculation (7 h) · Exact rejection sampling (6 h) · Draft heads (8 h) · Speed-up study (4 h) · Total 25 h.

**Done when.** A test shows the speculative sampler gives the same output distribution as plain sampling. A chart shows speed-up by task type. Trained draft heads are compared with a separate draft model.

**Measure and report.** Acceptance rate per position; average accepted tokens per target pass; end-to-end speed-up by task type and draft length; a distribution test such as a chi-squared test on token frequencies.

**Pitfalls.** Acceptance rules that are only approximately correct and change the output distribution. Draft models with a different tokenizer. Reporting speed-up only on easy, repetitive prompts. Forgetting that the verification pass gets slower as the draft length grows, so longer drafts are not always better.

**References.** speculative-decoding-leviathan, medusa, eagle, harvard-stat-110.

**Write-up.** The correctness test first, then the speed-up chart by task, and why acceptance rate decides everything.
