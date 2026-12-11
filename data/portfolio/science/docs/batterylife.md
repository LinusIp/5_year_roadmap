# batterylife: physics plus ML for battery ageing

**Goal.** Predict lithium-ion cell ageing by combining PyBaMM physics simulations with machine learning on public cycle-life data, and show when physics-based features help the prediction and when they do not.

**Why.** Batteries limit robots, phones, cars and grid storage, and ageing prediction is a clear benchmark with public data. Knowing when to trust physics and when to trust data is the central judgement in scientific ML.

**Scope.** MVP: battery basics; PyBaMM degradation simulations; a data-driven cycle-life model from early cycles; a hybrid model; error against training size; uncertainty. Stretch: a small Bayesian model of capacity fade. Out of scope: building cells, battery management firmware and safety testing.

**Architecture.** PyBaMM simulates cells under chosen protocols with degradation mechanisms switched on, producing capacity and voltage curves. The data-driven model extracts features from the first 100 cycles of each real cell, such as changes in the discharge voltage curve, and predicts the total cycle life. The hybrid adds physics-derived features, or fits physics parameters per cell and feeds them to the model. Every split keeps all cycles of a cell together.

**Stack.** Python, PyBaMM, NumPy and pandas, scikit-learn and LightGBM, PyTorch for the optional neural model, and the public cycle-life dataset.

**Milestones.** Battery basics (16 h) · Physics simulations (22 h) · Data-driven model (22 h) · Hybrid (20 h) · Report (10 h) · Total 90 h.

**Done when.** Cycle-life error is reported for the data-driven and hybrid models, split by cell and by batch, against the published baseline. A plot shows error against training-set size, showing where physics helps. PyBaMM simulations reproduce the qualitative effect of fast charging and temperature on fade, with the settings recorded.

**Measure and report.** Cycle-life error (RMSE and percentage) for data-driven and hybrid models by cell and by batch split; error against the number of training cells; prediction intervals and their coverage; simulated fade curves under different protocols.

**Pitfalls.** Splitting cycles of one cell across train and test. Features computed with knowledge of the end of life. Treating simulated curves as if they were measured. Reporting one random split.

**References.** repo-pybamm, repo-severson-cycle-life-data, paper-okane-degradation-how-to-model, paper-continuum-battery-models-review.

**Write-up.** The error-against-data-size plot first, then the features that matter, what the physics model adds, and where it misleads.
