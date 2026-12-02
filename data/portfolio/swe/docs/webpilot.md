# webpilot: a browser-agent harness

**Goal.** A browser-agent harness: the model sees a web page as a numbered accessibility tree, acts through a few safe tools, and is scored on MiniWoB++ through BrowserGym, with a WebArena subset as the stretch. Every run is traced and every failure categorised, and the tools double as an MCP server so forge can browse.

**Why.** forge is your main harness; webpilot takes the same discipline to the browser, where many agent products now live. A measured score on public web benchmarks, with traces showing why tasks fail, is rare in student portfolios.

**Scope.** MVP: Playwright tools that act on element ids; an observation builder that prunes the accessibility tree; the agent loop; traces with screenshots; BrowserGym and MiniWoB++ scoring; guardrails; the MCP server. Stretch: 50 self-hosted WebArena tasks. Out of scope: CAPTCHAs, logging in to real accounts, and buying anything.

**Architecture.** The runner opens a benchmark task through BrowserGym and gives the agent its browser. Each turn the observation builder turns the page into a pruned, numbered accessibility tree, the model picks one action, the guard checks it against the task's permissions, and Playwright performs it. The trace records the observation, the action and the result, and the runner reads the benchmark's reward at the end.

**Stack.** Python, Playwright, BrowserGym with MiniWoB++ and WebArena, the MCP Python SDK, one hosted LLM API and a local model through llama.cpp.

**Milestones.** Browser tools (20 h) · Agent loop and traces (20 h) · MiniWoB++ through BrowserGym (22 h) · Guardrails and MCP server (18 h) · Stretch: WebArena subset (20 h) · Total 100 h.

**Done when.** MiniWoB++ success is reported per task over three seeds, with the model, prompt and cost. A guardrail test suite shows that submits, payments and credential fields are blocked unless the task allows them. forge completes one browser task end to end through webpilot's MCP server.

**Measure and report.** Success per task and overall over three seeds; steps and tokens per success; cost per 100 tasks; the effect of adding a screenshot to the tree; failure categories from the traces, such as wrong element, page not ready, gave up, and unsafe action blocked.

**Pitfalls.** Feeding the whole DOM, which floods the context. Acting before the page has settled. Letting the model click coordinates instead of element ids. Comparing with a published score that used another model or prompt without saying so. Running an agent with no guardrails on real sites.

**References.** paper-webarena, repo-browsergym, repo-miniwob-plusplus, docs-playwright-python, paper-mind2web, docs-swe-agent-aci, practice-mcp-python-sdk, anthropic-building-effective-agents.

**Write-up.** The score table first, then the observation design, three failure traces explained, what the guardrails blocked, and how forge used the MCP server.
