# Step 4: AI for fusion

**Goal.** Take Steve Brunton's Physics Informed Machine Learning, build small physics-informed networks up to a plasma equilibrium problem, then study TokaMark and try one of its tasks on real tokamak data.

**Why.** This is where your computer science counts most. Fusion labs have decades of data and few people who know both machine learning and plasmas. You can begin it during step 2; the last milestone makes more sense after step 3. Prerequisites: Python, PyTorch and the deep-learning work in your main plan.

**Scope.** MVP: the lecture series, two physics-informed networks and one TokaMark task. Stretch: none. Out of scope: controlling a real machine, training large models and inventing a new architecture.

**Architecture.** Two small parts. The first is a physics-informed solver: a network, a loss built from the equation's residual and the boundary, and a check against a known solution. The second is a benchmark harness: a loader that respects the paper's split, a naive baseline, your model and one shared metric function, so every number in the results table is computed the same way.

**Stack.** Python, PyTorch, NumPy.

**Milestones.** Physics-informed machine learning (18 h) · First physics-informed networks (6 h) · A plasma equilibrium problem (14 h) · TokaMark (32 h) · Total 70 h.

**Done when.** You can say, with an example you ran, when a physics-informed loss helps and when a plain solver is the better tool. One TokaMark task has your result beside a naive baseline and the published one, on the benchmark's own evaluation protocol.

**Measure and report.** Error against the known solution for soft and hard boundaries; training time against a plain numerical solver; the TokaMark metric for naive, published and your own model, over three seeds.

**Pitfalls.** Splitting tokamak data by time slice, so neighbouring slices of one shot land in both training and test. Reporting a model with no naive baseline. Expecting a physics-informed network to beat a good solver on an easy equation.

**References.** brunton-physics-informed-ml, moseley-pinn-oscillator-workshop, baty-pinn-pde-plasma-introduction, tokamark-mast-benchmark.

**Write-up.** The results table first, then one page on what the physics added, and one failure you can explain.
