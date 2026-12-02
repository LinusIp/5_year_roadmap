# practice: a full-stack practice app with real students

**Goal.** The practice platform you planned, built as a full-stack app and used by real students: accounts and classes, question sets with linked questions and explanations, difficulty that adapts to each student, review of missed questions on a schedule, a teacher dashboard, and an installable app that works offline.

**Why.** Full-stack roles hire on shipped products with users. A practice app for your own courses can find real users in your own classes, and every later full-stack project needs the same web skills for its demo.

**Scope.** MVP: the data model, sign-in, the practice loop with adaptive difficulty and review scheduling, the teacher dashboard, offline support, deployment, end-to-end tests and a first group of students. Stretch: measure whether scheduled review helps. Out of scope: payments, an app-store release, and AI-generated questions.

**Architecture.** Next.js renders pages on the server and reads PostgreSQL through an ORM. The practice engine picks each student's next question by comparing the student's rating with each question's rating, and schedules missed questions for review. A service worker caches question sets, so practice works offline, and queues attempts until the connection returns. Teachers see aggregates computed from the attempts table.

**Stack.** TypeScript, Next.js with the App Router, React, PostgreSQL with an ORM such as Drizzle, email magic-link sign-in, Tailwind CSS, Playwright, Docker and a small VPS.

**Milestones.** Data model and auth (18 h) · Practice loop (22 h) · Dashboards and offline (18 h) · Ship it (18 h) · Stretch: does review help? (14 h) · Total 90 h.

**Done when.** At least 30 real students have used it over four weeks, and the README shows weekly active students and attempts. Playwright end-to-end tests cover sign-in, a practice session, offline attempts syncing and the teacher dashboard, and run in CI. Core Web Vitals are in the good range on a mid-range phone, and the main pages pass an accessibility audit.

**Measure and report.** Weekly active students and attempts over four weeks; retention from week 1 to week 4; Largest Contentful Paint and Interaction to Next Paint at the 75th percentile on a phone; which main flows the end-to-end tests cover; the review result if you did the stretch.

**Pitfalls.** Building features before anyone uses it: put the practice loop in front of five classmates in the first two weeks. Writing your own password handling. Offline sync that double-counts attempts, so give each attempt a client-made id. Ratings that swing wildly after a student's first few answers; shrink the update step as answers accumulate. No backups.

**References.** docs-nextjs, docs-react-learn, docs-typescript-handbook, owasp-authentication-cheat-sheet, article-webdev-web-vitals, article-local-first-software, docs-anki-manual, docs-postgres-indexes-chapter.

**Write-up.** The usage numbers first, then the data model, how the ratings pick questions, what offline sync taught you, and what real students did that you didn't expect.
