# evalkit: an evaluation harness for models and agents

**Goal.** Build an evaluation harness that runs language models and tool-using agents on tasks in parallel, sandboxes their code, scores them with tests and checked model graders, reports confidence intervals, and reproduces published HumanEval and SWE-bench Lite results.

**Why.** Every AI lab and product team depends on evals, and harness engineering is now a job of its own. Reproducing published numbers and showing that your statistics and graders are sound separates a harness from a script that prints one score. It also feeds studio and any later agent work.

**Scope.** MVP: plugin tasks, solvers and scorers; async parallel runs with rate limits, retries, caching and resume; Docker sandboxes; exact, unit-test and model-graded scoring; grader agreement; bootstrap intervals, paired tests and unbiased pass@k; HTML reports and a log viewer; reproductions of HumanEval and SWE-bench Lite. Stretch: a contamination check. Out of scope: training models and a hosted leaderboard.

**Architecture.** A run loads a task's samples, then a pool of async workers sends each sample through a solver: a single model call, or an agent loop whose tool calls run in a sandbox container. Each response goes to the task's scorers, and every step is written to a log keyed by run and sample, so a killed run resumes where it stopped and any result can be inspected. The report stage reads the logs, computes metrics with bootstrap confidence intervals and paired tests, and renders HTML.

**Stack.** Python and asyncio, Docker for sandboxes, vLLM or a hosted API client, Inspect or lm-evaluation-harness for comparison, SQLite or Parquet logs, pytest and a small web viewer.

**Milestones.** Core runner (22 h) · Sandboxes (20 h) · Scorers and graders (20 h) · Statistics and reports (16 h) · Reproductions (22 h) · Total 100 h.

**Done when.** HumanEval pass@1 for two open models is within 2 points of the published numbers, with the run settings documented. A run that is killed resumes without repeating finished samples, and the same seed gives the same results. Reports include confidence intervals and paired tests, and the model grader's agreement with your labels is reported.

**Measure and report.** HumanEval pass@1 and pass@10 for two open models against published numbers; SWE-bench Lite resolve rate for one agent; samples per minute against concurrency; grader agreement (Cohen's kappa) with your labels; confidence intervals on every headline number.

**Pitfalls.** Prompt or decoding settings that differ from the paper's, which makes reproductions fail. Sandboxes with network access. Naive pass@k from k samples. Model graders that favour their own family's style. Comparing two models without a paired test on the same samples.

**References.** paper-codex-humaneval, repo-inspect-ai, practice-lm-evaluation-harness, paper-swe-bench, practice-swe-bench-harness, paper-helm-holistic-eval, paper-hitchhikers-statistical-significance-nlp, book-evals-for-ai-engineers.

**Write-up.** The reproduction table first, then the architecture, how sandboxes are isolated, the grader check, the statistics, and one surprising failure you found in the logs.
