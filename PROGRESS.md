# Progress

Atlas is built milestone by milestone (brief, section 8). One commit per milestone; this file is updated
with each. "Verified" means it was run, not assumed.

| # | Milestone | Status |
|---|---|---|
| 1 | Scaffold | **done** |
| 2 | Data | **done** |
| 3 | Today + logging | **done** |
| 4 | Heatmap + streaks | **done** |
| 5 | Roadmap | **done** |
| 6 | Library, Papers, Certifications | **done** |
| 7 | Projects | **done** |
| 8 | Reviews + stats, export/import, backup reminder, PWA/offline | **done** |
| 9 | Optional GitHub integration + `log:export` | **done** |
| 10 | Polish | **done** |
| – | Redesign (section 4.0, to the mockups) | **done** |
| – | Brief update of 2026-10-08: research cadence, roadmap.sh roadmaps, new phase table | **done** |
| – | GitHub Sync (section 4.10) | **done** |
| – | Flexibility: schedule, plan editing, pace, layout | **done** |
| – | Practice, resources, tech docs | **done** |
| – | The three-tier project catalogue | **done** |
| – | Practice removed (pull request #6) | **done** |
| – | Calendar and the timer (pull request #6) | **done** |
| – | The Library organised (pull request #8) | **done** |
| – | The tech doc redesigned (pull request #9) | **done** |
| – | The timer and the layout fixed (pull request #10) | **done** |
| – | The fixed daily schedule (pull request #11) | **done** |
| – | The daily blog helper (pull request #12) | **done** |
| – | Accounts (Google or email), Account Sync and the assistant | **done** |

## 2027-01-02: the Library across STEM and medicine

- **1,305 new resources** in 17 files (`library-curated-2027e-*` and `-2027f-*`), 9,503 to 10,808: medicine (233), electrical,
  mechanical, chemical, aerospace, civil, solar and nuclear engineering, chemistry, biology and Earth science, software and
  hardware, maths and physics, AI and robotics, scientific computing.
- Every list was written by one curator and checked against its pages by a separate reviewer: about 340 corrections made,
  18 rows removed.
- TU Delft replaces its OpenCourseWare site in February 2027: every row that links there says so and needs a recheck then.
- The Portfolio tile in Browse all shows the total number of projects, not a sum of six numbers.
- The assistant starts people who want to become something with intro material, and refuses a plan that holds the same item
  twice: progress is kept per item, so the second place would be empty once the first is done.

## 2027-01-02: the assistant serves every field

- **Medicine & health** is a track (`med`) and a Library path; 42 medical rows already held moved into it.
- The Library search understands a job or a field ("become a doctor", "biology for beginners"), weighs rare words more,
  and says so when nothing covers the words.
- The assistant builds around the person's own field, never pads a plan with off-topic items, and points to "Add a
  resource" where the Library is thin. Regulated work gets a one-line note that the plan does not replace training.
- A plan whose lanes have no material yet shows its lanes and topics on Today instead of "Nothing scheduled".
- The daily coding challenge and the weekly software build stay in lanes about code.
- A step that fails because Gemini is slow or busy is tried once more, so one slow answer does not end the conversation.

## Milestone 1 — Scaffold

Built:

- Vite 8 + React 19 + TypeScript 7 + Tailwind CSS 4. Runtime dependencies: `react`, `react-dom`, `dexie`,
  `dexie-react-hooks`, `zod`. Nothing else ships to the browser.
- Hash router (`src/router`), responsive layout: sidebar from 1024 px, bottom bar + "More" sheet below it,
  down to 380 px. Skip link, focus moves to the page on navigation, one visible focus style.
- Theme: dark by default, light available, no flash on load; the choice is stored with the settings in
  IndexedDB.
- Dexie database (`src/db/db.ts`) with every user-state table, and Zod schemas for all of it
  (`src/db/types.ts`) so a backup import can be validated before it touches the database.
- Zod schemas for the curriculum (`src/seed/schema.ts`), the cross-file validator
  (`src/seed/validate.ts`), the YAML loader, `npm run validate:data`, and the Vite plugin that serves the
  validated curriculum to the app.
- Generated service worker + web manifest + icons (registration is wired in milestone 8).
- CI (`.github/workflows/ci.yml`): validate data, typecheck, unit tests, build, Playwright smoke tests.
  Deploy (`deploy.yml`): build and publish to GitHub Pages on every push to `main`.

Verified on this machine:

- `npm run build` passes (validate:data, typecheck, vite build, service worker generated).
- `npm test`: 26 unit tests pass (validator rules, hash routing, service worker behaviour, data model).
- `npm run test:e2e`: 3 Playwright smoke tests pass against the production build (navigation, theme
  persistence across reload, no horizontal overflow at 380 px).
- Looked at it in a browser in both themes, at 1280 px and at 380 px.

Needs you, once: in the GitHub repository, **Settings > Pages > Build and deployment > Source = "GitHub
Actions"**. Until that is set, the deploy workflow fails at its last step.

## Milestone 2 — Data

The whole curriculum of the brief is now in `/data`, as YAML that the app reads and you can edit.

| | |
|---|---|
| Phases | 6 (Y1-P0, Y1-P1, Y2, Y3, Y4, Y5), covering 2026-09-21 to 2031-08-31 with no gap |
| Resources | 191 courses, books, lecture series and repositories |
| Plan items | 183 across five lanes and six phases |
| Projects | 220: 5 capstones, 56 numbered monthly builds, 9 block A builds, 19 spare build-your-own-x cards, and 135 weekly mini-builds (41 of them stage 2) |
| Papers | 42 in four groups, plus 14 places to find more |
| Certifications | 41 cards |
| Credential map | 28 subjects, every one with a certificate or a portfolio milestone, most with both |
| Unit checklists | 968 lecture, chapter and lab rows across 38 courses |

How the links were handled (brief, section 7):

- Every URL in `/data` was fetched and its page title compared with the resource before it was written
  down. Where that could not be done, the entry has `url: null`, a `searchHint` and a note saying what
  happened. Four entries are in that state: IBM Quantum Learning (the platform refuses this machine), MIT
  2.006 (not on OCW or MIT Learn), the MITx 6.002x certificate (the edX page no longer resolves) and
  Shadertoy (bot challenge).
- `npm run check:links` checks all 1,211 URLs, including every unit link. 1,208 answer 200. The three that
  answer 403 — nandland.com, realtimerendering.com and the Feynman Lectures — are bot challenges; each was
  opened in a browser and its card says so. The check never fails the build.
- The 968 unit rows were read from the courses' own syllabus pages by `npm run fetch:units`, not typed out.
- Certification names, prices and availability were read off each vendor's page; `cost: null` means the
  vendor did not publish a price there. Worth knowing: IBM retired the Qiskit v0.2X certification on
  2025-09-30 and replaced it with the v2.X exam; MITx has moved from edX to MIT Learn and the 6.002x
  certificate page no longer resolves (that card is marked "investigate"); AWS is mid-rotation on two exam
  versions; SOLIDWORKS now calls the CSWA "Design Associate"; Autodesk's tiers are Associate, Professional
  and Expert. The discontinued TensorFlow Developer Certificate is absent, and `validate:data` rejects it
  if anyone adds it back.

Verified on this machine:

- `npm run validate:data`: valid, 0 errors, 0 warnings.
- `npm test`: 38 unit tests pass, 12 of them asserting the brief's own promises against the real
  curriculum — the stage split, credential coverage, the three cadences, prerequisite order, and that no
  unverified link is stored.
- `npm run build` passes. The bundle is 594 kB (172 kB gzipped); the 968 unit rows are split into a chunk
  that loads only when an item is opened.

## Milestone 3 — Today and logging

Today answers the question the app exists for: what exactly do I do in my 8 hours today?

- **Five block cards**, each showing the specific item that block is on, down to the next lecture,
  chapter or lab: Block E to MIT 18.06 to "Lecture 1: The geometry of linear equations (1 of 35)". Each
  lane is an ordered queue and a block is on its first unfinished item, so falling behind never makes
  work disappear. When a lane runs out, the next phase's is pulled forward and the card says so.
- **Logging**: a start/stop timer (one at a time, stored in the database so it survives a reload), typed
  minutes that accept `90`, `1h30` or `1.5h`, a "done" toggle per block, and a "unit done" button that
  ticks the current lecture and moves the card on to the next.
- **Quick-add** for anything off the plan, with its own track, block and minutes.
- **The day's numbers**: minutes logged against the 8-hour target, the week against 56 hours, the streak
  with its at-risk warning, and blocks finished.
- **End of day**: a one-line reflection, an energy rating of 1 to 5, and a freeze-day checkbox.
- **Sundays** replace the projects block with the weekly review and paper reading, as the brief asks.
- Any past day can be opened and edited with the arrows in the header.

Two details worth recording:

- **Every date is a local calendar date.** In UTC+5, `toISOString()` calls 00:30 on the 21st "the 20th",
  which would file late-night work under the wrong day and break the streak. `src/lib/dates.ts` never
  touches UTC, and the tests run in Asia/Tashkent so a regression fails loudly.
- **Writes are shown before they land.** IndexedDB is fast but asynchronous, and a controlled checkbox
  bound straight to a live query snaps back for a frame after every click. `useOptimistic` holds the value
  the user chose until the stored one catches up.

Verified on this machine:

- `npm test`: 81 unit tests, 43 of them new — local dates and DST, the streak and freeze rules, heatmap
  levels, and the scheduler against the real curriculum.
- `npm run test:e2e`: 11 Playwright tests. The eight new ones drive the real UI with the clock pinned to
  2026-09-21 in UTC+5 and check the brief's acceptance criteria: the five blocks and their items, logging
  by hand and by timer, a unit tick moving the card on, the quick-add, a reflection and freeze surviving a
  reload, a full day turning the streak on, and Sunday's review.
- `npm run build` passes. Main chunk 723 kB (210 kB gzipped) plus the 191 kB unit chunk (29 kB gzipped),
  which now materialises because Today loads it.

## Milestone 4 — Heatmap and streaks

- **The grid**: one SVG rect per day, columns are weeks, 53 columns to a year, five intensity steps at the
  thresholds from Settings (0, 1-119, 120-299, 300-419, 420+). Every cell is a real button, so the grid is
  reachable by keyboard and reads its day and total to a screen reader.
- **Year switcher** for 2026 to 2031, plus an all-five-years view that stacks one grid per year with that
  year's totals. The first and last years are clipped to the plan, so 2026 starts on 21 September.
- **Track filter**: sixteen chips, each with its track's colour. Filtering recounts the minutes, so a day
  can drop from level 4 to level 1, and the cell's label still says what the whole day came to.
- **Click a day** for its detail: minutes per block, the items touched, free-text entries, the reflection
  and the energy rating, with a link that opens that day on Today for editing.
- **Counters**: current streak (with an at-risk warning), longest streak, total logged, and freezes spent
  this month out of the allowance.
- **Freeze days** are drawn with a dashed outline rather than a colour, so they read as "held" rather than
  as a small amount of work.
- **Hours per track and per block** under the grid, each track in its own colour.

The choice worth recording: the ramp is a single blue hue, not GitHub's green, because intensity encodes
magnitude. Both ramps pass the ordinal checks against their own surface — monotone lightness, visible
steps, and a lightest step that still clears 2:1. A track filter changes which minutes are counted, never
the hue, so "more time" always reads the same way.

Verified on this machine:

- `npm test`: 97 unit tests, 16 of them new (grid geometry, week-start rows, intensity levels, the track
  filter, freeze marking, month labels, the whole 1,806-day plan in one grid).
- `npm run test:e2e`: 17 Playwright tests, 6 new — an empty state instead of a blank grid, 8 hours logged
  turning a cell to the top intensity and the streak to 1, the day detail and its edit link, the track
  filter, the stacked all-years view, and a freeze day's marking.
- Looked at it with 100 days of generated logs, then cleared them.

## Milestone 5 — Roadmap

- **Timeline**: Stage 1 (software, years 1-3) and Stage 2 (electrical and mechanical, years 4-5), each phase
  a card with its dates, goal, progress and forecast, opening onto five lanes. The phase containing today is
  open and marked "Now".
- **Lanes** show the phase-table focus, their own progress, and hours planned against hours available, with
  over-budget lanes flagged rather than hidden.
- **Items**: title, provider, hours, unit progress, status (to do, in progress, done, dropped), a "blocked"
  mark while a prerequisite is unfinished, and a unit checklist that loads from its own chunk on first open.
  Ticking a unit here moves Today on, and the other way round.
- **Forecast**: at the pace of the last 28 days, when does each lane's remaining work finish, against the
  phase's end? Verdicts are "on track", "N weeks behind", "N weeks early", and — when nothing has been logged
  lately — "no hours logged lately" instead of a made-up date. Each phase shows its projected finish.
- **Re-plan** lays the unfinished work out again from today and shows the diff first: every move, from which
  phase to which, and why. It never drops an item, never places one before a phase holding its prerequisite,
  fills each lane only up to the hours it has, and says plainly what will not fit before 31 August 2031.
- **Editing**: drag to reorder a lane (or the arrow buttons, for the keyboard), add an item from the library
  or a new one of your own, and take items off the roadmap. Edits are stored as patches over the curriculum,
  never as copies of it, and Today schedules from the edited plan.

A bug the tests caught on the way: re-planning moved items between phases but left the ones that stayed at
their old positions, so an item moved in could share `order` 10 with one already there. It now emits those
reorders too, and two property tests pin it down — no two items of a lane ever share a position after
applying, and re-planning an already re-planned roadmap changes nothing.

Verified on this machine:

- `npm test`: 128 unit tests, 31 new — progress maths, the forecast verdicts, the re-planner's three rules
  against the real curriculum, and the user layer over the seed (patches, removals, custom items, a patch
  whose item has gone).
- `npm run test:e2e`: 25 Playwright tests, 8 new — both stages and all six phases, unit ticks moving the
  item, lane and phase bars and Today with them, a status change counting, the forecast appearing once hours
  are logged, re-plan's diff → cancel → apply → no-op, reorder surviving a reload, an added item reaching
  Today, and a removed item staying in the library.

## Milestone 6 — Library, Papers, Certifications

- **Library**: all 191 resources and anything you add, with full-text search (titles, providers, summaries
  and your own notes) and filters for type, track, provider, level, cost and status, all kept in the URL so
  a filtered view can be bookmarked. Items without a verified link carry a "find link" badge.
- **Item pages** (`/library/:id`), for resources and projects alike: status, the full unit checklist, notes
  in Markdown, where the item sits on the roadmap, its prerequisites, the credential-map row it counts
  towards, and editable estimated hours. Your own resources can be deleted; edits to seed resources can be
  undone.
- **Projects** show their brief, acceptance criteria as a checklist, repository, demo and write-up fields,
  and for stage 2 builds the parts list and a budget field. **A project cannot be marked done until its
  repository link is filled in** — on its page and in the Roadmap's status menu — and clearing the link
  reopens it, so the rule keeps holding.
- **Papers**: the reading queue with its four statuses, a three-sentence summary field that counts its
  sentences, "key idea" and "what I would try", the one-a-week cadence from year 2, and the sources to find
  more.
- **Certifications**: cards by year with target quarter, the vendor's price, prep resources, exam link and
  status; a credential link and expiry date once earned, with a renewal warning in the last 90 days. The FE
  exam shows as "check eligibility first", never as a goal. The **credential map** puts every subject beside
  its certificates and portfolio milestones; a milestone follows its linked projects until you set it.
- **Markdown** is rendered by a 150-line renderer that returns React elements and never builds an HTML
  string, so nothing typed into a note can inject markup; links are limited to http(s) and mailto.
- **Pages load on demand**: every page except Today is its own chunk (3 to 28 kB), which brought the main
  chunk back from 818 kB to 729 kB.

Two real bugs the end-to-end tests caught:

- The note preview sat inside a `<button>` (click to edit). Button content is presentational, so a note's
  headings and links were invisible to screen readers, and a link inside a button is invalid HTML. The
  preview is a plain block now; the Write tab switches back.
- A notes field decided between preview and write before the item's state had arrived from IndexedDB, so
  after a reload every saved note showed as raw Markdown. Editors now mount once their value is known. The
  project budget field had the same flaw and got the same fix.

Verified on this machine:

- `npm test`: 154 unit tests, 26 new — the Markdown parser including injection attempts, search ranking,
  the project done rule, the credential map, expiry warnings and the reading cadence.
- `npm run test:e2e`: 38 Playwright tests, 13 new — search and filters in the URL, the find-link path,
  Markdown notes surviving a reload and rendering safely, adding a resource, editable estimates, no
  horizontal scroll at 380 px on seven pages, the repository rule in both places, a paper moving through
  the queue, certificate status reaching the credential map, a milestone following its project, and a
  library item linking to its row in the map.

## Milestone 7 — Projects

- **The Projects page** lists all 220 projects under their cadence — capstones, the numbered monthly projects
  (1 to 59, as the brief numbers them) and the 135 weekly mini-builds — with search over briefs, skills and
  sources, and filters for cadence, stage, track and status.
- **Pick my next project** suggests from the pool, preferring cards whose tracks match the current phase and
  the current stage, so year 4 suggests bench work; each press walks further down the same ordered list, and
  "Make it this week's" sets the card that Today's projects block carries.
- **Shipping**: shipped counts per cadence, how many weeks, months and plan years had one, and a twelve-week
  strip of weekly builds. "Shipped" means done, and done needs a repository link, so every shipped project
  on this page has one, shown as a link beside it.
- Each row shows acceptance criteria ticked, a "needs parts" badge on stage 2 builds that list parts, and
  where it came from (build-your-own-x).
- The project page itself (brief, criteria, repository, demo, write-up, parts and budget) and the done rule
  shipped in milestone 6.

Consolidated on the way: the fix for checkboxes snapping back for a frame after a click (the write to
IndexedDB is asynchronous) existed in one component; the item page's checklist and acceptance criteria had
the same flaw. All three now use one hook, `useOptimisticSet`.

Verified on this machine:

- `npm test`: 158 unit tests, 4 new (cadence adherence counts periods, not projects; plan years for
  capstones; the twelve-week strip).
- `npm run test:e2e`: 43 Playwright tests, 5 new — the three cadences and their numbering, filters and the
  parts badge, pick-my-next reaching Today, shipping a weekly build only with a repository, and criteria
  ticked on a project showing on the list.

## Milestone 8 — Reviews, stats, backups, offline

- **Reviews** has two tabs. Every week since the plan started has an entry, newest first, filled in from the
  logs: hours against the target, minutes per block, days logged, items finished, projects shipped and average
  energy. Then the three questions (what worked, what didn't, what changes next week) and a link to that week's
  paper. "Mark this week reviewed" stores the numbers as they stood, so a later plan edit never rewrites an old
  review. The monthly review adds phase progress, a re-plan suggestion ("a re-plan from today would move N
  items", computed but not applied), and "did a monthly project ship?", pre-answered from the projects and
  editable.
- **Stats**: totals, pace, streak and busiest block; hours per track family per month as stacked bars, with a
  legend, a tooltip on hover or keyboard focus, and a table view of the same numbers; completion by plan
  year; and cadence adherence (weeks, months and years that shipped a project).
- **Settings** edits the block budgets (minutes a day, which days, the review day, the week start), the
  heatmap levels, freezes and auto-freeze, and the theme. Every change goes through the schema `settings.yaml`
  uses, so a value the app could not handle (a heatmap level below the one before it, a negative budget) is
  refused with a message instead of saved.
- **Export, reset, import.** Export writes `atlas-backup-YYYY-MM-DD.json`: every table except the GitHub token,
  as canonical JSON (keys sorted, rows in key order), so the same data always gives the same bytes. Import
  checks the whole file against the schemas before it touches anything, then replaces everything in one
  transaction, so a wrong or damaged file changes nothing and says why. Reset asks you to type RESET.
- **The backup reminder** appears once there is a month of history and no backup, then 30 days after each
  backup (the interval is `backupReminderDays` in `settings.yaml`). "In a week" snoozes it.
- **Offline and installable.** The service worker registers in production builds only, precaches all 32
  build files on first visit and then serves them without the network. A new version downloads in the
  background and waits; a banner offers Reload rather than swapping code under an open form.

Found on the way: the service worker looked things up in its cache with the default Vary handling. The local
preview server (and any host with CORS middleware) answers with `Vary: Origin`, and Vite marks every script
and stylesheet `crossorigin`, so the page's requests carry an Origin header the precache requests did not.
Each lookup missed and the app could not start offline, although the cache held every file. Every cached file
has a content hash in its name, so the worker now ignores Vary. A unit test fails without that fix.

Verified on this machine:

- `npm test`: 170 unit tests, 12 new: the backup round trip byte for byte, canonical output, the token
  staying out of backups and surviving reset and import, the four ways a file is rejected, the reminder's
  rules, and the service worker serving crossorigin files when the host varies on Origin.
- `npm run test:e2e`: 51 Playwright tests, 8 new. They cover the weekly review filling in and keeping its
  answers, the monthly re-plan suggestion, the stats chart and its table view, settings driving Today and
  refusing a bad threshold, and export → reset → import restoring the same file byte for byte, through a
  real download and upload. They also cover a non-backup file changing nothing, the reminder and its snooze,
  and the app loading offline, including a lazily loaded page and a deep link.

## Milestone 9 — GitHub integration and the learning log

- **Your GitHub calendar under the Atlas heatmap.** Settings > GitHub takes a fine-grained token with no
  permissions added. Atlas asks GitHub whose token it is before keeping it, so a refused token is never
  saved. The Activity page then draws your real contributions over the same days, in the same columns and
  with the same colour ramp, using GitHub's own levels. It adds a count of the days both calendars were
  active. The calendar is cached for an hour and stays visible offline with its "updated" time.
  Refresh re-asks at once, and years that have not started are never asked about.
- **The token stays in this browser.** It lives in the local-only table that export skips and import and
  reset leave alone, next to the calendars fetched with it. "Remove the token" deletes both. Components never
  see it after it is typed in, and it is sent only to `api.github.com/graphql`, as a bearer header.
- **`npm run log:export`** writes a public learning log from a backup: `learning-log/YYYY/MM/DD.md` for every
  day with time logged, covering what was worked on per block and for how long, and what was finished,
  read, earned and shipped (with the repository link). Reflections and energy ratings are left out unless
  `--reflections` is given. With no file named, it takes the newest backup in the current folder, else in
  Downloads. It validates the backup with the app's own checks, skips unchanged days, and never deletes: files
  for days that no longer have time are listed. `learning-log/` is ignored here, meant to be its own public
  repository, and the script prints the commands to make it one.

On the way: the heatmap's grid layout and drawing became shared pieces, so the two calendars cannot drift
apart. Also, the Activity page's day panel now shows the titles of items you added yourself instead of their
ids.

Verified on this machine:

- `npm test`: 190 unit tests, 20 new. They cover the request's shape (endpoint, bearer header, whole days up
  to today), each failure named plainly (refused token, rate limit, offline, GraphQL error, unexpected
  answer), the grids lining up column for column for either week start, and a token stored only once
  accepted. They also cover the hour-long cache with forced refresh and shared concurrent requests, a
  disconnect winning over a request still in flight, and neither the token nor the calendars reaching a
  backup. For the learning log: file paths, the exact Markdown of a day, reflections kept out by default,
  the review block named on Sundays, custom item titles, and the script itself run on a real backup file.
- `npm run test:e2e`: 54 Playwright tests, 3 new: every page visited with no token makes no request beyond
  the app; connecting shows the calendar under the heatmap with the right counts, a backup keeps the token
  out, removing it removes the calendar, and the only foreign requests were to GitHub's API with the token;
  a refused token is not saved.

## Milestone 10 — Polish

- **Keyboard shortcuts**:
  - `t` goes to Today and `r` to the Roadmap.
  - `/` focuses the page's own search, or goes to the Library and focuses its search.
  - `l` opens the log form on Today with the cursor in it, from any page.
  - `?` lists the shortcuts, as does a "Shortcuts" button in the sidebar.

  They never fire while you type, with Ctrl, Alt or Cmd held, or while a dialog is open. Settings > Keyboard
  turns them off (WCAG 2.1.4, for speech-input users).
- **Accessibility pass**:
  - Every page runs through axe (WCAG 2.2 A and AA, plus axe's best practices) in both themes, as part of the
    e2e suite, and none has a violation.
  - The audit found three real problems, now fixed. The roadmap lanes wrapped their list items in `div`s. Card
    and review headings skipped a level. And two complementary landmarks shared a name. The sidebar is now the
    page's header landmark.
  - Beyond what axe can see, the heatmap was one tab stop per day, so getting past a year took 365 presses of
    Tab. It is now one tab stop, with arrow keys for day and week, Home and End, and Enter to open a day.
    Screen readers get those instructions.
- **Empty states and edges**:
  - A day before the plan starts, or after it ends, says so on Today instead of looking like any other day.
  - Projects and Papers, like the Library, offer "Clear filters" when nothing matches.
- **Layout**: a roadmap item's status control moved under its title, so titles no longer wrap into a narrow
  column beside the widest status label.
- **README**: screenshots, the shortcuts, and a step-by-step "adding a course" example that was checked against
  the validator. `npm run screenshots` regenerates the screenshots. It builds eight weeks of demo history as a
  backup file and imports it through Settings, into a throwaway browser.
- **The last acceptance criterion with no test of its own** has one now: editing the YAML (a retitle, a new
  estimate, a renamed and an added lecture, a reordered lane) and rebuilding leaves every stored row
  byte-identical. Every log, status and ticked unit resolves against the new curriculum.

Verified on this machine:

- `npm test`: 191 unit tests (1 new: the curriculum edit).
- `npm run test:e2e`: 62 Playwright tests, 8 new: the accessibility audit in each theme, every page at
  380px with no console errors, the shortcuts, turning them off, the heatmap's keyboard model, the plan's edges,
  and a way back from an empty search.

## The brief's acceptance criteria

| Criterion | Where it is shown |
|---|---|
| Fresh clone → `npm i && npm run dev` works; `npm run build` and `npm test` pass | CI (`.github/workflows/ci.yml`) on every push; checked on a fresh clone of the repository for milestone 10 |
| On 2026-09-21, Today shows the five blocks with their exact items | `tests/e2e/today.spec.ts`: shows the five blocks with the exact item each is on |
| Logging 8 h gives the top heatmap intensity and increments the streak | `tests/e2e/activity.spec.ts`: logging 8 hours lights the day up at the top intensity and counts the streak |
| Marking units done updates item %, phase % and the forecast | `tests/e2e/roadmap.spec.ts`: ticking units updates the item, the lane and the phase; the forecast test after it |
| Re-plan never drops items and never schedules before prerequisites | `tests/unit/replan.test.ts`, including property tests over random states; the e2e re-plan diff test |
| Editing a YAML file and rebuilding keeps all logs and statuses | `tests/unit/curriculum-edit.test.ts` |
| Export → reset → import restores the same state, byte for byte | `tests/unit/backup.test.ts`, and `tests/e2e/milestone8.spec.ts` through a real download and upload |
| No network calls except the optional GitHub integration and the link checker | `tests/e2e/github.spec.ts`: every page visited without a token makes no request beyond the app; with one, only api.github.com |

## Brief update (2026-10-07)

The brief came back with Appendix A (verified links, 23 more courses and books) and a reworked phase table
for years 2, 3 and 5. A diff against the original showed nothing else changed.

- **Roadmap, following the new table.**
  - **Year 2** "Systems + rendering + DevOps":
    - Block B ends with CUDA basics (PMPP, chapters 1 to 6).
    - Block C gains a DevOps block between CS144 (now all labs) and DDIA: LFS101 towards LFCS, Docker, GitHub
      Actions, Terraform, Kubernetes towards CKAD, OpenTelemetry and Prometheus.
    - Block E takes 6.041.
  - **Year 3** "Distributed systems + AI/GenAI + GPU + robotics + engines":
    - Block A adds Bridson's fluids and robotics simulation: MuJoCo, Gazebo, the ROS 2 tutorials, Modern
      Robotics and 6.832, the last three moved from year 5.
    - Block B finishes PMPP and adds Triton.
    - Block C keeps the scaled-Kubernetes and AWS track and adds the GenAI/agents block (HF MCP and
      Diffusion, Berkeley's Advanced LLM Agents) and CS285 (selected).
    - Block E is Stat 110 leftovers, 8.03, 8.04 (no longer stretch) and 18.085.
    - The Stage 1 capstone now includes a simulated robot driven through ROS 2.
  - **Year 5** block C ends with MIT 2.12 and 6.4210 Robotic Manipulation.
- **Links.** Appendix A's link replaces ours for 33 resources, 5 papers and 7 certifications. The
  exceptions are explained in DECISIONS.md. One of them matters beyond this app: the appendix's FreeCAD link
  points at a lapsed domain that now shows a parking page.
- **Catalogue.** 46 new resources: the 23 courses and books of the appendix's new section, the appendix
  tools (KiCad, LTspice, ngspice, CalculiX, FEniCS, Warp, Brax), and the DevOps and robotics resources above.
  The MITx Statistics and Data Science MicroMasters is a 42nd certification. Every link not in the appendix
  was fetched and checked on 2026-10-07 (rule 7.1).
- **Lecture checklists** for five newly planned courses were fetched from their official pages: 18.085 (50
  units), 2.12 (8 chapters), Robotic Manipulation (12 chapters), Triton (10 tutorials) and the MCP course
  (4 units).
- **The planner** now lets any item be split over lanes or years when each appearance states its hours. The
  validator previously allowed only capstones.

| | Before | After |
|---|---|---|
| Resources | 191 | 237 |
| Lecture checklists | 40 resources, 968 units | 45 resources, 1,052 units |
| Roadmap items | 183 | 199 (12,148 h planned) |
| Certifications | 41 | 42 |

Verified on this machine:

- `npm run validate:data` passes; `npm test`: 192 unit tests, 1 new (split items).
- `npm run test:e2e`: 62 Playwright tests. Two were updated for the new phase titles, and the library test
  now reads its total instead of pinning it.
- All 93 added or changed links were requested.
  - 82 loaded.
  - FreeCAD (parked domain) and Ansys (a redirect to the old link) were reverted.
  - The remaining 9 answer scripts with 403, 429 or a reset. That is how IBM, SourceForge, Cisco, O'Reilly,
    Autodesk, Shadertoy, Harvard and Analog treat automated requests, and the appendix verified them in a
    browser. `npm run check:links` will list them the same way.
- Year 2 and year 3 checked in the built app: every lane matches the table, and the split and partial items
  show their hours.

## Redesign (section 4.0)

Every screen was rebuilt on the redesign's component set, to the eight frames of `Atlas Mockups.html`: Today
(resting and running), Activity, Plan with its four views, Library, Settings, Reviews, Stats, the project
deck, the shared item sheet, and the five-year map. Where the redesign prompt and the mockups disagree, the
mockups win; DECISIONS.md lists each case.

- **Mockup fidelity** was checked by screenshot against each frame at 390 x 844: gutters, row heights (76 px
  on Today, 64 on Activity, 69 for phases, 80 in the Library), the 36 px chips and segments, button sizes,
  icon strokes, the heatmap's thirty weeks and green ramp, lane colours and the pink "behind" line.
- **The five-year map** is new, at Plan > Timeline > Five-year map: stage bands, the timeline rail and one
  card per phase with each lane's work, what ships and the credentials.
- **Lists use short names** ("ML Zoomcamp", "18.06 Linear Algebra"), from a new optional `short` field on
  resources. 37 resources have one.
- **Screenshots** of Today, Activity, Plan and Library in both themes, and of the five-year map, are in
  `screenshots/`. They are the baselines of `tests/e2e/screenshots.spec.ts` and the README's pictures.

### UI acceptance checks

Measured by `tests/e2e/ui-acceptance.spec.ts` in the production build on a 390 x 844 viewport, and by
Lighthouse 13 in Edge.

| Check | Result |
|---|---|
| Today fits one screen with nothing expanded | Passes. It did not at first: Today was 860 px tall. The 14 px line height now follows the mockups, and the bottom padding equals the tab bar's height. |
| Exactly one filled button on Today | Passes: Start, or Stop while a timer runs. |
| No more than three font sizes per screen | Not met, by design. The mockups set Today in five sizes; DECISIONS.md explains. Every screen draws only from the mockups' scale (table below). |
| Tap targets of at least 44 px | Passes on Today, Activity, Plan, Library and Settings. Two were too small and are fixed: the Now title (30 px tall) and the "Create a fine-grained token" link (36 px). The heatmap's day cells are the exception, drawn at the mockup's size. |
| Focus rings visible | Passes: a 2 px outline on the focused control. |
| ink2 on surface at least 4.5:1 | 6.09:1 in the light theme, 6.62:1 in the dark. |
| Lighthouse accessibility at least 95 | 100 on Today, Activity, Plan, Credentials, Library, Reviews and Settings. |
| axe, WCAG 2.2 AA and best practice | No violations on 21 pages and sheets, in both themes. It found one more along the way: the stage 2 band on the map measured 4.47:1, now 5.3:1. |

| Screen | Font sizes in use (px) |
|---|---|
| Today | 12, 14, 15, 16, 26 |
| Activity | 12, 14, 15, 16 |
| Plan | 12, 14, 16 |
| Library | 12, 14, 16 |
| Settings | 12, 14, 16 |

## Brief update (2026-10-08, 21:20)

The brief was re-sent with a new priority order (inference, then architecture, then graphics), a fourth
project cadence, the five roadmap.sh roadmaps and a new phase table. A diff against the previous version
guided the changes.

- **Phase table.** The phases are now "Foundations I — in flight", "Foundations II — fluency", "Building —
  everything from scratch" and "Scale + research", then the two stage 2 years. Each phase shows its year's
  theme as its subtitle. `plan.yaml` was rewritten lane by lane to the table.
- **Blocks.** Block A is "Graphics / rendering / simulation". Block C carries AI inference and engineering
  first, alternating with software architecture. Saved settings with the old names are brought up to date
  when read.
- **Projects** are renumbered 1 to 84, with the inference capstone (46), the research capstone (53), the
  Stage 1 capstone (60) and the final capstone (82). 35 projects are new: 27 monthly ones, the two capstones
  and six research cards. Among them are an inference server, a three-engine benchmark, speculative decoding,
  tensor parallelism, disaggregated serving, DDPM, latent diffusion, flow matching, a DiT, DreamerV3 and a
  graph-network simulator. Ten older projects gave way to them.
- **Research.** A fourth cadence with its own cards: reproductions, the first quarterly report, five seeded
  research questions, a lab notebook and three merged OSS pull requests. They show under Projects > Research,
  and Reviews has a Quarterly tab that records the quarter's question and a link to its report. The credential
  map has a Research row.
- **Roadmaps.** The five roadmap.sh roadmaps are in `data/roadmaps.yaml`, from the PDFs the user supplied:
  553 nodes in sections, each section with the phase that teaches it. Plan > Credentials opens with them:
  coverage, a sheet per roadmap to tick nodes, and nodes ticked automatically when an item that `covers` them
  is done. 39 resources and projects cover nodes. A roadmap is mastered at 90 % of its non-optional nodes with
  its credential row done.
- **Catalogue.** New resources for inference engineering, generative AI and world models, research practice,
  and the roadmap foundations, and 50 papers. Every new link was fetched and its page title checked on
  2026-10-08 before it was stored. The few a script could not verify (a bot check or a 403) are stored with a
  search hint instead of a link.
- **Paper a week** now starts with Foundations II, in February 2027.
- **Fixed on the way:** Modern C had 0 hours, and the re-plan could number a moved item onto the position of an
  item that stayed put. Both are fixed, and the second has a unit test.

| | Before | After |
|---|---|---|
| Resources | 237 | 291 |
| Papers | 42 | 92 |
| Projects | 220 | 245 |
| Roadmap items | 199 | 231 (12,431 h planned) |
| Credential-map rows | 28 | 29 |
| roadmap.sh roadmaps | none | 5, with 553 nodes |

Verified on this machine:

- `npm run validate:data` passes, and so does `npm run typecheck`.
- `npm test`: 203 unit tests. 7 are new: roadmap coverage, the mastered rule, quarters, and the re-plan fix.
  6 were updated for the new curriculum.
- `npm run test:e2e`: 77 Playwright tests. 13 are new: the research features, the UI acceptance checks and the
  screenshot test. 21 were updated for the new names and wording.

## GitHub Sync (section 4.10)

A private GitHub repository is now where the log and progress live, with IndexedDB as the offline copy and the
write queue. Built in the brief's order:

1. **Token setup in Settings.** Settings > Sync replaces the old GitHub section. Off, it says "Not backed up"
   (the only place that phrase appears), lists three steps with links, and asks for the repository and a
   fine-grained token. Connect checks both with GitHub before anything is saved, warns about a public
   repository, and runs the first sync.
2. **Repository layout and first sync.** An empty repository gets a README explaining the files, then the
   layout: `state/items.json`, `state/plan.json`, `state/settings.json`, one JSON file per day under `log/`
   with a Markdown twin, `reviews/` and `projects/`. A repository another device uses is merged with this one.
3. **Outbox and one commit per flush.** Every write is stamped with `updatedAt` and `deviceId` and queues the
   files it touches. A flush renders them and makes one commit through the Git Data API, authored with the
   user's no-reply address so it counts on the contribution graph. It runs 3 seconds after a block or item is
   done, a timer stops or a review is saved; otherwise 60 seconds after the last change; and on leaving the
   page. Never two at once.
4. **Pull and merge.** On opening, every 5 minutes while visible, and before every push, the branch head is
   compared with the last one seen, and only changed files are fetched. Days merge entry by entry, with
   tombstones for removals and a time per day-level field; item states merge record by record; settings and
   plan keep the newer version, with a notice.
5. **Status line.** One phrase in Settings ("Synced 2 min ago", "Syncing", "Offline, 3 changes waiting",
   "Token invalid — reconnect"), and a quiet line on Today only when changes are stuck or the token is about to
   expire.
6. **Contribution calendar.** The calendar switch moved into Settings > Sync and uses the same token.
7. **Tests.** Merge rules, the outbox, the commit builder and two devices sharing one repository, against an
   in-memory Git that speaks GitHub's REST API (`tests/fake-github.ts`); the Settings flow end to end in the
   browser; and `npm run test:sync`, the same cycle against the real GitHub, by hand.

Checked against the real api.github.com: its CORS rules allow everything Sync sends from the browser
(`Authorization`, `Content-Type`, `X-GitHub-Api-Version`; `PATCH`, `PUT`, `POST`). They do not expose the
token-expiry header, so the expiry date is typed into Settings (DECISIONS.md).

Verified on this machine:

- `npm run build` passes (`validate:data`, typecheck, production build).
- `npm test`: 222 unit tests. 19 are new for Sync: the merge rules (same day on two devices, removal against
  edit, clock skew and ties, item states), the outbox (stamps and queue, offline then online, no double flush,
  a change during a flush), the commit builder (one commit, the right tree, the right author, the brief's
  messages), two devices through one repository (first sync, merged day, removal, settings conflict, a new
  device taking the repository's settings, reset, rate limit and refused token, an unreadable file), and when
  flushes happen.
- `npm run test:e2e`: 78 Playwright tests. The three GitHub tests were rewritten for Sync (no request leaves
  the app without a token and "Not backed up" shows only in Settings; connect, first sync, a flush when a block
  is done, the expiry reminder, the calendar, no token in a backup or the repository, disconnect; a refused
  token and an unknown repository save nothing). One is new: screenshots of the Sync section, off and
  connected, which the README shows. CI runs 74 of them: the four screenshot comparisons are local only.
- `npm run test:sync -- --fake`: every check passes, including one commit per flush and the throwaway branch
  deleted afterwards.

### Against the real GitHub (2026-10-08)

`npm run test:sync -- --repo LinusIp/atlas-sync-test` was run against github.com, in a private repository
made for it with one README commit. The token was the account's existing GitHub CLI credential, passed to the
script through `ATLAS_SYNC_TOKEN` only, never printed or written down. All 13 checks passed on the first run,
so nothing needed fixing:

- connect opened the repository, and the first sync wrote the day;
- a second device connected and pulled the day and the course state;
- both devices edited the same day before syncing, and both ended with all three entries and the reflection,
  as did the repository;
- three flushes made three commits, each authored as `138181706+LinusIp@users.noreply.github.com`: the token
  could not read the account's emails, so Atlas used the no-reply address, which GitHub counts on the graph;
- the throwaway branch was deleted afterwards. A separate listing of the repository's branches showed only
  `main`.

The credential was a classic OAuth token (scopes `repo`, `workflow`, `gist`, `read:org`), not the
fine-grained one the app asks for. The requests are the same with either kind. Every call Sync makes to the
repository is a Git data or contents call, which GitHub gates on the Contents permission, plus repository
metadata, which every fine-grained token can read; a fine-grained token itself was not used in this run. The
test repository could not be deleted with this credential, which lacks the `delete_repo` scope; it is safe to
delete by hand.

## Flexibility (the brief of 2026-10-16)

The day, the plan, the pace and the layout can be changed in the app; a fresh install still looks like the
mockups (every redesign acceptance test passes unchanged). README › Making it yours lists where each option is.

- **The day.** Five day templates ship (Full day, University day, Weekend, Exam week, Rest day), a weekly pattern
  gives each weekday one, and date ranges override it. Change today switches the template, changes a block's
  minutes, skips a block, moves it to tomorrow, swaps two blocks' work or makes a rest day. Blocks are
  open-ended: add, rename, recolour, give a track, reorder.
- **What depends on it.** Today's "X of Y h", the week's target, lane budgets and the forecast come from the
  resolved day (`src/lib/day-plan.ts`). The streak counts a day at 60 minutes or half its plan, whichever is
  lower, and rest days never break it. The heatmap is relative to the day's plan, or absolute by choice.
- **The plan.** Plan edits are an ordered list of patches over the curriculum (state/plan.json version 2), with
  undo for the last 50. Add to a lane at a position, reorder by drag, long-press or arrows, swap for an
  alternative, drop and restore, phase edits with a preview, goals on the Timeline, and prerequisite conflicts
  with "move the prerequisite too". Resources, projects, papers and tracks of your own.
- **Pace.** Per-lane pace, pauses whose time goes to another lane, "behind by" per lane with opt-in capped
  catch-up, an offer when a lane finishes early, one suggestion in the Sunday review, and a re-plan with three
  strategies and a preview.
- **Layout.** Settings › Layout, with a live preview of Today: its parts, compact rows, what Now picks; 3–5 tabs;
  Plan's first view; theme, week start, clock and density; reset per section.
- **Sync and migration.** Settings version 2 and plan version 2 travel through GitHub Sync with the existing
  merge rules. Version 1 settings, plan files and backups still read and are upgraded on the way in.

Verified on this machine (Linux, Chromium 140):

- `npm run validate:data` and `npm run typecheck` pass.
- `npm test`: 268 unit tests. 46 are new: template resolution (pattern, override, the day's change), planned
  minutes and targets, pace and pauses, history kept across schedule edits, the streak rule with rest days,
  relative heatmap levels, settings v1 → v2, every patch type with missing references and order, the legacy
  conversion, undo, prerequisite conflicts, the three re-plan strategies, catch-up, goals, and the plan and
  settings files of the data repository.
- `npm run test:e2e`: 83 tests pass (78 before, 9 new, 4 updated for new wording). New: University day changes
  the targets; skip and move to tomorrow; one block's minutes and a rest day; an exam-week range shifts the
  forecast; add, reorder, undo, swap, drop and restore; a custom resource and a goal; pause and resume; compact
  Today, tabs and reset; two devices on the fake GitHub. The four Windows-drawn screenshot comparisons still
  differ on Linux, as before (CI skips them); the two new baselines were drawn here.

## Practice, resources and tech docs (the brief of 2026-10-16)

- **Daily practice.** Block P (45 minutes) from 16 October 2026 to 31 January 2027: nine questions a day, three
  each of linear algebra, calculus and physics, two new and one review. One question a screen with Check as the one
  filled button, hints one at a time, the worked solution, multi-part questions that follow your own earlier
  answers, self-graded proofs, and a summary (score, time, topics, when the reviews come back) whose Done logs the
  minutes to P. Spaced repetition at 1/3/7/21/60 days, an Elo rating per topic, linear algebra following the 18.06
  lectures ticked, calculus and physics topic by topic. Practice on demand from the Library; Activity › Practice;
  Settings › Practice; roadmap nodes ticked at 85 % over 20 answers; answers in `state/practice.json`.
- **The bank.** 693 questions: linear algebra 223 (154 templates, 69 %), calculus 224 (185, 83 %), physics 246
  (184, 75 %), every topic at difficulties 1 to 4, in `data/questions/` with `SCHEMA.md`.
- **Resources.** 25 added (books, problem sources, tools, lectures), mapped to tracks and practice topics; six
  existing ones mapped to topics. 20 links verified on GitHub's runner by page title; 5 keep `url: null` and a
  search hint (see DECISIONS).
- **Tech docs.** 110, one for every project that is not a weekly build, rendered in the project sheet with
  milestone checkboxes that count toward progress and "Copy as README skeleton".

Verified on this machine (Linux, Chromium 140):

- `npm run validate:data` (now also the question bank, the docs, and resources' practice topics) and
  `npm run typecheck` pass.
- `npm run verify:questions`: every answer of all 693 questions, 200 draws per template, recomputed by SymPy and
  NumPy, every rendered formula parsed by KaTeX: passed (23 minutes). CI runs it with 40 draws.
- `npm test`: 297 unit tests (28 new): the bank's quotas, every template's draws, the set's determinism, order,
  size and two-new-one-review, a set that does not change while answered, topic progression, 18.06 following, the
  difficulty window, the end of the practice period, the review intervals, Elo, each checker (numbers and units,
  estimates, vectors and up-to-scale, matrices, expressions, multiple choice, a chained part), roadmap ticks at
  85 %, and the doc parser, milestone progress and README skeleton.
- `npm run test:e2e`: 6 new tests pass: a daily set with one wrong answer, one hint and shown solutions, the
  summary, minutes to P only, reviews due the next day and resuming after a reload; the solution screen; no
  Practice after 31 January 2027; ten questions on a topic from the Library; a project's tech doc (a milestone
  ticked and kept across a reload, the README skeleton on the clipboard); answers reaching a second device on the
  fake GitHub. One older test's locator was made exact (the doc's Stack also says "nothing to buy").
- Lighthouse 13.5 accessibility (Chromium, headless): 100 on Today, Practice, Practice › topics, Activity ›
  Practice, Settings, Library and two project sheets with tech docs.

## The three-tier project catalogue (the brief of 2026-10-16)

- **Imported**: 920 items from the brief's three files, unchanged except three dangling prerequisites (DECISIONS):
  daily 254 easy challenges; weekly 112 medium challenges and 250 medium builds; monthly 304 advanced cases. Builds
  and cases by domain: services 103, graphics 98, AI 95, inference 88, hardware 51, systems and networking 44, low
  level 40, DevOps/architecture/security 35. Challenges over 30 topics.
- **Mapped**: refs on 451 items and covers on 221, from the reviewed keyword table; `map:catalogue --check` in CI.
- **Where it lives**: the daily challenge in Block B (Skip ×3, Not today, a setting to turn it off, Block B's
  language, another language once all are solved, its own streak); the challenge screen; Block D's weekly slot and
  monthly queue; build and case sheets with milestones, README skeleton and the repository rule; the Deck's tiers,
  topic or domain and phase scope; Library › Projects with seven filters over a windowed list; Activity › Projects;
  Settings › Projects; `state/challenges.json` through GitHub Sync.

Verified on this machine (Linux, Chromium 140):

- `npm run validate:data`, `npm run typecheck` and `npm run map:catalogue -- --check` pass.
- `npm test`: 326 unit tests (29 new): loading and normalising, the validator's eight errors, refs and covers against
  the table, the daily pick (deterministic, topic rotation, no repeat until all 254 are solved, then another language;
  three skips; Not today), the challenge streak, the weekly slot, a catalogue build as the week's build, and the
  Deck's and Library's filters.
- `npm run test:e2e`: 7 new tests pass, also 4 times over in parallel: today's challenge solved from Block B with a
  hint and the approach; Skip and Not today; a weekly build taken and done only with a repository; a case from the
  Deck with a milestone ticked, the README skeleton copied and the repository rule; Library filtered to advanced
  Year 2 inference cases; the windowed list; two devices on the fake GitHub, and a reload. The suite: every test
  passes but the four Windows-drawn screenshot comparisons, as before (CI skips them).
- Lighthouse 13.5 accessibility: 100 on Library with the Projects filter (the long list), Library, a challenge, a
  case sheet, the Deck on Daily, Activity › Projects, Today, Settings and Plan › Projects.

## Pull request #1: CI, screenshots, links, data safety

- CI on the pull request, all green: `verify` (validate, catalogue mapping, typecheck, 331 unit tests, build, 103
  e2e tests including every screenshot comparison), `questions` (SymPy, 40 draws a template), `screenshots`.
- The first run caught a real bug: a shuffled Weekly deck could put a challenge on top, and Take it opened it
  instead of filling Block D. The Weekly deck is builds only.
- Every screenshot baseline redrawn on CI's Linux, and compared there on every run (no longer skipped).
- Resources: 20 of the 25 new links verified on GitHub's runner by page title; 5 stay `url: null` with a hint.
- Upgrade from the live build (Dexie 2, settings without a version, plan.json v1, backup format 1), tested against a
  fixture that build made itself (`tests/fixtures/live-2026-10-08/`). Found and fixed: restoring an older backup lost
  its plan edits.
- A device still on the live build cannot read plan.json v2, settings v2, a day with Practice entries or a review
  with P (checked with that build's own parsers) and would overwrite them; this build now merges those copies back,
  writes the newer files again and asks for the device to be updated. Tested with the live build's own files.
- The Pages deploy checks the live site: update prompt, reload into the new version, the new screens.

## Pull request #2: practice in any order, the tech doc one tap away

- Practice opens on a start screen: Linear algebra · Calculus · Physics, each "3 questions · ~N min" and Not started,
  2 of 3 or Done. A subject runs its questions and returns to the start screen; a half-done one resumes where it
  stopped; all three done shows the day's summary.
- Each finished subject logs its own minutes to the Practice block at once; the third marks the block done. Today's
  Practice row reads "1 of 3 subjects" and opens the start screen.
- Settings › Practice › Start with (none, linear algebra, calculus, physics): offered first, never forced.
- The tech doc opens in a sheet from the Deck (with Take it in the doc), the Library, Plan › Projects (weekly slot,
  monthly lists, monthly queue) and Today (the Now card's title, a quiet Tech doc button, project rows in Later
  today with Work on it now, the monthly case row). The timer keeps running in the sheet's header, ticks show on the
  Now card at once, the doc remembers its scroll position, Enter/Space open it and Escape closes it with focus back.
- A catalogue build's approach steps are checkboxes and count toward its progress.
- Fixed: Plan › Projects showed the curriculum's suggestion instead of a catalogue build picked for the week.
- Tests: `tests/unit/practice-order.test.ts` (per-subject progress, resume, minutes per subject, questions
  unchanged by order); `tests/e2e/practice.spec.ts` (physics, then linear algebra, then calculus resumed after a
  reload; Start with; two devices); `tests/e2e/tech-doc.spec.ts` (Deck, Library, Plan, Today with the timer running,
  a milestone ticked from the doc, scroll memory, keyboard, two devices). New baselines: `practice-start-light.png`,
  `tech-doc-today-light.png`.
- Lighthouse accessibility 100 on `/`, `/practice`, `/practice?subject=physics`, `/plan/pick` (weekly and monthly),
  `/library/ai-hybrid-retrieval-benchmark`, `/library/m-inference-server`, `/plan?view=projects` and
  `/settings?section=practice`.

## Pull request #3: the UI polish

- Body 17 px and meta 15 px (from 16 and 14), paragraphs at 1.5 and rows at 1.3, 13 px medium section labels with
  24 px above and 8 px below, reading text at about 65 characters, code and formulas in a soft 16 px panel,
  numbered steps, row titles at two lines at most.
- ink2 at 5:1 or better on surface, canvas and a pressed chip in both themes (dark #a7afb8).
- lucide-react icons: one per block in its colour on Today, one per subject on the Practice start screen, the kind
  of project and its difficulty dots in the Library, Plan › Projects and the Deck, done and in-progress marks, the
  clock and the flame in Today's stats line, and icons beside Start, Tech doc and Hint. Mark done has its label.
- Before and after, seven screens in both themes at 390 x 844 with the demo history, rendered by the same local
  Chromium from the build before and after: `docs/ui-polish/before/` and `docs/ui-polish/after/`.
- Acceptance: Today fits 390 x 844 with one filled button; every screen draws from the new scale (Today uses 12,
  13, 15, 17 and 26); every control is at least 44 x 44 px; ink2 at 5:1 and the block icons at 3:1. Lighthouse
  accessibility 100 on Today, Practice (start and a subject), Plan, Plan › Projects, the Deck, the Library (all and
  projects), a tech doc, Activity, a challenge and Settings.
- The Pages deploy's live check now also asserts the Practice start screen, a tech doc from the Deck and Today's
  icons.

## Pull request #5: soft clay

- The whole app in CLAY-STYLE.md's soft clay, per the boards saved in `docs/mockups/`: clay tokens for light and dark
  in `src/index.css`, `.tile`, `.knob` and `.well`, Nunito 600/700/800 self-hosted (Instrument Sans removed), and the
  shared components restyled once: buttons (blue gradient, ice, knob), chips, segmented control, progress wells,
  checkboxes, list groups with dashed dividers and 40 px icon knobs, the floating tab bar, sheets, fields.
- Screens per their boards: Today (brush mark and wordmark, time widget, week strip, Now tile with Start and Tech doc,
  Blocks today and days-left widgets, Later today with "Review on Sunday"), Plan (lanes group, Next, Pick a project),
  Activity (Logged and Streak widgets, the heatmap on the blue ramp, chips, Last 7 days, More), the five-year map,
  the Library list, Pick a project, Settings, Stats, Reviews, Practice and the sheets.
- The user's brush mark: favicons (light, dark), apple-touch icon, manifest icons (192, 512, maskable 512) and the
  1200 x 630 social preview; theme and background colour #E6EAE7.
- Removed: every `--block-*` and `--track-*` colour, the block colour picker in Settings, the unused colour
  utilities, `scripts/make-icons.ts` and the old `public/icons`.
- Tests: `tests/unit/tokens.test.ts` (no hex colour or old token in any component; every clay token in both themes).
  The acceptance test now checks the clay type scale (at most seven sizes on Today; measured on a fresh install: 13,
  14, 16, 24 and 32), that "Later today" sits above the tab bar at 390 x 844, one filled button, 44 px targets,
  the focus ring, and every text colour at 4.5:1 on what it sits on. Measured: light ink2 4.86 on the background and
  4.97 on soft ice, blue-deep 5.19, ice-deep 5.00, white on blue 4.74; dark ink2 6.67, blue-deep 6.92, ice-deep 8.99.
- Baselines: every screen (Today, Activity, Plan, Library, Settings, Pick a project, Stats, Reviews, Practice) in
  both themes at 390 x 844 and 1280 x 800, plus the map, drawn on CI's Linux.
- Lighthouse accessibility 100 with no failing audit on Today, Plan, Library and Activity, light and dark.
- Today's interaction latency (open and close the Now item, the theme switch; 4x CPU slowdown, 6 runs, twice):
  median 40 ms before and after; p98 120 to 144 ms before, 112 to 136 ms after. No worse.
- The live check also asserts the brush mark loads on Today and the page is set in Nunito.
- Before and after of Today, Plan, Library, Activity, Pick a project and a tech doc in both themes: `docs/ui-clay/`.

## Pull request #6: Practice removed

- Gone: block P, the Practice screen and start screen, Library › Practise a topic, Activity › Practice, Settings ›
  Practice, Today's Practice row, roadmap ticks from practice, the question bank, its checkers, set builder, spaced
  repetition and Elo, `verify:questions` and the SymPy CI job, KaTeX and mathjs. The default day is 8 h again.
- Kept: state/practice.json in the data repository (never read, rewritten or deleted) and the answers on the device
  (Dexie table `practice`, and backups); minutes logged to P, shown as "Practice" (DECISIONS.md).
- Settings saved with Practice load without it: `tests/unit/live-upgrade.test.ts` ("settings saved by the live build
  with Practice …", four tests against `tests/fixtures/live-2026-10-16/`, made by that build) and
  `tests/unit/flex-schedule.test.ts` ("drops the Practice block and its settings …"). E2E:
  `tests/e2e/practice-removed.spec.ts` (nothing of Practice on Today, Activity, Settings or Library, `#/practice` is
  not found, the live backup restores with its Practice minutes).
- Bundle: `dist/assets` 6,590.7 kB → 3,630.3 kB (−2,960.4 kB); main JS 360.3 → 357.5 kB raw, 114.8 → 113.8 kB gzip.
- Verified: validate:data, map:catalogue --check, typecheck, the unit tests and the full E2E suite (local Chromium),
  screenshots redrawn.

## Pull request #6: Calendar, timer only (with Practice removed)

- **Calendar tab** (Today · Plan · Calendar · Library · Activity): month (heat pill for past days, dots for planned
  blocks, template labels, markers), day (06:00–24:00 grid, current-time line, drag to move, drag the bottom edge to
  resize in 15-minute steps, long press on a phone, a sheet per block, an empty slot adds a block, busy time or a
  rest day, Undo after every change) and week. Busy events once or weekly; blocks move out of their way. "Apply to
  every Monday" writes the template. Template start times in Settings › Schedule. "Add to my calendar" (.ics).
- **Timer only**: Log time is gone; one timer at a time; switching saves the first; a forgotten timer asks after
  three hours or past midnight; a stop past midnight logs each day's part on its day. Corrections only in Calendar ›
  a block › Edit logged time. Activity's day sheet is read-only and links to Calendar. The `l` shortcut became `c`.
- **Settings version 3**, with the merge of a version-2 copy from a device not yet updated.
- Tests: `tests/unit/calendar.test.ts` (drag and resize to the date's change, every weekday to the template,
  busy events, Today's order, skip/add/move/rest, the v2 → v3 upgrade and the pre-Calendar merge, .ics),
  `tests/unit/timer-calendar.test.ts` (the timer's rules, clock times, busy repetition, the layout),
  `tests/e2e/calendar.spec.ts` (month to day, drag to 19:00 and resize to 90 m with Today following, the sheet and
  Undo, a weekly busy event, the shift offer, every Monday, add and rest day, the timer through a reload and a
  switch, the correction, the forgotten timer, two devices). Tests that logged by hand now use the timer.
- Baselines: Calendar month, day and week in both themes at 390 × 844 and 1280 × 800, an event sheet, and Today
  without Log time. Lighthouse accessibility 100 with no failing audit on Today and Calendar's month, day and week,
  light and dark. The acceptance test covers Calendar's month and day.
- Bundle (`dist/assets`): 6,590.7 kB before → 3,665.4 kB after (−44 %, KaTeX and the question bank gone; Calendar
  is its own 23.5 kB chunk, 8.4 kB gzip). The main chunk is 371.6 kB (118.5 kB gzip), up from 360.3 kB (114.8 kB):
  the calendar's layout, the timer and the forgotten-timer sheet load with Today.
- The live check now also opens Calendar's day view, and fails if Today shows Log time or a Practice tab.

## Pull request #7: the service worker installs past the HTTP cache

- The deploy of pull request #6 failed its live check ("Today still shows Log time"): after the update prompt the
  page ran the old build. The new service worker's install fetched `./` and `index.html` through the browser's HTTP
  cache, which GitHub Pages lets keep a page for ten minutes, so it stored the old page under the new version, and
  the old page loaded the old build's script. The first live check of pull request #5 failed the same way.
- Fix: the install fetches every file with `cache: 'reload'`. `tests/unit/sw.test.ts` checks every install request.
- The live check now also checks that the page runs the new build's own script (one listed in the served
  `sw.js`), not only that the new cache exists; the old build passed every other step.
- Verified by replaying a deploy locally with Pages' `max-age=600`: without the fix the new check fails ("the page
  runs a script that is not the new build's"), with it the live check passes.

## Pull request #8: the Library organised

- **Home**: header "X in progress · Y up next · Z more when you need them"; In progress (two columns, at most six,
  Pause and Mark done from a menu); Your paths (subway line of at most eight stops and +N, next step, later paths
  folded); Up next (three); Browse (seven shelf tiles with real counts). Empty states "Nothing in progress. Start the
  next step of a path." and "No matches. Clear filters."
- **Path view** (`#/library?path=ai`): steps grouped by phase, the current one highlighted, optional extras folded.
- **Shelf** (`#/library?type=course`): the filtered, virtualised list with Active, Not started, Done and Track chips.
- **Search**: grouped by shelf, top three each, "Show all N".
- Data: `short` (≤ 28) for every planned resource, checked by validate:data; `blog: true` on four resources.
- Tests: `tests/unit/library-home.test.ts` (paths, subway window, up next, in progress cap, shelves, grouping),
  `tests/e2e/library-home.spec.ts` (home, path → resource, Pause from a card, a shelf's filter, grouped search and
  Show all, Mark done after a reload and on a second device). Older E2E updated to reach the list through a shelf.
- Baselines: Library home, path, shelf and search, light and dark, phone and desktop.

## Pull request #9: the tech doc redesigned

- **Content:** 664 designs in `data/projects/design/`, written by parallel writers by domain: 304 monthly cases (full),
  250 weekly builds (light) and 110 plan projects (full, from their Markdown docs). All pass validate:data.
- **Diagram** generated from the components (`src/lib/diagram.ts`, `src/ui/Diagram.tsx`): layered core path, side
  column, arrows, legend, 330 px, two columns above eight components, text never under 11 px, full screen with
  pinch-zoom, the flow as its text alternative.
- **Doc sheet** (`src/screens/parts/TechDoc.tsx`): meta line, timer pill and progress, sticky jump bar, then Overview
  (situation, what you'll build, stat wells, learn chips), Design (diagram, step by step, components, interface,
  decisions), Build (milestones with Now, watch out) and Checks (Done when, Ship, Measure, Stretch, README skeleton).
  Cases, builds and plan projects share it (`CatalogueBody.tsx`, `PlanDoc.tsx`).
- Tests: `tests/unit/diagram.test.ts` (no overlaps, arrows end on boxes, deterministic, two columns, numbering, label
  widths, over every design); `tests/unit/tech-doc.test.ts` (jump bar tracking, field validation, the bucketed
  chunks, the plan docs' conversion losing nothing). E2E: the case doc (jump bar, diagram full screen, decisions,
  interface), the build's light doc, and the earlier doc tests (Deck, Today with the timer, Library, a milestone after
  a reload and on a second device) on the new sheet. Baselines: a case's Overview and Design, light and dark, and a
  weekly build's doc.

## Pull request #10: the timer and the layout fixed

- Timer: totals per block and day (counter, Now card, header, Blocks today) that include the running time; whole
  minutes logged with the seconds carried, in one transaction; starts serialised. `tests/unit/timer-carry.test.ts`
  (the carry, short sessions adding up, midnight split, pruning, running time per date) and
  `tests/e2e/timer-totals.spec.ts` (stop then start shows 10:00, a reload at 30:00, 40 m of 2 h, A → B → C → A with
  each total kept and the day adding up after a reload, a switch and back within 3 s, four 20-second sessions).
- Today: one header row, short Now label, equal Now buttons (icon-only second below 380 px, Calendar on another day),
  week strip by time logged with a legend in its label.
- Calendar: day view by default on phones, 56 px an hour, the grid opening on the first block, filled week events
  with short labels, one-line week headers with today in ice, the date range on the title row.
- Library: short start months, no "Now", Projects as a full-width row.
- `tests/e2e/layout.spec.ts`: Today (idle, running, another day), Calendar (day, week) and the Library at 360, 390
  and 412 px: nothing reaches past the screen, and the last card ends above the tab bar.
- Before/after at 360, 390 and 412 px, light and dark: `docs/before-after/fixes/`.


## Pull request #11: the fixed daily schedule

- Data: block H (Hugging Face) and lane H; the Daily schedule template at fixed times (06–12, 18–22, 10 h); GameDevHQ
  first in lane A; heatmap thresholds for 10 h. Validator: block H only where the plan uses it.
- Migration (`withDailySchedule`, `src/lib/settings.ts`): once, for settings without H, history kept up to yesterday;
  Settings › Schedule › Reset to the daily schedule. `tests/unit/daily-schedule.test.ts` runs it on a settings file
  and a backup made by the live build (`tests/fixtures/live-2026-10-18/`).
- Today (`src/lib/clock-plan.ts`): Now by the clock, the break card, Day done, the prompt to move on, Later today with
  start times and the break, "x of 10 h". `tests/unit/clock-plan.test.ts`.
- Plan: "Every day · 06–12 · 18–22 · 10 h" with each block's window; the phase map's subtitle and legend.
- Calendar: Apply to every day.
- `npm run schedule:shift`: projected finishes moved by more than two weeks (`docs/daily-schedule/pace-shift.txt`).
- E2E: `tests/e2e/daily-schedule.spec.ts` (06:10, 08:40, 13:00, 22:30, the prompt, a finished course moving its lane,
  every day from today on and the reset, a live backup switching with its day change and class, two devices), and
  the earlier specs moved to the new day.
- Baselines redrawn on CI's Linux, including Today at 08:40, 13:00 and running at 06:24, light and dark; the demo
  history behind them follows the daily schedule.

## Pull request #12: the daily blog helper

- Data: `blogPosts` (Dexie version 6), synced as `blog/<date>.json`, in backups; a device-local journal of ticks.
- Screen `#/blog` (`?date=` for a past day): day N, the writing streak, what you did, the outline with Copy outline,
  Open my blog, I posted it with Undo. Today: the reminder row and the Blog post row; the Day done card's link.
  Calendar: Blog on past days. Settings › Blog: the editor link and the detection.
- `tests/unit/blog.test.ts`: the day counter, the outline (only blocks with time, the right ticks), the streak (undo,
  a day with no study) and the reminder. `tests/e2e/blog.spec.ts`: the reminder after the last block and at 22:00,
  the outline copied (clipboard mocked), Open my blog to the configured link, posted with the Today row and streak,
  a reload, Undo, a past day from Calendar, two devices, and the detection with a stand-in GitHub (refused, then a
  dated post found). Baselines: the blog screen and Today with the reminder, light and dark, redrawn on CI's Linux
  (the demo history marks a post on each of the twelve days before it, so the streak reads 12).

## Pull request #13: the ML Zoomcamp lesson checklist

- Data: `data/units/ml-zoomcamp.json` (replacing `ml-zoomcamp.yaml`), read by `validate:data` (`readChecklist`:
  the shape, unique ids, links, every video in the course playlist). Generic for any resource.
- `src/lib/checklist.ts`: what counts, NOW, the module window, the counts and "Module 1 · 6 of 97 videos done", the
  hours. `src/db/checklist.ts`: the one-time seed of 1.1 to 1.6.
- Today: the Now card's module checklist with NOW, play knobs, Play 1.7, Show all modules; ticks with Undo, the timer
  untouched. Library: the sheet's full list and progress, the card's "Module 1 · 6 of 97". Plan: the pace from the
  checklist's hours. Blog: ticked lessons by their names.
- `tests/unit/checklist.test.ts`: the file and a bad file, 97 videos, 1.1 to 1.6 done and 1.7 now, advancing past
  optional units, the module rollover, the hours, the seed (once, on a new device and on a started course, never over
  a tick). `tests/e2e/zoomcamp.spec.ts`: the Now card at 06:10, tick to 1.8 and "7 of 97", Undo, the play knobs and
  Play 1.7 (window.open mocked), Show all modules with the Optional fold, the Library sheet and card, a reload, two
  devices. Baselines: Today with the checklist and the full list, light and dark, redrawn on CI's Linux.
- `check:links` covers video links; CI reports the checklist's links. The live check requires 1.1 to 1.6 done and 1.7
  now on the live site.

## Pull request #14: the sleep log

- Data: `sleep` (Dexie version 7), synced as `sleep/<date>.json`, in backups. `src/lib/sleep.ts`: minutes across
  midnight, the wake-up date, the checks, the usual bedtime and wake time, the goal's bedtime, the week and 30-day bars.
- Screen `#/sleep` (`?date=` for a past night): the live result, Bedtime and Woke up with 15-minute knobs and a native
  time input, Save with Undo, This week, the two tiles, History of 30 nights. Today: the morning question and the
  Slept tile (days left moved to Plan's header). Activity: the Sleep tile. Settings › Sleep: the goal and the question.
- `tests/unit/sleep.test.ts`: midnight, a bedtime after midnight, month and year ends, the wake-up date, validation,
  the median, the defaults, the goal's bedtime, the week, the file and one record per date with Undo.
  `tests/e2e/sleep.spec.ts`: 05:45, log 23:00 → 05:40 and the widget's 6 h 40 m; edit with Undo; 16 h 40 m asks first;
  the week chart's bars and average, the tiles, the goal moving them, Activity's tile; the question gone after 12:00
  and when off; a reload; two devices with the newer edit winning. The Sleep screen joins the smoke tests (axe in both
  themes, 380 px). Baselines: Today with the Slept tile, the Sleep screen and Activity, light and dark.

## Pull request #15: scrolling in clay

- No visible scrollbars anywhere (`src/index.css`); `docs/CLAY-STYLE.md`, the project's copy of the guide, with the
  Scrolling rule. `src/ui/edgeFade.ts` and `src/ui/FadeStrip.tsx`: the 24 px fade over a hidden side and where a
  strip opens. Used by the chip rows, both heatmaps, Stats' bars and the phase map.
- The heatmaps end at this week, open scrolled to it, and fit the whole year on a wide card. The GitHub calendar and
  the phase map are labelled regions the keyboard scrolls.
- `tests/e2e/scrolling.spec.ts`: `scrollbar-width: none` on the page and the strips, Today and Activity scroll to the
  bottom; the heatmap at its maximum `scrollLeft` with this week in view, the left fade only while earlier weeks are
  hidden; the whole year unscrolled at 1280 px; a chip row's fades; the phase map at the current phase, reached and
  scrolled by the keyboard with its focus ring. Baselines: Activity and Today at 412 x 915, light and dark.
- `docs/before-after/scrollbars/`: Activity at 412 x 915 before and after, drawn with the browser's scrollbars on.

## Pull request #16: from-to times on every block

- `formatWindow` and `groupDay` (`src/lib/clock-plan.ts`): "06:00–08:00", and Today's blocks by session, earlier not
  finished, and done. Today: windows on the rows and the Now label, session headers and the break, "3 of 5 done",
  Earlier · not finished, Done today (folded), the day's card with its summary, the daily challenge by its title.
  Plan, the phase map and Calendar show the windows too.
- `tests/unit/day-groups.test.ts`: the window, and the groups at 05:30, 09:00, 13:00, 19:00 and 22:30.
  `tests/e2e/schedule-times.spec.ts`: 09:00 (the Now label, every row's window, the sessions, Earlier with a tap to
  start), the daily challenge row, 22:04 (Earlier with 1 h 22 m of 2 h, Done today folded, the day's card, no empty
  tile). Earlier specs moved to the windows. Baselines: Today at 09:00, 13:00 and 22:04, 412 x 915, light and dark.

## Pull request #17: the heatmaps show the whole year

- `src/ui/Heatmap.tsx`: January to December, 10 px cells with a 3 px gap, opening with this week two thirds across,
  fitting the year on a wide card; days ahead outlined, today ringed, the plan's start ticked. `src/lib/heatmap.ts`:
  `cellPhase` and `monthlyTotals`. Activity: All years as a row of months a year; the Sleep strip's no-entry dashes
  and end labels.
- `tests/unit/heatmap-year.test.ts`: 2026's grid (53 columns, Monday first, 1 January in the fourth row, 31 December),
  a Sunday start, each day's phase, the monthly totals. `tests/e2e/heatmap-year.spec.ts`: the months Jan to Dec, the
  74 days after 18 October outlined, today's ring, the plan-start tick, the opening two thirds across with 10 px
  cells, the whole year at 1280 px, 2027 all ahead, All years opening a year, the Sleep strip's no-entry nights. The
  GitHub calendar ends on 31 December (`github.spec.ts`). Baselines redrawn, Activity at 412 x 915 and 1280 x 800.
- `docs/before-after/heatmap-year/`: Activity before and after.

## Pull request #18: a hundred free resources in the Library

- `data/resources/library-additions.yaml`: 100 new resources (25 on Courses, 17 Books, 22 Articles, 36 Practice; AI
  22 + 6 tagged inference, Graphics 21, Gamedev 19, Systems 23, Languages 9). 52 more matched entries the Library had
  and filled only their missing fields (10 files). Resources: 318 to 418.
- `scripts/lib/resource-import.ts`: the mapping, the dedupe and the prerequisite linking, pure; the one-off runner is
  in `scratch/`. Schema: the `practice` type, `fromYear`, `tags`, `note`, `after`, `doFirst`; short titles at most
  28 characters; `after` checked against the resources.
- Library: the Practice shelf and tile (problem sets moved from Tools), the sheet's note, "Do first" and link date,
  a path's optional list with its family's resources by year, search over tags. `.github/workflows/links.yml`: the
  weekly link report.
- `tests/unit/resource-import.test.ts`: the mapping, the dedupe (URL, id, by hand, title; near misses kept apart),
  the prerequisite links, filling an entry. `validate.test.ts`: the new rules. `tests/e2e/resources-add.spec.ts`: the
  Practice shelf, search for OSTEP and Vulkan, AI engineering's optional list, the free-to-audit sheet and its link,
  a free-tier note and a "Do first". Baseline: the Library home in full, light and dark.

## Pull request #19: five hundred more resources

- `data/resources/library-more.yaml`: 388 new resources (167 papers, 104 articles of which 32 docs and 10
  tutorials, 52 blogs, 22 books, 16 courses, 27 practice; AI 142 + 32 tagged inference, Systems 83, Robotics 45,
  Graphics 30, Software architecture 28, Languages 17, Gamedev 11). 119 more matched what the Library had and filled
  only their missing fields: 57 resources and 62 papers of the reading queue (`data/papers.yaml`). Resources: 418 to
  806; the Papers shelf 92 to 259.
- Schema: the `architecture` track; the queue's papers may carry a short name, a summary, a level and a year; a soft
  prerequisite may name a paper. The converter: papers, blogs and articles, the two tracks, titles compared only on
  one shelf and never across different numbers, three pairs checked by hand, `fillPaper`.
- Library: paths by their tracks, Software architecture and Robotics of their own (the first browsable from the home
  with nothing on the plan), the Papers shelf in the plan's years with level chips, paper rows with their year, a
  paper's summary in its sheet, a "Do first" that opens a paper. `check:links --checked <date>`, and 403s reported
  as "check by hand".
- Tests: the second import's mapping to shelves and tracks, same-shelf titles, numbered titles, the checked pairs,
  `fillPaper`; the paths of a track, a path's extras; `tests/e2e/more-resources.spec.ts`: the Papers shelf (year 1
  first, Attention Is All You Need, the level chips, its link), search for FlashAttention, Raft and Diffusion Policy,
  the Software architecture and Robotics paths, a blog's sheet and link. Baselines: the Papers shelf, the Library
  home, and the Library screens whose counts changed.

## Pull request #20: the whole Atlas Library

- `data/resources/library-atlas.yaml`: 1,682 new resources (605 papers, 608 articles of which docs and tutorials,
  264 practice, 96 courses, 55 books, 54 blogs). 559 rows updated entries by id and 167 merged into entries under
  another id, filling only what they lacked (`docs/imports-atlas-library.md`). Resources: 806 to 2,488.
- Schema: `priority`, `roadmap` and `research` on resources and papers; the `devops` track. The converter: arXiv links
  collapsed, symbols in titles, `NOT_SAME`, upsert by id (`scratch/import-atlas.ts`).
- The Library's long tail in its own chunk (`splitLibrary`, `virtual:atlas-library`, `loadLibrary`, `useLibrary`).
- Library: Inference engineering, Simulation and DevOps paths; roadmap.sh pages at the head of roadmap paths; the
  optional list forty at a time; the Research view; priority, year and level order on shelves, search, Up next and
  optional lists; Level and Roadmap chips on shelves and search; the fit line and Write log entry on a sheet.
- Tests: mapping to shelves and tracks, arXiv collapsing, symbol titles, the upsert keeping user progress, the sort
  order, the new paths and research areas, the outline's resource section, the core-and-Library split;
  `tests/e2e/atlas-library.spec.ts`: Papers by level, search for FlashAttention, Raft, Diffusion Policy and Dreamer
  with the Roadmap chip, the Research view, Inference engineering's roadmap.sh page, DevOps and Simulation, a blog's
  sheet and Write log entry, priority order. Baselines: the Library home, the Papers shelf, the Research view.

## Pull request #21: the Atlas Library's second file

- `data/resources/library-atlas-2.yaml`: 928 new resources (367 articles with docs and tutorials, 189 papers, 130
  courses, 128 practice, 105 books, 9 blogs; AI 297 + 177 inference, Systems 178, Math 94, Engineering 87,
  Architecture 49, Languages 26, Simulation 20). 50 more matched what the Library had. Resources: 2,488 to 3,416.
- The `engineering` track; one Engineering path for electrical, embedded and mechanical (old links still open it);
  math and physics priority 2, engineering 4; four more pairs in `NOT_SAME`; `check:links --in <file>`.
- Search on a deferred query and the home's work memoised: a keystroke at 4x is 0.1 to 0.3 s.
- Tests: math and engineering mapping, the Engineering and Math paths, their default priorities, two "Agents" kept
  apart; `tests/e2e/atlas-library.spec.ts`: the Math and Engineering paths and an old `?path=ee` link.

## Pull request #22: the Atlas Library's third file

- `data/resources/library-atlas-3.yaml`: 418 new resources (128 articles with docs and tutorials, 90 papers, 88
  practice, 68 courses, 36 books, 8 blogs; Quantum 128, Hardware 117, Math 89, Simulation 81, AI 3). 7 more matched
  what the Library had. Resources: 3,416 to 3,834.
- The `hardware` and `quantum` tracks, each with a path, a colour and an icon; hardware priority 3, quantum 4; three
  more pairs in `NOT_SAME`.
- `linkCheck: manual-ok` on the nine links opened by hand; `scripts/lib/link-policy.ts` lists them and the hosts
  that fail scripts, and `check:links` leaves the first alone and lists the second's failures to check by hand.
- Tests: hardware and quantum mapping, paths and priorities; the link policy and its marks in the data; a third
  "kept apart" pair; `tests/e2e/atlas-library.spec.ts`: the Hardware and Quantum computing paths.

## Pull request #23: the Atlas Library's harness additions

- `data/resources/library-harness.yaml`: 226 new resources, all AI (98 papers, 73 articles with 4 docs, 55 practice
  codebases): agent harnesses, evaluation and benchmarks, self-improving agents. Resources: 3,834 to 4,060.
- Three more pairs in `NOT_SAME` (two MASS papers, two context-engineering articles, Weak-for-Strong and
  Weak-to-Strong).
- Tests: Weak-for-Strong kept apart; `tests/e2e/atlas-library.spec.ts`: search finds Meta-Harness and the Darwin
  Gödel Machine, and the AI Agents roadmap chip keeps them.

## Pull request #24: the whole Atlas Library

- `data/resources/library-atlas-4.yaml`: 6,388 new resources (2,823 papers, 1,737 practice, 1,551 articles with docs
  and tutorials, 166 courses, 90 books, 21 blogs; AI 3,023 + 900 inference, Systems 804, Architecture 468, Robotics
  290, Languages 269, Graphics 230, Simulation 93, Hardware 83, Game development 65, Engineering 64, Math 53,
  DevOps 46). 11 more matched what the Library had. Resources: 4,060 to 10,448.
- The title rule tightened (three words in common, two-word short titles, no title against a short title), eleven
  pairs in `NOT_SAME`; `after` resolved by the same case first; ids lowercased.
- `js-yaml` reads the data in 0.5 s instead of 3.5 s (build 74 s to 11 s); the Library chunk loads once the first
  screen has its plan and the browser is idle (at once on the Library and Plan screens); search scans one string per
  item; `PickerSheet` pages fifty rows at a time and the swap sheet labels its ten thousand candidates from maps.
- Tests: the tightened rule and case-aware `after`; the search; `tests/e2e/atlas-library.spec.ts`: the fourth file
  in search and a pair kept apart.

## Pull request #25: the Atlas Library's fifth file

- `data/resources/library-atlas-5.yaml`: 954 new resources (385 articles with docs and tutorials, 184 blogs, 179
  practice, 105 papers, 73 courses, 28 books; Engineering 192, Systems 112, AI 103, Graphics 100, Hardware 93, Math
  87, Simulation 87, Robotics 73, DevOps 59, Architecture 47, Game development 1). None matched what the Library had.
  Resources: 10,448 to 11,402.
- Two bracketed years are two offerings in the title rule (eight SIGGRAPH courses kept apart; MIT 8.02's Spring
  2007 offering its own row); three pairs in `NOT_SAME`.
- The engineering track and path read "Electrical, mechanical & aerospace", with aerospace in the summary; the Blogs
  shelf filters by track (it did; a test holds it to that).
- The service worker's install fetches each file itself and tries a failed one three times (pull request #24's
  deploy failed its live check on one 503).
- Tests: the bracketed-years rule; the install's attempts; `tests/e2e/atlas-library.spec.ts`: the Blogs shelf by
  track and the renamed path.

## Pull request #26: the update that never came

- The update prompt is a pill above the tab bar on every screen; the page follows an install already under way
  when it loads, asks the site for updates on open and on return, and retries a failed install (20 s, 60 s, 3 min).
- The worker reports a failed install's file to the open pages and answers its version over a port.
- Settings > Atlas on this device: the running build, Check for updates (with the failure's reason), Reset offline
  copy (keeps the data).
- Tests: `tests/unit/register.test.ts` (new), `tests/unit/sw.test.ts`, `tests/e2e/shell.spec.ts`.

## Pull request #27: the Atlas Library's sixth file

- `data/resources/library-atlas-6.yaml`: 1,349 new resources (703 articles with docs and tutorials, 231 practice,
  213 papers, 88 books, 80 courses, 34 blogs; Systems 284, DevOps 245, Languages 209, Architecture 182, Game
  development 95, Quantum 95, AI 76, Math 57, Engineering 54, Hardware 36). Six matched what the Library had.
  Resources: 11,402 to 12,751.
- Bracketed roman numerals count as numbers in the title rule (PINNs Part I and Part II apart).
- Developer essentials: `src/lib/essentials.ts`, a row on the Library's home and `?pick=essentials` (311 resources).
- Tests: `tests/unit/essentials.test.ts` (new), the title rule, `tests/e2e/atlas-library.spec.ts`.

## Pull request #29: the Atlas Library's seventh file

- `data/resources/library-atlas-7.yaml`: 1,094 new resources (456 articles with docs and tutorials, 291 practice,
  212 courses, 76 books, 44 papers, 15 blogs; Engineering 1,016, Simulation 69, Robotics 9). One matched what the
  Library had. Resources: 12,751 to 13,845; engineering 397 to 1,413.
- Pull request #28 (82 web-found engineering rows) closed without merging: the curated file supersedes it.

## Pull request #30: engineering areas, the energy cluster and the Atlas Library's eighth file

- The engineering track describes itself as electrical, mechanical, aerospace, chemical & nuclear engineering.
- The Engineering path has eleven area chips (`src/lib/engineering-topics.ts`), by title and summary words, in the URL.
- "Compact power & energy conversion", a row on the Library's home and `?pick=energy` (`src/lib/energy.ts`), over the
  engineering, simulation, math and hardware tracks.
- Tests: `tests/unit/engineering-topics.test.ts` and `tests/unit/energy.test.ts` (new), `tests/e2e/atlas-library.spec.ts`.
- `data/resources/library-atlas-8.yaml`: 708 new resources (332 papers, 207 articles with docs and tutorials, 94
  practice, 38 courses, 35 books, 2 blogs; Engineering 433, Simulation 136, Math 87, Hardware 47, AI 5), none
  matching what the Library had. Resources: 13,845 to 14,553. Compact power & energy conversion: 75 to 388.

## Pull request #31: the Atlas Library's ninth file, cyber defence

- `data/resources/library-atlas-9.yaml`: 557 new resources, every one tagged `security` (306 articles with docs and
  tutorials, 100 practice, 98 papers, 22 books, 16 courses, 15 blogs; Systems 176, DevOps 128, Architecture 115, AI 99,
  Hardware 20, Languages 19). None matched what the Library had. Resources: 14,553 to 15,110.
- "Security & defence", a row on the Library's home and `?pick=security` (`src/lib/security.ts`): 706 resources, with
  seven area chips (`area=`).
- Tests: `tests/unit/security.test.ts` (new), `tests/e2e/atlas-library.spec.ts`.

## Pull request #32: a failed service worker registration is tried again

- `src/pwa/register.ts`: `ensureRegistration()` (the held registration, else register; retries on a timer, on `online`
  and on return to view); `checkForUpdate()` registers first; the dev-server message only when the page cannot register.
- Tests: `tests/unit/register.test.ts`.- Settings: "Reset offline copy" is a button with feedback; the reset loads the page afresh past the HTTP cache.


## Pull request #33: the Internships screen

- `data/internships.json` (NVIDIA 2027: 3 targets, 5 phases with gates, 6 projects, 3 open-source items, 7 interview
  areas, the resume checklist, the recruiter's questions, the Intern Prep block), read with every `internships*.json`
  and checked by `validate:data` (`src/seed/internships.ts`, `scripts/lib/load-internships.ts`); eight ids moved to
  the Library's own ids for the same resources.
- `/internships` (`src/screens/Internships.tsx`): Targets, Roadmap, Projects and Prep behind the segmented control;
  progress in `meta` by the file's ids (`src/db/internships.ts`), the arithmetic in `src/lib/internships.ts`.
- Today's card while an application is upcoming; Plan's row under Next.
- Tests: `tests/unit/internships.test.ts` (new), `tests/e2e/internships.spec.ts` (new); screenshots of three tabs.

## Pull request #34: the Atlas Library's tenth file, the books round, the audit and Agents & MCP

- `data/resources/library-atlas-10.yaml`: 260 new resources (184 paid books, the agents, MCP and harnesses cluster);
  12 rows removed by the audit, 13 corrected; 32 merged by title, 211 by URL. Resources: 15,110 to 15,358.
- Paid books: `cost: paid` with `note: Paid` (the rule in `validate:data` for the Library's files), a Paid badge, the
  Books shelf's Free / Paid chip, "I own this" in the sheet (`owned` on the item state), out of Up next until owned.
- Version 8 of the database drops progress on the removed rows (`REMOVED_RESOURCE_IDS`).
- "Agents & MCP", a row on the Library's home with six area chips (`src/lib/agents.ts`): 1,017 resources.
- Tests: `tests/unit/agents.test.ts`, `tests/unit/removed-rows.test.ts` (new); import, library-home, live-upgrade,
  security units; `tests/e2e/atlas-library.spec.ts`.

## Pull request #35: the Atlas Library's eleventh file, the plan gap fill and six more quick filters

- `data/resources/library-atlas-11.yaml`: 587 new resources (46 paid; 49 certificate rows, 3 of the file's 53 left
  out as the plan's own certifications); 6 new title merges, 212 by URL. Resources: 15,358 to 15,945.
- Quick filters as a registry (`src/lib/quick-filters.ts`) and one list of ten rows on the Library's home:
  Certificates (by id, a badge, Earned with a date and a link in the sheet, a count on Plan › Credentials), Career &
  interviews, Research skills, Communication, Open source, Mandarin (the language).
- Tests: `tests/unit/quick-filters.test.ts` (new); `tests/e2e/atlas-library.spec.ts`.

## Pull request #36: the "N weeks behind" forecast

- `src/lib/forecast.ts`: the pace window starts at the latest of 28 days back, the phase start and the first log
  (`paceWindow`); `early` ("Too early to tell") under seven days or three logged days; `over-planned` ("Plan too
  full by N h", a line and a Re-plan button on the current phase) when the remaining hours exceed `capacityHours`;
  past twelve weeks "Finishes ~Mon YYYY (N months late)"; the lane sheet shows the month it finishes in.
- `src/lib/goals.ts` projects with the same window.
- Tests: `tests/unit/forecast.test.ts`, `tests/e2e/forecast.spec.ts` (new); replan unit, flex and roadmap e2e.
- Before and after: `docs/before-after/forecast/`.

## Pull request #37: the UI polish pass

- `src/ui/Screen.tsx`: tab names under the icons, a ground fade behind the floating bar. `src/ui/SegmentedControl.tsx`:
  never truncates, scrolls under the edge fade; Plan's "Certs" reads as Credentials.
- Today: the week strip shaded by share of plan with today a ring and a dot for a day that met its plan or kept the
  streak; the hours and the Slept figure on their tiles without inner pills; "Open"; Blocks today with the blocks under
  way (`src/lib/blocks-today.ts`).
- Library: "43 h logged · over estimate" instead of "43 of 40 h"; thousands separators (`count()`); a chevron on the
  in-progress cards. Light ink2 darkened to #575D6E for 4.5:1 on every ground.
- Tests: `tests/unit/polish.test.ts`, `tests/e2e/polish.spec.ts` (new); layout e2e. Before/after:
  `docs/before-after/polish/`.

## Pull request #38: illustrations

- `public/art/art.json` (empty; checked by `validate:data` via `scripts/lib/load-art.ts`), `public/art/CREDITS.md`,
  `scripts/art-build.ts` (`npm run art:build`, sharp from `art-src/`), `src/seed/art.ts` (the schema and the slots).
- `src/ui/ArtPanel.tsx`, `src/ui/ArtPlaceholder.tsx`, `src/hooks/useArt.ts`, `src/lib/art.ts` (the slot for the hour,
  season, track, year, streak and path; the image for a slot and theme).
- Today's header on its picture with the hours on the lower fade; finish cards; Plan's phase landscapes; the map's
  river; empty-state vignettes; path thumbnails; the launch screen; Settings › Layout: Illustrations and what the
  header follows; the service worker precaches the Today set.
- Tests: `tests/unit/art.test.ts`, `tests/e2e/art.spec.ts` (new). Pictures: `docs/before-after/art/`.

## Pull request #39: daily scenes

- `scripts/scenes.ts` (`npm run scenes`, sharp from `scenes-src/`: k-means palettes with the contrast guarantees),
  `public/scenes/` (17 scenes, AVIF and WebP at 736 and 300 px, `scenes.json`, `CREDITS.md`), `src/seed/scenes.ts`
  (the schema and the contrast re-check), `scripts/lib/load-scenes.ts` (`validate:data`), `src/lib/color.ts`.
- `src/lib/scenes.ts` (the mockup's order, pin, skip, favourites, the tokens per theme, the lane slots),
  `src/hooks/useScenes.ts`, `src/lib/theme.ts` (`applyScene`), `public/theme-init.js` (the first paint),
  `src/ui/ScenePanel.tsx`, the lane classes in `src/index.css`.
- Today's header on the scene with the preview knobs; Plan's phase header; the Library banner; the resource strip;
  Stats' week banner and streak card; the Internships countdown; the map full-bleed; the Daily scenes page
  (`/scenes`); Settings › Appearance; the service worker precaches today's and tomorrow's scene.
- Tests: `tests/unit/scenes.test.ts`, `tests/e2e/scenes.spec.ts` (new). Pictures: `docs/before-after/scenes/`.

## Pull request #40: the Focus tab

- `data/focus-sessions.json` (the brief's fourteen verified sessions), `src/seed/focus.ts`, `scripts/lib/load-focus.ts`
  (`validate:data`), `scripts/focus-verify.ts` (`npm run focus:verify`: oEmbed on CI, the `focus-oembed` job and the
  weekly `focus-check` workflow that opens an issue), `public/audio/CREDITS.md` (no files).
- `src/lib/focus.ts` (addresses, oEmbed, the timer, the mix), `src/lib/focus-player.ts` (the app-wide player state),
  `src/lib/sounds.ts` (the generated sounds), `src/lib/focus-sessions.ts`, `src/ui/FocusPlayer.tsx` (the embed on
  youtube-nocookie.com, in the tile or docked), `src/screens/Focus.tsx`, the sixth tab, Today's music knob and
  "Start with Lofi?", Settings › Schedule › Focus music, `settings.focus`.
- Tests: `tests/unit/focus.test.ts`, `tests/e2e/focus.spec.ts` and `tests/e2e/focus-route.ts` (new). Pictures:
  `docs/before-after/focus/`.

## Pull request #41: what the phone showed

- Room under the docked Focus player on every screen; YouTube's error named with its code and a link.
- Focus added once to chosen tab sets with room (`general.focusTabOffered`); the tab bar's first paint from a
  localStorage mirror (`src/lib/tabs-cache.ts`), no flash of the defaults.
- The map: the scene as a banner behind the title, columns with a 200 px floor, the map as wide as they need.
- Today: the Focus knob in the Start/Open row, the header's height floor, the wordmark hidden under 380 px; Plan's
  lane verdicts wrap.

## Pull request #42: the scene shows on Today

- Today's header row on a paper chip over the picture, the hours on one line, the panel kept at 2:1 by the fold rule.

## Pull request #43: the redesign mockup

- `docs/mockups/redesign/` (the twelve boards, unpacked). The system: scene-name tokens with clay fallbacks, the dark
  set and `--dak`, Nunito 900, flat lane fills on buttons, progress and the segmented control, tinted icon tiles and
  chips, the floating tab bar (`src/index.css`, `src/ui/Screen.tsx`, `Header.tsx`, `Button.tsx`, `Chips.tsx`,
  `SegmentedControl.tsx`, `ProgressLine.tsx`, `glyphs.tsx`).
- Today: the header row, the 250 px scene with the greeting, the ring tile, Sleep and Today's log tiles, the week
  strip, the check-in card, the Now card, the NEXT list. Plan: the phase on the scene, lane rows with verdict pills, the
  re-plan preview. The five-year map as the vertical route. Calendar: the week strip, the day line, the grid by state.
  Library: quick-filter chips, picks with Swap, paths with Now, Browse all. The resource sheet's head. Stats (Activity
  renamed): this week, the streak, 22 weeks, hours by lane; the charts page is Charts. Focus as the dark screen.
  Internships' countdown and gate. Sleep with "How rested" and the insight. The daily log with its fields and Publish.
- Records: `rested` on a night, the draft fields and `publish` on a blog record (`src/db/types.ts`, `sleep.ts`, `blog.ts`).
- Tests: the e2e specs that pinned the old layout follow the boards; `tests/unit/sleep.test.ts` and `blog.test.ts` for the
  records. Screenshots redrawn on CI. Before and after pictures: `docs/before-after/redesign/`.

## Pull request #44: the Atlas Library's twelfth file, build & ship, and the deploy's live check

- `data/resources/library-atlas-12.yaml`: 115 new resources (all free): executables and installers, GitHub Actions.
  Resources: 15,945 to 16,060. No new merges; no corrections (`docs/imports-atlas-library-12.md`).
- "Build & ship", the eleventh quick filter (`src/lib/build-ship.ts`, the registry in `src/lib/quick-filters.ts`): 131
  rows, six area chips on the Library screen (Executables, Installers & signing, Desktop apps, Game builds, GitHub
  Actions, Releases & deploys).
- `scripts/live-check.ts` opens Browse all before it waits for the Courses tile (the deploy of #43 failed its check there).
- `src/lib/security.ts`: the areas' words as one expression per area (two seconds off every Library visit; the same areas).
- Tests: `tests/unit/build-ship.test.ts` (new), `tests/unit/quick-filters.test.ts`, `tests/e2e/atlas-library.spec.ts`.
  Screenshots redrawn on CI.

## Pull request #45: the docked player's check waits for Today to settle

- `tests/e2e/focus.spec.ts`: the scroll-and-measure of the docked player on Today polls until the page's height holds.

## Pull request #46: Focus in the theme, the map on the paper

- `src/screens/Focus.tsx`: a screen like the others (light by default; the dark set with the dark theme). `Screen`
  loses `dark`; index.css loses the `[data-dark-screen]` remap and gains `--over-image`.
- `src/screens/PhaseMap.tsx`: no scene or river behind the route; the road in the first lane's tint, tiles for the
  phases, the current one edged in its lane.
- Tests: `tests/e2e/art.spec.ts` (the map draws no picture). Screenshots redrawn on CI.

## Pull request #47: the screenshots stand in for YouTube

- `tests/e2e/screenshots.spec.ts`: `serveYouTube` before the phone and desktop screens, and every picture settled
  before a screenshot. Focus baselines redrawn on CI.

## Pull request #48: the Atlas Library's thirteenth file, seven quick filters, areas in the registry

- `data/resources/library-atlas-13.yaml`: 1,197 new resources (78 paid books): the cracked dev and researcher round
  (800) and the frontier engineer and scientist round (397). Resources: 16,060 to 17,257. 10 new title merges; no
  corrections (`docs/imports-atlas-library-13.md`).
- Seven quick filters (`src/lib/craft.ts`, `src/lib/words.ts`, the registry in `src/lib/quick-filters.ts`): Build it
  yourself 277 (six areas), Low-level & performance 789 (five), Research & science 840 (five), GPU & CUDA 795, SDK &
  API design 230, Fusion & accelerators 522 (four), Aerospace 462 (five).
- `src/screens/Library.tsx`: one Area chip row for whichever filter carries areas (the three hard-coded families removed).
- `src/lib/engineering-topics.ts`: the Engineering path's chips take the round's accelerator, fusion-plant and aerospace words.
- Tests: `tests/unit/craft.test.ts` (new), `tests/unit/quick-filters.test.ts`, `tests/e2e/atlas-library.spec.ts`.
  Screenshots redrawn on CI.

## Pull request #49: the Atlas Library's fourteenth file, four quick filters and Research writing

- `data/resources/library-atlas-14.yaml`: 561 new resources (43 paid books): engineering-physics foundations and
  software depth. Resources: 17,257 to 17,818. 4 new merges; no corrections (`docs/imports-atlas-library-14.md`).
- Four quick filters (`src/lib/foundations.ts`, the registry in `src/lib/quick-filters.ts`): Electronics & EM 394,
  Mechanics & materials 1,032 (Fluids, Solids, Materials, Nuclear), Scientific computing 393, Formal methods 162;
  Research & science gains a Research writing area (69 rows).
- Tests: `tests/unit/foundations.test.ts` (new), `tests/unit/quick-filters.test.ts`, `tests/unit/craft.test.ts`,
  `tests/e2e/atlas-library.spec.ts`. Screenshots redrawn on CI.

## Pull request #50: the Atlas Library's quality pass

- The 16,448-row file: 1,412 dropped rows removed from `data/` (`30-days-of-python` stays, it is on the plan), 16
  classics added (`data/resources/library-atlas-15.yaml`), priority and quality from the audit on 12,790 entries, 62
  catalogue corrections. Resources: 17,818 to 16,422 (`docs/imports-atlas-library-15.md`).
- `quality` (1 to 5) in the schema; Canon badge and "Canon only" toggle; lists by priority, then quality; "More
  resources" folds the grade-3 rows in paths and Research; Up next never suggests them. Progress on removed rows is kept.
- Tests: `tests/unit/quality-pass.test.ts`, `tests/e2e/quality-pass.spec.ts` (new), `tests/unit/security.test.ts`,
  `tests/e2e/atlas-library.spec.ts`, `tests/e2e/helpers.ts`. Screenshots redrawn on CI.

## Pull request #51: the Atlas Library's "four stars and up" pass

- The 7,640-row file: 8,795 rows removed from `data/`, the curated files too (ML Zoomcamp, on the plan, and four rows the
  data names stay), 23 replacements added (`data/resources/library-atlas-16.yaml`), quality and priority from the file.
  Resources: 16,422 to 7,650; progress on removed rows is kept (`docs/imports-atlas-library-16.md`).
- Glaser et al.'s 2015 review and Koch et al.'s 2022 report are listed as distinct in the matcher.
- Tests: `tests/unit/quality-pass.test.ts`; count floors re-based in eight unit tests; e2e searches name rows still there.
  Screenshots redrawn on CI.

## Pull request #52: quality as a star rating

- `src/ui/StarRating.tsx`: five inline SVG stars at three sizes, `role="img"` with "Quality 4 of 5: Strong", a tooltip
  on hover or long press, nothing without a grade; `--star` and `--star-empty` in both themes.
- Stars under the type tile of the Library's rows, search, paths, Research, This week's picks and In progress (the row
  describes them); small ones on Today's Now card, Plan's lane rows and Calendar's blocks; md with the word on the
  resource and paper sheets, linked to "How quality is rated" in Settings.
- Minimum rating (All, ★3+, ★4+, ★5, with live counts) replaces Canon only (`canon=1` opens ★5); Sort offers Rating
  (high → low); More resources says "★★★ and below". The CUB link is allowlisted as checked by hand.
- Tests: `tests/unit/star-rating.test.ts`, `tests/e2e/star-rating.spec.ts` (new); two new screenshots.

## Pull request #53: the Atlas Library's category refill and upgrade pass

- The 7,679-row file: 150 rows the file no longer has removed (progress on them kept), 191 added (130 restored under
  their old ids, 61 new), quality and priority from the file on 93 entries. Resources: 7,650 to 7,691
  (`docs/imports-atlas-library-17.md`, with every quick filter, area chip and track filter counted; none at 0).
- Electron's code-signing tutorial and Electron Forge's guide are listed as distinct; the importer refuses a merge into
  a row it removes, and a new row's prerequisite that left stays text.
- Build & ship reads Steamworks, SteamPipe, steamcmd, butler and BuildCookRun: Game builds 4 to 8.
- The Library's windowed list no longer re-renders without end deep in a long shelf (its row height only grows), so a
  search opened there narrows the list.
- Tests: quality-pass, build-ship, quick-filters (unit); atlas-library (e2e, a deep-scrolled shelf). Screenshots redrawn on CI.

## Pull request #54: the portfolio

- `data/portfolio/` (nine projects, their docs and designs) with its schema (`src/seed/portfolio.ts`), loader and
  checks (`scripts/lib/load-portfolio.ts`, in `validate:data`) and its own chunk (`virtual:atlas-portfolio`);
  `data/library-aliases.json` resolves the Library file's ids for 17 merged rows.
- `#/portfolio` (focus and countdown, timeline, cards) and `#/portfolio/<id>` (Overview · Tech doc · Ship); Plan's
  row, the Library's tile and a Portfolio group in search.
- Progress in the `portfolio` table (Dexie version 9), synced as `portfolio/<id>.json` and in backups.
- Time logged to a portfolio project: the day's hours and the streak, "Portfolio · <code>" in the day's log and
  Stats; never a lane's pace or forecast.
- Tests: `tests/unit/portfolio.test.ts`, `tests/e2e/portfolio.spec.ts`; screenshots of the screen, a project and
  Plan's row.

## Pull request #55: the Atlas Library's coverage pass

- The 7,740-row file: 60 rows added (`library-atlas-18.yaml`), Seeing Theory merged into the Library's row, 22 rows
  moved to their track or type or reworded in place (the Missing Semester, curated, kept its track); 7 regraded.
  Resources: 7,691 to 7,751 (`docs/imports-atlas-library-18.md`, with the coverage table: every track has at least
  three 4–5★ rows of every type; four Engineering chips have fewer than three blogs).
- Tests: `tests/unit/quality-pass.test.ts`. Screenshots redrawn on CI.


## Pull request #57: the SWE 2027–28 catalogue, Project 10 and library v29 + v30

- Library v29 + v30: 36 rows added (`library-atlas-19.yaml`), PMPP updated to its 5th edition, three rows removed
  (`book-pmpp-4e`, `cmu-10-714`, `nvidia-dli-cuda`) with their aliases and a start-up move of a device's progress on
  them (`src/db/moved-ids.ts`). Resources: 7,751 to 7,784 (`docs/imports-atlas-library-19.md`).
- The NVIDIA set: Project 10, `g1-gpu` (10 projects, 52 milestones). A second set, SWE 2027–28 (`data/portfolio/swe/`):
  40 projects in 20 areas, 201 milestones, 11 on a dated path. The schema takes `title`, `specs`, `levels`, a
  project's `spec` and `level`, an empty schedule and a null tech doc; the loader reads both sets and checks ids
  across them; `validate:data` prints a line per set.
- `#/portfolio` and `#/portfolio/swe` behind a set switcher; the catalogue's Path · All and level filters, cards
  grouped by area, level chips and "On the path" or "Elective"; electives default to later and never overrun; the
  project page names its area and level and hides the Claude link and the Roles tile when there are none; a Plan row
  per set; the Library tile and search cover both sets.
- Tests: `tests/unit/portfolio.test.ts` (the SWE set, the cross-set check, electives, the path's timeline),
  `tests/unit/moved-ids.test.ts`, `tests/e2e/portfolio-swe.spec.ts`; screenshots of the SWE list, its areas and a
  project on Overview and Tech doc.

## The Science 2027–28 portfolio set and library v31 (ATLAS-SCIENCE)

- Library v31: 36 rows added (`library-atlas-20.yaml`); the file's MIT 5.111SC row merged into `mit-5-111` through
  `data/library-aliases.json`. Resources: 7,784 to 7,820 (`docs/imports-atlas-library-20.md`).
- A third set, Science 2027–28 (`data/portfolio/science/`): 17 projects in 9 areas, 79 milestones, 1,750 h, every one
  an elective (`core: false`, `schedule: []`). Registered in `PORTFOLIO_SETS`; no schema change.
- A catalogue with no path: the header counts every project ("0 of 79 milestones"), there is no Path chip (a stale
  `show=path` shows everything), Plan's row reads "17 electives · none started" (or "building <code>", "<n> done", and
  "all done" only when every project is), and there is no timeline. Below 480 px the switcher shows each title's first
  word (NVIDIA, SWE, Science), the full title its accessible name. A project whose first area names a direction
  ("CS → Medicine") shows it as a chip on its card and its page.
- Tests: `tests/unit/portfolio.test.ts` (the Science set, its progress line and Plan row, directions, short labels, an
  SWE id copied into it), `tests/e2e/portfolio-science.spec.ts`; screenshots of the Science list and mdgpu at 390 px.

## The YouTube lecture shelf: AI engineering and deep learning videos

- `data/resources/library-curated-ai-video.yaml`: 28 rows, one per playlist, every one opened on 2026-12-13 and matched
  on its title and its official channel. The AI Engineer channel (followed, `blog: true`) and ten of its playlists
  (World's Fair 2026 and its workshops, NYC and CODE 2026, the agentic engineering, post-training, memory, platform,
  computer-use and data tracks); CMU 11-768 AI Agents (Fall 2026), Advanced NLP (Fall 2024) and Inference Algorithms
  (Fall 2025) from Graham Neubig's channel; Stanford CS230, CS231N, CS224N, CS25, CS336, CME295, CS224R, CS329Z, CS329A,
  CME296 and CS312 from Stanford Online; MIT 6.7960 and 15.773 from MIT OpenCourseWare and 6.S191 from its own channel.
  A course the Library had keeps its row and its videos follow it (`after`). Resources: 8,024 to 8,052.
- `scripts/library-new.ts` compares links with their query (YouTube's `?list=` is the resource), dropping only a
  fragment and `utm_` tags.

## The STEM-wide Library expansion: 292 curated rows

Eight library curators, one per area, each searching the web and official YouTube channels, every link opened and
matched on 2026-12-14, duplicates checked against the resource files and the reading queue. They found 501; the 209
they graded three stars were left out, so the Library keeps 95% of graded rows at four stars and up:
`library-curated-physics.yaml` (58), `-math.yaml` (46), `-cs-foundations.yaml` (42), `-ee-earth-space.yaml` (31),
`-cloud-stack.yaml` (44), `-graphics-sim-games.yaml` (23), `-ai-gaps.yaml` (16) and `-anatomy-life.yaml` (32).
Resources: 8,091 to 8,383. `scripts/library-new.ts` also checks `data/papers.yaml` now, and the library curator adds
only four- and five-star rows. A 40-link random sample re-opened after the runs: 40 ok.
Screenshot baselines were redrawn on CI for the new Library counts (8,383 resources).

## The LLM path: a fourth portfolio set

`data/portfolio/llm/` holds the "Project-based learning path: LLM inference, serving and GPU kernels" doc as a portfolio
set: fourteen projects in seven phases (foundations, training, diffusion, inference speed, serving, GPU kernels,
capstone), 61 milestones, 555 h at about 15 h a week, each with a tech doc and a design. Ids start `llmp-` so they never
meet the other sets'. All are electives with no dates, in the doc's order; the focus note names the shortest path
(2, 7, 10, 11, 12, 13). References use Library ids where the Library has the resource; the rest keep the doc's links.
Registered in `PORTFOLIO_SETS` as `llm` (#/portfolio/llm); tests in `tests/unit/portfolio.test.ts` and
`tests/e2e/portfolio-llm.spec.ts`.

## Scratchapixel removed

scratchapixel.com's homepage carried a hidden link to a dark-web market (2026-12-14), so its two Library rows
(`scratchapixel`, `tutorial-scratchapixel-rasterization`) are gone. The 14 project designs and 3 tech docs that cited
it now point to tinyrenderer, the PBR book or CMU 15-462 for the same topic. No other dark-web links are in `data/`.

## The 2027 AI batch: 424 curated rows

Eight library curators, for the user's 2027 plan (AI, inference, graphics, kernels, research and low-level systems),
every link opened and matched on 2026-12-29 or 2026-12-30, duplicates checked across all files and the reading queue:
`library-curated-2027-kernels.yaml` (53), `-inference.yaml` (59), `-ai-research.yaml` (42), `-ai-engineering.yaml`
(67, with 2025–26 model reports), `-agents-data-models.yaml` (42), `-graphics.yaml` (47, with GPU optimisation and C++
UI libraries; BamboUI is the one three-star row, new and unproven, added because the user asked for it),
`-cs-core.yaml` (55) and `-ai-security.yaml` (59). Resources: 8,425 to 8,849. Many publisher, blog and course hosts
were blocked by this environment's network, so books and written guides on them are missing.

## 2027 Capstones: a fifth project set, with a book for each project

`data/portfolio/y2027/`: twelve new capstones, one per month of 2027, 1,640 h, harder each month and each written
fresh rather than drawn from the Library: CPU SIMD kernels (C++), a crash-safe storage engine (Rust), a CUDA and Triton
kernel library, a deep-learning compiler, a GPU path tracer, a Raft sharded KV store with deterministic simulation, a
Rust and CUDA LLM inference engine, distributed LLM training with SFT and GRPO, Gaussian splatting with a latent flow
model, an LLM security platform with a red-team harness, a personal assistant with a mobile client, and a Rust agentic
coding system with a research paper. Each has a tech doc, a design, and a book (`books/y27-<code>.md`, 8,500 to 9,500
words, 11 or 12 chapters with questions) that explains the intuition behind it. Every reference is a Library id.
Screenshots were redrawn on CI for the five-set switcher and the larger Library.

## The second 2027 batch: 285 rows where the Library was thin

Six curators on the areas the 2027 plan needs and the Library had least of, every link opened on 2026-12-31 and
duplicates checked: `library-curated-2027b-rust.yaml` (51: async Rust and Tokio, unsafe and atomics, Rust FFI and
Rust on mobile), `-mobile.yaml` (59: Kotlin and Compose, Swift and SwiftUI, on-device ML), `-webgpu-vulkan.yaml`
(54: WebGPU and wgpu, Vulkan 1.3, synchronization, GPU debugging), `-os-embedded-arch.yaml` (40: OS courses,
embedded and RTOS, computer architecture), `-research-math.yaml` (40: experiments, statistics for ML, talks and
reviewing, math for research) and `-career.yaml` (41: interviews, internships, resumes, open source, design docs).
Resources: 8,849 to 9,134. Most documentation, book and blog hosts are blocked by this environment's network, so
these shelves lean on talks, papers, official repos and university courses.

## ML Zoomcamp dropped: block C is LLMs from scratch

On 2026-12-31 the person left ML Zoomcamp. Block C (06:00-08:00) is renamed LLMs from scratch and carries Karpathy's
Zero to Hero and Stanford CS336 part 1 in y1-p0, then CS336 part 2 and CMU Deep Learning Systems at the head of lane C
in y1-p1. Zoomcamp stays in the Library with its lessons and logged hours, and in Certificates; the old block name is
in formerNames so saved settings follow. The Zoomcamp midterm and capstone projects (m01, m04) are unchanged for now.

## Fusion, AI for science and engineering: 277 rows, independently rechecked

Five `library-curated-2027c-*.yaml` files: fusion-plasma (62), fusion-engineering (59), ai-science (66), engineering (68) and
intro (22, the on-ramp for a first-year student). Four curators proposed 270 rows; separate reviewers then reopened the links
and compared every claim with the page, which removed 17 rows (thin course pages, missing data, company advocacy, an
AI-translated book, a paper citing chatbots as authors) and corrected about 50 fields, among them two Coursera courses marked
free that are not. Resources: 9,134 to 9,411. Still missing because their hosts are blocked here: the classic paid plasma
textbooks, the landmark journal papers, USPAS pulsed power, and NASA's technical archive.

## The fusion canon: textbooks, national-lab reports and landmark papers, 92 rows

After the owner allowed Cambridge, OSTI, Springer and USPAS: `library-curated-2027d-cambridge.yaml` (22: 13 paid books, 9 open
papers), `-osti.yaml` (35 free Department of Energy reports, mostly pulsed power, NIF and the Z machine), `-landmarks.yaml`
(20 open papers, three of them critical of fusion's economics) and `-canon.yaml` (15 classics such as Chen and Wesson).
Springer and USPAS show automated visitors a human check, which was not bypassed, so the 15 canon rows carry no link: title
and address were matched in search results, and the address is in a comment above each row. A second reviewer checked every
row; 29 fields were corrected. Resources: 9,411 to 9,503.

## The Fusion path: five undated steps from computer science to fusion

A sixth project set (`data/portfolio/fusion/`, #/portfolio/fusion): the big picture, electromagnetism and differential
equations, a first plasma course (Chen), AI for fusion, and the theory of fusion machines (MIT 22.615). 21 milestones, 586 h,
all electives with no dates, because the main plan already fills the week. Each step links its Library items and ends with one
small program checked against theory. The set switcher now keeps the selected set in view on a phone (six sets no longer fit).
