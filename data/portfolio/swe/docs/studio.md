# studio: an AI photo editor, full stack

**Goal.** A full-stack web app where people edit photos by describing what they want. An agent plans the edit as tool calls, visiontrack provides masks, imagegen inpaints and restyles, ledger charges and refunds credits, progress streams to the editor, and every edit can be undone. Real users, an eval set for the agent and end-to-end tests make it a product rather than a demo.

**Why.** It ties the path together. Each earlier project becomes a service behind one product, which is what full-stack and AI-product roles look for, and it is a demo anyone understands in ten seconds.

**Scope.** MVP: accounts, uploads and a gallery; the editor with an operation-based undo history; typed tools over the three services; the agent with a plan-then-confirm step; live progress; refunds on failure; the eval set; end-to-end tests; deployment and a first group of users. Stretch: a mobile layout and share links. Out of scope: video, training new models and a native app.

**Architecture.** The Next.js app serves the editor and its API. An edit request goes to the agent, which proposes a plan of tool calls with a credit estimate and runs it once the user confirms. Each tool call goes to a service: visiontrack for masks, imagegen for inpainting and restyling, and local code for crops and colour. Every job charges ledger with an idempotency key and is refunded if it fails. Progress streams to the browser, and each result is appended to the photo's operation list, so undo is one step back.

**Stack.** TypeScript, Next.js and React; PostgreSQL; server-sent events; an LLM with tool calling, with the tools also exposed over MCP; visiontrack, imagegen and ledger as services; Playwright; Kubernetes.

**Milestones.** Product skeleton (24 h) · Tools and services (26 h) · Editing agent (28 h) · Live updates and launch (32 h) · Stretch: mobile and sharing (20 h) · Total 130 h.

**Done when.** The agent completes at least 80% of the 100-request eval set by your own grading, with the cost per edit reported. Every edit can be undone and redone, and a failed job is refunded exactly once. At least 50 real people have edited a photo, and the README shows edits per user and the share of their requests the agent completed.

**Measure and report.** Agent success on the 100-request eval set and on real users' requests; credits and model cost per completed edit; p50 and p95 time from request to result; refunds and their causes; weekly active users and edits per user.

**Pitfalls.** Letting the agent spend credits without showing its plan. Storing a new image after every edit instead of operations, which makes undo expensive and history lossy. Charging before a job is accepted, or refunding twice on a retry. Building the agent before the tools work by hand from the UI. Launching without rate limits on the expensive tools.

**References.** anthropic-building-effective-agents, mcp-docs, docs-nextjs, paper-sam-2, docs-hf-diffusers, stripe-idempotent-requests-docs, docs-owasp-top10-2025, article-hamel-field-guide.

**Write-up.** The usage and agent numbers first, then the architecture across the four services, the plan-then-confirm design, how credits and refunds stay correct, and what real users asked for that the agent couldn't do.
