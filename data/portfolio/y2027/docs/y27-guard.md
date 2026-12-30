# guard: a defence platform for LLM apps and agents, measured by red-teaming

**Goal.** Build a security gateway in front of July's inference engine and November's assistant that labels text by trust, detects prompt injection, isolates untrusted data with a CaMeL-style planner and quarantined reader, runs tools in a sandbox under a capability-based permission model, and filters outputs against data exfiltration. A red-teaming harness measures attack success rate against utility for every layer.

**Why.** Any agent that reads untrusted content and can call tools is exposed to prompt injection, and no model reliably separates instructions from data. The project teaches the senior security habits: threat model first, guarantees by construction over detection, independent layers, and honest numbers against adaptive attackers.

**Scope.** Prerequisites: comfortable Rust and Python, basic Linux processes and permissions, July's OpenAI-compatible engine with its tool calling and prefix caching. MVP: trust-labelled gateway with an instruction hierarchy, a detector baseline, capability isolation with a policy engine, sandboxed tools with an egress allowlist, output filters, and an AgentDojo-based harness with adaptive attacks. Stretch: fine-tune a small model on the instruction hierarchy and measure the change; a Wasm sandbox for pure functions. Out of scope: training-time poisoning, model-weight theft, and publishing working attack payloads.

**Architecture.** Requests reach a Rust gateway that speaks the OpenAI API. Each message and tool result is tagged with its source and trust level. A privileged planner sees only the user's request and emits a small program of tool calls. A quarantined model extracts fields from untrusted data but has no tools. Every value carries provenance labels; the policy engine checks each tool call against them before the sandbox broker runs it. Outputs pass through exfiltration filters. Every decision is written to an audit log that the red-teaming harness reads.

**Stack.** Rust (gateway, policy engine, sandbox broker), Python (red-teaming harness), AgentDojo, bubblewrap (namespaces, seccomp), a Landlock launcher and cgroup limits, your July inference engine, a small open classifier for injection detection.

**Milestones.** Threat model and trust-labelled gateway (24 h) · Injection detection baseline (28 h) · Capability isolation (36 h) · Sandboxed tools and exfiltration controls (30 h) · Red-teaming harness and evaluation (32 h) · Total 150 h.

**Done when.** On the same model and AgentDojo suites, attack success rate, benign utility and utility under attack are reported with 95% confidence intervals for at least four configurations: no defence, detector only, capability isolation, and the full stack. A suite of at least 30 sandbox and egress tests passes in CI: every attempt to read outside the task workspace, reach a host not on the allowlist, or exceed CPU, memory or time limits is blocked and logged. Under capability isolation, an adaptive attacker given full knowledge of the defences and a fixed budget of attempts per task produces zero tool calls that violate the written security policy, and the policy engine has unit tests covering every rule.

**Measure and report.** Attack success rate, benign utility and utility under attack per configuration; detector true and false positive rates on held-out data; added latency and tokens per request for each layer; number of policy denials on benign tasks.

**Pitfalls.** Reporting only static attacks, so the defence looks stronger than it is. Tuning the detector on the test set. Forgetting that a quarantined model's output is still untrusted. Leaving markdown images or links as an exfiltration channel. Comparing configurations with different models or prompts.

**References.** paper-camel-defeating-prompt-injections, paper-agentdojo, paper-design-patterns-prompt-injection, article-willison-dual-llm, article-willison-lethal-trifecta, paper-instruction-hierarchy, paper-indirect-prompt-injection, docs-owasp-llm-top-10-2025, paper-harmbench, repo-bubblewrap, docs-kernel-landlock, paper-shostack-four-question-framework.

**Write-up.** The attack-success-against-utility chart for every configuration first, then the threat model and the policy guarantees, then the adaptive attacks that broke the detector and why they could not break the policy.
