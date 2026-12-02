# queryengine: a vectorised SQL engine

**Goal.** Build a vectorised, columnar SQL engine in Rust that plans, optimises and runs analytical queries over Parquet files, passes a SQL test suite and all 22 TPC-H queries, and report its speed per query against DuckDB and DataFusion.

**Why.** Analytical engines are some of the most respected systems work, and their ideas (vectorisation, columnar layout, join ordering, spilling) also drive GPU data processing. A working TPC-H engine with honest numbers is a strong signal for database, data-infrastructure and performance teams.

**Scope.** MVP: SELECT with joins, grouping, ordering and subqueries; a catalog over Parquet; logical and physical plans; Arrow-batch operators; rule-based rewrites; cost-based join ordering; sqllogictest; TPC-H at scale factors 1 and 10; parallel pipelines; spilling hash joins. Stretch: a small window-function operator or a GPU hash aggregate. Out of scope: writes, transactions and a network protocol.

**Architecture.** SQL is parsed into an AST and bound against the catalog into a logical plan. The optimiser rewrites it with rules, then orders joins by estimated cost from row counts and distinct values. The physical planner turns each node into an operator that pulls Arrow record batches of a few thousand rows, so every expression runs as a tight loop over one column. Pipelines run on all cores and meet at pipeline breakers such as the hash-join build and the aggregate.

**Stack.** Rust, Apache Arrow and Parquet, sqlparser-rs for parsing, sqllogictest, TPC-H dbgen, DuckDB and DataFusion as baselines, and perf.

**Milestones.** Parser and logical plan (26 h) · Vectorised executor (40 h) · Optimiser (34 h) · Correctness and TPC-H (32 h) · Performance (28 h) · Total 160 h.

**Done when.** All 22 TPC-H queries return the same results as DuckDB at scale factor 1, checked in CI. TPC-H times at scale factors 1 and 10 are reported per query next to DuckDB and DataFusion on the same machine. The optimiser's effect is shown: plans and times for five queries with each rule switched off.

**Measure and report.** Time per TPC-H query at scale factors 1 and 10 against DuckDB and DataFusion; speed-up from one to all cores; plan and time with each optimiser rule switched off; peak memory and spill volume for the largest join; a flame graph of the slowest query.

**Pitfalls.** Row-at-a-time interpretation inside a vectorised shell. Wrong NULL handling in joins and aggregates. Cardinality estimates that ignore correlated predicates. Comparing a warm cache against a cold one. Checking results by eye instead of against a reference engine.

**References.** cmu-15-445, paper-volcano-query-evaluation, paper-monetdb-x100, paper-compiled-vs-vectorized-queries, paper-how-good-are-query-optimizers, paper-cascades-framework, repo-datafusion, repo-duckdb, cmu-15721-advanced-databases.

**Write-up.** The TPC-H table first, then the plan of one query from SQL to operators, what each optimiser rule bought, where time goes in the slowest query and how far you are from DuckDB.
