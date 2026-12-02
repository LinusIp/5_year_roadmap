# tinyhttp: an HTTP/1.1 server on epoll

**Goal.** Write an HTTP/1.1 server in C from raw sockets, from a blocking loop to an epoll event loop per core, with a robust incremental parser, keep-alive, pipelining, chunked encoding and sendfile, then fuzz it and benchmark it against nginx.

**Why.** Backend and infrastructure interviews often drop below the framework: what accept does, why an event loop beats threads, how keep-alive and pipelining work. A hand-written server that holds up against nginx answers all of those and teaches you to parse untrusted input safely.

**Scope.** MVP: blocking and threaded versions for comparison; an epoll loop per core with SO_REUSEPORT; per-connection state machines; timeouts; an incremental RFC 9112 parser with limits; keep-alive; pipelining; chunked encoding; Range; sendfile; fuzzing; benchmarks against nginx. Stretch: an io_uring backend compared with epoll. Out of scope: TLS, HTTP/2 and dynamic content beyond a hello handler.

**Architecture.** Each core runs one event loop with its own listening socket via SO_REUSEPORT, so the kernel spreads connections. A connection is a small state machine: reading headers, reading a body, writing headers, sending a file, then back to reading for keep-alive. The parser consumes whatever bytes have arrived and resumes later, never assuming a request arrives whole. Static files go out with sendfile, so the bytes never pass through user space. A timer wheel closes idle and slow connections.

**Stack.** C, Linux sockets, epoll, sendfile, libFuzzer with AddressSanitizer, wrk or k6, nginx as the baseline and perf.

**Milestones.** Blocking server (14 h) · Event loop (26 h) · Protocol details (22 h) · Hardening (14 h) · Benchmarks (14 h) · Total 90 h.

**Done when.** The parser runs under libFuzzer for 24 hours with no crash or sanitizer report. Requests per second and p99 latency for three workloads are reported next to nginx on the same machine. 10,000 idle keep-alive connections are held open while the server keeps serving, with memory per connection measured.

**Measure and report.** Requests per second and p50 and p99 latency against nginx for a small response, a 1 MB file and keep-alive off, from 10 to 10,000 connections; memory per idle connection; the blocking, threaded and event-loop versions side by side; fuzzing hours and bugs found.

**Pitfalls.** Assuming one read returns a whole request. Not handling partial writes. Edge-triggered epoll without reading to EAGAIN. Header and body size limits missing, which lets one client exhaust memory. Benchmarking with the load generator on the same cores.

**References.** beej-network-programming, paper-rfc-9112-http11, rfc-9110-http-semantics, docs-man7-epoll, book-unix-network-programming-vol1, article-aosa-nginx, docs-libfuzzer.

**Write-up.** The comparison with nginx first, then the three server designs and why the event loop wins, the parser's state machine, what fuzzing found, and where time goes in a flame graph.
