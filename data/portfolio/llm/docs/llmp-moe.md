# moe: Mixture-of-Experts LLM from scratch

**Goal.** Replace the MLP in your GPT with a sparse MoE layer (top-k router, load-balancing loss, expert capacity and token dropping), add DeepSeek-style fine-grained and shared experts, and compare dense and MoE models at equal active parameters.

**Why.** Most frontier open models are MoE. Training one yourself makes later work on grouped GEMM kernels and MoE serving concrete.

**Scope.** MVP: a top-k MoE layer with load balancing and capacity, fine-grained and shared experts, and a dense-versus-MoE comparison. Stretch: block-sparse expert computation in the style of MegaBlocks. Out of scope: expert parallelism across GPUs.

**Architecture.** A router scores each token against every expert and keeps the top k. Tokens are grouped by expert, each expert MLP runs on its group, and outputs are weighted by router scores and scattered back. An auxiliary loss pushes the router toward even use, and a capacity limit drops overflow tokens.

**Stack.** PyTorch, your Project 2 model, Kaggle T4s, a rented A100.

**Milestones.** Sparse MoE layer (10 h) · Load balancing (8 h) · Fine-grained and shared experts (8 h) · Dense versus MoE (14 h) · Total 40 h.

**Done when.** A plot of loss against training FLOPs compares dense and MoE models. Expert-utilization heatmaps show a router that stays balanced without collapsing. Fine-grained and shared experts are compared with the plain top-k layer.

**Measure and report.** Loss against training FLOPs for dense and MoE; tokens dropped per step; per-expert utilization over training; throughput of the MoE layer against the dense MLP.

**Pitfalls.** Router collapse, where a few experts take every token. A capacity factor so low that many tokens are dropped. Comparing models at equal total instead of equal active parameters. Shared experts that quietly do all the work while the routed ones idle.

**References.** paper-deepseekmoe, paper-megablocks, udl-book, repo-nanogpt.

**Write-up.** The loss-against-FLOPs plot first, then the utilization heatmaps, and what made the router stay balanced.
