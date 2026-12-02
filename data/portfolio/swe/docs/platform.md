# platform: a production platform for your services

**Goal.** Run two of your services on Kubernetes as a platform team would: infrastructure in Terraform, GitOps deploys with Argo CD, canary releases with automatic rollback, OpenTelemetry observability, SLOs with burn-rate alerts, and a game day with written postmortems.

**Why.** Every company needs engineers who can take a service to production and keep it there. SLOs, canaries and a game-day report are what site-reliability and platform teams look for, and this project makes every other project in the catalogue deployable the same way.

**Scope.** MVP: Terraform for the cluster, network, database and storage; kind locally; Helm or Kustomize packages; Argo CD; canary releases; OpenTelemetry traces, metrics and logs; Prometheus and Grafana; two SLOs with burn-rate alerts and runbooks; four game-day failures with postmortems. Stretch: a small Kubernetes operator for one of your services. Out of scope: multi-region failover and a service mesh.

**Architecture.** Terraform creates the cloud resources and the cluster. Argo CD watches a config repository and makes the cluster match it, so a release is a pull request. A canary controller shifts a small share of traffic to the new version and promotes or rolls back based on its error rate. Services emit OpenTelemetry data through a collector into Prometheus and a trace store, Grafana shows the SLO dashboards, and alert rules fire when the error budget burns too fast over both a short and a long window.

**Stack.** Kubernetes (kind locally, a small managed cluster for the game day), Terraform, Argo CD, Helm or Kustomize, OpenTelemetry, Prometheus, Grafana and GitHub Actions.

**Milestones.** Infrastructure as code (20 h) · GitOps and releases (22 h) · Observability (22 h) · SLOs and alerts (16 h) · Game day (20 h) · Total 100 h.

**Done when.** The whole environment is rebuilt from an empty cloud account with one Terraform apply and an Argo CD sync, timed in the README. A deliberately bad release is rolled back automatically by the canary before its error budget burn passes the alert threshold. Four game-day failures each have a postmortem with time to detect and time to recover.

**Measure and report.** Time to rebuild everything from an empty account; deploy lead time and rollback time; SLO attainment over a week of synthetic traffic; for each game-day failure, time to detect and time to recover; the monthly cost of the environment.

**Pitfalls.** Clicking in the console, which leaves state Terraform does not know. Secrets in the config repository. Alerts on CPU instead of on users' experience. One-window burn-rate alerts that page for every blip. Game days without written postmortems, which teach nothing.

**References.** docs-kubernetes-concepts, kubernetes-the-hard-way, terraform-tutorials, docs-argo-cd, chapter-sre-workbook-implementing-slos, chapter-sre-workbook-alerting-on-slos, opentelemetry-docs, docs-kind, google-sre-book.

**Write-up.** The game-day table first, then the platform diagram, how a release flows from pull request to canary to rollback, the SLOs and why those targets, and the most useful postmortem.
