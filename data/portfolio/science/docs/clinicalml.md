# clinicalml: clinical risk prediction done carefully

**Goal.** Predict in-hospital deterioration from MIMIC-IV records with features available only before each prediction time, compare simple and sequence models on a later time period, audit calibration and subgroups, evaluate an LLM on public medical questions, and document it all in a model card.

**Why.** Clinical prediction is where careless ML causes harm. Leakage through time, poor calibration and hidden subgroup gaps are the usual failures, and showing how you found and fixed them is the evidence healthcare AI teams look for.

**Scope.** MVP: credentialed access and training; a cohort and outcome in SQL; time-respecting features; logistic regression, gradient boosting and a sequence model; temporal validation; calibration and decision curves; subgroup audits; a leakage review; an LLM evaluation on a public benchmark; a model card and datasheet. Stretch: a causal analysis of one treatment question. Out of scope: deployment in care, and sharing any patient-level data.

**Architecture.** SQL queries build the cohort, prediction times and outcomes from the database. A feature step only reads events timestamped before each prediction time, and a test checks this for every feature. Models train on earlier admissions and are tested on later ones. An evaluation step computes discrimination, calibration and decision curves overall and per subgroup. The LLM evaluation is separate and uses only a public question set.

**Stack.** Python, SQL in DuckDB or PostgreSQL, pandas, scikit-learn and LightGBM, PyTorch for the sequence model, MIMIC-IV under credentialed access, and an open medical question benchmark.

**Milestones.** Access and course (20 h) · Cohort and features (26 h) · Models (24 h) · Calibration and audits (26 h) · LLM evaluation and model card (24 h) · Total 120 h.

**Done when.** Discrimination and calibration are reported for three models on a later time period than training, with subgroup results. A written leakage review lists every feature's time of availability and at least one leak found and fixed. The model card states intended use, limits and subgroup gaps, and no patient-level data leaves the approved environment.

**Measure and report.** AUROC, AUPRC and calibration error on the later period for three models; decision curves; the same per subgroup with intervals; the leakage review; LLM accuracy and a sample of rated answers on the public benchmark.

**Pitfalls.** Features recorded after the prediction time, such as discharge codes. Random splits across time. Reporting AUROC without calibration. Ignoring missingness that reflects care decisions. Copying data outside the approved environment.

**References.** ocw-mit-6-s897-ml-healthcare-2019, docs-mimic-iv, paper-med-palm, paper-chexpert, book-hernan-robins-what-if, paper-guo-calibration, paper-datasheets-for-datasets.

**Write-up.** The temporal-validation and calibration results first, then the leakage you found, the subgroup gaps, and what the model card says it must not be used for.
