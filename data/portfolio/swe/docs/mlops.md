# mlops: a model in production with retraining

**Goal.** Take one model from a notebook to a production system with a feature store, tracked experiments and a registry, online serving with shadow and canary releases, drift monitoring and automatic retraining, and show with a year-long backtest what retraining is worth.

**Why.** Most machine-learning value is lost between the notebook and production, and ML platform roles exist to close that gap. A system that detects decay and retrains itself, with a backtest that shows the payoff, is much stronger evidence than a deployed demo.

**Scope.** MVP: a drifting, timestamped dataset; Feast feature definitions; point-in-time training sets; MLflow tracking and registry; an evaluation gate; online serving from the online store; shadow and canary releases; Evidently monitoring; orchestrated retraining; a backtest. Stretch: serve the model through Triton with a dynamic batcher and compare. Out of scope: deep-learning training at scale and a multi-tenant platform.

**Architecture.** Feature definitions live in one repository. The offline store builds training sets as of each label's timestamp, so no future data leaks in, and the online store serves the latest values at prediction time from the same definitions. Training runs log parameters, metrics and artefacts to MLflow; a model is promoted only if it beats the current one on a held-out recent window. The service logs inputs and predictions; Evidently compares recent data with the training data and, with delayed labels, measures error, and the orchestrator retrains when thresholds are crossed.

**Stack.** Python, scikit-learn or LightGBM, Feast, MLflow, FastAPI or Triton, Evidently, Prefect or Airflow, PostgreSQL and Redis, Docker and Grafana.

**Milestones.** Data and features (18 h) · Training and registry (20 h) · Serving and releases (22 h) · Monitoring and retraining (24 h) · Backtest (16 h) · Total 100 h.

**Done when.** Training and serving compute every feature from the same definitions, and a test shows no skew between offline and online values. A worse model is blocked by the evaluation gate, and a canary release rolls back on a regression, each shown in a test. The year-long backtest reports error and compute cost for no retraining, scheduled retraining and drift-triggered retraining.

**Measure and report.** Offline and online feature values compared for skew; serving p50 and p99 latency; drift metrics over time; model error over the year for the three retraining policies, with the compute each used; time from a drift alert to a promoted model.

**Pitfalls.** Training sets joined without point-in-time correctness, which leaks the future. Features computed differently online and offline. Promoting models on a random split instead of the most recent window. Drift alerts on every feature, which nobody reads. Monitoring without labels, which measures inputs but not quality.

**References.** paper-hidden-technical-debt-ml, paper-ml-test-score, docs-mlflow, docs-feast, repo-evidently, docs-nvidia-triton-inference-server.

**Write-up.** The backtest chart first, then the feature store and why point-in-time joins matter, the release path, the monitoring thresholds and how you chose them, and what retraining cost.
