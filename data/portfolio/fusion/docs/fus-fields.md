# Step 2: electromagnetism and differential equations

**Goal.** Learn differential equations and electromagnetism side by side from MIT lectures and Fleisch's short book, then write a program that traces a charged particle through a magnetic field.

**Why.** A plasma is charged particles moving in fields they partly make themselves. Chen's book assumes both subjects from its first chapter, so this step decides whether step 3 feels hard or impossible. Prerequisites: single-variable calculus, with multivariable calculus from your main plan alongside. You can start step 4 while you are still here.

**Scope.** MVP: the lectures with problems solved by hand, and a tracer checked in three fields. Stretch: none. Out of scope: relativity, radiation from accelerated charges, and fields the particle makes itself.

**Architecture.** The tracer is small. A field module returns the electric and magnetic field at a point: uniform, crossed or dipole. A Boris pusher advances velocity and position in time. A diagnostics module measures kinetic energy, gyroradius and drift speed from the saved orbit, and a plotting script draws the path. Each field has a test against the formula from the lectures.

**Stack.** Python, NumPy, Matplotlib.

**Milestones.** Differential equations (60 h) · Electricity and magnetism (52 h) · Maxwell's equations (15 h) · Particle tracer (15 h) · Total 142 h.

**Done when.** You can state what each of Maxwell's equations says without looking it up. In a uniform magnetic field your particle keeps its energy and its gyroradius over 10,000 gyrations, and your measured E x B drift matches E/B.

**Measure and report.** Energy error after 10,000 gyrations; measured against predicted drift speed; bounce period in the dipole field at two starting angles; problems solved per unit of the course.

**Pitfalls.** Watching lectures without solving problems. Using a plain Euler step, which makes the orbit gain energy and spiral outwards. Time steps too long to resolve one gyration.

**References.** mit-18-03-spring-2006-videos, mit-802-electricity-magnetism, 3b1b-divergence-and-curl, khutoryansky-maxwells-laws, fleisch-students-guide-maxwell, ozturk-trapped-particle-trajectories.

**Write-up.** An orbit plot for each field, with the formula it agrees with, and a paragraph on why a magnetic field holds a plasma only across the field lines.
