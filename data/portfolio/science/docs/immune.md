# immune: anomaly detection inspired by the immune system

**Goal.** Build a defensive anomaly detector for your own services that learns their normal system-call sequences, as the immune system learns self, and compare the classic n-gram method with a sequence model on false alarms and detection of safe, simulated faults.

**Why.** Forrest's 1996 paper started anomaly-based intrusion detection from an immune-system idea, and the approach now watches containers and servers. Collecting kernel data with eBPF and reporting false alarms honestly is practical defensive engineering, and it reuses services you have already built.

**Scope.** MVP: eBPF tracing of two of your own services; the n-gram self database; a next-call sequence model; held-out normal traffic; safe simulated faults; overhead, false-alarm and detection numbers. Stretch: per-container profiles in Kubernetes. Out of scope: monitoring systems you do not own, and writing attacks.

**Architecture.** An eBPF program records each system call with its process and time and streams it to user space. Traces are cut into windows. The n-gram method stores every short sequence seen in normal operation and flags windows with too many unseen sequences. The sequence model predicts the next call and flags windows with low likelihood. An evaluation harness replays normal traffic and fault scenarios against the services and labels each window.

**Stack.** Linux, eBPF through bpftrace or libbpf, Python, PyTorch for the sequence model, Docker, and your earlier services as the monitored programs.

**Milestones.** Tracing (18 h) · Self database (18 h) · Sequence model (22 h) · Evaluation (22 h) · Total 80 h.

**Done when.** Tracing overhead on each service is reported. False alarms per hour of normal traffic and detection rate on the simulated faults are reported for the n-gram method and the sequence model. Everything runs only on your own services and machines, as stated in the README.

**Measure and report.** Tracing overhead in throughput and latency; size of the self database over time; false alarms per hour on held-out normal traffic; detection rate and time to detect for each simulated fault; the trade-off curve between them.

**Pitfalls.** Normal traces that do not cover real behaviour, so every deploy looks like an attack. Reporting detection without false alarms. Tracing that slows the service enough to change its behaviour. Testing only on faults the detector was tuned on.

**References.** paper-forrest-sense-of-self, docs-ebpf, repo-bpftrace, paper-unifying-review-anomaly-detection.

**Write-up.** The false-alarm and detection table first, then the immune-system analogy, how the self database works, and where both methods fail.
