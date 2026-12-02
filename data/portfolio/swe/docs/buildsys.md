# buildsys: an incremental, cached build system

**Goal.** Write a build system in Rust with a dependency graph, content hashing, early cutoff, parallel scheduling, sandboxed actions and a content-addressed remote cache, use it on two of your own projects, and compare it with Make and Ninja.

**Why.** Build and developer-productivity teams exist at every large company, and slow or flaky builds cost them more than almost anything else. A build system that is provably correct on incremental rebuilds and shares a cache between machines is rare and very practical.

**Scope.** MVP: a small build language; a dependency graph with cycle detection; a parallel scheduler; content hashes; minimal rebuilds with early cutoff; discovered header dependencies; sandboxed actions; a remote cache server; a randomised correctness test; builds of two projects; comparison with Make and Ninja. Stretch: remote execution of actions on a second machine. Out of scope: package management and IDE integration.

**Architecture.** The build file is parsed into targets and rules, which become a graph of actions, each with declared inputs, a command and outputs. An action's key is the hash of its command and its inputs' contents. The scheduler walks the graph in parallel; for each action it looks up the key in the local and remote caches, and only runs the command on a miss. Actions run in a sandbox that exposes only their declared inputs. If an action's output hash equals the previous one, its dependants are not rebuilt (early cutoff).

**Stack.** Rust, BLAKE3 hashing, a Starlark-like or TOML build language, Linux namespaces for sandboxing, a content-addressed cache over HTTP, and Make and Ninja as baselines.

**Milestones.** Graph and scheduler (24 h) · Incremental correctness (26 h) · Hermetic actions (20 h) · Remote cache (22 h) · Real builds and comparison (18 h) · Total 110 h.

**Done when.** A randomised test edits files, rebuilds, and checks every output equals a clean build, over 1,000 rounds. An action with an undeclared input fails in the sandbox, shown in a test. Clean, no-op, incremental and cache-hit build times for two projects are reported next to Make and Ninja.

**Measure and report.** Clean, no-op, one-file-change and remote-cache-hit build times for two projects against Make and Ninja; cache hit rate across two machines; rounds and failures of the randomised correctness test; scheduler overhead on a graph of 10,000 trivial actions.

**Pitfalls.** Timestamps instead of content, which rebuilds too much or too little. Undeclared inputs that build by luck until a clean checkout. Actions that embed absolute paths or timestamps and never hit the cache. Header dependencies missed for C and C++. A no-op build that still takes seconds.

**References.** paper-build-systems-a-la-carte, docs-bazel-basics, docs-ninja-manual, docs-gnu-make-manual, article-posa-ninja, repo-ccache.

**Write-up.** The build-time table first, then the action-key design, early cutoff with an example, what the sandbox caught, and the remote cache across two machines.
