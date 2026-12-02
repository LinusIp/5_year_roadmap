# bookit: a booking API that never double-books

**Goal.** Build a booking API for rooms and time slots that stays correct when many users act at once: a clean resource model, a schema whose constraints make double bookings impossible, safe retries, tests that prove both, and a deployed instance with a measured latency table.

**Why.** Most first APIs work for one user at a time. Interviews probe what happens with two users, a retry or a crash, and this project answers each with a test. It is the base the later backend projects build on: ledger adds money, gateway adds scale and studio adds a product.

**Scope.** MVP: users, rooms, slots and bookings; cursor pagination and filters; one error format; password login with short-lived tokens; authorisation on every route; idempotent POSTs; Alembic migrations; tests against a real PostgreSQL; a k6 load test; CI and a deployment. Stretch: rate limits and signed webhooks. Out of scope: payments, a front end and multi-region deployment.

**Architecture.** A FastAPI service validates requests with Pydantic and talks to PostgreSQL through SQLAlchemy. The database enforces the rules: an exclusion constraint over each room's time ranges rejects overlapping bookings, so the application never has to check-then-insert. A POST carries an Idempotency-Key; the service stores the key with the response in the same transaction as the booking, so a retry gets the stored response. Auth middleware turns a bearer token into a user before any route runs.

**Stack.** Python, FastAPI, Pydantic, SQLAlchemy 2, PostgreSQL, Alembic, pytest, k6, Docker and GitHub Actions.

**Milestones.** Resource model and API (12 h) · Schema and migrations (10 h) · Auth and idempotency (12 h) · Tests, load and deploy (12 h) · Stretch: rate limits and webhooks (4 h) · Total 50 h.

**Done when.** 50 concurrent requests for the same slot produce exactly one booking, in a test that runs in CI. Retrying a POST with the same Idempotency-Key returns the original response and creates nothing new. The deployed API serves its OpenAPI docs, and the README reports p50 and p99 latency and the request rate where p99 passes 200 ms.

**Measure and report.** p50 and p99 latency for reads and bookings at increasing request rates, and the rate where p99 passes 200 ms; the result of the concurrent-booking test over 100 runs; query plans for the two slowest endpoints before and after adding indexes.

**Pitfalls.** Checking for a clash in Python and then inserting, which races. Offset pagination that skips rows when data changes. Storing the idempotency key outside the booking's transaction. Tests that mock the database and so never see a constraint fire. Returning a stack trace in an error body.

**References.** docs-google-aip, repo-heroku-http-api-design, docs-fastapi-tutorial, tutorial-sqlalchemy-unified, docs-postgres-concurrency-control, article-brandur-idempotency-keys-postgres, owasp-authentication-cheat-sheet, docs-openapi-spec-31, k6-docs.

**Write-up.** The concurrency test first, then why the constraint lives in the database, how idempotency keys work, the load-test curve and what the query plans changed.
