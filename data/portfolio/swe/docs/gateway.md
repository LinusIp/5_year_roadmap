# gateway: an API gateway that survives overload

**Goal.** Build a reverse proxy and API gateway in Rust that balances load across backends, limits clients, retries carefully, breaks circuits and sheds load, then prove with open-loop benchmarks and chaos tests that it keeps tail latency flat while a backend fails.

**Why.** The proxy layer decides whether one slow backend becomes a full outage. Building one and breaking it on purpose shows you understand tail latency, retry storms and cascading failure, which is what senior backend and infrastructure interviews dig into.

**Scope.** MVP: HTTP/1.1 and HTTP/2 proxying with pooling and hot-reloaded routes; three balancing policies; health checks and outlier ejection; rate limits; retry budgets; circuit breakers; deadlines; adaptive concurrency limits; Prometheus metrics; open-loop benchmarks against Envoy; a chaos script. Stretch: hedged requests. Out of scope: TLS termination tuning, a plugin system and service discovery beyond a file.

**Architecture.** Each worker thread runs a Tokio runtime that accepts connections and matches routes. A route picks a backend through the balancer, which skips ejected hosts and prefers ones with fewer outstanding requests. Before sending, the request passes the client's token bucket, the backend's circuit breaker and the concurrency limiter, which rejects early with 503 when queueing would blow the deadline. Failed idempotent requests are retried only while the retry budget allows. Every stage records latency into per-thread HdrHistograms merged for the metrics endpoint.

**Stack.** Rust, Tokio, hyper and tower; HdrHistogram; Prometheus and Grafana; Envoy as the baseline; an open-loop load generator such as wrk2 or k6's constant-arrival executor; Docker Compose for the test bed.

**Milestones.** Proxy core (32 h) · Balancing and health (26 h) · Overload control (34 h) · Benchmarks and chaos (32 h) · Stretch: hedged requests (16 h) · Total 140 h.

**Done when.** Throughput and p50, p99 and p99.9 latency at fixed request rates are reported next to Envoy on the same machine, measured open-loop. With one of three backends returning errors or stalling, the gateway keeps the success rate above 99% and p99 within twice its normal value, shown on a dashboard. Retries never more than add 10% to backend load, shown by a test that fails a backend while counting requests.

**Measure and report.** Throughput and p50, p99 and p99.9 at fixed arrival rates against Envoy; success rate and p99 over time while a backend stalls, errors or dies, with and without each protection switched on; backend request counts during failures to show retry amplification.

**Pitfalls.** Closed-loop load generators that slow down when the server does, which hides the tail. Averaging latency. Retrying non-idempotent requests. Retries at every layer multiplying each other. Circuit breakers that flap. Benchmarking with the load generator competing for the same cores.

**References.** paper-tail-at-scale, article-sre-handling-overload, article-sre-cascading-failures, docs-envoy-threading-model, article-cloudflare-pingora, article-shopify-circuit-breaker, talk-gil-tene-how-not-to-measure-latency, repo-hdrhistogram, docs-tokio-guide.

**Write-up.** The failure-injection chart first, then the latency table against Envoy, each protection and what it fixed, the retry-amplification numbers and what hedging cost.
