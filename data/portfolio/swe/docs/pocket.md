# pocket: an offline-first mobile app with sync

**Goal.** Ship a study app for your students on iOS and Android that works fully offline on a local SQLite database, syncs with a backend through a tested change-log protocol, sends reminders, and is measured on real phones.

**Why.** Mobile is a large part of the industry and very different from the web: the network is unreliable, releases go through app stores, and startup time and memory are tight. An offline-first app with a sync protocol that survives bad networks is the mobile equivalent of a correct backend.

**Scope.** MVP: decks, cards and spaced-repetition reviews on SQLite; a change log and a pull-and-push sync endpoint with per-row versions and conflict rules; sync tests under dropped, duplicated and reordered requests; push reminders; deep links; accessibility labels; beta builds for both platforms. Stretch: a performance pass on a low-end phone. Out of scope: real-time collaboration, payments and a web version.

**Architecture.** The app reads and writes only its local database, so every screen works offline. Each write also appends to a change log. The sync worker pushes the log to the server and pulls changes since its last version; the server applies changes in a transaction and gives every row a new version. Conflicts follow simple rules: last writer wins for a card's text, and review events are only ever appended, so none are lost. The server can reuse the bookit service's auth and stack.

**Stack.** TypeScript, React Native with Expo, expo-sqlite, a FastAPI service on PostgreSQL, Expo push notifications, Maestro or Detox for end-to-end tests, and EAS Build for releases.

**Milestones.** App and local data (22 h) · Sync protocol (26 h) · Sync tests (14 h) · Platform and release (18 h) · Stretch: performance pass (10 h) · Total 90 h.

**Done when.** The sync test suite runs in CI and passes with dropped, duplicated and reordered requests. A phone used offline for a day syncs on reconnect with no lost reviews, shown in an end-to-end test. At least ten students use the beta, and the README reports cold-start time and crash-free sessions.

**Measure and report.** Sync tests run and failures found; time to sync a day of offline use; cold-start time and list frame rate on a low-end Android phone; app size; crash-free sessions and weekly active students during the beta.

**Pitfalls.** Screens that call the API directly and break offline. Clock-based conflict resolution across phones with wrong clocks. Syncing whole tables instead of changes. Testing only on a fast phone on Wi-Fi. Losing writes when the app is killed mid-sync.

**References.** docs-react-native, docs-expo, docs-android-offline-first, article-local-first-software, repo-sqlite.

**Write-up.** The offline-then-sync demo first, then the protocol and its conflict rules, the failure cases the tests found, the performance numbers and what the students said.
